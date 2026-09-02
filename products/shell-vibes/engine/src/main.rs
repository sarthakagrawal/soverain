#![forbid(unsafe_code)]

use std::{
    fs::{self, File},
    io::{self, Read, Write},
    path::{Component, Path, PathBuf},
    process::ExitCode,
};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[derive(Debug, Deserialize)]
#[serde(tag = "command", rename_all = "kebab-case")]
enum Request {
    Doctor,
    Preview {
        workspace: PathBuf,
        changes: Vec<FileChange>,
        capabilities: CapabilityManifest,
    },
    Apply {
        workspace: PathBuf,
        changes: Vec<FileChange>,
        capabilities: CapabilityManifest,
        candidate_digest: String,
        approved_digest: String,
        journal: PathBuf,
    },
    Undo {
        workspace: PathBuf,
        receipt: ApplyReceipt,
    },
    Recover {
        workspace: PathBuf,
        journal: PathBuf,
    },
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct FileChange {
    path: String,
    kind: ChangeKind,
    before_digest: Option<String>,
    after_digest: Option<String>,
    before_text: Option<String>,
    after_text: Option<String>,
    before_mode: Option<u32>,
    after_mode: Option<u32>,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
enum ChangeKind {
    Create,
    Modify,
    Delete,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct CapabilityManifest {
    schema: String,
    write_paths: Vec<String>,
    commands: Vec<CommandGrant>,
    refused: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct CommandGrant {
    executable: String,
    args: Vec<String>,
    cwd: String,
    timeout_seconds: u64,
    network: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ApplyReceipt {
    schema: String,
    status: String,
    candidate_digest: String,
    changes: Vec<FileChange>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Response<T: Serialize> {
    ok: bool,
    result: Option<T>,
    error: Option<String>,
}

fn digest(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

fn validate_digest(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn resolve_change_path(workspace: &Path, relative: &str) -> Result<PathBuf, String> {
    let candidate = Path::new(relative);
    if candidate.is_absolute() || relative.is_empty() {
        return Err(format!("path must be non-empty and relative: {relative:?}"));
    }
    if candidate.components().any(|component| !matches!(component, Component::Normal(_))) {
        return Err(format!("path contains an unsafe component: {relative}"));
    }
    let mut cursor = workspace.to_path_buf();
    for component in candidate.components() {
        cursor.push(component.as_os_str());
        if let Ok(metadata) = fs::symlink_metadata(&cursor) {
            if metadata.file_type().is_symlink() {
                return Err(format!("symlink traversal refused: {relative}"));
            }
            if cursor != workspace.join(candidate) && !metadata.is_dir() {
                return Err(format!("non-directory ancestor refused: {relative}"));
            }
        }
    }
    Ok(workspace.join(candidate))
}

fn mode(path: &Path) -> io::Result<u32> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        Ok(fs::metadata(path)?.permissions().mode() & 0o777)
    }
    #[cfg(not(unix))]
    {
        let _ = path;
        Ok(0o644)
    }
}

fn set_mode(path: &Path, value: u32) -> io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(value))
    }
    #[cfg(not(unix))]
    {
        let _ = (path, value);
        Ok(())
    }
}

fn current(path: &Path) -> Result<(Option<String>, Option<String>, Option<u32>), String> {
    if !path.exists() {
        return Ok((None, None, None));
    }
    let metadata = fs::metadata(path).map_err(|error| error.to_string())?;
    if !metadata.is_file() {
        return Err(format!("only ordinary files are supported: {}", path.display()));
    }
    let bytes = fs::read(path).map_err(|error| error.to_string())?;
    let text = String::from_utf8(bytes.clone()).map_err(|_| format!("binary file refused: {}", path.display()))?;
    Ok((Some(digest(&bytes)), Some(text), Some(mode(path).map_err(|error| error.to_string())?)))
}

fn validate_capabilities(changes: &[FileChange], manifest: &CapabilityManifest) -> Result<(), String> {
    if manifest.schema != "shell-vibes/capability-manifest@1" {
        return Err("unsupported capability manifest".to_string());
    }
    for change in changes {
        if !manifest.write_paths.contains(&change.path) {
            return Err(format!("undeclared write path: {}", change.path));
        }
    }
    if manifest.write_paths.len() != changes.len() {
        return Err("capability write paths must exactly match the change set".to_string());
    }
    for grant in &manifest.commands {
        if !Path::new(&grant.executable).is_absolute()
            || grant.args.iter().any(|arg| arg.contains(['\n', '\r', '\t']))
            || grant.cwd.starts_with('/')
            || grant.cwd.split('/').any(|part| part == "..")
            || grant.timeout_seconds == 0
            || grant.timeout_seconds > 600
            || grant.network
        {
            return Err(format!("unsafe command grant: {}", grant.executable));
        }
    }
    for required in ["network", "deploy", "push", "message", "database", "package-install"] {
        if !manifest.refused.iter().any(|item| item == required) {
            return Err(format!("capability manifest must explicitly refuse {required}"));
        }
    }
    Ok(())
}

fn validate_changes(workspace: &Path, changes: &[FileChange], manifest: &CapabilityManifest) -> Result<(), String> {
    let workspace = workspace.canonicalize().map_err(|error| format!("workspace unavailable: {error}"))?;
    validate_capabilities(changes, manifest)?;
    let mut seen = std::collections::BTreeSet::new();
    for change in changes {
        if !seen.insert(&change.path) {
            return Err(format!("duplicate change path: {}", change.path));
        }
        let path = resolve_change_path(&workspace, &change.path)?;
        let (actual_digest, actual_text, actual_mode) = current(&path)?;
        if actual_digest != change.before_digest || actual_text != change.before_text || actual_mode != change.before_mode {
            return Err(format!("stale or mismatched baseline: {}", change.path));
        }
        match change.kind {
            ChangeKind::Create if change.before_digest.is_some() || change.after_text.is_none() => return Err(format!("invalid create: {}", change.path)),
            ChangeKind::Modify if change.before_digest.is_none() || change.after_text.is_none() => return Err(format!("invalid modify: {}", change.path)),
            ChangeKind::Delete if change.before_digest.is_none() || change.after_text.is_some() => return Err(format!("invalid delete: {}", change.path)),
            _ => {}
        }
        if change.after_text.as_ref().map(|text| digest(text.as_bytes())) != change.after_digest {
            return Err(format!("after digest mismatch: {}", change.path));
        }
        if let Some(value) = change.before_digest.as_deref() {
            if !validate_digest(value) { return Err(format!("invalid before digest: {}", change.path)); }
        }
        if let Some(value) = change.after_digest.as_deref() {
            if !validate_digest(value) { return Err(format!("invalid after digest: {}", change.path)); }
        }
    }
    Ok(())
}

fn atomic_write(path: &Path, text: &str, file_mode: u32) -> Result<(), String> {
    let parent = path.parent().ok_or_else(|| "file has no parent".to_string())?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let temporary = parent.join(format!(".shell-vibes-{}-{}.tmp", std::process::id(), path.file_name().unwrap_or_default().to_string_lossy()));
    let mut file = File::create(&temporary).map_err(|error| error.to_string())?;
    file.write_all(text.as_bytes()).map_err(|error| error.to_string())?;
    file.sync_all().map_err(|error| error.to_string())?;
    set_mode(&temporary, file_mode).map_err(|error| error.to_string())?;
    fs::rename(&temporary, path).map_err(|error| error.to_string())
}

fn restore(workspace: &Path, change: &FileChange) -> Result<(), String> {
    let path = resolve_change_path(workspace, &change.path)?;
    match &change.before_text {
        Some(text) => atomic_write(&path, text, change.before_mode.unwrap_or(0o644)),
        None => {
            if path.exists() { fs::remove_file(path).map_err(|error| error.to_string())?; }
            Ok(())
        }
    }
}

fn apply_change(workspace: &Path, change: &FileChange) -> Result<(), String> {
    let path = resolve_change_path(workspace, &change.path)?;
    match &change.after_text {
        Some(text) => atomic_write(&path, text, change.after_mode.or(change.before_mode).unwrap_or(0o644)),
        None => fs::remove_file(path).map_err(|error| error.to_string()),
    }
}

fn write_json(path: &Path, value: &impl Serialize) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(value).map_err(|error| error.to_string())?;
    let text = String::from_utf8(bytes).map_err(|error| error.to_string())?;
    atomic_write(path, &text, 0o600)
}

fn recover(workspace: &Path, receipt: &ApplyReceipt) -> Result<(), String> {
    let canonical = workspace.canonicalize().map_err(|error| error.to_string())?;
    for change in receipt.changes.iter().rev() {
        let path = resolve_change_path(&canonical, &change.path)?;
        let (current_digest, _, _) = current(&path)?;
        if current_digest == change.before_digest { continue; }
        if current_digest != change.after_digest {
            return Err(format!("recovery conflict: {}", change.path));
        }
        restore(&canonical, change)?;
    }
    Ok(())
}

fn handle(request: Request) -> Result<serde_json::Value, String> {
    match request {
        Request::Doctor => Ok(serde_json::json!({
            "schema": "shell-vibes/engine-doctor@1",
            "version": env!("CARGO_PKG_VERSION"),
            "platform": std::env::consts::OS,
            "architecture": std::env::consts::ARCH,
            "unsafeCode": false,
            "privateMode": "privacy-not-certified",
            "closeout": "typed-local-files-only"
        })),
        Request::Preview { workspace, changes, capabilities } => {
            validate_changes(&workspace, &changes, &capabilities)?;
            Ok(serde_json::json!({"schema":"shell-vibes/engine-preview@1","valid":true,"changedPaths":changes.iter().map(|change| &change.path).collect::<Vec<_>>() }))
        }
        Request::Apply { workspace, changes, capabilities, candidate_digest, approved_digest, journal } => {
            if !validate_digest(&candidate_digest) || candidate_digest != approved_digest {
                return Err("approval does not bind the exact candidate".to_string());
            }
            validate_changes(&workspace, &changes, &capabilities)?;
            if journal.exists() {
                let prior: ApplyReceipt = serde_json::from_slice(&fs::read(&journal).map_err(|error| error.to_string())?).map_err(|error| error.to_string())?;
                if prior.status == "applying" { return Err("recovery-required: unfinished journal exists".to_string()); }
                return Err("apply replay refused: journal already exists".to_string());
            }
            let mut receipt = ApplyReceipt { schema: "shell-vibes/engine-receipt@1".to_string(), status: "applying".to_string(), candidate_digest, changes };
            write_json(&journal, &receipt)?;
            let canonical = workspace.canonicalize().map_err(|error| error.to_string())?;
            let mut applied = Vec::new();
            for change in &receipt.changes {
                if let Err(error) = apply_change(&canonical, change) {
                    for previous in applied.iter().rev() { let _ = restore(&canonical, previous); }
                    return Err(format!("apply failed and was rolled back: {error}"));
                }
                applied.push(change.clone());
            }
            receipt.status = "applied".to_string();
            write_json(&journal, &receipt)?;
            serde_json::to_value(receipt).map_err(|error| error.to_string())
        }
        Request::Undo { workspace, mut receipt } => {
            if receipt.status != "applied" { return Err("only an applied receipt can be undone".to_string()); }
            let canonical = workspace.canonicalize().map_err(|error| error.to_string())?;
            for change in receipt.changes.iter().rev() {
                let path = resolve_change_path(&canonical, &change.path)?;
                if current(&path)?.0 != change.after_digest { return Err(format!("undo conflict: {}", change.path)); }
                restore(&canonical, change)?;
            }
            receipt.status = "undone".to_string();
            serde_json::to_value(receipt).map_err(|error| error.to_string())
        }
        Request::Recover { workspace, journal } => {
            let mut receipt: ApplyReceipt = serde_json::from_slice(&fs::read(&journal).map_err(|error| error.to_string())?).map_err(|error| error.to_string())?;
            if receipt.status != "applying" { return Ok(serde_json::json!({"schema":"shell-vibes/recovery@1","status":"not-required"})); }
            recover(&workspace, &receipt)?;
            receipt.status = "recovered".to_string();
            write_json(&journal, &receipt)?;
            Ok(serde_json::json!({"schema":"shell-vibes/recovery@1","status":"recovered"}))
        }
    }
}

fn run() -> Result<serde_json::Value, String> {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input).map_err(|error| error.to_string())?;
    let request: Request = serde_json::from_str(&input).map_err(|error| format!("invalid request: {error}"))?;
    handle(request)
}

fn main() -> ExitCode {
    match run() {
        Ok(result) => {
            println!("{}", serde_json::to_string(&Response { ok: true, result: Some(result), error: None }).expect("response serializes"));
            ExitCode::SUCCESS
        }
        Err(error) => {
            println!("{}", serde_json::to_string(&Response::<serde_json::Value> { ok: false, result: None, error: Some(error) }).expect("response serializes"));
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temporary(name: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("shell-vibes-{name}-{}", SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir_all(&path).unwrap();
        path
    }

    fn manifest(path: &str) -> CapabilityManifest {
        CapabilityManifest { schema: "shell-vibes/capability-manifest@1".to_string(), write_paths: vec![path.to_string()], commands: vec![], refused: ["network","deploy","push","message","database","package-install"].map(str::to_string).to_vec() }
    }

    #[test]
    fn applies_and_undoes_exact_file_without_touching_unrelated_dirty_state() {
        let root = temporary("apply");
        fs::write(root.join("a.txt"), "before\n").unwrap();
        fs::write(root.join("dirty.txt"), "mine\n").unwrap();
        let change = FileChange { path:"a.txt".to_string(), kind:ChangeKind::Modify, before_digest:Some(digest(b"before\n")), after_digest:Some(digest(b"after\n")), before_text:Some("before\n".to_string()), after_text:Some("after\n".to_string()), before_mode:Some(mode(&root.join("a.txt")).unwrap()), after_mode:Some(0o644) };
        let receipt_value = handle(Request::Apply { workspace:root.clone(), changes:vec![change], capabilities:manifest("a.txt"), candidate_digest:"a".repeat(64), approved_digest:"a".repeat(64), journal:root.join("journal.json") }).unwrap();
        assert_eq!(fs::read_to_string(root.join("a.txt")).unwrap(), "after\n");
        assert_eq!(fs::read_to_string(root.join("dirty.txt")).unwrap(), "mine\n");
        let receipt: ApplyReceipt = serde_json::from_value(receipt_value).unwrap();
        handle(Request::Undo { workspace:root.clone(), receipt }).unwrap();
        assert_eq!(fs::read_to_string(root.join("a.txt")).unwrap(), "before\n");
        assert_eq!(fs::read_to_string(root.join("dirty.txt")).unwrap(), "mine\n");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn refuses_stale_files_path_escape_and_replay() {
        let root = temporary("refuse");
        fs::write(root.join("a.txt"), "changed\n").unwrap();
        let stale = FileChange { path:"a.txt".to_string(), kind:ChangeKind::Modify, before_digest:Some(digest(b"before\n")), after_digest:Some(digest(b"after\n")), before_text:Some("before\n".to_string()), after_text:Some("after\n".to_string()), before_mode:Some(mode(&root.join("a.txt")).unwrap()), after_mode:Some(0o644) };
        assert!(validate_changes(&root, &[stale], &manifest("a.txt")).unwrap_err().contains("stale"));
        assert!(resolve_change_path(&root, "../escape").unwrap_err().contains("unsafe"));
        fs::write(root.join("a.txt"), "before\n").unwrap();
        let change = FileChange { path:"a.txt".to_string(), kind:ChangeKind::Modify, before_digest:Some(digest(b"before\n")), after_digest:Some(digest(b"after\n")), before_text:Some("before\n".to_string()), after_text:Some("after\n".to_string()), before_mode:Some(mode(&root.join("a.txt")).unwrap()), after_mode:Some(0o644) };
        let journal = root.join("journal.json");
        handle(Request::Apply { workspace:root.clone(), changes:vec![change.clone()], capabilities:manifest("a.txt"), candidate_digest:"a".repeat(64), approved_digest:"a".repeat(64), journal:journal.clone() }).unwrap();
        let replay = handle(Request::Apply { workspace:root.clone(), changes:vec![change], capabilities:manifest("a.txt"), candidate_digest:"a".repeat(64), approved_digest:"a".repeat(64), journal }).unwrap_err();
        assert!(replay.contains("replay") || replay.contains("stale"));
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlink_traversal() {
        use std::os::unix::fs::symlink;
        let root = temporary("symlink");
        let outside = temporary("outside");
        symlink(&outside, root.join("link")).unwrap();
        assert!(resolve_change_path(&root, "link/file.txt").unwrap_err().contains("symlink"));
        fs::remove_dir_all(root).unwrap(); fs::remove_dir_all(outside).unwrap();
    }
}
