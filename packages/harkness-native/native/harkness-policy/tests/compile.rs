//! W1 acceptance suite: the compiler proven against the frozen golden vectors.
//!
//! Contract: plans/phase0-wall-contract.rn §4 W1 ("one per golden vector,
//! determinism (same plan+ABI -> same bytes), and ABI-1/2/3/4 projection
//! masking") and §2 `^compiler-vectors` (live-vs-frozen comparison, never trust).
//!
//! {<Non-vacuity design, against this program's two recorded defect classes:
//! (1) every ok vector is proven by compiling LIVE and byte-comparing against the
//! FROZEN expected spec — including its literal 64-hex `specDigest` string, which
//! the implementation cannot influence after freezing; (2) no test can pass on an
//! implementation that returns empty (rule counts are pinned exactly-N per vector
//! and the masking test demands four pairwise-distinct outputs); (3) no refusal
//! test can pass on a compiler that refuses everything (the repair test compiles
//! the same plans with only the named defect corrected and demands Ok); (4) the
//! sweep test pins the vector directory to exactly the tested file set, so an
//! added-but-untested vector is a failure, not a silent gap. ^invariant ^why>}
//!
//! {<Cross-language differential: every vector plan's `planDigest` was computed
//! with node:crypto through the TS `canonicalJson` discipline of
//! `packages/harkness-run/src/landlock-subset.ts`, and `validate_plan` recomputes
//! it through this crate's own sha-256 + canonical-JSON emitter. Any divergence in
//! escaping, key order, UTF-8 handling, or the hash itself refuses every ok vector
//! — so the Rust canonical form is pinned to the TS one by data, not by promise.
//! ^contract ^evidence>}

use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;

use harkness_policy::compile::cjson::{self, Json};
use harkness_policy::{
    canonical_spec_json, compile_plan, compile_plan_json, plan_digest_of, AccessLevel,
    GroundingPlan, LandlockRulesetSpec, RefusalCode, ResourceDecision, ResourceKind,
};

fn vectors_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../vectors/compile")
}

struct Vector {
    abi_level: i64,
    plan_text: String,
    expected: Option<Json>,
    refusal_code: Option<String>,
}

fn load_vector(file: &str) -> Vector {
    let path = vectors_dir().join(file);
    let text = fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("cannot read vector {}: {}", path.display(), e));
    let value = cjson::parse(&text).unwrap_or_else(|e| panic!("vector {} is not strict JSON: {}", file, e));
    let abi_level = value
        .get("abiLevel")
        .and_then(Json::as_int)
        .unwrap_or_else(|| panic!("vector {} lacks abiLevel", file));
    let plan = value
        .get("plan")
        .unwrap_or_else(|| panic!("vector {} lacks plan", file));
    let expected = value.get("expected").cloned();
    let refusal_code = value
        .get("refusal")
        .and_then(|r| r.get("code"))
        .and_then(Json::as_str)
        .map(str::to_owned);
    Vector {
        abi_level,
        plan_text: cjson::emit_canonical(plan),
        expected,
        refusal_code,
    }
}

/// Compiles an ok vector live and proves it byte-identical to the frozen spec.
fn prove_ok_vector(file: &str) -> LandlockRulesetSpec {
    let vector = load_vector(file);
    assert!(
        vector.refusal_code.is_none(),
        "{file}: ok-vector helper used on a refusal vector"
    );
    let spec = compile_plan_json(&vector.plan_text, vector.abi_level)
        .unwrap_or_else(|refusal| panic!("{file}: compile refused: {refusal}"));
    let expected = vector
        .expected
        .unwrap_or_else(|| panic!("{file}: no frozen expected spec (run the regen test, review, freeze)"));

    // The frozen literal digest is the oracle the implementation cannot steer.
    let frozen_digest = expected
        .get("specDigest")
        .and_then(Json::as_str)
        .unwrap_or_else(|| panic!("{file}: frozen expected lacks specDigest"));
    assert_eq!(
        spec.spec_digest, frozen_digest,
        "{file}: live specDigest diverged from the frozen digest"
    );

    let live_bytes = canonical_spec_json(&spec);
    let frozen_bytes = cjson::emit_canonical(&expected);
    assert_eq!(
        live_bytes, frozen_bytes,
        "{file}: live canonical spec bytes diverged from the frozen vector"
    );
    spec
}

/// Compiles a refusal vector and proves the refusal carries the exact frozen code.
fn prove_refusal_vector(file: &str, code: RefusalCode) {
    let vector = load_vector(file);
    let frozen = vector
        .refusal_code
        .unwrap_or_else(|| panic!("{file}: refusal vector lacks a frozen code"));
    assert_eq!(
        frozen,
        code.as_str(),
        "{file}: the vector file and this test disagree on the refusal code"
    );
    match compile_plan_json(&vector.plan_text, vector.abi_level) {
        Ok(_) => panic!("{file}: compiled a plan the contract says must be refused"),
        Err(refusal) => assert_eq!(
            refusal.code.as_str(),
            code.as_str(),
            "{file}: refused with the wrong code ({})",
            refusal
        ),
    }
}

fn rule_paths(spec: &LandlockRulesetSpec) -> Vec<&str> {
    spec.path_beneath.iter().map(|r| r.path.as_str()).collect()
}

fn rights_of<'s>(spec: &'s LandlockRulesetSpec, path: &str) -> Vec<&'s str> {
    let rule = spec
        .path_beneath
        .iter()
        .find(|r| r.path == path)
        .unwrap_or_else(|| panic!("no rule for {path}"));
    rule.rights.iter().map(|r| r.name()).collect()
}

// --- one test per golden vector: the ok arm ---------------------------------
// If the compiler dropped a grant, invented one, mis-sorted, mis-masked, or
// digested differently, the live bytes would not equal the frozen bytes.

/// Wrong-implementation failure: any rule emitted for an all-empty plan, a wrong
/// handled mask, or missing constant obligations changes the frozen bytes.
#[test]
fn vector_empty_plan_abi4() {
    let spec = prove_ok_vector("01-empty-plan-abi4.json");
    assert_eq!(spec.path_beneath.len(), 0, "an empty plan grants nothing");
    assert!(
        !spec.handled_access_fs.is_empty(),
        "deny-by-default requires a non-empty handled mask even with zero rules"
    );
}

/// Wrong-implementation failure: a rule for the `none` file or the denied symlink
/// (deny->allow inversion), a missing read rule, or non-TS-compatible UTF-8
/// canonicalization (the naïve path) all diverge from the frozen bytes.
#[test]
fn vector_read_only_corpus_abi4() {
    let spec = prove_ok_vector("02-read-only-corpus-abi4.json");
    assert_eq!(spec.path_beneath.len(), 7, "4 read files + 3 listable dirs");
    let paths = rule_paths(&spec);
    assert!(!paths.contains(&"ledger/contact-sheet.rn"), "none must compile to NO rule");
    assert!(!paths.contains(&"docs/link.md"), "denied symlinks must compile to NO rule");
}

/// Wrong-implementation failure: missing creation-family rights on the write
/// subtree, truncate/refer omitted at ABI 4, or execute/device rights invented
/// anywhere — every case changes the frozen bytes.
#[test]
fn vector_write_subtree_abi4() {
    let spec = prove_ok_vector("03-write-subtree-abi4.json");
    assert_eq!(spec.path_beneath.len(), 7, "4 files + dirs {{out, out/meta, src}}");
    let out_rights = rights_of(&spec, "out");
    for needed in ["make_reg", "make_dir", "remove_file", "write_file", "refer", "truncate"] {
        assert!(out_rights.contains(&needed), "write subtree lacks {needed}");
    }
    assert!(!out_rights.contains(&"execute"), "exec is never plan-granted");
    assert!(!out_rights.contains(&"make_char"), "device nodes are never plan-granted");
}

/// The wall's first scope set in miniature. Wrong-implementation failure: any
/// rule naming the ledger path is the P12 deny->allow inversion, frozen out.
#[test]
fn vector_first_scope_set_abi4() {
    let spec = prove_ok_vector("04-first-scope-set-abi4.json");
    assert_eq!(spec.path_beneath.len(), 11, "4 granted files + 7 dirs");
    assert!(
        !rule_paths(&spec).contains(&"state/ledger/root-ledger.rn"),
        "the ledger prohibition must survive compilation"
    );
}

/// Wrong-implementation failure: refer or truncate appearing at ABI 1 (a right
/// the kernel would reject whole-cloth at restrict time), or the refusal to
/// report the narrowed refer grant, diverges from frozen bytes.
#[test]
fn vector_write_subtree_abi1() {
    let spec = prove_ok_vector("05-write-subtree-abi1.json");
    let out_rights = rights_of(&spec, "out");
    assert!(!out_rights.contains(&"refer"), "refer is ABI 2");
    assert!(!out_rights.contains(&"truncate"), "truncate is ABI 3");
    assert!(spec.handled_access_net.is_empty(), "net scoping is ABI 4");
}

/// Wrong-implementation failure: refer masked out at ABI 2 or truncate leaked in.
#[test]
fn vector_write_subtree_abi2() {
    let spec = prove_ok_vector("06-write-subtree-abi2.json");
    let out_rights = rights_of(&spec, "out");
    assert!(out_rights.contains(&"refer"), "refer is expressible from ABI 2");
    assert!(!out_rights.contains(&"truncate"), "truncate is ABI 3");
}

/// Wrong-implementation failure: truncate masked out at ABI 3, or net handled
/// below ABI 4.
#[test]
fn vector_write_subtree_abi3() {
    let spec = prove_ok_vector("07-write-subtree-abi3.json");
    let out_rights = rights_of(&spec, "out");
    assert!(out_rights.contains(&"truncate"), "truncate is expressible from ABI 3");
    assert!(spec.handled_access_net.is_empty(), "net scoping is ABI 4");
    assert!(
        spec.unmet_obligations.iter().any(|o| o.class == "net-tcp-scoping"),
        "the ABI-3 net gap must be reported, not omitted"
    );
}

// --- one test per golden vector: the refusal arm ----------------------------
// {<The single most important property (wall contract ^compiler-projection,
// authority-model §3): what cannot be expressed is REFUSED, never dropped. A
// compiler that skipped the offending datum and returned Ok fails each of these;
// a compiler that refuses everything fails the ok vectors above and the repair
// test below. ^invariant>}

/// An absolute path can anchor outside the workspace: pass-through would widen.
#[test]
fn vector_refuse_absolute_path() {
    prove_refusal_vector("08-refuse-absolute-path.json", RefusalCode::NonCanonicalPath);
}

/// THE fail-closed pin: a predicate-carrying rule is exactly what Landlock cannot
/// express (path/right pairs only). Dropping the `when` clause would compile a
/// WIDER grant than the plan stated — deny becomes allow. Refused by closed keys.
#[test]
fn vector_refuse_predicate_decision() {
    prove_refusal_vector("09-refuse-predicate-decision.json", RefusalCode::UnknownKey);
}

/// A grant vocabulary this compiler does not know cannot be projected faithfully
/// in either direction — mapping it to `none` silently would hide plan corruption.
#[test]
fn vector_refuse_unknown_access() {
    prove_refusal_vector("10-refuse-unknown-access.json", RefusalCode::UnknownAccessLevel);
}

/// A `..` segment re-anchors the rule outside the granted subtree.
#[test]
fn vector_refuse_traversal_path() {
    prove_refusal_vector("11-refuse-traversal-path.json", RefusalCode::NonCanonicalPath);
}

/// Canonical order is enforced, not repaired: a re-sorted hostile plan would not
/// re-digest, so repair would mint a plan nobody signed.
#[test]
fn vector_refuse_unsorted_decisions() {
    prove_refusal_vector("12-refuse-unsorted-decisions.json", RefusalCode::NonCanonicalOrder);
}

/// Two decisions for one path: choosing either would silently override the other.
#[test]
fn vector_refuse_duplicate_decision() {
    prove_refusal_vector("13-refuse-duplicate-decision.json", RefusalCode::DuplicatePath);
}

/// The digest seam: a plan whose four grant fields do not re-digest to its own
/// `planDigest` was corrupted or forged somewhere between authorities.
#[test]
fn vector_refuse_plan_digest_mismatch() {
    prove_refusal_vector("14-refuse-plan-digest-mismatch.json", RefusalCode::PlanDigestMismatch);
}

/// No enumerated universe produces a dot-led segment (the M3 walk skips them), so
/// a plan naming `.git/...` was not produced by `planFromUniverse` — and `.git`
/// is the git-history escape channel the battery proves stays shut.
#[test]
fn vector_refuse_dot_segment_path() {
    prove_refusal_vector("15-refuse-dot-segment-path.json", RefusalCode::DotSegmentPath);
}

/// An ABI level this compiler never ruled on: projecting by guess could widen.
#[test]
fn vector_refuse_unknown_abi() {
    prove_refusal_vector("16-refuse-unknown-abi.json", RefusalCode::UnsupportedAbi);
}

/// The deny->allow inversion pin at the top level: a future `denySubtrees` field
/// ignored by an old compiler would compile a ruleset WITHOUT the denial the plan
/// expressed. Closed key set makes that impossible.
#[test]
fn vector_refuse_unknown_plan_key() {
    prove_refusal_vector("17-refuse-unknown-plan-key.json", RefusalCode::UnknownKey);
}

// --- the law rows ------------------------------------------------------------

/// DETERMINISM: the same plan + ABI produces the same canonical bytes, twice, and
/// those bytes are the frozen vector's. Fails on any map/hash iteration order
/// leak, any timestamp, any randomness.
#[test]
fn determinism_same_plan_same_abi_same_bytes() {
    for file in ["03-write-subtree-abi4.json", "04-first-scope-set-abi4.json"] {
        let vector = load_vector(file);
        let first = compile_plan_json(&vector.plan_text, vector.abi_level)
            .unwrap_or_else(|refusal| panic!("{file}: {refusal}"));
        let second = compile_plan_json(&vector.plan_text, vector.abi_level)
            .unwrap_or_else(|refusal| panic!("{file}: {refusal}"));
        assert_eq!(
            canonical_spec_json(&first),
            canonical_spec_json(&second),
            "{file}: two identical compilations produced different bytes"
        );
        let frozen = cjson::emit_canonical(&vector.expected.expect("frozen expected"));
        assert_eq!(canonical_spec_json(&first), frozen, "{file}: live != frozen");
    }
}

/// ABI PROJECTION MASKING is not a no-op: one plan compiled at ABI 1/2/3/4 yields
/// four PAIRWISE-DISTINCT byte strings, and each adjacent step differs by exactly
/// the contractual capability (refer at 2, truncate at 3, tcp handling at 4).
/// Fails on a masking pass that filters nothing, and on one that filters the
/// wrong right.
#[test]
fn abi_projection_masking_is_not_a_no_op() {
    let files = [
        "05-write-subtree-abi1.json",
        "06-write-subtree-abi2.json",
        "07-write-subtree-abi3.json",
        "03-write-subtree-abi4.json",
    ];
    let specs: Vec<LandlockRulesetSpec> = files
        .iter()
        .map(|file| {
            let vector = load_vector(file);
            compile_plan_json(&vector.plan_text, vector.abi_level)
                .unwrap_or_else(|refusal| panic!("{file}: {refusal}"))
        })
        .collect();

    let bytes: Vec<String> = specs.iter().map(canonical_spec_json).collect();
    for i in 0..bytes.len() {
        for j in (i + 1)..bytes.len() {
            assert_ne!(
                bytes[i], bytes[j],
                "masking was a no-op between {} and {}",
                files[i], files[j]
            );
        }
    }

    let handled_names = |spec: &LandlockRulesetSpec| -> BTreeSet<&str> {
        spec.handled_access_fs.iter().map(|r| r.name()).collect()
    };
    let h1 = handled_names(&specs[0]);
    let h2 = handled_names(&specs[1]);
    let h3 = handled_names(&specs[2]);
    let h4 = handled_names(&specs[3]);
    // ABI 1 -> 2 differs by exactly `refer` in the handled fs mask.
    let d12: Vec<&&str> = h2.difference(&h1).collect();
    assert_eq!(d12, vec![&"refer"], "ABI 2 must add exactly refer");
    // ABI 2 -> 3 differs by exactly `truncate`.
    let d23: Vec<&&str> = h3.difference(&h2).collect();
    assert_eq!(d23, vec![&"truncate"], "ABI 3 must add exactly truncate");
    // ABI 3 -> 4: fs identical, net handling appears.
    assert_eq!(h3, h4, "ABI 4 adds no fs right");
    assert!(specs[2].handled_access_net.is_empty() && !specs[3].handled_access_net.is_empty());
    let net: Vec<&str> = specs[3].handled_access_net.iter().map(|r| r.name()).collect();
    assert_eq!(net, vec!["bind_tcp", "connect_tcp"]);

    // The narrowed grants are REPORTED, never silent: obligations shrink as the
    // ABI grows, and the constant classes never vanish.
    let classes = |spec: &LandlockRulesetSpec| -> Vec<&str> {
        spec.unmet_obligations.iter().map(|o| o.class).collect()
    };
    assert_eq!(
        classes(&specs[0]),
        vec![
            "net-tcp-scoping",
            "proc-visibility",
            "refer-grant-inexpressible",
            "signal-scoping",
            "truncate-mediation"
        ]
    );
    assert_eq!(
        classes(&specs[2]),
        vec!["net-tcp-scoping", "proc-visibility", "signal-scoping"]
    );
    assert_eq!(classes(&specs[3]), vec!["proc-visibility", "signal-scoping"]);
}

/// The vector directory holds exactly the files this suite proves — an
/// added-but-untested vector (or a deleted one) is a failure, not a silent gap.
#[test]
fn vector_sweep_is_exhaustive() {
    let mut found: Vec<String> = fs::read_dir(vectors_dir())
        .expect("vectors dir")
        .map(|entry| entry.expect("dirent").file_name().to_string_lossy().into_owned())
        .collect();
    found.sort();
    let pinned = [
        "01-empty-plan-abi4.json",
        "02-read-only-corpus-abi4.json",
        "03-write-subtree-abi4.json",
        "04-first-scope-set-abi4.json",
        "05-write-subtree-abi1.json",
        "06-write-subtree-abi2.json",
        "07-write-subtree-abi3.json",
        "08-refuse-absolute-path.json",
        "09-refuse-predicate-decision.json",
        "10-refuse-unknown-access.json",
        "11-refuse-traversal-path.json",
        "12-refuse-unsorted-decisions.json",
        "13-refuse-duplicate-decision.json",
        "14-refuse-plan-digest-mismatch.json",
        "15-refuse-dot-segment-path.json",
        "16-refuse-unknown-abi.json",
        "17-refuse-unknown-plan-key.json",
    ];
    assert_eq!(found, pinned, "vectors/compile drifted from the proven set");
}

/// NO SILENT DROP, NO SILENT WIDEN: for every ok vector, every read/write
/// decision and every named directory appears as exactly one rule; every `none`
/// decision and every denied symlink appears as NO rule; and no rule exists that
/// the plan did not name. Rule counts are pinned exactly-N per vector, so an
/// empty compilation cannot pass.
#[test]
fn every_grant_projected_and_only_grants() {
    let cases: [(&str, usize); 7] = [
        ("01-empty-plan-abi4.json", 0),
        ("02-read-only-corpus-abi4.json", 7),
        ("03-write-subtree-abi4.json", 7),
        ("04-first-scope-set-abi4.json", 11),
        ("05-write-subtree-abi1.json", 7),
        ("06-write-subtree-abi2.json", 7),
        ("07-write-subtree-abi3.json", 7),
    ];
    for (file, rule_count) in cases {
        let vector = load_vector(file);
        let plan = cjson::parse(&vector.plan_text).expect("plan JSON");
        let spec = compile_plan_json(&vector.plan_text, vector.abi_level)
            .unwrap_or_else(|refusal| panic!("{file}: {refusal}"));
        assert_eq!(spec.path_beneath.len(), rule_count, "{file}: rule count drifted");

        let decisions = plan.get("decisions").and_then(Json::as_arr).expect("decisions");
        let mut granted: BTreeSet<String> = BTreeSet::new();
        for decision in decisions {
            let path = decision.get("path").and_then(Json::as_str).expect("path").to_owned();
            let access = decision.get("access").and_then(Json::as_str).expect("access");
            let rule = spec.path_beneath.iter().find(|r| r.path == path);
            match access {
                "none" => assert!(rule.is_none(), "{file}: none-decision {path} got a rule"),
                _ => {
                    let rule = rule.unwrap_or_else(|| panic!("{file}: grant {path} dropped"));
                    assert_eq!(rule.kind, ResourceKind::File, "{file}: {path} kind");
                    granted.insert(path);
                }
            }
        }
        for key in ["writeSubtrees", "listableDirs"] {
            for dir in plan.get(key).and_then(Json::as_arr).expect(key) {
                let path = dir.as_str().expect("dir path").to_owned();
                let rule = spec
                    .path_beneath
                    .iter()
                    .find(|r| r.path == path)
                    .unwrap_or_else(|| panic!("{file}: dir grant {path} dropped"));
                assert_eq!(rule.kind, ResourceKind::Directory, "{file}: {path} kind");
                granted.insert(path);
            }
        }
        for symlink in plan.get("deniedSymlinks").and_then(Json::as_arr).expect("symlinks") {
            let path = symlink.as_str().expect("symlink path");
            assert!(
                !spec.path_beneath.iter().any(|r| r.path == path),
                "{file}: denied symlink {path} got a rule"
            );
        }
        // The reverse inclusion: no rule the plan did not name.
        for rule in &spec.path_beneath {
            assert!(
                granted.contains(&rule.path),
                "{file}: rule for {} was never granted by the plan (silent widening)",
                rule.path
            );
        }
    }
}

/// Each refusal is caused by its NAMED defect: the same plan with only that
/// defect repaired compiles Ok. Kills the degenerate compiler that refuses
/// everything (its dual — accept everything — dies on the refusal vectors).
#[test]
fn refusal_vectors_repair_to_ok() {
    // 10: access "execute" -> "read".
    let repaired = GroundingPlan {
        decisions: vec![ResourceDecision { path: "src/app.ts".into(), access: AccessLevel::Read }],
        write_subtrees: vec![],
        listable_dirs: vec!["src".into()],
        denied_symlinks: vec![],
        plan_digest: String::new(),
    };
    let repaired = GroundingPlan { plan_digest: plan_digest_of(&repaired), ..repaired };
    compile_plan(&repaired, harkness_policy::AbiLevel::L4)
        .expect("the unknown-access refusal must vanish once the access is known");

    // 12: decisions re-sorted.
    let repaired = GroundingPlan {
        decisions: vec![
            ResourceDecision { path: "src/a.ts".into(), access: AccessLevel::Read },
            ResourceDecision { path: "src/b.ts".into(), access: AccessLevel::Read },
        ],
        write_subtrees: vec![],
        listable_dirs: vec!["src".into()],
        denied_symlinks: vec![],
        plan_digest: String::new(),
    };
    let repaired = GroundingPlan { plan_digest: plan_digest_of(&repaired), ..repaired };
    compile_plan(&repaired, harkness_policy::AbiLevel::L4)
        .expect("the order refusal must vanish once the list is canonical");

    // 14: the digest corrected to the true digest of the same four fields.
    let vector = load_vector("14-refuse-plan-digest-mismatch.json");
    let true_digest = "5da8410461066f7d577a0e0f584f76427e56597ccaf52349cbc9892ce35b9af7";
    let repaired_text = vector.plan_text.replace(
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        true_digest,
    );
    compile_plan_json(&repaired_text, 4)
        .expect("the digest refusal must vanish once the digest is true");

    // 16: the same empty plan at ABI 4 instead of 7 (and 0 and 5 still refuse).
    let vector = load_vector("16-refuse-unknown-abi.json");
    compile_plan_json(&vector.plan_text, 4).expect("ABI 4 must compile the empty plan");
    for bad in [0, 5] {
        let refusal = compile_plan_json(&vector.plan_text, bad)
            .expect_err("out-of-range ABI must refuse");
        assert_eq!(refusal.code, RefusalCode::UnsupportedAbi);
    }
}

/// Cross-field contradictions no `planFromUniverse` output can carry are refused
/// — and BEFORE the digest check, so a forger cannot learn digests from the
/// refusal order. Fails if coherence is unchecked or checked after digesting.
#[test]
fn incoherent_plan_refused() {
    let dummy_digest = "0".repeat(64);

    // A path that is both a file decision and a directory grant.
    let both = GroundingPlan {
        decisions: vec![ResourceDecision { path: "out".into(), access: AccessLevel::Write }],
        write_subtrees: vec!["out".into()],
        listable_dirs: vec!["out".into()],
        denied_symlinks: vec![],
        plan_digest: dummy_digest.clone(),
    };
    let refusal = compile_plan(&both, harkness_policy::AbiLevel::L4).expect_err("must refuse");
    assert_eq!(refusal.code, RefusalCode::IncoherentPlan, "got {refusal}");

    // A write subtree that is not listable contradicts planFromUniverse
    // (all-write implies all>=read implies listable).
    let unlistable = GroundingPlan {
        decisions: vec![ResourceDecision { path: "out/a.js".into(), access: AccessLevel::Write }],
        write_subtrees: vec!["out".into()],
        listable_dirs: vec![],
        denied_symlinks: vec![],
        plan_digest: dummy_digest.clone(),
    };
    let refusal = compile_plan(&unlistable, harkness_policy::AbiLevel::L4).expect_err("must refuse");
    assert_eq!(refusal.code, RefusalCode::IncoherentPlan, "got {refusal}");

    // A denied symlink cannot simultaneously be a granted file.
    let symlink_file = GroundingPlan {
        decisions: vec![ResourceDecision { path: "src/link.ts".into(), access: AccessLevel::Read }],
        write_subtrees: vec![],
        listable_dirs: vec![],
        denied_symlinks: vec!["src/link.ts".into()],
        plan_digest: dummy_digest,
    };
    let refusal = compile_plan(&symlink_file, harkness_policy::AbiLevel::L4).expect_err("must refuse");
    assert_eq!(refusal.code, RefusalCode::IncoherentPlan, "got {refusal}");
}

// --- vector regeneration (deliberately ignored; never part of the gate) -------

/// Regenerates the `expected` field of every ok vector from the LIVE compiler,
/// pretty-printed. Run explicitly (`cargo test -- --ignored regen`), review the
/// diff, freeze. {<A regen is a contract change: the diff is the reviewable
/// artifact, and the normal suite proves live-vs-frozen — never regen-then-pass
/// in one motion. ^why>}
#[test]
#[ignore]
fn regen_expected_vectors() {
    let ok_files = [
        "01-empty-plan-abi4.json",
        "02-read-only-corpus-abi4.json",
        "03-write-subtree-abi4.json",
        "04-first-scope-set-abi4.json",
        "05-write-subtree-abi1.json",
        "06-write-subtree-abi2.json",
        "07-write-subtree-abi3.json",
    ];
    for file in ok_files {
        let path = vectors_dir().join(file);
        let text = fs::read_to_string(&path).expect("read vector");
        let parsed = cjson::parse(&text).expect("vector JSON");
        let mut entries: Vec<(String, Json)> = parsed.as_obj().expect("object").to_vec();
        let abi_level = parsed.get("abiLevel").and_then(Json::as_int).expect("abiLevel");
        let plan_text = cjson::emit_canonical(parsed.get("plan").expect("plan"));
        let spec = compile_plan_json(&plan_text, abi_level)
            .unwrap_or_else(|refusal| panic!("{file}: {refusal}"));
        let spec_json = harkness_policy::spec_to_json(&spec);
        entries.retain(|(key, _)| key != "expected");
        entries.push(("expected".to_owned(), spec_json));
        fs::write(&path, cjson::emit_pretty(&Json::Obj(entries))).expect("write vector");
    }
}
