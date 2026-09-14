//! {<Every unsafe operation is isolated here behind checked safe wrappers; no
//! other module can issue a raw syscall or dereference a C pointer. ^decision
//! ^invariant>}

use std::ffi::{CStr, CString};
use std::fs::File;
use std::io;
#[cfg(target_os = "linux")]
use std::os::fd::FromRawFd;
use std::os::fd::{IntoRawFd, OwnedFd, RawFd};

#[derive(Debug, Clone, Copy)]
pub struct User {
    pub uid: libc::uid_t,
    pub gid: libc::gid_t,
}

#[cfg(target_os = "linux")]
#[repr(C)]
struct RulesetAttr {
    handled_access_fs: u64,
    handled_access_net: u64,
}

#[cfg(target_os = "linux")]
#[repr(C)]
struct PathBeneathAttr {
    allowed_access: u64,
    parent_fd: i32,
}

#[cfg(target_os = "linux")]
#[repr(C)]
struct NetPortAttr {
    allowed_access: u64,
    port: u64,
}

#[cfg(target_os = "linux")]
fn syscall_fd(result: libc::c_long) -> io::Result<OwnedFd> {
    if result < 0 {
        Err(io::Error::last_os_error())
    } else {
        // {<The kernel returned ownership of a fresh descriptor on success;
        // OwnedFd is the sole owner from this point. ^invariant>}
        Ok(unsafe { OwnedFd::from_raw_fd(result as RawFd) })
    }
}

#[cfg(target_os = "linux")]
pub fn set_no_new_privileges() -> io::Result<()> {
    // {<PR_SET_NO_NEW_PRIVS takes no pointer and success is exactly zero.
    // ^invariant>}
    let result = unsafe { libc::prctl(libc::PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) };
    if result == 0 { Ok(()) } else { Err(io::Error::last_os_error()) }
}

#[cfg(not(target_os = "linux"))]
pub fn set_no_new_privileges() -> io::Result<()> {
    Err(io::Error::new(io::ErrorKind::Unsupported, "Landlock requires Linux"))
}

#[cfg(target_os = "linux")]
pub fn create_ruleset(handled_access_fs: u64, handled_access_net: u64) -> io::Result<OwnedFd> {
    let attributes = RulesetAttr { handled_access_fs, handled_access_net };
    let result = unsafe {
        libc::syscall(
            libc::SYS_landlock_create_ruleset,
            &attributes as *const RulesetAttr,
            std::mem::size_of::<RulesetAttr>(),
            0,
        )
    };
    syscall_fd(result)
}

#[cfg(not(target_os = "linux"))]
pub fn create_ruleset(_: u64, _: u64) -> io::Result<OwnedFd> {
    Err(io::Error::new(io::ErrorKind::Unsupported, "Landlock requires Linux"))
}

#[cfg(target_os = "linux")]
pub fn add_path_rule(ruleset_fd: RawFd, parent_fd: RawFd, allowed_access: u64) -> io::Result<()> {
    let attributes = PathBeneathAttr { allowed_access, parent_fd };
    let result = unsafe {
        libc::syscall(
            libc::SYS_landlock_add_rule,
            ruleset_fd,
            1,
            &attributes as *const PathBeneathAttr,
            0,
        )
    };
    if result == 0 { Ok(()) } else { Err(io::Error::last_os_error()) }
}

#[cfg(not(target_os = "linux"))]
pub fn add_path_rule(_: RawFd, _: RawFd, _: u64) -> io::Result<()> {
    Err(io::Error::new(io::ErrorKind::Unsupported, "Landlock requires Linux"))
}

#[cfg(target_os = "linux")]
pub fn add_net_rule(ruleset_fd: RawFd, port: u16, allowed_access: u64) -> io::Result<()> {
    let attributes = NetPortAttr { allowed_access, port: u64::from(port) };
    let result = unsafe {
        libc::syscall(
            libc::SYS_landlock_add_rule,
            ruleset_fd,
            2,
            &attributes as *const NetPortAttr,
            0,
        )
    };
    if result == 0 { Ok(()) } else { Err(io::Error::last_os_error()) }
}

#[cfg(not(target_os = "linux"))]
pub fn add_net_rule(_: RawFd, _: u16, _: u64) -> io::Result<()> {
    Err(io::Error::new(io::ErrorKind::Unsupported, "Landlock requires Linux"))
}

#[cfg(target_os = "linux")]
pub fn restrict_self(ruleset_fd: RawFd) -> io::Result<()> {
    let result = unsafe { libc::syscall(libc::SYS_landlock_restrict_self, ruleset_fd, 0) };
    if result == 0 { Ok(()) } else { Err(io::Error::last_os_error()) }
}

#[cfg(not(target_os = "linux"))]
pub fn restrict_self(_: RawFd) -> io::Result<()> {
    Err(io::Error::new(io::ErrorKind::Unsupported, "Landlock requires Linux"))
}

// {<Landlock mediates TCP ports; unsupported socket families must remain unavailable. ^invariant>}
#[cfg(all(target_os = "linux", any(target_arch = "x86_64", target_arch = "aarch64")))]
pub fn restrict_network_syscalls() -> io::Result<()> {
    const LOAD: u16 = 0x20;
    const EQUAL: u16 = 0x15;
    const AT_LEAST: u16 = 0x35;
    const AND: u16 = 0x54;
    const RETURN: u16 = 0x06;
    const ALLOW: u32 = 0x7fff0000;
    const KILL: u32 = 0x80000000;
    const DENY: u32 = 0x00050000 | libc::EPERM as u32;
    #[cfg(target_arch = "x86_64")]
    const ARCH: u32 = 0xc000003e;
    #[cfg(target_arch = "aarch64")]
    const ARCH: u32 = 0xc00000b7;
    let instruction = |code, jt, jf, k| libc::sock_filter { code, jt, jf, k };
    let mut filter = vec![
        instruction(LOAD, 0, 0, 4),
        instruction(EQUAL, 1, 0, ARCH),
        instruction(RETURN, 0, 0, KILL),
        instruction(LOAD, 0, 0, 0),
        instruction(AT_LEAST, 0, 1, 0x40000000),
        instruction(RETURN, 0, 0, DENY),
    ];
    // {<Reject alternate ABI and indirect socket creation before inspecting ordinary socket arguments. ^invariant>}
    for number in [libc::SYS_socketpair, libc::SYS_io_uring_setup, libc::SYS_ptrace,
        libc::SYS_process_vm_readv, libc::SYS_process_vm_writev, libc::SYS_pidfd_getfd] {
        filter.push(instruction(EQUAL, 0, 1, number as u32));
        filter.push(instruction(RETURN, 0, 0, DENY));
    }
    filter.extend([
        instruction(EQUAL, 1, 0, libc::SYS_socket as u32),
        instruction(RETURN, 0, 0, ALLOW),
        instruction(LOAD, 0, 0, 16),
        instruction(EQUAL, 2, 0, libc::AF_INET as u32),
        instruction(EQUAL, 1, 0, libc::AF_INET6 as u32),
        instruction(RETURN, 0, 0, DENY),
        instruction(LOAD, 0, 0, 24),
        instruction(AND, 0, 0, 15),
        instruction(EQUAL, 1, 0, libc::SOCK_STREAM as u32),
        instruction(RETURN, 0, 0, DENY),
        instruction(LOAD, 0, 0, 32),
        instruction(EQUAL, 2, 0, 0),
        instruction(EQUAL, 1, 0, libc::IPPROTO_TCP as u32),
        instruction(RETURN, 0, 0, DENY),
        instruction(RETURN, 0, 0, ALLOW),
    ]);
    let program = libc::sock_fprog { len: filter.len() as u16, filter: filter.as_mut_ptr() };
    // {<The kernel copies this checked filter before the backing vector leaves scope. ^invariant>}
    let result = unsafe { libc::prctl(libc::PR_SET_SECCOMP, 2, &program as *const libc::sock_fprog, 0, 0) };
    if result == 0 { Ok(()) } else { Err(io::Error::last_os_error()) }
}

#[cfg(not(all(target_os = "linux", any(target_arch = "x86_64", target_arch = "aarch64"))))]
pub fn restrict_network_syscalls() -> io::Result<()> {
    Err(io::Error::new(io::ErrorKind::Unsupported, "network syscall filtering requires Linux x86_64 or aarch64"))
}

pub fn effective_uid() -> libc::uid_t {
    unsafe { libc::geteuid() }
}

pub fn lookup_user(name: &CStr) -> io::Result<User> {
    let initial = unsafe { libc::sysconf(libc::_SC_GETPW_R_SIZE_MAX) };
    let capacity = if initial > 0 { initial as usize } else { 16_384 };
    let mut buffer = vec![0_u8; capacity];
    let mut password = std::mem::MaybeUninit::<libc::passwd>::uninit();
    let mut result = std::ptr::null_mut();
    let status = unsafe {
        libc::getpwnam_r(
            name.as_ptr(),
            password.as_mut_ptr(),
            buffer.as_mut_ptr().cast(),
            buffer.len(),
            &mut result,
        )
    };
    if status != 0 {
        return Err(io::Error::from_raw_os_error(status));
    }
    if result.is_null() {
        return Err(io::Error::new(io::ErrorKind::NotFound, "service user not found"));
    }
    let password = unsafe { password.assume_init() };
    Ok(User { uid: password.pw_uid, gid: password.pw_gid })
}

pub fn drop_root(user: User) -> io::Result<()> {
    // {<Root drops supplementary groups, then gid, then uid; every return is
    // checked and both target identity and the disappearance of uid 0 are
    // verified. This path is exercised at box arrival; this build host is
    // non-root, so W3 tests the named-user verification branch. ^decision
    // ^contract>}
    if unsafe { libc::setgroups(0, std::ptr::null()) } != 0 {
        return Err(io::Error::last_os_error());
    }
    if unsafe { libc::setgid(user.gid) } != 0 {
        return Err(io::Error::last_os_error());
    }
    if unsafe { libc::setuid(user.uid) } != 0 {
        return Err(io::Error::last_os_error());
    }
    let survived = unsafe { libc::geteuid() };
    if survived == 0 || survived != user.uid {
        return Err(io::Error::new(io::ErrorKind::PermissionDenied, "root uid survived drop"));
    }
    Ok(())
}

fn close_raw(fd: RawFd) -> io::Result<()> {
    if unsafe { libc::close(fd) } == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

pub fn close_file(file: File) -> io::Result<()> {
    close_raw(file.into_raw_fd())
}

pub fn close_owned(fd: OwnedFd) -> io::Result<()> {
    close_raw(fd.into_raw_fd())
}

#[cfg(target_os = "linux")]
pub fn close_descriptors_above_stderr() -> io::Result<()> {
    // {<One checked close_range closes the complete inherited descriptor space;
    // enumerating /proc would itself require a descriptor and a Landlock grant.
    // ^decision ^why>}
    let result = unsafe { libc::syscall(libc::SYS_close_range, 3_u32, u32::MAX, 0_u32) };
    if result == 0 { Ok(()) } else { Err(io::Error::last_os_error()) }
}

#[cfg(not(target_os = "linux"))]
pub fn close_descriptors_above_stderr() -> io::Result<()> {
    let upper = unsafe { libc::sysconf(libc::_SC_OPEN_MAX) };
    let upper = if upper > 3 { upper } else { 1024 };
    for fd in 3..upper {
        if unsafe { libc::close(fd as libc::c_int) } != 0 {
            let error = io::Error::last_os_error();
            if error.raw_os_error() != Some(libc::EBADF) {
                return Err(error);
            }
        }
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn clear_environment() -> io::Result<()> {
    if unsafe { libc::clearenv() } != 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

/// {<macOS has no clearenv(3). The launcher never enforces here — Landlock is
/// Linux-only and the enforcing tests are gated accordingly — but the wall
/// contract requires the crate to COMPILE on macOS. Collect-then-unset over the
/// process environment reaches the same postcondition (an empty environment)
/// with only portable libc calls; the Linux arm keeps the atomic clearenv the
/// enforcing path was reviewed with. ^decision ^why>}
#[cfg(not(target_os = "linux"))]
fn clear_environment() -> io::Result<()> {
    let names: Vec<CString> = std::env::vars_os()
        .filter_map(|(name, _)| CString::new(name.into_encoded_bytes()).ok())
        .collect();
    for name in names {
        if unsafe { libc::unsetenv(name.as_ptr()) } != 0 {
            return Err(io::Error::last_os_error());
        }
    }
    Ok(())
}

pub fn replace_environment(bindings: &[(CString, CString)]) -> io::Result<()> {
    clear_environment()?;
    for (name, value) in bindings {
        if unsafe { libc::setenv(name.as_ptr(), value.as_ptr(), 1) } != 0 {
            return Err(io::Error::last_os_error());
        }
    }
    Ok(())
}

pub fn execvp(argv: &[CString]) -> io::Result<()> {
    let mut pointers: Vec<*const libc::c_char> = argv.iter().map(|arg| arg.as_ptr()).collect();
    pointers.push(std::ptr::null());
    unsafe { libc::execvp(argv[0].as_ptr(), pointers.as_ptr()) };
    Err(io::Error::last_os_error())
}
