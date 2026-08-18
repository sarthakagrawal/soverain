use crate::{RevokeArgs, RunArgs};
use std::env;
use std::ffi::{CString, c_int, c_long, c_uint, c_ulong};
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::os::fd::{AsRawFd, RawFd};
use std::os::unix::fs::{MetadataExt, OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::ptr;
use std::thread;
use std::time::{Duration, Instant};

unsafe extern "C" {
    fn syscall(number: c_long, ...) -> c_long;
    fn fork() -> c_int;
    fn waitpid(pid: c_int, status: *mut c_int, options: c_int) -> c_int;
    fn close(fd: c_int) -> c_int;
    fn geteuid() -> c_uint;
    fn getegid() -> c_uint;
    fn getpid() -> c_int;
    fn fcntl(fd: c_int, command: c_int, ...) -> c_int;
    fn setrlimit(resource: c_int, limits: *const Rlimit) -> c_int;
    fn umask(mask: c_uint) -> c_uint;
}

#[repr(C)]
struct Rlimit {
    current: u64,
    maximum: u64,
}

#[repr(C)]
struct RulesetAttr {
    handled_access_fs: u64,
    handled_access_net: u64,
    scoped: u64,
    quiet_access_fs: u64,
    quiet_access_net: u64,
    quiet_scoped: u64,
}

#[repr(C, packed)]
struct PathBeneathAttr {
    allowed_access: u64,
    parent_fd: i32,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct SockFilter {
    code: u16,
    jt: u8,
    jf: u8,
    k: u32,
}

#[repr(C)]
struct SockFprog {
    len: u16,
    filter: *const SockFilter,
}

const CLONE_NEWNS: c_long = 0x0002_0000;
const CLONE_NEWCGROUP: c_long = 0x0200_0000;
const CLONE_NEWUTS: c_long = 0x0400_0000;
const CLONE_NEWIPC: c_long = 0x0800_0000;
const CLONE_NEWUSER: c_long = 0x1000_0000;
const CLONE_NEWPID: c_long = 0x2000_0000;
const CLONE_NEWNET: c_long = 0x4000_0000;

const O_CLOEXEC: c_int = 0x80000;
const O_PATH: c_int = 0x200000;
const F_GETFD: c_int = 1;
const MS_NOSUID: c_ulong = 2;
const MS_NODEV: c_ulong = 4;
const MS_NOEXEC: c_ulong = 8;
const MS_REMOUNT_PRIVATE: c_ulong = 1 << 18;
const MS_REC: c_ulong = 1 << 14;
const MNT_DETACH: c_int = 2;

const PR_SET_DUMPABLE: c_long = 4;
const PR_SET_SECCOMP: c_long = 22;
const PR_SET_NO_NEW_PRIVS: c_long = 38;
const SECCOMP_MODE_FILTER: c_long = 2;
const SECCOMP_RET_KILL_PROCESS: u32 = 0x8000_0000;
const SECCOMP_RET_ERRNO: u32 = 0x0005_0000;
const SECCOMP_RET_ALLOW: u32 = 0x7fff_0000;

const BPF_LD_W_ABS: u16 = 0x20;
const BPF_JMP_JEQ_K: u16 = 0x15;
const BPF_RET_K: u16 = 0x06;

const LANDLOCK_CREATE_RULESET_VERSION: c_uint = 1;
const LANDLOCK_RULE_PATH_BENEATH: c_int = 1;
const LANDLOCK_RESTRICT_SELF_TSYNC: c_uint = 1 << 3;
const LANDLOCK_FS_ALL: u64 = (1 << 17) - 1;
const LANDLOCK_FS_RW_DIR: u64 = (1 << 1)
    | (1 << 2)
    | (1 << 3)
    | (1 << 4)
    | (1 << 5)
    | (1 << 7)
    | (1 << 8)
    | (1 << 13)
    | (1 << 14);
const LANDLOCK_NET_ALL: u64 = (1 << 4) - 1;
const LANDLOCK_SCOPED_ALL: u64 = (1 << 2) - 1;
const REQUIRED_LANDLOCK_ABI: c_long = 10;

#[cfg(target_arch = "x86_64")]
const SYS_UNSHARE: c_long = 272;
#[cfg(target_arch = "aarch64")]
const SYS_UNSHARE: c_long = 97;
#[cfg(target_arch = "x86_64")]
const SYS_MOUNT: c_long = 165;
#[cfg(target_arch = "aarch64")]
const SYS_MOUNT: c_long = 40;
#[cfg(target_arch = "x86_64")]
const SYS_PIVOT_ROOT: c_long = 155;
#[cfg(target_arch = "aarch64")]
const SYS_PIVOT_ROOT: c_long = 41;
#[cfg(target_arch = "x86_64")]
const SYS_UMOUNT2: c_long = 166;
#[cfg(target_arch = "aarch64")]
const SYS_UMOUNT2: c_long = 39;
#[cfg(target_arch = "x86_64")]
const SYS_PRCTL: c_long = 157;
#[cfg(target_arch = "aarch64")]
const SYS_PRCTL: c_long = 167;

const SYS_PIDFD_SEND_SIGNAL: c_long = 424;
const SYS_IO_URING_SETUP: c_long = 425;
const SYS_IO_URING_ENTER: c_long = 426;
const SYS_IO_URING_REGISTER: c_long = 427;
const SYS_PIDFD_OPEN: c_long = 434;
const SYS_CLONE3: c_long = 435;
const SYS_CLOSE_RANGE: c_long = 436;
const SYS_PIDFD_GETFD: c_long = 438;
const SYS_LANDLOCK_CREATE_RULESET: c_long = 444;
const SYS_LANDLOCK_ADD_RULE: c_long = 445;
const SYS_LANDLOCK_RESTRICT_SELF: c_long = 446;
#[cfg(target_arch = "x86_64")]
const SYS_PIPE2: c_long = 293;
#[cfg(target_arch = "aarch64")]
const SYS_PIPE2: c_long = 59;

#[cfg(target_arch = "x86_64")]
const AUDIT_ARCH: u32 = 0xc000_003e;
#[cfg(target_arch = "aarch64")]
const AUDIT_ARCH: u32 = 0xc000_00b7;

#[cfg(target_arch = "x86_64")]
const SYS_SOCKET: c_long = 41;
#[cfg(target_arch = "aarch64")]
const SYS_SOCKET: c_long = 198;
#[cfg(target_arch = "x86_64")]
const SYS_PTRACE: c_long = 101;
#[cfg(target_arch = "aarch64")]
const SYS_PTRACE: c_long = 117;

#[cfg(target_arch = "x86_64")]
const BLOCKED_SYSCALLS: &[c_long] = &[
    41,
    42,
    43,
    44,
    45,
    46,
    47,
    49,
    50,
    53,
    56,
    57,
    58,
    59,
    62,
    101,
    165,
    166,
    167,
    168,
    169,
    170,
    171,
    172,
    173,
    175,
    176,
    200,
    234,
    246,
    248,
    249,
    250,
    272,
    288,
    298,
    299,
    304,
    303,
    307,
    308,
    310,
    311,
    313,
    320,
    321,
    322,
    323,
    SYS_PIDFD_SEND_SIGNAL,
    SYS_IO_URING_SETUP,
    SYS_IO_URING_ENTER,
    SYS_IO_URING_REGISTER,
    SYS_PIDFD_OPEN,
    SYS_CLONE3,
    SYS_PIDFD_GETFD,
];

#[cfg(target_arch = "aarch64")]
const BLOCKED_SYSCALLS: &[c_long] = &[
    39,
    40,
    41,
    51,
    97,
    104,
    105,
    106,
    117,
    129,
    130,
    131,
    142,
    161,
    162,
    198,
    199,
    200,
    201,
    202,
    203,
    206,
    207,
    211,
    212,
    217,
    218,
    219,
    220,
    221,
    241,
    242,
    243,
    264,
    265,
    268,
    269,
    270,
    271,
    273,
    280,
    281,
    282,
    SYS_PIDFD_SEND_SIGNAL,
    SYS_IO_URING_SETUP,
    SYS_IO_URING_ENTER,
    SYS_IO_URING_REGISTER,
    SYS_PIDFD_OPEN,
    SYS_CLONE3,
    SYS_PIDFD_GETFD,
];

fn os_error(operation: &str) -> String {
    format!("{operation}: {}", std::io::Error::last_os_error())
}

fn sys_result(value: c_long, operation: &str) -> Result<c_long, String> {
    if value == -1 {
        Err(os_error(operation))
    } else {
        Ok(value)
    }
}

fn syscall1(number: c_long, first: c_long, operation: &str) -> Result<c_long, String> {
    // SAFETY: every caller supplies the Linux ABI argument type for this syscall.
    sys_result(unsafe { syscall(number, first) }, operation)
}

fn landlock_abi() -> Result<c_long, String> {
    // SAFETY: querying the ABI requires a null attribute and zero size.
    sys_result(
        unsafe {
            syscall(
                SYS_LANDLOCK_CREATE_RULESET,
                ptr::null::<u8>(),
                0usize,
                LANDLOCK_CREATE_RULESET_VERSION,
            )
        },
        "landlock ABI query",
    )
}

fn pidfd_for(pid: c_int) -> Result<RawFd, String> {
    // SAFETY: pidfd_open takes a process identifier and zero flags.
    Ok(sys_result(unsafe { syscall(SYS_PIDFD_OPEN, pid, 0u32) }, "pidfd_open")? as RawFd)
}

fn close_fd(fd: RawFd) {
    // SAFETY: closing an owned raw descriptor is valid; errors are irrelevant during cleanup.
    unsafe { close(fd) };
}

fn no_symlink_components(path: &Path) -> Result<(), String> {
    let mut cursor = PathBuf::from("/");
    for component in path.components().skip(1) {
        cursor.push(component);
        let metadata = fs::symlink_metadata(&cursor)
            .map_err(|error| format!("cannot inspect {}: {error}", cursor.display()))?;
        if metadata.file_type().is_symlink() {
            return Err(format!(
                "symlink component is forbidden: {}",
                cursor.display()
            ));
        }
    }
    Ok(())
}

fn canonical_beneath(path: &Path, parent: &Path) -> Result<PathBuf, String> {
    no_symlink_components(path)?;
    let canonical = fs::canonicalize(path)
        .map_err(|error| format!("cannot canonicalize {}: {error}", path.display()))?;
    let canonical_parent = fs::canonicalize(parent)
        .map_err(|error| format!("cannot canonicalize {}: {error}", parent.display()))?;
    if canonical == canonical_parent || !canonical.starts_with(&canonical_parent) {
        return Err(format!(
            "{} is outside {}",
            canonical.display(),
            canonical_parent.display()
        ));
    }
    Ok(canonical)
}

fn bounded_cgroup(path: &Path) -> Result<PathBuf, String> {
    let root = Path::new("/sys/fs/cgroup/renown");
    let canonical = canonical_beneath(path, root)?;
    let required = [
        "cgroup.procs",
        "cgroup.events",
        "cgroup.kill",
        "memory.max",
        "pids.max",
        "cpu.max",
    ];
    for name in required {
        if !canonical.join(name).is_file() {
            return Err(format!("cgroup lacks {name}"));
        }
    }
    let memory =
        fs::read_to_string(canonical.join("memory.max")).map_err(|error| error.to_string())?;
    let memory = memory
        .trim()
        .parse::<u64>()
        .map_err(|_| "memory.max must be finite".to_string())?;
    if !(64 * 1024 * 1024..=8 * 1024 * 1024 * 1024).contains(&memory) {
        return Err("memory.max is outside the certified range".into());
    }
    let pids = fs::read_to_string(canonical.join("pids.max")).map_err(|error| error.to_string())?;
    let pids = pids
        .trim()
        .parse::<u32>()
        .map_err(|_| "pids.max must be finite".to_string())?;
    if !(1..=64).contains(&pids) {
        return Err("pids.max is outside the certified range".into());
    }
    let cpu = fs::read_to_string(canonical.join("cpu.max")).map_err(|error| error.to_string())?;
    if cpu.split_whitespace().next() == Some("max") {
        return Err("cpu.max must have a finite quota".into());
    }
    if cgroup_populated(&canonical)? {
        return Err("cgroup is already populated".into());
    }
    Ok(canonical)
}

fn cgroup_populated(path: &Path) -> Result<bool, String> {
    let events = fs::read_to_string(path.join("cgroup.events"))
        .map_err(|error| format!("cannot read cgroup.events: {error}"))?;
    events
        .lines()
        .find_map(|line| line.strip_prefix("populated "))
        .map(|value| value == "1")
        .ok_or_else(|| "cgroup.events lacks populated".into())
}

fn wait_cgroup_empty(path: &Path, timeout: Duration) -> Result<(), String> {
    let deadline = Instant::now() + timeout;
    loop {
        if !cgroup_populated(path)? {
            return Ok(());
        }
        if Instant::now() >= deadline {
            return Err("cgroup did not become empty before the revocation timeout".into());
        }
        thread::sleep(Duration::from_millis(10));
    }
}

fn validate_sandbox_root(path: &Path, uid: u32) -> Result<PathBuf, String> {
    let canonical = canonical_beneath(path, Path::new("/run/renown/sandboxes"))?;
    let metadata = fs::metadata(&canonical).map_err(|error| error.to_string())?;
    if !metadata.is_dir() || metadata.uid() != uid || metadata.permissions().mode() & 0o077 != 0 {
        return Err("sandbox root must be an owner-only directory owned by the worker UID".into());
    }
    if fs::read_dir(&canonical)
        .map_err(|error| error.to_string())?
        .next()
        .is_some()
    {
        return Err("sandbox root must be empty".into());
    }
    Ok(canonical)
}

fn enter_user_and_shared_namespaces(expected_uid: u32) -> Result<(), String> {
    // SAFETY: unshare is called by the single-threaded launcher before any fork.
    syscall1(SYS_UNSHARE, CLONE_NEWUSER, "unshare user namespace")?;
    let gid = unsafe { getegid() };
    fs::write("/proc/self/setgroups", "deny\n")
        .map_err(|error| format!("cannot deny setgroups: {error}"))?;
    fs::write("/proc/self/uid_map", format!("0 {expected_uid} 1\n"))
        .map_err(|error| format!("cannot install uid_map: {error}"))?;
    fs::write("/proc/self/gid_map", format!("0 {gid} 1\n"))
        .map_err(|error| format!("cannot install gid_map: {error}"))?;
    let flags = CLONE_NEWUTS | CLONE_NEWIPC | CLONE_NEWPID | CLONE_NEWNET;
    syscall1(SYS_UNSHARE, flags, "unshare process/network namespaces")?;
    Ok(())
}

fn cstring(value: &str) -> Result<CString, String> {
    CString::new(value).map_err(|_| "path contains NUL".into())
}

fn raw_mount(
    source: Option<&str>,
    target: &str,
    filesystem: Option<&str>,
    flags: c_ulong,
    data: Option<&str>,
) -> Result<(), String> {
    let source = source.map(cstring).transpose()?;
    let target = cstring(target)?;
    let filesystem = filesystem.map(cstring).transpose()?;
    let data = data.map(cstring).transpose()?;
    // SAFETY: pointers remain alive for the duration of the Linux mount syscall.
    let result = unsafe {
        syscall(
            SYS_MOUNT,
            source.as_ref().map_or(ptr::null(), |value| value.as_ptr()),
            target.as_ptr(),
            filesystem
                .as_ref()
                .map_or(ptr::null(), |value| value.as_ptr()),
            flags,
            data.as_ref().map_or(ptr::null(), |value| value.as_ptr()),
        )
    };
    sys_result(result, "mount")?;
    Ok(())
}

fn pivot_to_empty_tmpfs(sandbox_root: &Path) -> Result<(), String> {
    syscall1(SYS_UNSHARE, CLONE_NEWNS, "unshare mount namespace")?;
    raw_mount(None, "/", None, MS_REC | MS_REMOUNT_PRIVATE, None)?;
    raw_mount(
        Some("tmpfs"),
        sandbox_root.to_str().ok_or("sandbox path is not UTF-8")?,
        Some("tmpfs"),
        MS_NOSUID | MS_NODEV | MS_NOEXEC,
        Some("size=67108864,mode=0700"),
    )?;
    fs::create_dir_all(sandbox_root.join("oldroot")).map_err(|error| error.to_string())?;
    fs::create_dir_all(sandbox_root.join("home/agent")).map_err(|error| error.to_string())?;
    fs::create_dir_all(sandbox_root.join("tmp")).map_err(|error| error.to_string())?;
    fs::set_permissions(
        sandbox_root.join("home/agent"),
        fs::Permissions::from_mode(0o700),
    )
    .map_err(|error| error.to_string())?;
    fs::set_permissions(sandbox_root.join("tmp"), fs::Permissions::from_mode(0o700))
        .map_err(|error| error.to_string())?;
    env::set_current_dir(sandbox_root).map_err(|error| error.to_string())?;
    let new_root = cstring(".")?;
    let old_root = cstring("oldroot")?;
    // SAFETY: both arguments name directories in the private mount namespace.
    sys_result(
        unsafe { syscall(SYS_PIVOT_ROOT, new_root.as_ptr(), old_root.as_ptr()) },
        "pivot_root",
    )?;
    env::set_current_dir("/").map_err(|error| error.to_string())?;
    let old = cstring("/oldroot")?;
    // SAFETY: /oldroot is the detached former root in the private namespace.
    sys_result(
        unsafe { syscall(SYS_UMOUNT2, old.as_ptr(), MNT_DETACH) },
        "unmount old root",
    )?;
    fs::remove_dir("/oldroot").map_err(|error| error.to_string())?;
    Ok(())
}

fn apply_rlimits(max_bytes: usize) -> Result<(), String> {
    fn set(resource: c_int, value: u64) -> Result<(), String> {
        let limits = Rlimit {
            current: value,
            maximum: value,
        };
        // SAFETY: the pointer names a valid rlimit pair for this call.
        if unsafe { setrlimit(resource, &limits) } != 0 {
            Err(os_error("setrlimit"))
        } else {
            Ok(())
        }
    }
    set(0, 120)?;
    set(1, max_bytes as u64)?;
    set(4, 0)?;
    set(6, 8)?;
    set(7, 3)?;
    set(9, 512 * 1024 * 1024)?;
    Ok(())
}

fn prctl(option: c_long, second: c_long, third: c_long) -> Result<(), String> {
    // SAFETY: unused trailing prctl arguments are zero.
    sys_result(
        unsafe { syscall(SYS_PRCTL, option, second, third, 0, 0) },
        "prctl",
    )?;
    Ok(())
}

fn add_landlock_path(ruleset: RawFd, path: &str) -> Result<(), String> {
    let file = OpenOptions::new()
        .read(true)
        .custom_flags(O_PATH | O_CLOEXEC)
        .open(path)
        .map_err(|error| format!("cannot open Landlock path {path}: {error}"))?;
    let attr = PathBeneathAttr {
        allowed_access: LANDLOCK_FS_RW_DIR,
        parent_fd: file.as_raw_fd(),
    };
    // SAFETY: attr is the packed Linux UAPI structure and remains alive for the call.
    sys_result(
        unsafe {
            syscall(
                SYS_LANDLOCK_ADD_RULE,
                ruleset,
                LANDLOCK_RULE_PATH_BENEATH,
                &attr,
                0u32,
            )
        },
        "landlock_add_rule",
    )?;
    Ok(())
}

fn apply_landlock() -> Result<(), String> {
    let abi = landlock_abi()?;
    if abi < REQUIRED_LANDLOCK_ABI {
        return Err(format!(
            "Landlock ABI {abi} is below required ABI {REQUIRED_LANDLOCK_ABI}"
        ));
    }
    let attr = RulesetAttr {
        handled_access_fs: LANDLOCK_FS_ALL,
        handled_access_net: LANDLOCK_NET_ALL,
        scoped: LANDLOCK_SCOPED_ALL,
        quiet_access_fs: 0,
        quiet_access_net: 0,
        quiet_scoped: 0,
    };
    // SAFETY: attr exactly matches the ABI-10 ruleset structure.
    let ruleset = sys_result(
        unsafe {
            syscall(
                SYS_LANDLOCK_CREATE_RULESET,
                &attr,
                std::mem::size_of::<RulesetAttr>(),
                0u32,
            )
        },
        "landlock_create_ruleset",
    )? as RawFd;
    let outcome = (|| {
        add_landlock_path(ruleset, "/home/agent")?;
        add_landlock_path(ruleset, "/tmp")?;
        prctl(PR_SET_NO_NEW_PRIVS, 1, 0)?;
        // SAFETY: ruleset is a live Landlock ruleset descriptor.
        sys_result(
            unsafe {
                syscall(
                    SYS_LANDLOCK_RESTRICT_SELF,
                    ruleset,
                    LANDLOCK_RESTRICT_SELF_TSYNC,
                )
            },
            "landlock_restrict_self",
        )?;
        Ok(())
    })();
    close_fd(ruleset);
    outcome
}

fn apply_seccomp() -> Result<(), String> {
    let mut filter = Vec::<SockFilter>::with_capacity(5 + BLOCKED_SYSCALLS.len() * 2);
    filter.push(SockFilter {
        code: BPF_LD_W_ABS,
        jt: 0,
        jf: 0,
        k: 4,
    });
    filter.push(SockFilter {
        code: BPF_JMP_JEQ_K,
        jt: 1,
        jf: 0,
        k: AUDIT_ARCH,
    });
    filter.push(SockFilter {
        code: BPF_RET_K,
        jt: 0,
        jf: 0,
        k: SECCOMP_RET_KILL_PROCESS,
    });
    filter.push(SockFilter {
        code: BPF_LD_W_ABS,
        jt: 0,
        jf: 0,
        k: 0,
    });
    for syscall_number in BLOCKED_SYSCALLS {
        filter.push(SockFilter {
            code: BPF_JMP_JEQ_K,
            jt: 0,
            jf: 1,
            k: *syscall_number as u32,
        });
        filter.push(SockFilter {
            code: BPF_RET_K,
            jt: 0,
            jf: 0,
            k: SECCOMP_RET_ERRNO | 1,
        });
    }
    filter.push(SockFilter {
        code: BPF_RET_K,
        jt: 0,
        jf: 0,
        k: SECCOMP_RET_ALLOW,
    });
    let program = SockFprog {
        len: filter
            .len()
            .try_into()
            .map_err(|_| "seccomp filter is too large")?,
        filter: filter.as_ptr(),
    };
    prctl(PR_SET_NO_NEW_PRIVS, 1, 0)?;
    prctl(
        PR_SET_SECCOMP,
        SECCOMP_MODE_FILTER,
        &program as *const SockFprog as c_long,
    )
}

fn close_inherited_descriptors() -> Result<(), String> {
    // SAFETY: CLOSE_RANGE_UNSHARE is zero here; stdin/stdout/stderr remain open.
    sys_result(
        unsafe { syscall(SYS_CLOSE_RANGE, 3u32, u32::MAX, 0u32) },
        "close_range",
    )?;
    Ok(())
}

fn configure_environment() {
    // SAFETY: the launcher is single-threaded and has not spawned a language runtime.
    unsafe {
        for (name, _) in env::vars_os() {
            env::remove_var(name);
        }
        env::set_var("HOME", "/home/agent");
        env::set_var("TMPDIR", "/tmp");
        env::set_var("LANG", "C.UTF-8");
        env::set_var("HARKNESS_ENFORCEMENT", "native");
    }
}

fn relay_worker(max_bytes: usize) -> Result<(), String> {
    let mut input = Vec::new();
    std::io::stdin()
        .take(max_bytes as u64 + 1)
        .read_to_end(&mut input)
        .map_err(|error| format!("worker stdin failed: {error}"))?;
    if input.len() > max_bytes {
        input.fill(0);
        return Err("worker input exceeded the authorized byte bound".into());
    }
    std::io::stdout()
        .write_all(&input)
        .map_err(|error| format!("worker stdout failed: {error}"))?;
    std::io::stdout()
        .flush()
        .map_err(|error| format!("worker stdout flush failed: {error}"))?;
    input.fill(0);
    Ok(())
}

fn escape_self_test() -> Result<(), String> {
    if !matches!(fs::read("/etc/passwd"), Err(error) if error.kind() == std::io::ErrorKind::NotFound)
    {
        return Err("former host root remains visible".into());
    }
    if !matches!(fs::read_dir("/"), Err(error) if error.kind() == std::io::ErrorKind::PermissionDenied)
    {
        return Err("Landlock did not deny root enumeration".into());
    }
    if OpenOptions::new()
        .write(true)
        .create_new(true)
        .open("/escape")
        .is_ok()
    {
        return Err("Landlock permitted a write outside synthetic state".into());
    }
    fs::write("/tmp/containment-self-test", b"ok")
        .map_err(|error| format!("synthetic tmp is unusable: {error}"))?;
    fs::remove_file("/tmp/containment-self-test")
        .map_err(|error| format!("synthetic tmp cleanup failed: {error}"))?;
    // SAFETY: this deliberately exercises the installed syscall filter.
    if unsafe { syscall(SYS_SOCKET, 2, 1, 0) } != -1
        || std::io::Error::last_os_error().raw_os_error() != Some(1)
    {
        return Err("seccomp did not deny socket creation".into());
    }
    // SAFETY: this deliberately exercises the installed syscall filter without a target.
    if unsafe { syscall(SYS_PTRACE, 0, 0, 0, 0) } != -1
        || std::io::Error::last_os_error().raw_os_error() != Some(1)
    {
        return Err("seccomp did not deny ptrace".into());
    }
    // SAFETY: fork is expected to be rejected by seccomp; an unexpected child exits immediately.
    let forked = unsafe { fork() };
    if forked == 0 {
        std::process::exit(126);
    }
    if forked != -1 || std::io::Error::last_os_error().raw_os_error() != Some(1) {
        if forked > 0 {
            let mut status = 0;
            // SAFETY: forked would name our unexpected direct child.
            unsafe { waitpid(forked, &mut status, 0) };
        }
        return Err("seccomp did not deny process creation".into());
    }
    for fd in 3..=64 {
        // SAFETY: F_GETFD only queries the descriptor and cannot mutate it.
        if unsafe { fcntl(fd, F_GETFD) } != -1
            || std::io::Error::last_os_error().raw_os_error() != Some(9)
        {
            return Err(format!("inherited descriptor {fd} survived close_range"));
        }
    }
    let mut actual: Vec<(String, String)> = env::vars().collect();
    actual.sort();
    let mut expected = vec![
        ("HARKNESS_ENFORCEMENT".into(), "native".into()),
        ("HOME".into(), "/home/agent".into()),
        ("LANG".into(), "C.UTF-8".into()),
        ("TMPDIR".into(), "/tmp".into()),
    ];
    expected.sort();
    if actual != expected {
        return Err("worker environment contains an ambient or missing value".into());
    }
    Ok(())
}

fn child(sync_read: RawFd, sandbox_root: &Path, max_bytes: usize) -> ! {
    let mut ready = [0u8; 1];
    // SAFETY: sync_read is the read side of the private parent-child pipe.
    let read_count = unsafe { libc_read(sync_read, ready.as_mut_ptr(), 1) };
    close_fd(sync_read);
    let result = if read_count != 1 {
        Err("supervisor did not authorize cgroup entry".into())
    } else {
        (|| {
            syscall1(SYS_UNSHARE, CLONE_NEWCGROUP, "unshare cgroup namespace")?;
            pivot_to_empty_tmpfs(sandbox_root)?;
            close_inherited_descriptors()?;
            configure_environment();
            // SAFETY: setting an owner-only umask has no preconditions.
            unsafe { umask(0o077) };
            apply_rlimits(max_bytes)?;
            prctl(PR_SET_DUMPABLE, 0, 0)?;
            apply_landlock()?;
            apply_seccomp()?;
            escape_self_test()?;
            relay_worker(max_bytes)
        })()
    };
    match result {
        Ok(()) => std::process::exit(0),
        Err(message) => {
            eprintln!("contained worker refused: {message}");
            std::process::exit(125)
        }
    }
}

unsafe fn libc_read(fd: RawFd, buffer: *mut u8, count: usize) -> isize {
    unsafe extern "C" {
        fn read(fd: c_int, buffer: *mut u8, count: usize) -> isize;
    }
    // SAFETY: forwarded to libc with the caller's valid buffer and length.
    unsafe { read(fd, buffer, count) }
}

unsafe fn libc_write(fd: RawFd, buffer: *const u8, count: usize) -> isize {
    unsafe extern "C" {
        fn write(fd: c_int, buffer: *const u8, count: usize) -> isize;
    }
    // SAFETY: forwarded to libc with the caller's valid buffer and length.
    unsafe { write(fd, buffer, count) }
}

pub fn probe_json(protocol: &str) -> String {
    let abi = landlock_abi().ok();
    let cgroup = Path::new("/sys/fs/cgroup/cgroup.controllers").is_file();
    // SAFETY: getpid returns the calling process ID.
    let pidfd = pidfd_for(unsafe { getpid() })
        .map(|fd| {
            close_fd(fd);
            true
        })
        .unwrap_or(false);
    format!(
        "{{\"protocol\":\"{protocol}\",\"platform\":\"linux\",\"certifiable\":false,\"nativeNamespaces\":false,\"landlockAbi\":{},\"seccomp\":false,\"cgroupV2\":{cgroup},\"pidfd\":{pidfd},\"reason\":\"namespace-and-seccomp-enforcement-require-a-successful-run-and-exact-kernel-tests\"}}",
        abi.map_or_else(|| "null".into(), |value| value.to_string()),
    )
}

pub fn run(arguments: RunArgs) -> Result<(), String> {
    // SAFETY: geteuid is side-effect free.
    let uid = unsafe { geteuid() };
    if uid != arguments.expected_uid || uid == 0 {
        return Err("launcher must already run as the configured non-root worker UID".into());
    }
    if landlock_abi()? < REQUIRED_LANDLOCK_ABI {
        return Err(format!("Landlock ABI {REQUIRED_LANDLOCK_ABI} is required"));
    }
    let cgroup = bounded_cgroup(&arguments.cgroup)?;
    let sandbox_root = validate_sandbox_root(&arguments.sandbox_root, uid)?;
    enter_user_and_shared_namespaces(uid)?;

    let mut pipe = [0i32; 2];
    // SAFETY: pipe points to two writable descriptors and O_CLOEXEC is valid.
    if unsafe { syscall(SYS_PIPE2, pipe.as_mut_ptr(), O_CLOEXEC) } != 0 {
        return Err(os_error("pipe2"));
    }
    // SAFETY: fork occurs while the launcher is single-threaded.
    let pid = unsafe { fork() };
    if pid < 0 {
        close_fd(pipe[0]);
        close_fd(pipe[1]);
        return Err(os_error("fork"));
    }
    if pid == 0 {
        close_fd(pipe[1]);
        child(pipe[0], &sandbox_root, arguments.max_bytes);
    }
    close_fd(pipe[0]);
    let pidfd = match pidfd_for(pid) {
        Ok(fd) => fd,
        Err(error) => {
            close_fd(pipe[1]);
            let mut status = 0;
            // SAFETY: pid is our direct child and closing the sync pipe makes it exit.
            unsafe { waitpid(pid, &mut status, 0) };
            return Err(error);
        }
    };
    if let Err(error) = fs::write(cgroup.join("cgroup.procs"), format!("{pid}\n")) {
        close_fd(pipe[1]);
        let mut status = 0;
        // SAFETY: pid is our direct child and closing the sync pipe makes it exit.
        unsafe { waitpid(pid, &mut status, 0) };
        close_fd(pidfd);
        return Err(format!("cannot move worker into cgroup: {error}"));
    }
    // SAFETY: pipe[1] is the one-byte synchronization pipe.
    if unsafe { libc_write(pipe[1], [1u8].as_ptr(), 1) } != 1 {
        close_fd(pipe[1]);
        let mut status = 0;
        // SAFETY: pid is our direct child.
        unsafe { waitpid(pid, &mut status, 0) };
        close_fd(pidfd);
        return Err(os_error("worker synchronization write"));
    }
    close_fd(pipe[1]);
    let mut status = 0;
    // SAFETY: pid names our direct child and status is writable.
    if unsafe { waitpid(pid, &mut status, 0) } != pid {
        close_fd(pidfd);
        return Err(os_error("waitpid"));
    }
    close_fd(pidfd);
    wait_cgroup_empty(&cgroup, Duration::from_secs(10))?;
    if status != 0 {
        return Err(format!("contained worker exited with wait status {status}"));
    }
    Ok(())
}

pub fn revoke(arguments: &RevokeArgs) -> Result<(), String> {
    let cgroup = canonical_beneath(&arguments.cgroup, Path::new("/sys/fs/cgroup/renown"))?;
    if cgroup.file_name().and_then(|value| value.to_str()) != Some(arguments.session_id.as_str()) {
        return Err("session identity does not match the cgroup leaf".into());
    }
    if !cgroup.join("cgroup.kill").is_file() || !cgroup.join("cgroup.events").is_file() {
        return Err("revocation cgroup lacks kill/events controls".into());
    }
    fs::write(cgroup.join("cgroup.kill"), "1\n")
        .map_err(|error| format!("cgroup.kill failed: {error}"))?;
    wait_cgroup_empty(&cgroup, Duration::from_secs(30))
}
