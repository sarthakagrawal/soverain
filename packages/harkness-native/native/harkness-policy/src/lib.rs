//! harkness-policy — the pure `GroundingPlan -> LandlockRulesetSpec` compiler.
//!
//! W1 of the Phase 0 wall (plans/phase0-wall-contract.rn §4; ADR-0032 build (a)).
//! This crate is the production compiler `harkd` (W4) and the launcher (W3) will
//! consume; today it is platform-independent data transformation, which is why it
//! compiles and tests on macOS while every enforcing artifact waits for a Landlock
//! kernel.
//!
//! {<Dual-authorship contract (wall contract §2 `^compiler-vectors`): this Rust
//! compiler's behaviour is frozen by the language-neutral JSON golden vectors in
//! `packages/harkness-native/vectors/compile/` — each `{plan, abiLevel} ->
//! expectedRulesetSpec` or `{plan, abiLevel} -> refusal`. `cargo test` proves the
//! live compiler against every frozen vector; a thin bun structural check can read
//! the same files. The vectors, not either implementation, are the reconciliation
//! surface. ^contract>}
//!
//! {<What this crate deliberately is NOT: the ABI probe (W2), the enforcing
//! launcher (W3), and the harkd daemon (W4) do not live here, and nothing here
//! performs IO or issues a syscall. On macOS the harkness stack remains advisory
//! and honestly labelled; this crate only prepares the Linux enforcement payload.
//! ^constraint>}
//!
//! `#![forbid(unsafe_code)]`: a pure compiler has no business with raw memory, and
//! the guarantee is machine-checked rather than promised.

#![forbid(unsafe_code)]

pub mod abi;
pub mod compile;

pub use abi::{
    handled_fs, handled_net, mask_fs, unmet_obligations, AbiLevel, FsRight, NetRight,
    UnmetObligation,
};
pub use compile::{
    canonical_spec_json, compile_plan, compile_plan_json, parse_plan, plan_digest_of,
    sha256_hex, spec_to_json, validate_plan, AccessLevel, GroundingPlan, LandlockRulesetSpec,
    NetRule, PathBeneathRule, Refusal, RefusalCode, ResourceDecision, ResourceKind,
    SCHEMA_VERSION,
};
