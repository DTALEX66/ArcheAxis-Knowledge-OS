/* Synthetic observation only. All process groups and children are made and
 * held by this fixture. Never accept a PID or a group from external input.
 * A negative group-cleanup result is evidence, not a product success. */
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
static int run_case(int with_member) {
    const char *name = with_member ? "leader_exited_live_owned_member" : "leader_exited_only_self";
    struct owned leader = { .pid = -1, .release_fd = -1 };
    struct owned member = { .pid = -1, .release_fd = -1 };
    int leader_status = 0, member_status = 0;
    int first = -2, first_errno = 0, second = -2, second_errno = 0;
    int signal0_rc = -2, signal0_errno = 0, cleanup = -2, cleanup_errno = 0;
    int leader_reaped = 0, member_reaped = 0, member_live = 0;
    int setup = make_member(&leader, 0);
    if (setup && with_member) setup = make_member(&member, leader.pid);
    if (setup) {
        release(&leader);
        first = observed_exit(leader.pid, &first_errno);
        errno = 0;
        second = aak_child_exit_pending((int)leader.pid);
        second_errno = second < 0 ? errno : 0;
        if (with_member && first == 1 && second == 1) {
            member_live = aak_child_exit_pending((int)member.pid) == 0
                          && getpgid(member.pid) == leader.pid;
        }
        // The private group was verified before its leader exited, its exact
        // child identity remains waitable, and the optional member is ours.
        if (first == 1 && second == 1 && (!with_member || member_live)) {
            errno = 0;
            signal0_rc = kill(-leader.pid, 0);
            signal0_errno = signal0_rc < 0 ? errno : 0;
            errno = 0;
            cleanup = aak_cleanup_owned_group((int)leader.pid);
            cleanup_errno = cleanup < 0 ? errno : 0;
            if (with_member && cleanup == 1) {
                int unused = 0;
                (void)observed_exit(member.pid, &unused);
            }
        }
    }
    // Reap only the actual direct children created above; this is fixture
    // disposal, not evidence that the product's supervisor reaped anything.
    member_reaped = with_member ? reap_own(&member, &member_status) : 0;
    leader_reaped = reap_own(&leader, &leader_status);
    int leader_zero = leader_reaped && WIFEXITED(leader_status) && WEXITSTATUS(leader_status) == 0;
    int member_killed = member_reaped && WIFSIGNALED(member_status)
                        && WTERMSIG(member_status) == SIGKILL;
    int member_zero = member_reaped && WIFEXITED(member_status) && WEXITSTATUS(member_status) == 0;
    int observed = setup && first == 1 && second == 1 && cleanup != -2
                   && leader_zero && (!with_member || (member_live && member_reaped
                   && (cleanup == 1 ? member_killed : member_zero)));
    printf("{\"schema\":\"archeaxis.owned-child-group-observation/v1\","
           "\"case\":\"%s\",\"fixture_observation\":\"%s\",\"private_group_verified\":%s,"
           "\"first_waitid_result\":%d,\"first_waitid_errno\":%d,"
           "\"second_waitid_result\":%d,\"second_waitid_errno\":%d,"
           "\"group_signal0_result\":%d,\"group_signal0_errno\":%d,"
           "\"exact_cleanup_result\":%d,\"exact_cleanup_errno\":%d,"
           "\"errno_EPERM\":%d,\"errno_ESRCH\":%d,\"errno_ECHILD\":%d,"
           "\"owned_member_live\":%s,\"fixture_leader_reaped\":%s,"
           "\"fixture_leader_exit_zero\":%s,\"fixture_member_reaped\":%s,"
           "\"fixture_member_sigkill\":%s,\"product_runtime\":\"NOT_RUN\"}\n",
           name, observed ? "OBSERVED" : "HOLD", setup ? "true" : "false",
           first, first_errno, second, second_errno, signal0_rc, signal0_errno,
           cleanup, cleanup_errno, EPERM, ESRCH, ECHILD, member_live ? "true" : "false",
           leader_reaped ? "true" : "false", leader_zero ? "true" : "false",
           member_reaped ? "true" : "false", member_killed ? "true" : "false");
    return observed;
}
int main(void) {
    (void)signal(SIGPIPE, SIG_IGN);
    int first = run_case(0);
    int second = run_case(1);
    return first && second ? 0 : 2;
}
