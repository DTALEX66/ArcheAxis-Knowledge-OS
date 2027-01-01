/* Internal regression only: every child and group belongs to this fixture.
 * The former-group query is read-only; never accept an external PID. */
#if defined(__APPLE__)
#define _DARWIN_C_SOURCE 1
#endif
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <poll.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

extern int aak_child_exit_pending(int child_pid);
extern int aak_cleanup_owned_group(int child_pid);
extern int aak_reaped_group_absent(int former_child_pid);

struct owned { pid_t pid; int release_fd; };
static int readable(int fd, int millis) {
    struct pollfd p = { .fd = fd, .events = POLLIN };
    int rc = poll(&p, 1, millis);
    return rc == 1 && (p.revents & (POLLIN | POLLHUP));
}
static void release(struct owned *o) {
    if (o->release_fd >= 0) {
        const char go = 'X';
        (void)write(o->release_fd, &go, 1);
        close(o->release_fd);
        o->release_fd = -1;
    }
}
static int make_member(struct owned *o, pid_t group) {
    int ready[2], gate[2];
    if (pipe(ready) != 0) return 0;
    if (pipe(gate) != 0) { close(ready[0]); close(ready[1]); return 0; }
    pid_t child = fork();
    if (child == 0) {
        close(ready[0]); close(gate[1]);
        pid_t expected = group == 0 ? getpid() : group;
        if (expected <= 1 || setpgid(0, group) != 0 || getpgrp() != expected)
            _exit(101);
        const char ok = 'R';
        if (write(ready[1], &ok, 1) != 1) _exit(102);
        close(ready[1]);
        char go = 0;
        if (!readable(gate[0], 6000) || read(gate[0], &go, 1) != 1 || go != 'X')
            _exit(103);
        close(gate[0]); _exit(0);
    }
    close(ready[1]); close(gate[0]);
    if (child < 0) { close(ready[0]); close(gate[1]); return 0; }
    o->pid = child; o->release_fd = gate[1];
    char received = 0;
    int ok = readable(ready[0], 2000) && read(ready[0], &received, 1) == 1
             && received == 'R';
    close(ready[0]);
    pid_t expected = group == 0 ? child : group;
    return ok && child > 1 && expected > 1 && expected != getpgrp()
              && getpgid(child) == expected;
}
static void short_pause(void) {
    struct timespec delay = { .tv_sec = 0, .tv_nsec = 10000000L };
    (void)nanosleep(&delay, NULL);
}
static int observed_exit(pid_t child, int *err) {
    for (int n = 0; n < 200; ++n) {
        errno = 0;
        int value = aak_child_exit_pending((int)child);
        *err = value < 0 ? errno : 0;
        if (value != 0) return value;
        short_pause();
    }
    *err = 0; return 0;
}
static int reap_own(struct owned *o, int *status) {
    if (o->pid <= 1) return 0;
    release(o);
    for (int n = 0; n < 800; ++n) {
        pid_t rc = waitpid(o->pid, status, WNOHANG);
        if (rc == o->pid) { o->pid = -1; return 1; }
        if (rc < 0 && errno != EINTR) return 0;
        short_pause();
    }
    // The fixture child has its independent six-second bound. Do not signal
    // an unverified group or any external PID if a fixture is abnormal.
    return 0;
}
static int exited(struct owned *child) {
    int error = 0;
    return observed_exit(child->pid, &error) == 1;
}
static int normal_exit(int reaped, int status) {
    return reaped && WIFEXITED(status) && WEXITSTATUS(status) == 0;
}

/* The original helper must not call a zombie-only EPERM a success. Only
 * the independent read-only query after the real wait may prove absence. */
static int exited_leader_no_member(void) {
    struct owned leader = { .pid = -1, .release_fd = -1 };
    int setup = make_member(&leader, 0);
    pid_t group = leader.pid;
    int old_status = -9, old_error = 0, signal0 = -9, signal_error = 0;
    if (setup) {
        release(&leader);
        if (exited(&leader)) {
            errno = 0;
            signal0 = kill(-group, 0);
            signal_error = signal0 < 0 ? errno : 0;
            errno = 0;
            old_status = aak_cleanup_owned_group((int)group);
            old_error = old_status < 0 ? errno : 0;
        }
    }
    int leader_status = 0;
    int reaped = reap_own(&leader, &leader_status);
    int absent = setup && reaped ? aak_reaped_group_absent((int)group) : -9;
#if defined(__APPLE__)
    int observed_cleanup = (signal0 < 0 && signal_error == EPERM)
        ? (old_status == -2 && old_error == EPERM) : old_status >= 0;
#else
    int observed_cleanup = old_status >= 0;
#endif
    int ok = setup && observed_cleanup && normal_exit(reaped, leader_status)
             && absent == 1;
    printf("{\"case\":\"exited_leader_no_member\",\"ok\":%s,"
           "\"signal0\":%d,\"signal_errno\":%d,\"cleanup\":%d,"
           "\"cleanup_errno\":%d,\"reaped\":%s,\"after_reap_absent\":%d}\n",
           ok ? "true" : "false", signal0, signal_error, old_status, old_error,
           reaped ? "true" : "false", absent);
    return ok;
}

/* A living member must keep the former group PRESENT after the actual
 * leader has been reaped. This tests refusal without sending any signal. */
static int exited_leader_live_member(void) {
    struct owned leader = { .pid = -1, .release_fd = -1 };
    struct owned member = { .pid = -1, .release_fd = -1 };
    int setup = make_member(&leader, 0);
    pid_t group = leader.pid;
    if (setup) setup = make_member(&member, group);
    int leader_exit = 0;
    if (setup) { release(&leader); leader_exit = exited(&leader); }
    int leader_status = 0, member_status = 0;
    int reaped = reap_own(&leader, &leader_status);
    int before = setup && leader_exit && reaped
        ? aak_reaped_group_absent((int)group) : -9;
    int member_alive = setup && aak_child_exit_pending((int)member.pid) == 0
                       && getpgid(member.pid) == group;
    int member_reaped = reap_own(&member, &member_status);
    int after = setup && member_reaped ? aak_reaped_group_absent((int)group) : -9;
    int ok = setup && leader_exit && normal_exit(reaped, leader_status)
             && member_alive && before == 0
             && normal_exit(member_reaped, member_status) && after == 1;
    printf("{\"case\":\"exited_leader_live_member\",\"ok\":%s,"
           "\"leader_reaped\":%s,\"member_live\":%s,"
           "\"while_member_live_absent\":%d,\"member_reaped\":%s,"
           "\"after_member_reaped_absent\":%d}\n",
           ok ? "true" : "false", reaped ? "true" : "false",
           member_alive ? "true" : "false", before,
           member_reaped ? "true" : "false", after);
    return ok;
}

/* The existing positive group-cleanup path stays real. An owned living
 * fixture member is killed only while the original leader is still held. */
static int positive_cleanup_live_member(void) {
    struct owned leader = { .pid = -1, .release_fd = -1 };
    struct owned member = { .pid = -1, .release_fd = -1 };
    int setup = make_member(&leader, 0);
    pid_t group = leader.pid;
    if (setup) setup = make_member(&member, group);
    int cleanup = -9, member_exited = 0;
    if (setup) {
        release(&leader);
        if (exited(&leader) && aak_child_exit_pending((int)member.pid) == 0
            && getpgid(member.pid) == group) {
            cleanup = aak_cleanup_owned_group((int)group);
            if (cleanup == 1) member_exited = exited(&member);
        }
    }
    int leader_status = 0, member_status = 0;
    int member_reaped = reap_own(&member, &member_status);
    int reaped = reap_own(&leader, &leader_status);
    int killed = member_reaped && WIFSIGNALED(member_status)
                 && WTERMSIG(member_status) == SIGKILL;
    int absent = setup && reaped && member_reaped
                 ? aak_reaped_group_absent((int)group) : -9;
    int ok = setup && cleanup == 1 && member_exited && killed
             && normal_exit(reaped, leader_status) && absent == 1;
    printf("{\"case\":\"positive_cleanup_live_member\",\"ok\":%s,"
           "\"cleanup\":%d,\"member_killed\":%s,\"leader_reaped\":%s,"
           "\"after_reap_absent\":%d}\n",
           ok ? "true" : "false", cleanup, killed ? "true" : "false",
           reaped ? "true" : "false", absent);
    return ok;
}
int main(void) {
    (void)signal(SIGPIPE, SIG_IGN);
    int empty = exited_leader_no_member();
    int present = exited_leader_live_member();
    int live_cleanup = positive_cleanup_live_member();
    return empty && present && live_cleanup ? 0 : 2;
}
