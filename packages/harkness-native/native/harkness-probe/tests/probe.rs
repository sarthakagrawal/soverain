//! W2 acceptance suite: the capability report proven over mocked probe outcomes,
//! plus the one real-kernel probe (Linux only, by design).
//!
//! Contract: plans/phase0-wall-contract.rn §4 W2 ("pure projection over mocked
//! probe results + the fallback-obligation derivation + one real probe").
//!
//! {<Non-vacuity design, against the program's recorded defect classes:
//! (1) exactly-N pins everywhere a set is asserted — handled-right counts are
//! 13/14/15/15 across L1..L4, net counts 0/0/0/2, obligation class lists are
//! exact string sequences, never `!is_empty()`; (2) the two receipt goldens are
//! HAND-DERIVED from W1's frozen vector strings plus the code-point sort law —
//! not captured from this implementation's output — so a canonicalization drift
//! refuses the golden rather than re-freezing it; (3) both directions of every
//! boolean are exercised (clamped true/false, enforcementAvailable true/false,
//! tcpScoping true/false, write-subtree obligation present/absent); (4) the
//! platform split is proven on both sides: the Linux leg asserts a real
//! Supported outcome and the non-Linux leg asserts the pinned honest refusal —
//! no arm is a skip in its own mode. Sibling-mirror sweep note: this suite is
//! the only sanctioning surface for `harkness/abi-report@1`; no other suite
//! pins these literals, so no inversion sweep of older suites is owed (checked
//! packages/*/test and conformance/ for "abi-report" — zero hits at authoring
//! time). ^invariant ^why>}

use harkness_policy::{AbiLevel, UnmetObligation};
use harkness_probe::{
    probe, report_for, report_json, CapabilityReport, ProbeOutcome, MAX_SUPPORTED_ABI,
    REASON_IMPOSSIBLE_ABI, REASON_NOT_ENABLED, REASON_NOT_LINUX, REASON_PROBE_FAILED,
    REASON_SYSCALL_ABSENT, REPORT_SCHEMA_VERSION,
};

fn supported(raw: i64) -> CapabilityReport {
    report_for(&ProbeOutcome::Supported { raw_abi: raw }, true)
}

fn classes(report: &CapabilityReport) -> Vec<&'static str> {
    report.obligations.iter().map(|obligation| obligation.class).collect()
}

/// One report per supported level, every field pinned exactly.
#[test]
fn report_at_each_supported_level_is_exact() {
    let expected_fs_counts = [(1, 13), (2, 14), (3, 15), (4, 15)];
    for (level, fs_count) in expected_fs_counts {
        let report = supported(level);
        assert_eq!(report.raw_abi, Some(level));
        assert_eq!(report.effective, AbiLevel::from_int(level));
        assert!(!report.clamped, "L{level} is in range; nothing to clamp");
        assert_eq!(report.unsupported_reason, None);
        assert_eq!(report.handled_fs.len(), fs_count, "fs rights at L{level}");
        assert_eq!(report.handled_net.len(), if level == 4 { 2 } else { 0 });
        assert_eq!(report.tcp_scoping, level == 4);
        assert!(report.enforcement_available());
    }
}

/// The clamp law W1 promised: a kernel above the ruled range projects to L4 and
/// the clamp is recorded, raw answer kept verbatim.
#[test]
fn report_clamps_above_max_and_records_it() {
    for raw in [5, 6, 8, 99] {
        let report = supported(raw);
        assert_eq!(report.raw_abi, Some(raw), "the kernel's answer is kept");
        assert_eq!(report.effective, Some(AbiLevel::L4));
        assert!(report.clamped, "raw {raw} > {MAX_SUPPORTED_ABI} must record the clamp");
        assert!(report.tcp_scoping);
        assert_eq!(report.handled_fs.len(), 15);
    }
    assert!(!supported(4).clamped, "the boundary itself is not a clamp");
}

/// A raw level below 1 cannot come from a working kernel; it is normalized to
/// the pinned impossible-abi refusal, not guessed at, and its value is not
/// recorded as a capability figure.
#[test]
fn report_normalizes_impossible_raw_to_unsupported() {
    for raw in [0, -1, -38] {
        let report = report_for(&ProbeOutcome::Supported { raw_abi: raw }, true);
        assert_eq!(report.unsupported_reason, Some(REASON_IMPOSSIBLE_ABI));
        assert_eq!(report.raw_abi, None, "garbage is not a capability figure");
        assert_eq!(report.effective, None);
        assert!(!report.enforcement_available());
    }
}

/// Every pinned unsupported reason yields the same shape: no native mode, empty
/// capability sets, and — the ruling — EMPTY obligations, because the
/// obligations list is the fallback ledger of a native mode that exists.
#[test]
fn unsupported_reports_claim_nothing() {
    for reason in [
        REASON_NOT_LINUX,
        REASON_SYSCALL_ABSENT,
        REASON_NOT_ENABLED,
        REASON_PROBE_FAILED,
    ] {
        let report = report_for(&ProbeOutcome::Unsupported { reason }, true);
        assert_eq!(report.unsupported_reason, Some(reason));
        assert_eq!(report.raw_abi, None);
        assert_eq!(report.effective, None);
        assert!(!report.clamped);
        assert!(report.handled_fs.is_empty());
        assert!(report.handled_net.is_empty());
        assert!(!report.tcp_scoping);
        assert_eq!(
            report.obligations,
            Vec::<UnmetObligation>::new(),
            "no native mode is no native mode — never compensated-native"
        );
    }
}

/// The fallback ledger follows the ABI and the plan's write-subtree truth,
/// single-sourced from harkness-policy — exact class sequences, both values of
/// the conditioning flag.
#[test]
fn obligations_follow_abi_and_write_subtrees() {
    let l1_with_writes = report_for(&ProbeOutcome::Supported { raw_abi: 1 }, true);
    assert_eq!(
        classes(&l1_with_writes),
        vec![
            "net-tcp-scoping",
            "proc-visibility",
            "refer-grant-inexpressible",
            "signal-scoping",
            "truncate-mediation",
        ],
    );
    let l1_without_writes = report_for(&ProbeOutcome::Supported { raw_abi: 1 }, false);
    assert_eq!(
        classes(&l1_without_writes),
        vec!["net-tcp-scoping", "proc-visibility", "signal-scoping", "truncate-mediation"],
        "the refer obligation exists only when the plan grants creation"
    );
    for has_writes in [true, false] {
        let l4 = report_for(&ProbeOutcome::Supported { raw_abi: 4 }, has_writes);
        assert_eq!(
            classes(&l4),
            vec!["proc-visibility", "signal-scoping"],
            "at L4 exactly the two classes Landlock never provides below ABI 6 remain"
        );
    }
}

/// The receipt golden for the live box's shape (raw 8 -> clamped L4), derived by
/// hand from W1's frozen vector strings + the code-point sort law.
#[test]
fn report_json_matches_the_hand_derived_golden() {
    let golden = concat!(
        "{\"clamped\":true,\"effectiveAbi\":4,\"enforcementAvailable\":true,",
        "\"handledAccessFs\":[\"execute\",\"make_block\",\"make_char\",\"make_dir\",",
        "\"make_fifo\",\"make_reg\",\"make_sock\",\"make_sym\",\"read_dir\",\"read_file\",",
        "\"refer\",\"remove_dir\",\"remove_file\",\"truncate\",\"write_file\"],",
        "\"handledAccessNet\":[\"bind_tcp\",\"connect_tcp\"],\"rawAbi\":8,",
        "\"schemaVersion\":\"harkness/abi-report@1\",\"tcpScoping\":true,",
        "\"unmetObligations\":[{\"class\":\"proc-visibility\",\"detail\":\"landlock does ",
        "not mediate /proc visibility at any abi; /proc is mounted hidepid=2 so another ",
        "principal's /proc/<pid> is not readable\",\"mechanism\":\"proc-hidepid2\"},",
        "{\"class\":\"signal-scoping\",\"detail\":\"landlock scopes signals only from ",
        "abi 6; the sol service user is a distinct uid, so kill/ptrace of another ",
        "principal fails the kernel credential check\",",
        "\"mechanism\":\"per-user-separation\"}],\"unsupportedReason\":null}"
    );
    assert_eq!(report_json(&supported(8)), golden);
}

/// The unsupported golden: every capability field at its floor, reason pinned.
#[test]
fn unsupported_report_json_matches_the_hand_derived_golden() {
    let golden = concat!(
        "{\"clamped\":false,\"effectiveAbi\":null,\"enforcementAvailable\":false,",
        "\"handledAccessFs\":[],\"handledAccessNet\":[],\"rawAbi\":null,",
        "\"schemaVersion\":\"harkness/abi-report@1\",\"tcpScoping\":false,",
        "\"unmetObligations\":[],\"unsupportedReason\":\"not-linux\"}"
    );
    let report = report_for(&ProbeOutcome::Unsupported { reason: REASON_NOT_LINUX }, true);
    assert_eq!(report_json(&report), golden);
}

/// The receipt bytes are stable and canonical: equal reports emit identical
/// bytes, and the bytes re-parse + re-emit to themselves through W1's cjson.
#[test]
fn report_json_is_deterministic_and_canonical() {
    use harkness_policy::compile::cjson;
    for report in [supported(8), supported(1), report_for(&ProbeOutcome::Unsupported {
        reason: REASON_PROBE_FAILED,
    }, false)] {
        let first = report_json(&report);
        assert_eq!(first, report_json(&report.clone()), "equal reports, equal bytes");
        let reparsed = cjson::parse(&first).expect("receipt JSON parses strictly");
        assert_eq!(cjson::emit_canonical(&reparsed), first, "already canonical");
        assert!(first.contains(REPORT_SCHEMA_VERSION));
    }
}

/// The one real probe. {<On any Linux this suite runs on — the Lima loop or the
/// box — a missing Landlock is a broken wall substrate (runbook step 1's halt
/// condition), so this test FAILS rather than skips there; and the box's ABI 8
/// must clamp to an effective L4. No arm is a skip in its own mode. ^invariant>}
#[cfg(target_os = "linux")]
#[test]
fn real_probe_reports_a_live_landlock_kernel() {
    let outcome = probe();
    match outcome {
        ProbeOutcome::Supported { raw_abi } => {
            assert!(raw_abi >= 1);
            let report = report_for(&outcome, true);
            assert!(report.enforcement_available());
            assert!(report.effective.map(AbiLevel::as_int).unwrap() <= MAX_SUPPORTED_ABI);
            assert_eq!(report.clamped, raw_abi > MAX_SUPPORTED_ABI);
            eprintln!("live landlock abi: raw {raw_abi}, report: {}", report_json(&report));
        }
        ProbeOutcome::Unsupported { reason } => {
            panic!("this Linux kernel offers no Landlock ({reason}) — wall substrate broken")
        }
    }
}

/// The other side of the platform split: on non-Linux the probe's answer is the
/// pinned honest constant, and the advisory arm's story follows from it.
#[cfg(not(target_os = "linux"))]
#[test]
fn probe_is_honestly_not_linux_here() {
    assert_eq!(probe(), ProbeOutcome::Unsupported { reason: REASON_NOT_LINUX });
    let report = report_for(&probe(), true);
    assert!(!report.enforcement_available());
    assert_eq!(report.unsupported_reason, Some(REASON_NOT_LINUX));
}
