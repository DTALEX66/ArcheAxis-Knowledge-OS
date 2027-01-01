/* Standalone Supervisor diagnostic only; no filesystem, network or user input.
 * The fixed tiny stdin payload determines only the fixture's own exit status. */
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <poll.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#if defined(AAK_DIAGNOSTIC_DEFER_ONLY)
/* Only linked into the separate Rust negative-control test binary. It
 * models the non-success observation state without sending any signal. */
extern int aak_child_exit_pending(int child_pid);
int aak_cleanup_owned_group(int child_pid) {
    if (aak_child_exit_pending(child_pid) != 1) return -1;
    errno = EPERM;
    return -2;
}
#else
int main(void) {
    char body[8];
    size_t used = 0;
    for (;;) {
        struct pollfd input = { .fd = STDIN_FILENO, .events = POLLIN };
        int ready;
        do { ready = poll(&input, 1, 6000); } while (ready < 0 && errno == EINTR);
        if (ready != 1 || !(input.revents & (POLLIN | POLLHUP))) return 11;
        char ch;
        ssize_t count;
        do { count = read(STDIN_FILENO, &ch, 1); } while (count < 0 && errno == EINTR);
        if (count < 0) return 12;
        if (count == 0) break;
        if (used == sizeof(body)) return 13;
        body[used++] = ch;
    }
    if (used != 6 || (memcmp(body, "EXIT0\n", 6) && memcmp(body, "EXIT7\n", 6))) return 14;
    /* Allow the actual Supervisor to observe its launch-stdin event.
     * No readiness or real Core IPC is simulated. */
    struct timespec pause = { .tv_sec = 0, .tv_nsec = 250000000L };
    while (nanosleep(&pause, &pause) < 0 && errno == EINTR) {}
    return body[4] == '0' ? 0 : 7;
}
#endif
