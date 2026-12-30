/* Runs one command that can write only where it is told to. Linux only; needs no root and no user namespaces.
 *
 *   confine --check                                   prints the Landlock version, or fails when this computer cannot confine
 *   confine [-n] [-l DIR] [-r PATH] [-w PATH] [-d DEVICE] -- PROGRAM ARGS...
 *     -n  no network, not even to this computer. Comes first
 *     -l  list folders below here      -r  read and run files below here
 *     -w  also change them             -d  use this device
 *
 * Landlock limits files. Seccomp closes the way around it: a program that runs outside, such as the desktop, systemd or
 * Docker, would do the work for whoever reaches its Unix socket. Any failure ends in exit code 125, never in an unconfined run.
 *
 * We stay beside the command and wait for it. What it left running is ended with it, so that "Stopped" is true. Before Linux
 * 6.12 signals cannot be kept inside: there a command can end us, and a program that starts others very fast can stay.
 */
#define _GNU_SOURCE
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <signal.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#if defined(__x86_64__)
#define ARCH AUDIT_ARCH_X86_64
#elif defined(__aarch64__)
#define ARCH AUDIT_ARCH_AARCH64
#else
#error "confine knows x86_64 and aarch64"
#endif

/* From the kernel's interface, written out so that old headers do not matter. */
enum { CLOSE_RANGE = 436, CREATE_RULESET = 444, ADD_RULE = 445, RESTRICT_SELF = 446, RULE_PATH = 1 };
#define EXECUTE (1ULL << 0)
#define WRITE_FILE (1ULL << 1)
#define READ_FILE (1ULL << 2)
#define READ_DIR (1ULL << 3)
#define TRUNCATE (1ULL << 14)
#define IOCTL_DEV (1ULL << 15)
#define ALL_V3 ((1ULL << 15) - 1) /* everything up to version 3 */
#define ON_FILES (EXECUTE | WRITE_FILE | READ_FILE | TRUNCATE | IOCTL_DEV)
#define SIGNALS 2ULL
#define SCOPES (1ULL | SIGNALS) /* abstract Unix sockets and signals stay inside, from version 6 */

struct ruleset { uint64_t fs, net, scoped; };
struct path_rule { uint64_t allowed; int32_t fd; } __attribute__((packed));

static int fail(const char *what) { fprintf(stderr, "confine: %s: %s\n", what, strerror(errno)); return 125; }

static int no_sockets(int offline) {
#define LOAD(field) BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, field))
#define DENY(code) BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | (code))
#define ALLOW BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW)
#define IF(value, then, otherwise) BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, (value), (then), (otherwise))
  struct sock_filter rules[] = {
    LOAD(arch), IF(ARCH, 1, 0), DENY(ENOSYS), /* 32-bit programs would have other call numbers */
    LOAD(nr),
#if defined(__x86_64__)
    BPF_JUMP(BPF_JMP | BPF_JGE | BPF_K, 0x40000000, 0, 1), DENY(ENOSYS), /* and so would x32 */
#endif
    IF(__NR_io_uring_setup, 0, 1), DENY(ENOSYS), /* it can open sockets without these calls */
    /* The kernel keeps keys for the user, too. */
    IF(__NR_keyctl, 0, 1), DENY(ENOSYS), IF(__NR_add_key, 0, 1), DENY(ENOSYS), IF(__NR_request_key, 0, 1), DENY(ENOSYS),
    /* The old kind of shared memory is open to all programs of a user. On X11 the pictures of windows are in it. */
    IF(__NR_shmget, 0, 1), DENY(ENOSYS), IF(__NR_shmat, 0, 1), DENY(ENOSYS), IF(__NR_shmctl, 0, 1), DENY(ENOSYS),
    IF(__NR_socket, 0, 4), LOAD(args[0]), IF(AF_UNIX, 0, 1), DENY(EACCES), BPF_STMT(BPF_RET | BPF_K, offline ? SECCOMP_RET_ERRNO | EACCES : SECCOMP_RET_ALLOW),
    /* A pair is private, but one of datagrams can still be pointed at someone else. */
    IF(__NR_socketpair, 0, 6), LOAD(args[0]), IF(AF_UNIX, 0, 4), LOAD(args[1]), BPF_STMT(BPF_ALU | BPF_AND | BPF_K, 0xf), IF(SOCK_DGRAM, 0, 1), DENY(EACCES),
    ALLOW,
  };
  struct sock_fprog program = { sizeof rules / sizeof *rules, rules };
  return prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &program);
}

static volatile sig_atomic_t late;
static void on_signal(int which) { if (which == SIGTERM) alarm(1); else late = 1; } /* told to stop: one second to do so */

static int alone; /* our signals reach the command and all it started, and nothing else */
/* From version 6 on: a Landlock scope for signals around us and the command, which has a narrower one inside it. */
static void stand_alone(void) {
  struct ruleset signals = { 0, 0, SIGNALS };
  pid_t app = getppid();
  int rules = syscall(CREATE_RULESET, &signals, sizeof signals, 0);
  if (rules < 0 || kill(app, 0) || prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) || syscall(RESTRICT_SELF, rules, 0)) return;
  alone = kill(app, 0) && errno == EPERM; /* the app was in reach and is not any more: it works */
}

static void end_children(void) {
  DIR *all = opendir("/proc");
  if (!all) return;
  for (struct dirent *entry; (entry = readdir(all));) {
    char name[64], line[512], *after;
    int pid = atoi(entry->d_name), parent = 0;
    if (pid <= 0) continue;
    snprintf(name, sizeof name, "/proc/%d/stat", pid);
    FILE *file = fopen(name, "re");
    if (!file) continue;
    /* "12 (any name) S 34 ...": the parent comes after the last bracket */
    if (fgets(line, sizeof line, file) && (after = strrchr(line, ')')) && sscanf(after + 1, " %*c %d", &parent) == 1 && parent == getpid()) kill(pid, SIGKILL);
    fclose(file);
  }
  closedir(all);
}
/* Ends everything the command started. */
static void end_all(void) {
  for (time_t until = time(NULL) + 3; time(NULL) < until;) {
    /* To everybody at once, so nobody can start another one meanwhile. NEVER without the scope: it would end your whole session. */
    if (alone) kill(-1, SIGKILL);
    else end_children(); /* the children of a child that ended come to us, so this goes on until nobody is left */
    while (waitpid(-1, NULL, WNOHANG) > 0) ;
    if (waitpid(-1, NULL, WNOHANG) < 0 && errno == ECHILD) return;
    usleep(2000);
  }
}
static int wait_for(pid_t command) {
  int status = 0, code = 125;
  while (!late) {
    pid_t ended = waitpid(-1, &status, 0);
    if (ended == command) { code = WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status); break; }
    if (ended < 0 && errno != EINTR) break;
  }
  end_all();
  return code;
}

int main(int count, char **args) {
  long version = syscall(CREATE_RULESET, NULL, 0, 1);
  if (version < 0) return fail("Landlock is not available");
  if (version < 3) { errno = ENOSYS; return fail("this Landlock cannot stop a file from being cut short"); }
  uint64_t handled = ALL_V3 | (version >= 5 ? IOCTL_DEV : 0);
  struct ruleset wanted = { handled, 0, version >= 6 ? SCOPES : 0 };
  int rules = syscall(CREATE_RULESET, &wanted, version >= 6 ? 24 : 8, 0);
  if (rules < 0) return fail("no rules");

  int check = count == 2 && !strcmp(args[1], "--check"), at = 1;
  int offline = count > 1 && !strcmp(args[1], "-n");
  at += offline;
  for (; !check && at + 1 < count && strcmp(args[at], "--"); at += 2) {
    uint64_t allowed;
    if (!strcmp(args[at], "-l")) allowed = READ_DIR;
    else if (!strcmp(args[at], "-r")) allowed = EXECUTE | READ_FILE | READ_DIR;
    else if (!strcmp(args[at], "-w")) allowed = ALL_V3;
    else if (!strcmp(args[at], "-d")) allowed = READ_FILE | WRITE_FILE | IOCTL_DEV;
    else { errno = EINVAL; return fail(args[at]); }
    int fd = open(args[at + 1], O_PATH | O_CLOEXEC);
    if (fd < 0) continue; /* gone, or not ours to read: then it stays closed */
    struct stat info;
    if (fstat(fd, &info)) return fail(args[at + 1]);
    if (!S_ISDIR(info.st_mode)) allowed &= ON_FILES;
    struct path_rule rule = { allowed & handled, fd };
    if (rule.allowed && syscall(ADD_RULE, rules, RULE_PATH, &rule, 0)) return fail(args[at + 1]);
    close(fd);
  }
  if (!check && (at + 1 >= count || strcmp(args[at], "--"))) { errno = EINVAL; return fail("no command"); }
  if (!check) {
    struct sigaction action = { .sa_handler = on_signal };
    if (prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) || prctl(PR_SET_PDEATHSIG, SIGTERM) || sigaction(SIGTERM, &action, NULL) || sigaction(SIGALRM, &action, NULL)) return fail("supervise");
    stand_alone();
    pid_t us = getpid(), command = fork();
    if (command < 0) return fail("fork");
    if (command) return wait_for(command);
    signal(SIGTERM, SIG_DFL); signal(SIGALRM, SIG_DFL);
    if (prctl(PR_SET_PDEATHSIG, SIGKILL)) return fail("supervise");
    if (getppid() != us) return 125;
  }
  if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0)) return fail("no_new_privs");
  if (syscall(RESTRICT_SELF, rules, 0)) return fail("Landlock");
  if (no_sockets(offline)) return fail("seccomp");
  if (check) { printf("%ld\n", version); return 0; }
  syscall(CLOSE_RANGE, 3, ~0U, 0); /* a file that is open already would stay open to the command */
  execvp(args[at + 1], args + at + 1);
  return fail(args[at + 1]);
}
