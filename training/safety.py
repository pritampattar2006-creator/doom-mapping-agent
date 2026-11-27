"""Laptop safety for long training runs. Nothing here changes a driver, clock, power or Windows setting."""

from __future__ import annotations

import os
import subprocess
import threading
import time
from pathlib import Path

STOP_FILE = Path(__file__).resolve().parents[1] / ".devforge" / "STOP"


def gpu_temperature() -> int:
    """Read-only query. Raises if the driver stops answering, which ends training."""
    out = subprocess.check_output(["nvidia-smi", "--query-gpu=temperature.gpu", "--format=csv,noheader"],
                                  text=True, timeout=30)
    return int(out.split()[0])


def setup(device, vram_fraction: float = 0.7) -> None:
    """Cap GPU memory and keep the computer awake for as long as this process lives."""
    if device.type == "cuda":
        import torch

        torch.cuda.set_per_process_memory_fraction(vram_fraction)
    if os.name == "nt":
        import ctypes

        # ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED; released automatically on exit
        ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | 0x00000001 | 0x00000002)


def unthrottle_games(every: float = 20.0) -> None:
    """Background thread: opt the game engine processes (vizdoom.exe) out of the Windows 11 slowdown
    for hidden windows. Per-process only; no system, power or driver setting is changed."""
    if os.name != "nt":
        return
    import ctypes
    from ctypes import wintypes

    class State(ctypes.Structure):
        _fields_ = [("Version", wintypes.ULONG), ("ControlMask", wintypes.ULONG), ("StateMask", wintypes.ULONG)]

    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.OpenProcess.restype = wintypes.HANDLE
    k.CloseHandle.argtypes = [wintypes.HANDLE]
    k.SetProcessInformation.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]

    def loop():
        while True:
            try:
                out = subprocess.check_output(["tasklist", "/fo", "csv", "/nh", "/fi", "IMAGENAME eq vizdoom.exe"],
                                              text=True, timeout=30)
                for line in out.splitlines():
                    if line.startswith('"'):
                        handle = k.OpenProcess(0x0200, False, int(line.split('","')[1]))
                        if handle:
                            state = State(1, 0x1 | 0x4, 0)
                            k.SetProcessInformation(handle, 4, ctypes.byref(state), ctypes.sizeof(state))
                            k.CloseHandle(handle)
            except (OSError, subprocess.SubprocessError, ValueError):
                pass
            time.sleep(every)

    threading.Thread(target=loop, daemon=True).start()


def cool_down(limit: int = 80) -> None:
    """Pause above `limit` C until the GPU is 10 C cooler."""
    try:
        t = gpu_temperature()
    except FileNotFoundError:  # no NVIDIA tools (cloud CPU machine)
        return
    if t > limit:
        print(f"GPU at {t} C, pausing until {limit - 10} C", flush=True)
        while t > limit - 10 and not STOP_FILE.exists():
            time.sleep(15)
            t = gpu_temperature()


def should_stop(started: float, hours: float) -> bool:
    """True when the time budget is used up or .devforge/STOP exists."""
    return STOP_FILE.exists() or bool(hours and time.time() - started > hours * 3600)


def atomic_save(obj, path: Path) -> None:
    import torch

    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    torch.save(obj, tmp)
    os.replace(tmp, path)
