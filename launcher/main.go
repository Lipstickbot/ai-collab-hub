// collab-hub.exe: starts the collab plugin on Windows with Node.js 22.13+, so people don't have to install Node.
// Same job as plugin/bin/collab-hub (the macOS / Linux script): use a Node that is on this computer, or download
// the official build from nodejs.org once, check it against the pinned checksum and keep it in
// %USERPROFILE%\.collab-hub\runtime. stdout is the MCP channel: messages go to stderr.
//
// Build: npm run build:launcher. With Go 1.24.7 it gives, byte for byte, the committed plugin/bin/collab-hub.exe;
// CI checks that on every push.
package main

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const nodeVersion = "26.15.0"

var checksums = map[string]string{
	"win-x64":   "879421a4c4fc4c77a55c8e12ac1e1dadb3c4d4a52292d89d86a853468ba97f53",
	"win-arm64": "bc314197252db356d936f0e3d9c5e6f7fe3440769d1e34360994dae99cbdf32b",
}

func say(format string, a ...any) { fmt.Fprintf(os.Stderr, "collab: "+format+"\n", a...) }

// usable: Node 22.13 or newer.
func usable(node string) bool {
	if st, err := os.Stat(node); err != nil || st.IsDir() {
		return false
	}
	cmd := exec.Command(node, "-p", "process.versions.node")
	hideWindow(cmd)
	out, err := cmd.Output()
	if err != nil {
		return false
	}
	parts := strings.Split(strings.TrimSpace(string(out)), ".")
	if len(parts) < 2 {
		return false
	}
	major, _ := strconv.Atoi(parts[0])
	minor, _ := strconv.Atoi(parts[1])
	return major > 22 || (major == 22 && minor >= 13)
}

func findNode() string {
	var candidates []string
	if p := os.Getenv("COLLAB_NODE"); p != "" {
		candidates = append(candidates, p)
	}
	if p, err := exec.LookPath("node"); err == nil {
		candidates = append(candidates, p)
	}
	env := os.Getenv
	for _, dir := range []string{env("ProgramFiles"), env("ProgramW6432"), env("ProgramFiles(x86)")} {
		if dir != "" {
			candidates = append(candidates, filepath.Join(dir, "nodejs", "node.exe"), filepath.Join(dir, "Volta", "node.exe"))
		}
	}
	if d := env("LOCALAPPDATA"); d != "" {
		candidates = append(candidates, filepath.Join(d, "Programs", "nodejs", "node.exe"))
	}
	if d := env("NVM_SYMLINK"); d != "" {
		candidates = append(candidates, filepath.Join(d, "node.exe"))
	}
	if d := env("USERPROFILE"); d != "" {
		candidates = append(candidates, filepath.Join(d, "scoop", "apps", "nodejs", "current", "node.exe"),
			filepath.Join(d, "scoop", "apps", "nodejs-lts", "current", "node.exe"))
	}
	for _, pattern := range []string{
		filepath.Join(env("APPDATA"), "nvm", "v*", "node.exe"),
		filepath.Join(env("APPDATA"), "fnm", "node-versions", "v*", "installation", "node.exe"),
	} {
		if m, _ := filepath.Glob(pattern); m != nil {
			candidates = append(candidates, m...)
		}
	}
	for _, c := range candidates {
		if usable(c) {
			return c
		}
	}
	return ""
}

func platform() string {
	if strings.EqualFold(os.Getenv("PROCESSOR_ARCHITECTURE"), "ARM64") || strings.EqualFold(os.Getenv("PROCESSOR_ARCHITEW6432"), "ARM64") {
		return "win-arm64"
	}
	return "win-x64"
}

func runtimeDir() string {
	home := os.Getenv("COLLAB_HOME")
	if home == "" {
		h, _ := os.UserHomeDir()
		home = filepath.Join(h, ".collab-hub")
	}
	return filepath.Join(home, "runtime")
}

func ownNode() string {
	return filepath.Join(runtimeDir(), "node-v"+nodeVersion+"-"+platform(), "node.exe")
}

// download fetches the official Node.js zip, checks its checksum and keeps only node.exe.
func download() error {
	plat := platform()
	name := "node-v" + nodeVersion + "-" + plat
	dir := runtimeDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	// one download at a time (the MCP server and the hooks can start together)
	lock := filepath.Join(dir, ".lock")
	if err := os.Mkdir(lock, 0o755); err != nil {
		for i := 0; i < 240; i++ {
			if _, err := os.Stat(lock); err != nil {
				break
			}
			time.Sleep(time.Second)
		}
		if usable(ownNode()) {
			return nil
		}
		os.RemoveAll(lock)
		if err := os.Mkdir(lock, 0o755); err != nil {
			return err
		}
	}
	defer os.RemoveAll(lock)

	say("Node.js isn't installed: downloading it once from nodejs.org (about 35 MB)...")
	url := "https://nodejs.org/dist/v" + nodeVersion + "/" + name + ".zip"
	tmp, err := os.CreateTemp(dir, ".dl-*.zip")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	client := &http.Client{Timeout: 10 * time.Minute}
	resp, err := client.Get(url)
	if err != nil {
		tmp.Close()
		return fmt.Errorf("couldn't download Node.js from nodejs.org (offline?): %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		tmp.Close()
		return fmt.Errorf("nodejs.org answered %s", resp.Status)
	}
	h := sha256.New()
	if _, err := io.Copy(io.MultiWriter(tmp, h), resp.Body); err != nil {
		tmp.Close()
		return err
	}
	tmp.Close()
	if hex.EncodeToString(h.Sum(nil)) != checksums[plat] {
		return errors.New("the downloaded Node.js doesn't match its checksum; not using it")
	}
	zr, err := zip.OpenReader(tmp.Name())
	if err != nil {
		return err
	}
	defer zr.Close()
	for _, f := range zr.File {
		if f.Name != name+"/node.exe" {
			continue
		}
		dest := ownNode()
		if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
			return err
		}
		src, err := f.Open()
		if err != nil {
			return err
		}
		part := dest + ".part"
		out, err := os.Create(part)
		if err != nil {
			src.Close()
			return err
		}
		_, err = io.Copy(out, src)
		src.Close()
		out.Close()
		if err != nil {
			return err
		}
		if err := os.Rename(part, dest); err != nil {
			return err
		}
		say("Node.js %s is ready.", nodeVersion)
		return nil
	}
	return errors.New("node.exe not found in the Node.js download")
}

func main() {
	args := os.Args[1:]
	if os.Getenv("COLLAB_LAUNCHER_DOWNLOAD_ONLY") == "1" {
		if err := download(); err != nil {
			say("%v", err)
			os.Exit(1)
		}
		return
	}
	exe, _ := os.Executable()
	cli := filepath.Join(filepath.Dir(filepath.Dir(exe)), "lib", "cli.mjs")

	node := findNode()
	if node == "" && usable(ownNode()) {
		node = ownNode()
	}
	if node == "" {
		if len(args) > 0 && args[0] == "capture" {
			// a hook must answer quickly: fetch Node in the background and stay quiet this time
			bg := exec.Command(exe)
			bg.Env = append(os.Environ(), "COLLAB_LAUNCHER_DOWNLOAD_ONLY=1")
			detach(bg)
			return
		}
		if err := download(); err != nil {
			say("%v", err)
			say("You can also install Node.js 22.13 or newer from https://nodejs.org")
			os.Exit(1)
		}
		node = ownNode()
	}

	cmd := exec.Command(node, append([]string{cli}, args...)...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	if err := cmd.Start(); err != nil {
		say("couldn't start Node.js: %v", err)
		os.Exit(1)
	}
	killWithParent(cmd)
	if err := cmd.Wait(); err != nil {
		var ee *exec.ExitError
		if errors.As(err, &ee) {
			os.Exit(ee.ExitCode())
		}
		os.Exit(1)
	}
}
