/*
 * pty-bridge (macOS) - zero node-gyp real-PTY bridge for AITerminal local terminal sessions.
 *
 * Usage:
 *   pty-bridge-darwin --cols N --rows N [--cwd DIR] [--arg0 NAME] --shell PATH [-- shell args...]
 *
 * Data plane  : stdin  -> PTY master (raw bytes), PTY master -> stdout (raw bytes)
 * Control     : fd 3 (optional pipe from the parent), line based text messages:
 *                 "R <cols> <rows>\n"  resize the PTY (TIOCSWINSZ + SIGWINCH to the foreground group)
 *                 "Q\n"                query the shell's current working directory
 *                 "S <signal>\n"       send a signal number to the PTY foreground process group
 * Status plane: stderr lines
 *                 "__PTY_READY__:<pid>"
 *                 "__PTY_CWD__:<path>"
 *                 "__PTY_EXIT__:<code>"
 *                 "__PTY_ERR__:<message>"
 */
#include <errno.h>
#include <fcntl.h>
#include <libproc.h>
#include <poll.h>
#include <signal.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/proc_info.h>
#include <sys/termios.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>
#include <util.h>

#define IO_BUF 65536
#define CTRL_FD 3

static volatile sig_atomic_t g_terminate = 0;
static volatile sig_atomic_t g_child_exited = 0;
static pid_t g_child = -1;

static void on_term(int sig) {
  (void)sig;
  g_terminate = 1;
}

static void on_chld(int sig) {
  (void)sig;
  g_child_exited = 1;
}

static void status_line(const char *tag, const char *fmt, ...) __attribute__((format(printf, 2, 3)));


static void status_line(const char *tag, const char *fmt, ...) {
  char body[4096];
  char line[4200];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(body, sizeof(body), fmt, ap);
  va_end(ap);
  int n = snprintf(line, sizeof(line), "%s:%s\n", tag, body);
  if (n > 0) {
    ssize_t off = 0;
    while (off < n) {
      ssize_t w = write(STDERR_FILENO, line + off, (size_t)(n - off));
      if (w < 0) {
        if (errno == EINTR) continue;
        break;
      }
      off += w;
    }
  }
}

static int write_all(int fd, const char *buf, size_t len) {
  size_t off = 0;
  while (off < len) {
    ssize_t w = write(fd, buf + off, len - off);
    if (w < 0) {
      if (errno == EINTR) continue;
      if (errno == EAGAIN) {
        struct pollfd p = {fd, POLLOUT, 0};
        poll(&p, 1, 200);
        continue;
      }
      return -1;
    }
    off += (size_t)w;
  }
  return 0;
}

static void set_winsize(int master, int cols, int rows) {
  struct winsize ws;
  memset(&ws, 0, sizeof(ws));
  ws.ws_col = (unsigned short)(cols > 0 ? cols : 80);
  ws.ws_row = (unsigned short)(rows > 0 ? rows : 24);
  ioctl(master, TIOCSWINSZ, &ws);
}

static void report_cwd(pid_t pid) {
  struct proc_vnodepathinfo vpi;
  int r = proc_pidinfo(pid, PROC_PIDVNODEPATHINFO, 0, &vpi, (int)sizeof(vpi));
  if (r == (int)sizeof(vpi) && vpi.pvi_cdir.vip_path[0]) {
    status_line("__PTY_CWD__", "%s", vpi.pvi_cdir.vip_path);
  }
}

static void handle_control_line(int master, char *line) {
  if (line[0] == 'R') {
    int cols = 0, rows = 0;
    if (sscanf(line + 1, "%d %d", &cols, &rows) == 2 && cols > 0 && rows > 0) {
      set_winsize(master, cols, rows);
    }
  } else if (line[0] == 'Q') {
    report_cwd(g_child);
  } else if (line[0] == 'S') {
    int sig = 0;
    if (sscanf(line + 1, "%d", &sig) == 1 && sig > 0 && sig < NSIG) {
      pid_t pg = tcgetpgrp(master);
      if (pg > 0) killpg(pg, sig);
    }
  }
}

int main(int argc, char **argv) {
  int cols = 80, rows = 24;
  const char *cwd = NULL;
  const char *shell = NULL;
  const char *arg0 = NULL;
  int child_argc = 0;
  char **child_args = NULL;

  for (int i = 1; i < argc; i++) {
    if (strcmp(argv[i], "--cols") == 0 && i + 1 < argc) {
      cols = atoi(argv[++i]);
    } else if (strcmp(argv[i], "--rows") == 0 && i + 1 < argc) {
      rows = atoi(argv[++i]);
    } else if (strcmp(argv[i], "--cwd") == 0 && i + 1 < argc) {
      cwd = argv[++i];
    } else if (strcmp(argv[i], "--shell") == 0 && i + 1 < argc) {
      shell = argv[++i];
    } else if (strcmp(argv[i], "--arg0") == 0 && i + 1 < argc) {
      arg0 = argv[++i];
    } else if (strcmp(argv[i], "--") == 0) {
      child_argc = argc - i - 1;
      child_args = argv + i + 1;
      break;
    }
  }

  if (!shell || !*shell) {
    status_line("__PTY_ERR__", "missing --shell");
    return 2;
  }
  if (access(shell, X_OK) != 0) {
    status_line("__PTY_ERR__", "shell not executable: %s (%s)", shell, strerror(errno));
    return 2;
  }

  struct sigaction sa;
  memset(&sa, 0, sizeof(sa));
  sigemptyset(&sa.sa_mask);
  sa.sa_handler = on_term;
  sigaction(SIGTERM, &sa, NULL);
  sigaction(SIGHUP, &sa, NULL);
  sigaction(SIGINT, &sa, NULL);
  sa.sa_handler = on_chld;
  sa.sa_flags = SA_NOCLDSTOP;
  sigaction(SIGCHLD, &sa, NULL);
  signal(SIGPIPE, SIG_IGN);

  struct winsize ws;
  memset(&ws, 0, sizeof(ws));
  ws.ws_col = (unsigned short)(cols > 0 ? cols : 80);
  ws.ws_row = (unsigned short)(rows > 0 ? rows : 24);

  /* Build argv for exec before fork (no malloc in the child) */
  char **exec_argv = (char **)calloc((size_t)child_argc + 2, sizeof(char *));
  if (!exec_argv) {
    status_line("__PTY_ERR__", "out of memory");
    return 2;
  }
  exec_argv[0] = (char *)(arg0 && *arg0 ? arg0 : shell);
  for (int i = 0; i < child_argc; i++) exec_argv[i + 1] = child_args[i];
  exec_argv[child_argc + 1] = NULL;

  int has_ctrl = (fcntl(CTRL_FD, F_GETFD) != -1);

  int master = -1;
  pid_t pid = forkpty(&master, NULL, NULL, &ws);
  if (pid < 0) {
    status_line("__PTY_ERR__", "forkpty failed: %s", strerror(errno));
    return 2;
  }

  if (pid == 0) {
    /* child: becomes session leader with the slave PTY as its controlling terminal */
    if (has_ctrl) close(CTRL_FD);
    signal(SIGPIPE, SIG_DFL);
    sigset_t none;
    sigemptyset(&none);
    sigprocmask(SIG_SETMASK, &none, NULL);
    signal(SIGHUP, SIG_DFL);
    signal(SIGINT, SIG_DFL);
    signal(SIGTERM, SIG_DFL);
    signal(SIGCHLD, SIG_DFL);

    if (cwd && *cwd) {
      if (chdir(cwd) != 0) {
        const char *home = getenv("HOME");
        if (home && *home) {
          if (chdir(home) != 0) { /* ignore */ }
        }
      }
    }
    setenv("TERM", "xterm-256color", 1);
    setenv("COLORTERM", "truecolor", 1);
    setenv("TERM_PROGRAM", "AITerminal", 1);
    const char *lang = getenv("LANG");
    if (!lang || !*lang || (!strstr(lang, "UTF-8") && !strstr(lang, "utf8") && !strstr(lang, "UTF8") && !strstr(lang, "utf-8"))) {
      setenv("LANG", "en_US.UTF-8", 1);
    }
    execv(shell, exec_argv);
    fprintf(stderr, "exec %s failed: %s\n", shell, strerror(errno));
    _exit(127);
  }

  g_child = pid;
  free(exec_argv);

  int fl = fcntl(master, F_GETFL, 0);
  if (fl != -1) fcntl(master, F_SETFL, fl | O_NONBLOCK);

  status_line("__PTY_READY__", "%d", (int)pid);

  char buf[IO_BUF];
  char ctrl_buf[1024];
  size_t ctrl_len = 0;
  int stdin_open = 1;
  int master_open = 1;
  int ctrl_open = has_ctrl;
  int exit_code = 0;
  int reaped = 0;
  int kill_sent = 0;
  int term_deadline = 0;

  while (master_open) {
    if (g_terminate && !kill_sent) {
      kill(pid, SIGHUP);
      killpg(pid, SIGHUP);
      kill_sent = 1;
      term_deadline = 25; /* x100ms until SIGKILL */
    }
    if (g_child_exited && !reaped) {
      int st = 0;
      pid_t w = waitpid(pid, &st, WNOHANG);
      if (w == pid) {
        reaped = 1;
        if (WIFEXITED(st)) exit_code = WEXITSTATUS(st);
        else if (WIFSIGNALED(st)) exit_code = 128 + WTERMSIG(st);
      }
    }

    struct pollfd fds[3];
    nfds_t n = 0;
    int idx_master = (int)n;
    fds[n].fd = master;
    fds[n].events = POLLIN;
    fds[n].revents = 0;
    n++;
    int idx_stdin = -1;
    if (stdin_open && !reaped) {
      idx_stdin = (int)n;
      fds[n].fd = STDIN_FILENO;
      fds[n].events = POLLIN;
      fds[n].revents = 0;
      n++;
    }
    int idx_ctrl = -1;
    if (ctrl_open && !reaped) {
      idx_ctrl = (int)n;
      fds[n].fd = CTRL_FD;
      fds[n].events = POLLIN;
      fds[n].revents = 0;
      n++;
    }

    int pr = poll(fds, n, 100);
    if (pr < 0) {
      if (errno == EINTR) continue;
      break;
    }

    if (kill_sent && !reaped && term_deadline > 0) {
      if (--term_deadline == 0) {
        kill(pid, SIGKILL);
      }
    }

    /* PTY -> stdout */
    if (fds[idx_master].revents & (POLLIN | POLLHUP | POLLERR)) {
      ssize_t r = read(master, buf, sizeof(buf));
      if (r > 0) {
        if (write_all(STDOUT_FILENO, buf, (size_t)r) != 0) {
          /* parent closed stdout: shut down */
          g_terminate = 1;
        }
      } else if (r == 0 || (r < 0 && errno != EAGAIN && errno != EINTR)) {
        master_open = 0; /* EIO on macOS when slave side fully closed */
      }
    }

    /* stdin -> PTY */
    if (idx_stdin >= 0 && (fds[idx_stdin].revents & (POLLIN | POLLHUP))) {
      ssize_t r = read(STDIN_FILENO, buf, sizeof(buf));
      if (r > 0) {
        if (write_all(master, buf, (size_t)r) != 0) {
          /* master gone */
        }
      } else if (r == 0) {
        stdin_open = 0;
        g_terminate = 1; /* parent closed our stdin => hang up the shell */
      } else if (errno != EAGAIN && errno != EINTR) {
        stdin_open = 0;
        g_terminate = 1;
      }
    }

    /* control channel */
    if (idx_ctrl >= 0 && (fds[idx_ctrl].revents & (POLLIN | POLLHUP))) {
      ssize_t r = read(CTRL_FD, ctrl_buf + ctrl_len, sizeof(ctrl_buf) - ctrl_len - 1);
      if (r > 0) {
        ctrl_len += (size_t)r;
        ctrl_buf[ctrl_len] = '\0';
        char *start = ctrl_buf;
        char *nl;
        while ((nl = memchr(start, '\n', ctrl_len - (size_t)(start - ctrl_buf))) != NULL) {
          *nl = '\0';
          handle_control_line(master, start);
          start = nl + 1;
        }
        size_t rest = ctrl_len - (size_t)(start - ctrl_buf);
        if (rest > 0 && start != ctrl_buf) memmove(ctrl_buf, start, rest);
        ctrl_len = rest;
        if (ctrl_len >= sizeof(ctrl_buf) - 1) ctrl_len = 0;
      } else if (r == 0) {
        ctrl_open = 0;
      } else if (errno != EAGAIN && errno != EINTR) {
        ctrl_open = 0;
      }
    }

    if (reaped && !master_open) break;
    if (g_child_exited && !reaped) continue;
  }

  /* Drain any remaining PTY output after the shell exited */
  if (master >= 0) {
    for (int i = 0; i < 20; i++) {
      struct pollfd p = {master, POLLIN, 0};
      if (poll(&p, 1, 20) <= 0) break;
      ssize_t r = read(master, buf, sizeof(buf));
      if (r <= 0) break;
      if (write_all(STDOUT_FILENO, buf, (size_t)r) != 0) break;
    }
    close(master);
  }

  if (!reaped) {
    int st = 0;
    pid_t w = waitpid(pid, &st, WNOHANG);
    if (w == 0) {
      kill(pid, SIGHUP);
      for (int i = 0; i < 20 && w == 0; i++) {
        usleep(50000);
        w = waitpid(pid, &st, WNOHANG);
      }
      if (w == 0) {
        kill(pid, SIGKILL);
        w = waitpid(pid, &st, 0);
      }
    }
    if (w == pid) {
      if (WIFEXITED(st)) exit_code = WEXITSTATUS(st);
      else if (WIFSIGNALED(st)) exit_code = 128 + WTERMSIG(st);
    }
  }

  status_line("__PTY_EXIT__", "%d", exit_code);
  return 0;
}
