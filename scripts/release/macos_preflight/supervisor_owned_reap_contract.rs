// Appended to a temporary exact main.rs COPY for rustc --test only.
// The actual Supervisor binary is separately compiled from unmodified fixed source.
#[cfg(test)]
mod owned_reap_diagnostic {
    use super::{Owned, aak_child_exit_pending, aak_cleanup_owned_group,
                aak_reaped_group_absent, aak_private_lease, exact_leaf};
    use std::{io::{self, Write}, os::fd::{OwnedFd, FromRawFd},
              os::unix::process::{CommandExt, ExitStatusExt},
              path::PathBuf, process::{Child, Command, Stdio},
              thread, time::{Duration, Instant}};

    extern "C" { fn getpgid(pid: i32) -> i32; }

    fn spawn_fixture(group: i32) -> Child {
        let path = PathBuf::from(env!("AAOS_OWNED_REAP_FIXTURE"));
        assert_eq!(path.file_name().and_then(|p| p.to_str()), Some("archeaxis-api"));
        let path = exact_leaf(&path, true).expect("exact synthetic executable");
        let child = Command::new(path).env_clear().stdin(Stdio::piped())
            .stdout(Stdio::null()).stderr(Stdio::null()).process_group(group)
            .spawn().expect("own direct fixture");
        let pid = i32::try_from(child.id()).unwrap();
        let expected = if group == 0 { pid } else { group };
        assert!(pid > 1 && expected > 1 && expected != unsafe { getpgid(0) });
        assert_eq!(unsafe { getpgid(pid) }, expected);
        child
    }

    fn make_owned() -> Owned {
        let child = spawn_fixture(0);
        let mut ends = [-1, -1];
        assert_eq!(unsafe { aak_private_lease(ends.as_mut_ptr()) }, 0);
        let read = unsafe { OwnedFd::from_raw_fd(ends[0]) };
        let write = unsafe { OwnedFd::from_raw_fd(ends[1]) };
        drop(read);
        let pid = i32::try_from(child.id()).unwrap();
        Owned { child, pid, reaped: false, _lifetime: write }
    }
    fn release(child: &mut Child, code: i32) {
        let mut input = child.stdin.take().expect("owned fixture stdin");
        input.write_all(if code == 0 { b"EXIT0\n" } else { b"EXIT7\n" }).unwrap();
        drop(input);
    }
    fn exited(pid: i32) -> bool {
        let deadline = Instant::now() + Duration::from_secs(3);
        while Instant::now() < deadline {
            match unsafe { aak_child_exit_pending(pid) } {
                1 => return true,
                0 => thread::sleep(Duration::from_millis(10)),
                _ => return false,
            }
        }
        false
    }

    #[cfg(all(target_os = "macos", not(aaos_diagnostic_mock_boundary)))]
    fn real_darwin_exit(code: i32) {
        let mut owned = make_owned();
        release(&mut owned.child, code);
        assert!(exited(owned.pid));
        // The actual platform and exact C helper must independently return
        // the reserved observation state with the direct child still held.
        let first = unsafe { aak_cleanup_owned_group(owned.pid) };
        let actual_errno = io::Error::last_os_error().raw_os_error();
        assert_eq!(first, -2);
        assert_eq!(actual_errno, Some(1)); // EPERM, independently observed on this Darwin target.
        assert_eq!(owned.pending(), 1);
        let (cleanup, status) = owned.cleanup_and_reap();
        let status = status.expect("actual reaped direct child exit");
        assert_eq!(cleanup, 0);
        assert!(owned.reaped);
        assert_eq!(status.code(), Some(code));
        assert_eq!(status.signal(), None);
        assert_eq!(owned.pending(), -1);
        println!("{{\"case\":\"real_darwin_owned_reap\",\"fixture_exit\":{code},\"first_cleanup\":{first},\"actual_errno\":{},\"cleanup_after_reap\":{cleanup},\"actual_reaped\":true,\"actual_exit\":{code}}}", actual_errno.unwrap());
    }

    #[cfg(all(target_os = "macos", not(aaos_diagnostic_mock_boundary)))]
    #[test]
    fn actual_zero_exit_is_reaped() { real_darwin_exit(0); }

    #[cfg(all(target_os = "macos", not(aaos_diagnostic_mock_boundary)))]
    #[test]
    fn actual_nonzero_exit_is_preserved() { real_darwin_exit(7); }

    #[cfg(aaos_diagnostic_mock_boundary)]
    #[test]
    fn simulated_permission_boundary_with_real_own_live_member_refuses() {
        let mut leader = make_owned();
        let group = leader.pid;
        let mut member = spawn_fixture(group);
        let member_pid = i32::try_from(member.id()).unwrap();
        release(&mut leader.child, 0);
        assert!(exited(group));
        let before = unsafe { aak_cleanup_owned_group(group) };
        assert_eq!(before, -2); // C mock only, no actual group signal.
        let (cleanup, status) = leader.cleanup_and_reap();
        let live = unsafe { aak_child_exit_pending(member_pid) } == 0
            && unsafe { getpgid(member_pid) } == group;
        // Dispose/reap only the second direct child we launched, before
        // assertions. The fixture has its own bounded input wait.
        release(&mut member, 0);
        let member_exited = exited(member_pid);
        let member_status = member.wait().unwrap();
        assert_eq!(cleanup, -1);
        assert!(leader.reaped);
        assert_eq!(status.unwrap().code(), Some(0));
        assert!(live && member_exited);
        assert_eq!(member_status.code(), Some(0));
        assert_eq!(unsafe { aak_reaped_group_absent(group) }, 1);
        println!("{{\"case\":\"mocked_eperm_live_owned_member\",\"permission_signal\":\"MOCK_ONLY\",\"real_member_live\":true,\"cleanup_after_reap\":-1,\"actual_leader_reaped\":true,\"actual_leader_exit\":0,\"actual_member_reaped\":true}}");
    }
}
