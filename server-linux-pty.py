#!/usr/bin/env python3
"""
Toolbox Real Kernel PTY Driver
Spawns an interactive /bin/bash process inside a dedicated kernel PTY (/dev/pts/N)
with a strictly scrubbed environment and safe POSIX resource limits.
Communicates with server-linux-sessions.js via newline-delimited JSON frames.
"""

import argparse
import base64
import errno
import fcntl
import json
import os
import pty
import resource
import select
import shutil
import signal
import struct
import subprocess
import sys
import termios


def clamp_rlimit(res_id: int, target_soft: int) -> None:
    try:
        soft, hard = resource.getrlimit(res_id)
        if hard == resource.RLIM_INFINITY:
            new_soft = target_soft
            new_hard = target_soft
        else:
            new_soft = min(target_soft, hard)
            new_hard = hard
        resource.setrlimit(res_id, (new_soft, new_hard))
    except Exception:
        pass


def send_frame(payload: dict) -> None:
    line = (json.dumps(payload, separators=(",", ":")) + "\n").encode("utf-8")
    stdout_fd = sys.stdout.fileno()
    view = memoryview(line)
    written = 0
    while written < len(line):
        try:
            n = os.write(stdout_fd, view[written:])
            if n <= 0:
                break
            written += n
        except BrokenPipeError:
            break


def set_winsize(fd: int, rows: int, cols: int) -> None:
    r = max(8, min(500, int(rows)))
    c = max(20, min(500, int(cols)))
    try:
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", r, c, 0, 0))
    except Exception:
        pass


def bwrap_supported(cwd: str) -> bool:
    bwrap = shutil.which("bwrap")
    if not bwrap:
        return False
    try:
        res = subprocess.run(
            [
                bwrap,
                "--ro-bind",
                "/",
                "/",
                "--bind",
                cwd,
                cwd,
                "--dev",
                "/dev",
                "--proc",
                "/proc",
                "--die-with-parent",
                "/bin/true",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=3,
        )
        return res.returncode == 0
    except Exception:
        return False


def main() -> int:
    parser = argparse.ArgumentParser(description="Toolbox Linux PTY shim")
    parser.add_argument("--cwd", required=True)
    parser.add_argument("--cols", type=int, default=80)
    parser.add_argument("--rows", type=int, default=24)
    parser.add_argument("--session-id", default="session")
    parser.add_argument("--isolation", choices=["pty", "bwrap"], default="pty")
    args = parser.parse_args()

    cwd = os.path.realpath(args.cwd)
    os.makedirs(cwd, exist_ok=True)
    cols = max(20, min(500, args.cols))
    rows = max(8, min(500, args.rows))

    use_bwrap = args.isolation == "bwrap" and bwrap_supported(cwd)
    active_isolation = "bwrap" if use_bwrap else "pty-sandbox"

    master_fd, slave_fd = pty.openpty()
    set_winsize(slave_fd, rows, cols)

    try:
        tty_name = os.ttyname(slave_fd)
    except Exception:
        tty_name = "/dev/pts/pty"

    clean_env = {
        "HOME": cwd,
        "PWD": cwd,
        "USER": "toolbox",
        "LOGNAME": "toolbox",
        "SHELL": "/bin/bash",
        "TERM": "xterm-256color",
        "COLORTERM": "truecolor",
        "LANG": "C.UTF-8",
        "LC_ALL": "C.UTF-8",
        "PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
        "HISTFILE": os.path.join(cwd, ".bash_history"),
        "HISTSIZE": "1000",
        "TOOLBOX_SESSION_ID": str(args.session_id),
        "PS1": r"\[\e[1m\]toolbox\[\e[0m\]:\[\e[2m\]\w\[\e[0m\]\$ ",
    }

    pid = os.fork()
    if pid == 0:
        try:
            os.close(master_fd)
            os.setsid()
            try:
                fcntl.ioctl(slave_fd, termios.TIOCSCTTY, 0)
            except Exception:
                pass
            set_winsize(slave_fd, rows, cols)
            os.dup2(slave_fd, 0)
            os.dup2(slave_fd, 1)
            os.dup2(slave_fd, 2)
            if slave_fd > 2:
                os.close(slave_fd)

            os.chdir(cwd)
            clamp_rlimit(resource.RLIMIT_CPU, 600)
            clamp_rlimit(resource.RLIMIT_FSIZE, 64 * 1024 * 1024)
            clamp_rlimit(resource.RLIMIT_NOFILE, 256)

            if use_bwrap:
                bwrap_bin = shutil.which("bwrap") or "bwrap"
                argv = [
                    bwrap_bin,
                    "--ro-bind",
                    "/",
                    "/",
                    "--bind",
                    cwd,
                    cwd,
                    "--dev",
                    "/dev",
                    "--proc",
                    "/proc",
                    "--die-with-parent",
                    "/bin/bash",
                    "--noprofile",
                    "--norc",
                    "-i",
                ]
                os.execve(bwrap_bin, argv, clean_env)
            else:
                os.execve("/bin/bash", ["/bin/bash", "--noprofile", "--norc", "-i"], clean_env)
        except Exception as exc:
            try:
                os.write(2, f"PTY child startup failed: {exc}\n".encode("utf-8"))
            except Exception:
                pass
            os._exit(127)

    os.close(slave_fd)
    os.set_blocking(master_fd, False)
    stdin_fd = sys.stdin.fileno()
    os.set_blocking(stdin_fd, False)

    send_frame({"type": "ready", "pid": pid, "tty": tty_name, "isolation": active_isolation})

    shutting_down = False

    def cleanup_child() -> None:
        nonlocal shutting_down
        if shutting_down:
            return
        shutting_down = True
        try:
            os.killpg(pid, signal.SIGTERM)
        except ProcessLookupError:
            return
        except Exception:
            try:
                os.kill(pid, signal.SIGTERM)
            except Exception:
                pass

    signal.signal(signal.SIGTERM, lambda _s, _f: cleanup_child())
    signal.signal(signal.SIGINT, lambda _s, _f: cleanup_child())

    stdin_buf = b""
    exit_code = 0
    exit_signal = 0
    child_exited = False
    stdin_eof = False

    try:
        while True:
            if not child_exited:
                try:
                    waited_pid, status = os.waitpid(pid, os.WNOHANG)
                    if waited_pid == pid:
                        child_exited = True
                        if os.WIFEXITED(status):
                            exit_code = os.WEXITSTATUS(status)
                        elif os.WIFSIGNALED(status):
                            exit_signal = os.WTERMSIG(status)
                            exit_code = 128 + exit_signal
                except ChildProcessError:
                    child_exited = True

            if shutting_down or child_exited or stdin_eof:
                # Drain any remaining PTY output before exiting
                for _ in range(16):
                    try:
                        chunk = os.read(master_fd, 65536)
                        if not chunk:
                            break
                        send_frame({"type": "output", "data": base64.b64encode(chunk).decode("ascii")})
                    except OSError:
                        break
                if stdin_eof and not child_exited:
                    cleanup_child()
                    try:
                        os.waitpid(pid, os.WNOHANG)
                    except Exception:
                        pass
                break

            watch_fds = [master_fd]
            if not stdin_eof:
                watch_fds.append(stdin_fd)

            try:
                readable, _, _ = select.select(watch_fds, [], [], 0.2)
            except InterruptedError:
                continue

            if master_fd in readable:
                try:
                    chunk = os.read(master_fd, 65536)
                    if chunk:
                        send_frame({"type": "output", "data": base64.b64encode(chunk).decode("ascii")})
                    else:
                        child_exited = True
                except OSError as exc:
                    if exc.errno not in (errno.EAGAIN, errno.EWOULDBLOCK):
                        child_exited = True

            if stdin_fd in readable:
                try:
                    raw = os.read(stdin_fd, 65536)
                    if not raw:
                        stdin_eof = True
                    else:
                        stdin_buf += raw
                        while b"\n" in stdin_buf:
                            raw_line, stdin_buf = stdin_buf.split(b"\n", 1)
                            line_str = raw_line.decode("utf-8", errors="replace").strip()
                            if not line_str:
                                continue
                            try:
                                msg = json.loads(line_str)
                            except Exception:
                                continue
                            kind = msg.get("type")
                            if kind == "input":
                                b64 = msg.get("data", "")
                                try:
                                    data_bytes = base64.b64decode(b64) if b64 else b""
                                except Exception:
                                    data_bytes = b""
                                if data_bytes:
                                    view = memoryview(data_bytes)
                                    off = 0
                                    while off < len(data_bytes):
                                        try:
                                            n = os.write(master_fd, view[off:])
                                            if n <= 0:
                                                break
                                            off += n
                                        except BlockingIOError:
                                            select.select([], [master_fd], [], 0.05)
                                        except OSError:
                                            break
                            elif kind == "resize":
                                set_winsize(master_fd, msg.get("rows", rows), msg.get("cols", cols))
                                try:
                                    os.killpg(pid, signal.SIGWINCH)
                                except Exception:
                                    pass
                            elif kind == "signal":
                                sig_name = str(msg.get("sig", "")).upper()
                                sig_val = {
                                    "SIGINT": signal.SIGINT,
                                    "SIGTERM": signal.SIGTERM,
                                    "SIGKILL": signal.SIGKILL,
                                    "SIGHUP": signal.SIGHUP,
                                }.get(sig_name)
                                if sig_val is not None:
                                    try:
                                        os.killpg(pid, sig_val)
                                    except Exception:
                                        pass
                except OSError as exc:
                    if exc.errno not in (errno.EAGAIN, errno.EWOULDBLOCK):
                        stdin_eof = True
    finally:
        cleanup_child()
        try:
            os.close(master_fd)
        except Exception:
            pass
        if not child_exited:
            try:
                os.killpg(pid, signal.SIGKILL)
            except Exception:
                pass
            try:
                _, status = os.waitpid(pid, 0)
                if os.WIFEXITED(status):
                    exit_code = os.WEXITSTATUS(status)
                elif os.WIFSIGNALED(status):
                    exit_signal = os.WTERMSIG(status)
                    exit_code = 128 + exit_signal
            except Exception:
                pass
        send_frame({"type": "exit", "code": exit_code, "signal": exit_signal})

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
