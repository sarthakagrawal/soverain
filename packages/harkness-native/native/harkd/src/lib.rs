#![forbid(unsafe_code)]
//! {<harkd is the independent OS-side twin of LocalBroker: hostile canonical
//! bytes, an authenticated workspace, and a live filesystem snapshot are the
//! only inputs from which it derives a plan and launcher spec. ^contract
//! ^invariant>}
//!
//! {<W4 is deliberately one-shot. It emits a spec and never constructs a
//! launcher process; the W5 caller that constructs launcher argv owns the
//! mandatory explicit `--user` binding. The live seam test supplies it even
//! when the service process is already non-root. ^decision>}
//!
//! {<A kernel-denied child produces no W4 audit record because harkd never
//! supervises children. W5 owns the denial-record producer before wall §6 can
//! claim `denyRecorded === true`; W4 proves only the kernel outcome. ^decision
//! ^risk>}
//!
//! {<Principal context does not affect definition decoding, workspace identity,
//! planning, ABI projection, or spec bytes. The pinned first-increment CLI
//! therefore carries no principal flag; W5's supervisory audit envelope owns
//! the principal binding before it records or launches anything. ^decision>}

use std::path::{Path, PathBuf};

pub use harkness_policy::{GroundingPlan, LandlockRulesetSpec};

mod decoder;
mod ground;
mod planner;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RefusalClass {
    Cli,
    MalformedDefinition,
    UnknownKey,
    SchemaVersion,
    NonCanonicalOrder,
    NonCanonicalEncoding,
    DefinitionDigestMismatch,
    Scope,
    Workspace,
    Universe,
    Probe,
    Policy,
    EmitIo,
}

impl RefusalClass {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Cli => "cli",
            Self::MalformedDefinition => "malformed-definition",
            Self::UnknownKey => "unknown-key",
            Self::SchemaVersion => "schema-version",
            Self::NonCanonicalOrder => "non-canonical-order",
            Self::NonCanonicalEncoding => "non-canonical-encoding",
            Self::DefinitionDigestMismatch => "definition-digest-mismatch",
            Self::Scope => "scope",
            Self::Workspace => "workspace",
            Self::Universe => "universe",
            Self::Probe => "probe",
            Self::Policy => "policy",
            Self::EmitIo => "emit-io",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Refusal {
    pub class: RefusalClass,
    pub detail: String,
}

impl Refusal {
    pub fn new(class: RefusalClass, detail: impl Into<String>) -> Self {
        Self { class, detail: detail.into() }
    }
}

impl std::fmt::Display for Refusal {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "harkd-refusal: {}: {}", self.class.as_str(), self.detail)
    }
}

impl std::error::Error for Refusal {}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Scalar {
    Null,
    Text(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Rule {
    Always,
    Never,
    Eq { field: String, value: Scalar },
    In { field: String, values: Vec<Scalar> },
    Has { field: String, value: String },
    All(Vec<Rule>),
    Any(Vec<Rule>),
    Not(Box<Rule>),
    Glob { field: String, pattern: String },
    Prefix { field: String, value: String },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Form {
    Atom { noun: String, rule: Rule, guidance: String },
    All(Vec<Form>),
    Any(Vec<Form>),
    Not(Box<Form>),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DecodedDefinition {
    pub form: Form,
    pub policy_digest: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ResourceKind {
    File,
    Directory,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResourceEntry {
    pub path: String,
    pub kind: ResourceKind,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResourceUniverse {
    pub entries: Vec<ResourceEntry>,
    pub denied_symlinks: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkspaceIdentity {
    pub id: String,
    pub canonical_root: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GroundedSpec {
    pub policy_digest: String,
    pub workspace: WorkspaceIdentity,
    pub universe: ResourceUniverse,
    pub plan: GroundingPlan,
    pub spec: LandlockRulesetSpec,
    pub canonical_spec_json: String,
}

pub use decoder::{decode_scope_definition, digest_definition};
pub use ground::{authenticate_workspace, enumerate_universe, ground_to_spec};
pub use planner::plan_from_universe;

fn cli(detail: impl Into<String>) -> Refusal {
    Refusal::new(RefusalClass::Cli, detail)
}

pub fn run_cli() -> Result<(), Refusal> {
    let args: Vec<String> = std::env::args_os()
        .skip(1)
        .map(|value| value.into_string().map_err(|_| cli("CLI contains non-UTF-8 bytes")))
        .collect::<Result<_, _>>()?;
    if args.first().map(String::as_str) != Some("ground") {
        return Err(cli("expected `ground` subcommand"));
    }
    let mut canonical = None;
    let mut workspace = None;
    let mut emit_spec = None;
    let mut index = 1;
    while index < args.len() {
        let flag = &args[index];
        index += 1;
        let value = args.get(index).ok_or_else(|| cli(format!("{flag} requires a value")))?;
        if value.is_empty() {
            return Err(cli(format!("{flag} value is empty")));
        }
        let slot = match flag.as_str() {
            "--canonical" => &mut canonical,
            "--workspace" => &mut workspace,
            "--emit-spec" => &mut emit_spec,
            _ => return Err(cli(format!("unknown harkd flag {flag:?}"))),
        };
        if slot.replace(value.clone()).is_some() {
            return Err(cli(format!("{flag} appears more than once")));
        }
        index += 1;
    }
    let canonical_path = PathBuf::from(canonical.ok_or_else(|| cli("missing --canonical"))?);
    let workspace_path = PathBuf::from(workspace.ok_or_else(|| cli("missing --workspace"))?);
    let emit_path = PathBuf::from(emit_spec.ok_or_else(|| cli("missing --emit-spec"))?);
    let bytes = std::fs::read(&canonical_path).map_err(|error| {
        Refusal::new(
            RefusalClass::EmitIo,
            format!("cannot read {}: {error}", canonical_path.display()),
        )
    })?;
    let text = std::str::from_utf8(&bytes).map_err(|error| {
        Refusal::new(RefusalClass::MalformedDefinition, format!("canonical bytes are not UTF-8: {error}"))
    })?;
    let grounded = ground_to_spec(text, Path::new(&workspace_path))?;
    std::fs::write(&emit_path, grounded.canonical_spec_json.as_bytes()).map_err(|error| {
        Refusal::new(
            RefusalClass::EmitIo,
            format!("cannot write {}: {error}", emit_path.display()),
        )
    })
}
