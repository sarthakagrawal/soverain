//! ABI-projection vocabulary: Landlock ABI levels, the closed access-right name sets,
//! per-ABI capability masks, and the unmet-obligation derivation the compiler reports.
//!
//! Contract: plans/phase0-wall-contract.rn §1 `^compiler-projection` — "the compiler
//! must PROJECT to the probed ABI, never request a right the running kernel does not
//! handle", and the projection "is the single source of the 'where the ABI lacks
//! scoping, pair with per-user separation' fallback".
//!
//! {<Scope honesty: this module is ONLY the projection types W1 needs — the pinned
//! ABI-availability table and the fallback derivation, both pure. The live kernel
//! probe (`landlock_create_ruleset(NULL, 0, LANDLOCK_CREATE_RULESET_VERSION)`) is W2
//! and does not exist here; nothing in this crate performs IO. ^contract ^why>}
//!
//! {<Rights are carried as closed lowercase NAMES, not kernel bit values: W1 is the
//! semantic projection and stays platform-independent, while the name -> bit encoding
//! belongs to the launcher's syscall layer (W3), where `restrict_self`-actually-blocks
//! tests pin it against the real kernel. One authority per fact: the vectors freeze
//! names, the kernel pins bits. ^decision ^why>}

/// The Landlock ABI levels this compiler is verified to project to.
///
/// {<Closed at 1..=4 by the wall contract: the Hetzner target is Ubuntu 24.04 /
/// kernel 6.8 / ABI 4, and the contract's masking obligations name exactly
/// REFER=ABI2, TRUNCATE=ABI3, TCP bind/connect=ABI4. A probed level above 4 is the
/// W2 probe's to clamp (recording the clamp); a raw request outside 1..=4 is refused
/// by the compiler rather than guessed at, because projecting to an ABI whose right
/// set was never ruled on could silently widen. ^invariant ^contract ^parity>}
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum AbiLevel {
    /// Kernel 5.13: the 13 base filesystem rights.
    L1 = 1,
    /// Kernel 5.19: adds `refer` (cross-directory rename/link becomes grantable).
    L2 = 2,
    /// Kernel 6.2: adds `truncate` (truncate(2) becomes mediated).
    L3 = 3,
    /// Kernel 6.7: adds TCP `bind_tcp` / `connect_tcp` scoping.
    L4 = 4,
}

impl AbiLevel {
    /// Parses a raw integer; anything outside 1..=4 is `None` (the caller refuses).
    pub fn from_int(value: i64) -> Option<AbiLevel> {
        match value {
            1 => Some(AbiLevel::L1),
            2 => Some(AbiLevel::L2),
            3 => Some(AbiLevel::L3),
            4 => Some(AbiLevel::L4),
            _ => None,
        }
    }

    pub fn as_int(self) -> i64 {
        self as i64
    }
}

/// The closed filesystem access-right vocabulary (kernel uapi names, lowercased,
/// `LANDLOCK_ACCESS_FS_` prefix dropped).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum FsRight {
    Execute,
    WriteFile,
    ReadFile,
    ReadDir,
    RemoveDir,
    RemoveFile,
    MakeChar,
    MakeDir,
    MakeReg,
    MakeSock,
    MakeFifo,
    MakeBlock,
    MakeSym,
    /// ABI 2. {<At ABI 1 the kernel denies cross-directory rename/link for every
    /// restricted thread unconditionally, so an unexpressible `refer` grant NARROWS
    /// the plan (an in-scope reparent fails) and is reported as an obligation —
    /// never the reverse. ^invariant>}
    Refer,
    /// ABI 3. {<Below ABI 3 the kernel does not mediate truncate(2) at all, in either
    /// direction — an honest scoping gap the compiler must report, not paper over.
    /// ^hazard>}
    Truncate,
}

impl FsRight {
    /// The serialized name — the exact string frozen in the golden vectors.
    pub fn name(self) -> &'static str {
        match self {
            FsRight::Execute => "execute",
            FsRight::WriteFile => "write_file",
            FsRight::ReadFile => "read_file",
            FsRight::ReadDir => "read_dir",
            FsRight::RemoveDir => "remove_dir",
            FsRight::RemoveFile => "remove_file",
            FsRight::MakeChar => "make_char",
            FsRight::MakeDir => "make_dir",
            FsRight::MakeReg => "make_reg",
            FsRight::MakeSock => "make_sock",
            FsRight::MakeFifo => "make_fifo",
            FsRight::MakeBlock => "make_block",
            FsRight::MakeSym => "make_sym",
            FsRight::Refer => "refer",
            FsRight::Truncate => "truncate",
        }
    }

    /// The first ABI level at which the running kernel understands this right.
    pub fn min_abi(self) -> i64 {
        match self {
            FsRight::Refer => 2,
            FsRight::Truncate => 3,
            _ => 1,
        }
    }

    pub const ALL: [FsRight; 15] = [
        FsRight::Execute,
        FsRight::WriteFile,
        FsRight::ReadFile,
        FsRight::ReadDir,
        FsRight::RemoveDir,
        FsRight::RemoveFile,
        FsRight::MakeChar,
        FsRight::MakeDir,
        FsRight::MakeReg,
        FsRight::MakeSock,
        FsRight::MakeFifo,
        FsRight::MakeBlock,
        FsRight::MakeSym,
        FsRight::Refer,
        FsRight::Truncate,
    ];
}

/// The closed TCP network access-right vocabulary (ABI 4).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum NetRight {
    BindTcp,
    ConnectTcp,
}

impl NetRight {
    pub fn name(self) -> &'static str {
        match self {
            NetRight::BindTcp => "bind_tcp",
            NetRight::ConnectTcp => "connect_tcp",
        }
    }

    pub const ALL: [NetRight; 2] = [NetRight::BindTcp, NetRight::ConnectTcp];
}

/// Every filesystem right the given ABI can handle — the `handled_access_fs` mask.
///
/// {<`restrict_self` fails whole-cloth if `handled_access_fs` names a bit the running
/// kernel does not know, so the handled set is exactly the ABI's capability set and
/// per-rule rights are intersected with it (`mask_fs`) — the reject-never-approximate
/// discipline: masking narrows, and what was narrowed is reported through
/// `unmet_obligations`, never silently. ^invariant ^contract>}
pub fn handled_fs(abi: AbiLevel) -> Vec<FsRight> {
    FsRight::ALL
        .iter()
        .copied()
        .filter(|right| right.min_abi() <= abi.as_int())
        .collect()
}

/// Every network right the given ABI can handle — the `handled_access_net` mask.
/// Empty below ABI 4: the substrate firewall covers egress there (reported, not assumed).
pub fn handled_net(abi: AbiLevel) -> Vec<NetRight> {
    if abi >= AbiLevel::L4 {
        NetRight::ALL.to_vec()
    } else {
        Vec::new()
    }
}

/// Intersects a right set with the ABI's capability set.
pub fn mask_fs(rights: &[FsRight], abi: AbiLevel) -> Vec<FsRight> {
    rights
        .iter()
        .copied()
        .filter(|right| right.min_abi() <= abi.as_int())
        .collect()
}

/// One scope class the compiled ruleset cannot express at the target ABI, with the
/// concrete substrate mechanism that covers it instead.
///
/// {<Mechanism-named per the wall contract's `^separation` decision: the audit and
/// acceptance receipt carry the covering mechanism by name, never a vague claim.
/// ^contract>}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnmetObligation {
    /// Closed class name, unique per spec, code-point sorted at emission.
    pub class: &'static str,
    /// The named substrate mechanism that covers the class.
    pub mechanism: &'static str,
    /// One sentence saying exactly what the ABI does not express and what covers it.
    pub detail: &'static str,
}

/// Derives the unmet-scope obligations for a compilation at `abi`.
///
/// `has_write_subtrees` conditions the one obligation that only exists when the plan
/// actually grants creation (`refer` at ABI 1); every other class is a property of
/// the ABI or of Landlock itself, so it is derived unconditionally.
///
/// {<This derivation is the single source of the substrate-fallback list (wall
/// contract §1 `^compiler-projection`): W2's capability report consumes it, and no
/// other module re-states which classes fell back to separation. The returned list is
/// sorted by class and is intentionally non-empty at every ABI this compiler accepts
/// — /proc visibility and signal scoping are not Landlock concerns below ABI 6, so a
/// spec claiming zero obligations at ABI <= 4 would be lying. ^invariant ^contract>}
pub fn unmet_obligations(abi: AbiLevel, has_write_subtrees: bool) -> Vec<UnmetObligation> {
    let mut out: Vec<UnmetObligation> = Vec::new();
    if abi < AbiLevel::L4 {
        out.push(UnmetObligation {
            class: "net-tcp-scoping",
            mechanism: "substrate-firewall",
            detail: "landlock below abi 4 does not handle tcp bind/connect; the box \
                     firewall (nftables) bounds egress instead",
        });
    }
    out.push(UnmetObligation {
        class: "proc-visibility",
        mechanism: "proc-hidepid2",
        detail: "landlock does not mediate /proc visibility at any abi; /proc is \
                 mounted hidepid=2 so another principal's /proc/<pid> is not readable",
    });
    if abi < AbiLevel::L2 && has_write_subtrees {
        out.push(UnmetObligation {
            class: "refer-grant-inexpressible",
            mechanism: "kernel-denies-reparenting",
            detail: "landlock abi 1 denies cross-directory rename/link for every \
                     restricted thread; the plan's write-subtree reparent grant is \
                     narrowed, not widened",
        });
    }
    out.push(UnmetObligation {
        class: "signal-scoping",
        mechanism: "per-user-separation",
        detail: "landlock scopes signals only from abi 6; the sol service user is a \
                 distinct uid, so kill/ptrace of another principal fails the kernel \
                 credential check",
    });
    if abi < AbiLevel::L3 {
        out.push(UnmetObligation {
            class: "truncate-mediation",
            mechanism: "per-user-separation",
            detail: "landlock below abi 3 does not mediate truncate(2); dac file \
                     ownership under the dedicated service user bounds it instead",
        });
    }
    out.sort_by(|a, b| a.class.cmp(b.class));
    out
}
