#![forbid(unsafe_code)]
//! {<Workspace authentication and universe enumeration are portable filesystem
//! operations. Linux-only probing stays inside harkness-probe, and harkd uses
//! only its cross-platform result type. ^invariant ^portability>}

use std::fs;
use std::path::{Component, Path, PathBuf};

use harkness_policy::compile::cjson::{self, Json};
use harkness_policy::{
    canonical_spec_json, compile_plan, sha256_hex, spec_to_json, FsRight, PathBeneathRule,
};
use harkness_probe::{probe, report_for};

use crate::decoder::decode_scope_definition;
use crate::planner::{evaluate_form, plan_from_universe};
use crate::{
    Form, GroundedSpec, Refusal, RefusalClass, ResourceEntry, ResourceKind, ResourceUniverse,
    WorkspaceIdentity,
};

fn refuse(class: RefusalClass, detail: impl Into<String>) -> Refusal {
    Refusal::new(class, detail)
}

fn lexical_absolute(path: &Path) -> Result<PathBuf, Refusal> {
    let joined = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir()
            .map_err(|error| refuse(RefusalClass::Workspace, format!("cannot read current directory: {error}")))?
            .join(path)
    };
    let mut normalized = PathBuf::new();
    for component in joined.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => { normalized.pop(); }
            Component::RootDir | Component::Prefix(_) | Component::Normal(_) => normalized.push(component.as_os_str()),
        }
    }
    Ok(normalized)
}

pub fn authenticate_workspace(root: &Path) -> Result<WorkspaceIdentity, Refusal> {
    let metadata = fs::symlink_metadata(root).map_err(|error| {
        refuse(RefusalClass::Workspace, format!("cannot inspect {}: {error}", root.display()))
    })?;
    if metadata.file_type().is_symlink() {
        return Err(refuse(RefusalClass::Workspace, "workspace root is a symlink"));
    }
    let canonical_root = fs::canonicalize(root).map_err(|error| {
        refuse(RefusalClass::Workspace, format!("cannot canonicalize {}: {error}", root.display()))
    })?;
    if canonical_root != lexical_absolute(root)? {
        return Err(refuse(RefusalClass::Workspace, "workspace root resolves through a symlink"));
    }
    if !canonical_root.is_dir() {
        return Err(refuse(RefusalClass::Workspace, "workspace root is not a directory"));
    }
    let text = canonical_root
        .to_str()
        .ok_or_else(|| refuse(RefusalClass::Workspace, "canonical workspace is not UTF-8"))?;
    Ok(WorkspaceIdentity {
        id: format!("ws:{}", sha256_hex(text.as_bytes())),
        canonical_root,
    })
}

fn walk(
    root: &Path,
    relative: &str,
    entries: &mut Vec<ResourceEntry>,
    denied: &mut Vec<String>,
) -> Result<(), Refusal> {
    let absolute = if relative.is_empty() { root.to_path_buf() } else { root.join(relative) };
    let directory = fs::read_dir(&absolute).map_err(|error| {
        refuse(RefusalClass::Universe, format!("cannot read {}: {error}", absolute.display()))
    })?;
    for held in directory {
        let held = held.map_err(|error| refuse(RefusalClass::Universe, format!("directory entry failed: {error}")))?;
        let name = held
            .file_name()
            .into_string()
            .map_err(|_| refuse(RefusalClass::Universe, "workspace entry is not UTF-8"))?;
        if name.starts_with('.') || name == "node_modules" { continue; }
        let path = if relative.is_empty() { name } else { format!("{relative}/{name}") };
        let kind = held.file_type().map_err(|error| {
            refuse(RefusalClass::Universe, format!("cannot inspect {path}: {error}"))
        })?;
        if kind.is_symlink() {
            denied.push(path);
        } else if kind.is_dir() {
            entries.push(ResourceEntry { path: path.clone(), kind: ResourceKind::Directory });
            walk(root, &path, entries, denied)?;
        } else if kind.is_file() {
            entries.push(ResourceEntry { path, kind: ResourceKind::File });
        }
    }
    Ok(())
}

pub fn enumerate_universe(workspace: &WorkspaceIdentity) -> Result<ResourceUniverse, Refusal> {
    let mut entries = Vec::new();
    let mut denied_symlinks = Vec::new();
    walk(&workspace.canonical_root, "", &mut entries, &mut denied_symlinks)?;
    entries.sort_by(|left, right| left.path.cmp(&right.path));
    denied_symlinks.sort();
    Ok(ResourceUniverse { entries, denied_symlinks })
}

fn recompute_spec_digest(spec: &mut harkness_policy::LandlockRulesetSpec) {
    let Json::Obj(mut entries) = spec_to_json(spec) else {
        unreachable!("W1 emits an object")
    };
    entries.retain(|(key, _)| key != "specDigest");
    spec.spec_digest = sha256_hex(cjson::emit_canonical(&Json::Obj(entries)).as_bytes());
}

fn add_exec_rules(
    spec: &mut harkness_policy::LandlockRulesetSpec,
    form: &Form,
    universe: &ResourceUniverse,
) -> Result<(), Refusal> {
    // {<Production dynamic-exec ruling: executable, ELF interpreter, and shared
    // library bytes are staged as ordinary files inside the authenticated
    // workspace (hard-link aliases are sufficient because Landlock grants the
    // underlying objects). The definition must admit `fs.read` for the closure
    // and `proc.exec` for each executable; W1 grants reads, while this
    // definition-derived pass adds only `execute`. No host runtime tree is
    // granted implicitly. ^decision ^hazard>}
    for entry in universe.entries.iter().filter(|entry| entry.kind == ResourceKind::File) {
        if !evaluate_form(form, "proc.exec", &entry.path)? { continue; }
        if let Some(rule) = spec.path_beneath.iter_mut().find(|rule| rule.path == entry.path) {
            if !rule.rights.contains(&FsRight::ReadFile) { rule.rights.push(FsRight::ReadFile); }
            if !rule.rights.contains(&FsRight::Execute) { rule.rights.push(FsRight::Execute); }
            rule.rights.sort_by_key(|right| right.name());
        } else {
            let mut rights = vec![FsRight::Execute, FsRight::ReadFile];
            rights.sort_by_key(|right| right.name());
            spec.path_beneath.push(PathBeneathRule {
                kind: harkness_policy::ResourceKind::File,
                path: entry.path.clone(),
                rights,
            });
        }
    }
    spec.path_beneath.sort_by(|left, right| left.path.cmp(&right.path));
    recompute_spec_digest(spec);
    Ok(())
}

pub fn ground_to_spec(canonical: &str, workspace_root: &Path) -> Result<GroundedSpec, Refusal> {
    let decoded = decode_scope_definition(canonical, None)?;
    let workspace = authenticate_workspace(workspace_root)?;
    let universe = enumerate_universe(&workspace)?;
    let plan = plan_from_universe(&decoded.form, &universe)?;
    let outcome = probe();
    let report = report_for(&outcome, !plan.write_subtrees.is_empty());
    let abi = report.effective.ok_or_else(|| {
        refuse(
            RefusalClass::Probe,
            format!("native enforcement unavailable: {}", report.unsupported_reason.unwrap_or("unknown")),
        )
    })?;
    // {<The raw box ABI is never compilation input. report_for records any raw
    // value above four and returns the clamped effective ABI consumed here.
    // ^invariant ^decision>}
    let mut spec = compile_plan(&plan, abi)
        .map_err(|error| refuse(RefusalClass::Policy, error.to_string()))?;
    add_exec_rules(&mut spec, &decoded.form, &universe)?;
    let emitted = canonical_spec_json(&spec);
    Ok(GroundedSpec {
        policy_digest: decoded.policy_digest,
        workspace,
        universe,
        plan,
        spec,
        canonical_spec_json: emitted,
    })
}
