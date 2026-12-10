//go:build !windows

package main

import "os/exec"

// The launcher is built for Windows; these stand-ins let it build and be tested elsewhere.
func hideWindow(cmd *exec.Cmd) {}

func detach(cmd *exec.Cmd) {
	if cmd.Start() == nil {
		cmd.Process.Release()
	}
}

func killWithParent(cmd *exec.Cmd) {}
