//! harkness-probe — the live Landlock ABI probe (W2 of the Phase 0 wall) and the
//! pure capability report the runbook's receipt records.
//!
//! Contract: plans/phase0-wall-contract.rn §4 W2 ("ABI probe + capability report
//! ... pure projection over mocked probe results + the fallback-obligation
//! derivation + one real probe") and §1 `^compiler-projection` (the projection is
//! the single source of the substrate-fallback list — this crate CONSUMES
//! `harkness_policy::unmet_obligations`, never re-states it).
//!
//! {<The split between question and answer is the whole design: `probe()` asks the
//! kernel exactly one question (the highest Landlock ABI it handles) and is the
//! only IO in the local buildable-now track; `report_for()` is a total pure
//! function over the answer, so every capability-report behavior is provable on
//! any platform with a mocked outcome, and the one Linux-only test proves the
//! question itself. ^decision ^why>}
//!
//! {<Clamp law, promised by W1 (`abi.rs`: "a probed level above 4 is the W2
//! probe's to clamp (recording the clamp)"): a kernel reporting ABI > 4 — the
//! live box reports 8 — is projected to L4, the highest level whose right set
//! this compiler line has ruled on, and the clamp is RECORDED (`rawAbi` keeps the
//! kernel's answer, `clamped: true`), never silently absorbed. Projecting to an
//! unruled ABI could silently widen; clamping narrows and says so. ^invariant
//! ^contract>}

#![deny(unsafe_code)]

pub mod probe;

pub use probe::probe;

use harkness_policy::compile::cjson::{self, Json};
use harkness_policy::{handled_fs, handled_net, unmet_obligations, AbiLevel, FsRight, NetRight,
    UnmetObligation};

/// Schema tag of the canonical report JSON (the runbook receipt's `abiReport`).
pub const REPORT_SCHEMA_VERSION: &str = "harkness/abi-report@1";

/// The highest ABI level this compiler line has ruled on (harkness-policy's
/// closed `AbiLevel` range). A probed level above this clamps; below 1 is
/// impossible and is normalized to an unsupported outcome.
pub const MAX_SUPPORTED_ABI: i64 = 4;

/// Closed unsupported-reason vocabulary. {<Closed set, mechanism-named per the
/// wall contract's honesty rule: the receipt never carries a free-form failure
/// string, so downstream consumers (harkd's capability response, the acceptance
/// receipt) can switch on the reason without parsing prose. ^invariant>}
pub const REASON_NOT_LINUX: &str = "not-linux";
pub const REASON_SYSCALL_ABSENT: &str = "landlock-syscall-absent";
pub const REASON_NOT_ENABLED: &str = "landlock-not-enabled";
pub const REASON_PROBE_FAILED: &str = "landlock-probe-failed";
pub const REASON_IMPOSSIBLE_ABI: &str = "impossible-abi-version";

/// What the kernel said when asked for its Landlock ABI, normalized to the
/// closed vocabulary above. Two variants only: either enforcement is possible at
/// some level, or it is not and the reason is pinned.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProbeOutcome {
    /// `landlock_create_ruleset(NULL, 0, LANDLOCK_CREATE_RULESET_VERSION)`
    /// returned this version. Raw and unclamped — `report_for` projects it.
    Supported { raw_abi: i64 },
    /// No native enforcement on this kernel/platform, with the pinned reason.
    Unsupported { reason: &'static str },
}

/// The capability report: everything the runbook's step-3 receipt records about
/// the substrate, derived purely from a `ProbeOutcome`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CapabilityReport {
    /// The kernel's own answer, kept verbatim when there was one.
    pub raw_abi: Option<i64>,
    /// The projection level compilation runs at — `min(raw, 4)`; `None` means
    /// native enforcement is impossible here.
    pub effective: Option<AbiLevel>,
    /// True iff `raw_abi > MAX_SUPPORTED_ABI` (the recorded clamp).
    pub clamped: bool,
    /// Pinned reason when `effective` is `None`.
    pub unsupported_reason: Option<&'static str>,
    /// `handled_access_fs` at the effective level (empty when unsupported).
    pub handled_fs: Vec<FsRight>,
    /// `handled_access_net` at the effective level (empty below L4).
    pub handled_net: Vec<NetRight>,
    /// True iff the effective level scopes TCP bind/connect natively.
    pub tcp_scoping: bool,
    /// The substrate-fallback list at the effective level, single-sourced from
    /// `harkness_policy::unmet_obligations`.
    pub obligations: Vec<UnmetObligation>,
}

impl CapabilityReport {
    /// Whether a native (kernel-enforced) mode exists on this substrate at all.
    pub fn enforcement_available(&self) -> bool {
        self.effective.is_some()
    }
}

/// Derives the capability report for a probe outcome.
///
/// `has_write_subtrees` conditions the one plan-dependent obligation (`refer` at
/// ABI 1), exactly as `unmet_obligations` documents; the runbook's box-level
/// receipt passes `true` (the general case), a per-plan report passes the plan's
/// own truth.
///
/// {<Fail-closed normalizations, each a ruling: (1) `Supported` with a raw level
/// below 1 cannot happen per the uapi (the version query returns >= 1 or an
/// error), so a value there is hostile or broken input and is normalized to
/// `Unsupported(impossible-abi-version)` rather than guessed at — and its raw
/// value is NOT recorded, because a capability figure that never came from a
/// working kernel is not a capability figure. (2) An unsupported outcome reports
/// EMPTY obligations, not "everything falls back": the obligations list is the
/// fallback ledger OF A NATIVE MODE, and claiming compensated-native on a box
/// with no Landlock would be exactly the vague containment claim the contract
/// bans. No native mode is no native mode. ^decision ^invariant>}
pub fn report_for(outcome: &ProbeOutcome, has_write_subtrees: bool) -> CapabilityReport {
    match *outcome {
        ProbeOutcome::Supported { raw_abi } if raw_abi >= 1 => {
            let clamped = raw_abi > MAX_SUPPORTED_ABI;
            let effective_int = if clamped { MAX_SUPPORTED_ABI } else { raw_abi };
            let effective = AbiLevel::from_int(effective_int)
                .expect("1..=4 by construction: raw >= 1 and clamped at 4");
            let handled_net = handled_net(effective);
            CapabilityReport {
                raw_abi: Some(raw_abi),
                effective: Some(effective),
                clamped,
                unsupported_reason: None,
                handled_fs: handled_fs(effective),
                tcp_scoping: !handled_net.is_empty(),
                handled_net,
                obligations: unmet_obligations(effective, has_write_subtrees),
            }
        }
        ProbeOutcome::Supported { .. } => unsupported_report(REASON_IMPOSSIBLE_ABI),
        ProbeOutcome::Unsupported { reason } => unsupported_report(reason),
    }
}

fn unsupported_report(reason: &'static str) -> CapabilityReport {
    CapabilityReport {
        raw_abi: None,
        effective: None,
        clamped: false,
        unsupported_reason: Some(reason),
        handled_fs: Vec::new(),
        handled_net: Vec::new(),
        tcp_scoping: false,
        obligations: Vec::new(),
    }
}

/// Canonical JSON bytes of a report — the receipt form. Key order is code-point
/// sorted by `cjson::emit_canonical`, right names are name-sorted, and the field
/// vocabulary (`handledAccessFs`, `handledAccessNet`, `unmetObligations`) is
/// W1's spec vocabulary, so a receipt reader learns one convention, not two —
/// the same discipline that makes `specDigest` meaningful in W1.
pub fn report_json(report: &CapabilityReport) -> String {
    let int_or_null = |value: Option<i64>| value.map(Json::Int).unwrap_or(Json::Null);
    let sorted_names = |names: Vec<&'static str>| {
        let mut sorted = names;
        sorted.sort_unstable();
        Json::Arr(sorted.into_iter().map(|name| Json::Str(name.to_owned())).collect())
    };
    let entries: Vec<(String, Json)> = vec![
        ("schemaVersion".to_owned(), Json::Str(REPORT_SCHEMA_VERSION.to_owned())),
        ("rawAbi".to_owned(), int_or_null(report.raw_abi)),
        ("effectiveAbi".to_owned(), int_or_null(report.effective.map(AbiLevel::as_int))),
        ("clamped".to_owned(), Json::Bool(report.clamped)),
        ("enforcementAvailable".to_owned(), Json::Bool(report.enforcement_available())),
        (
            "unsupportedReason".to_owned(),
            report
                .unsupported_reason
                .map(|reason| Json::Str(reason.to_owned()))
                .unwrap_or(Json::Null),
        ),
        (
            "handledAccessFs".to_owned(),
            sorted_names(report.handled_fs.iter().map(|right| right.name()).collect()),
        ),
        (
            "handledAccessNet".to_owned(),
            sorted_names(report.handled_net.iter().map(|right| right.name()).collect()),
        ),
        ("tcpScoping".to_owned(), Json::Bool(report.tcp_scoping)),
        (
            "unmetObligations".to_owned(),
            Json::Arr(
                report
                    .obligations
                    .iter()
                    .map(|obligation| {
                        Json::Obj(vec![
                            ("class".to_owned(), Json::Str(obligation.class.to_owned())),
                            ("detail".to_owned(), Json::Str(obligation.detail.to_owned())),
                            ("mechanism".to_owned(), Json::Str(obligation.mechanism.to_owned())),
                        ])
                    })
                    .collect(),
            ),
        ),
    ];
    cjson::emit_canonical(&Json::Obj(entries))
}
