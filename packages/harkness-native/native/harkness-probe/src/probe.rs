//! The one question only a running kernel can answer.
//!
//! {<This module is the single `unsafe` site of the wall's local buildable-now
//! track, and it wraps exactly one syscall:
//! `landlock_create_ruleset(NULL, 0, LANDLOCK_CREATE_RULESET_VERSION)` — the
//! uapi's designated version query. It creates nothing (the flag short-circuits
//! before any ruleset allocation), takes no pointer arguments but NULL, and its
//! return is a plain integer, so the unsafety is confined to the FFI boundary
//! itself. Everything downstream is the pure `report_for`. ^why ^hazard>}
//!
//! {<Errno taxonomy, from the landlock(7) uapi: ENOSYS means the kernel was
//! built without the syscall (CONFIG_SECURITY_LANDLOCK absent or kernel too
//! old); EOPNOTSUPP means the syscall exists but the LSM was not enabled at
//! boot (`lsm=` list without `landlock`) — the runbook's step-1 halt condition,
//! fixable only at the console. Any other errno is unforeseen and maps to the
//! pinned catch-all rather than a guess. ^contract>}

#[allow(unsafe_code)]
#[cfg(target_os = "linux")]
pub fn probe() -> crate::ProbeOutcome {
    use crate::{ProbeOutcome, REASON_IMPOSSIBLE_ABI, REASON_NOT_ENABLED, REASON_PROBE_FAILED,
        REASON_SYSCALL_ABSENT};

    /// uapi/linux/landlock.h: query the highest handled ABI instead of creating
    /// a ruleset.
    const LANDLOCK_CREATE_RULESET_VERSION: libc::c_uint = 1 << 0;

    let rc: libc::c_long = unsafe {
        libc::syscall(
            libc::SYS_landlock_create_ruleset,
            core::ptr::null::<libc::c_void>(),
            0usize,
            LANDLOCK_CREATE_RULESET_VERSION,
        )
    };
    if rc >= 1 {
        return ProbeOutcome::Supported { raw_abi: rc as i64 };
    }
    if rc == 0 {
        // {<The uapi defines no zero version; a kernel answering 0 is broken in a
        // way this crate refuses to interpret. Fail closed, same law as the
        // negative-raw normalization in `report_for`. ^decision>}
        return ProbeOutcome::Unsupported { reason: REASON_IMPOSSIBLE_ABI };
    }
    let errno = std::io::Error::last_os_error().raw_os_error().unwrap_or(0);
    let reason = match errno {
        libc::ENOSYS => REASON_SYSCALL_ABSENT,
        libc::EOPNOTSUPP => REASON_NOT_ENABLED,
        _ => REASON_PROBE_FAILED,
    };
    crate::ProbeOutcome::Unsupported { reason }
}

/// {<On every non-Linux platform the honest answer is a constant: there is no
/// Landlock, no syscall to ask, and no native mode — the advisory arm's story,
/// told without touching an FFI boundary that does not exist here. ^decision>}
#[cfg(not(target_os = "linux"))]
pub fn probe() -> crate::ProbeOutcome {
    crate::ProbeOutcome::Unsupported { reason: crate::REASON_NOT_LINUX }
}
