//go:build windows

package main

import (
	"os/exec"
	"syscall"
	"unsafe"
)

const (
	createNoWindow         = 0x08000000
	detachedProcess        = 0x00000008
	createNewProcessGroup  = 0x00000200
	createBreakawayFromJob = 0x01000000
)

func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: createNoWindow}
}

// detach starts cmd so that it outlives this process (and, where allowed, the job Claude may run it in).
func detach(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: detachedProcess | createNewProcessGroup | createBreakawayFromJob}
	if err := cmd.Start(); err != nil {
		retry := exec.Command(cmd.Path, cmd.Args[1:]...)
		retry.Env = cmd.Env
		retry.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: detachedProcess | createNewProcessGroup}
		if retry.Start() == nil {
			retry.Process.Release()
		}
		return
	}
	cmd.Process.Release()
}

var (
	kernel32                     = syscall.NewLazyDLL("kernel32.dll")
	procCreateJobObjectW         = kernel32.NewProc("CreateJobObjectW")
	procSetInformationJobObject  = kernel32.NewProc("SetInformationJobObject")
	procAssignProcessToJobObject = kernel32.NewProc("AssignProcessToJobObject")
)

type ioCounters struct{ a, b, c, d, e, f uint64 }

type basicLimit struct {
	PerProcessUserTimeLimit int64
	PerJobUserTimeLimit     int64
	LimitFlags              uint32
	MinimumWorkingSetSize   uintptr
	MaximumWorkingSetSize   uintptr
	ActiveProcessLimit      uint32
	Affinity                uintptr
	PriorityClass           uint32
	SchedulingClass         uint32
}

type extendedLimit struct {
	Basic                 basicLimit
	Io                    ioCounters
	ProcessMemoryLimit    uintptr
	JobMemoryLimit        uintptr
	PeakProcessMemoryUsed uintptr
	PeakJobMemoryUsed     uintptr
}

// killWithParent puts Node in a job that Windows closes when this launcher ends, so Node never outlives it.
func killWithParent(cmd *exec.Cmd) {
	job, _, _ := procCreateJobObjectW.Call(0, 0)
	if job == 0 {
		return
	}
	info := extendedLimit{}
	info.Basic.LimitFlags = 0x2000 // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	if r, _, _ := procSetInformationJobObject.Call(job, 9, uintptr(unsafe.Pointer(&info)), unsafe.Sizeof(info)); r == 0 {
		return
	}
	h, err := syscall.OpenProcess(0x0001|0x0100, false, uint32(cmd.Process.Pid)) // PROCESS_TERMINATE | PROCESS_SET_QUOTA
	if err != nil {
		return
	}
	procAssignProcessToJobObject.Call(job, uintptr(h))
	syscall.CloseHandle(h)
	// the job handle stays open until this process exits
}
