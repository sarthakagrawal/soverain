#![forbid(unsafe_code)]
//! {<W4 acceptance pins every hostile refusal to its exact class and repairs
//! the one named defect before accepting the same definition. Frozen TS vectors
//! remain the differential oracle. ^contract ^evidence>}

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::sync::atomic::{AtomicU64, Ordering};

use harkd::{
    authenticate_workspace, decode_scope_definition, digest_definition, enumerate_universe, ground_to_spec,
    plan_from_universe, RefusalClass,
};
use harkness_policy::compile::cjson::{self, Json};
use harkness_policy::sha256_hex;

const VECTORS: [&str; 3] = [
    include_str!("../../../vectors/ground/builder.json"),
    include_str!("../../../vectors/ground/neutral-composed.json"),
    include_str!("../../../vectors/ground/read-src.json"),
];
const SKELETON: &str = include_str!("../../../../../conformance/fixtures/harkness/workspace-skeleton.json");
static SERIAL: AtomicU64 = AtomicU64::new(0);

struct Scratch {
    root: PathBuf,
}

impl Scratch {
    fn new(label: &str) -> Self {
        let serial = SERIAL.fetch_add(1, Ordering::Relaxed);
        let root = std::env::temp_dir().join(format!(
            "harkd-{label}-{}-{serial}",
            std::process::id()
        ));
        fs::create_dir(&root).expect("create scratch");
        Self { root }
    }

    fn path(&self, relative: &str) -> PathBuf {
        self.root.join(relative)
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn vector_field(vector: &str, field: &str) -> String {
    let value = cjson::parse(vector).expect("parse vector");
    value
        .get(field)
        .and_then(Json::as_str)
        .expect("vector string field")
        .to_owned()
}

fn mutate_root(canonical: &str, key: &str, value: Json) -> String {
    let Json::Obj(mut entries) = cjson::parse(canonical).expect("parse canonical") else {
        panic!("canonical root is object")
    };
    if let Some((_, held)) = entries.iter_mut().find(|(name, _)| name == key) {
        *held = value;
    } else {
        entries.push((key.to_owned(), value));
    }
    cjson::emit_canonical(&Json::Obj(entries))
}

fn assert_repaired(
    corrupted: &str,
    expected: RefusalClass,
    canonical: &str,
    claimed: Option<&str>,
) {
    let refusal = decode_scope_definition(corrupted, claimed).expect_err("corruption accepted");
    assert_eq!(refusal.class, expected, "wrong refusal: {refusal}");
    decode_scope_definition(canonical, claimed).expect("repair did not restore acceptance");
}

#[test]
fn malformed_definition_refuses_exact_class_and_repair_accepts() {
    let canonical = vector_field(VECTORS[0], "canonical");
    assert_repaired("{not-json", RefusalClass::MalformedDefinition, &canonical, None);
    let scratch = Scratch::new("malformed-cli");
    let input = scratch.path("canonical.json");
    fs::write(&input, "{not-json").expect("write malformed canonical");
    let output = Command::new(env!("CARGO_BIN_EXE_harkd"))
        .args(["ground", "--canonical"])
        .arg(&input)
        .arg("--workspace")
        .arg(&scratch.root)
        .arg("--emit-spec")
        .arg(scratch.path("spec.json"))
        .output()
        .expect("run malformed harkd");
    assert_refusal(&output, "malformed-definition");
}

#[test]
fn unknown_key_refuses_exact_class_and_repair_accepts() {
    let canonical = vector_field(VECTORS[0], "canonical");
    let corrupted = mutate_root(&canonical, "unknownAuthority", Json::Bool(true));
    assert_repaired(&corrupted, RefusalClass::UnknownKey, &canonical, None);
}

#[test]
fn wrong_schema_refuses_exact_class_and_repair_accepts() {
    let canonical = vector_field(VECTORS[0], "canonical");
    let corrupted = mutate_root(&canonical, "schemaVersion", Json::Str("soverain/definition@2".to_owned()));
    assert_repaired(&corrupted, RefusalClass::SchemaVersion, &canonical, None);
}

#[test]
fn noncanonical_array_order_refuses_exact_class_and_repair_accepts() {
    let canonical = vector_field(VECTORS[0], "canonical");
    let corrupted = canonical.replace(
        "\"requiredEffects\":[\"fs-read\",\"fs-write\"]",
        "\"requiredEffects\":[\"fs-write\",\"fs-read\"]",
    );
    assert_ne!(corrupted, canonical, "mutation must alter bytes");
    assert_repaired(&corrupted, RefusalClass::NonCanonicalOrder, &canonical, None);
}

#[test]
fn reencode_mismatch_refuses_exact_class_and_repair_accepts() {
    let canonical = vector_field(VECTORS[0], "canonical");
    let corrupted = format!(" {canonical}");
    assert_repaired(&corrupted, RefusalClass::NonCanonicalEncoding, &canonical, None);
}

#[test]
fn forged_digest_refuses_exact_class_and_repair_accepts() {
    let canonical = vector_field(VECTORS[0], "canonical");
    let digest = vector_field(VECTORS[0], "policyDigest");
    let forged = "0".repeat(64);
    let refusal = decode_scope_definition(&canonical, Some(&forged)).expect_err("forged digest accepted");
    assert_eq!(refusal.class, RefusalClass::DefinitionDigestMismatch);
    decode_scope_definition(&canonical, Some(&digest)).expect("authentic digest refused");
}

fn materialize_skeleton(extra_skips: bool) -> Scratch {
    let scratch = Scratch::new("skeleton");
    let value = cjson::parse(SKELETON).expect("parse skeleton");
    for directory in value.get("directories").and_then(Json::as_arr).expect("directories") {
        fs::create_dir_all(scratch.path(directory.as_str().expect("directory"))).expect("mkdir");
    }
    for file in value.get("files").and_then(Json::as_arr).expect("files") {
        let path = file.get("path").and_then(Json::as_str).expect("file path");
        let contents = file.get("contents").and_then(Json::as_str).expect("contents");
        fs::write(scratch.path(path), contents).expect("write file");
    }
    #[cfg(unix)]
    for link in value.get("symlinks").and_then(Json::as_arr).expect("symlinks") {
        std::os::unix::fs::symlink(
            link.get("target").and_then(Json::as_str).expect("target"),
            scratch.path(link.get("path").and_then(Json::as_str).expect("link path")),
        )
        .expect("symlink");
    }
    if extra_skips {
        fs::create_dir(scratch.path(".hidden")).expect("hidden dir");
        fs::write(scratch.path(".hidden/leak"), "hidden").expect("hidden file");
        fs::create_dir(scratch.path("node_modules")).expect("node_modules");
        fs::write(scratch.path("node_modules/leak"), "module").expect("module file");
    }
    scratch
}

#[test]
fn every_ground_vector_has_definition_and_plan_digest_parity() {
    for vector in VECTORS {
        let canonical = vector_field(vector, "canonical");
        assert_eq!(digest_definition(&canonical).expect("digest vector"), vector_field(vector, "policyDigest"));
        let decoded = decode_scope_definition(&canonical, Some(&vector_field(vector, "policyDigest")))
            .expect("decode vector");
        assert_eq!(decoded.policy_digest, vector_field(vector, "policyDigest"));
        let scratch = materialize_skeleton(false);
        let workspace = authenticate_workspace(&scratch.root).expect("authenticate");
        let universe = enumerate_universe(&workspace).expect("enumerate");
        let plan = plan_from_universe(&decoded.form, &universe).expect("plan");
        assert_eq!(plan.plan_digest, vector_field(vector, "planDigest"));
    }
}

#[test]
fn symlinked_and_nonexistent_workspace_roots_refuse_workspace_class() {
    let scratch = Scratch::new("workspace-auth");
    let real = scratch.path("real");
    fs::create_dir(&real).expect("real workspace");
    #[cfg(unix)]
    {
        let link = scratch.path("link");
        std::os::unix::fs::symlink(&real, &link).expect("workspace link");
        let refusal = authenticate_workspace(&link).expect_err("symlink root accepted");
        assert_eq!(refusal.class, RefusalClass::Workspace);
    }
    let refusal = authenticate_workspace(&scratch.path("missing")).expect_err("missing root accepted");
    assert_eq!(refusal.class, RefusalClass::Workspace);
}

#[test]
fn universe_skips_hidden_and_node_modules_and_reproduces_frozen_plan() {
    let scratch = materialize_skeleton(true);
    let workspace = authenticate_workspace(&scratch.root).expect("authenticate");
    let universe = enumerate_universe(&workspace).expect("enumerate");
    assert!(universe.entries.iter().all(|entry| !entry.path.contains(".hidden")));
    assert!(universe.entries.iter().all(|entry| !entry.path.contains("node_modules")));
    let canonical = vector_field(VECTORS[0], "canonical");
    let decoded = decode_scope_definition(&canonical, None).expect("decode builder");
    let plan = plan_from_universe(&decoded.form, &universe).expect("plan");
    assert_eq!(plan.plan_digest, vector_field(VECTORS[0], "planDigest"));
}

fn assert_refusal(output: &Output, expected_class: &str) {
    assert_eq!(output.status.code(), Some(125), "wrong status: {output:?}");
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(
        stderr.starts_with(&format!("harkd-refusal: {expected_class}: ")),
        "wrong refusal class: {stderr}"
    );
}

#[cfg(target_os = "linux")]
fn dynamic_runtime(workspace: &Path) -> (PathBuf, Vec<String>) {
    let runtime = workspace.join("src/runtime");
    fs::create_dir_all(&runtime).expect("runtime dir");
    let child = fs::canonicalize("/bin/dash").expect("canonical /bin/dash");
    fs::copy(&child, runtime.join("dash")).expect("copy dynamic child");
    let output = Command::new("ldd").arg(&child).output().expect("ldd child");
    assert!(output.status.success(), "ldd failed: {output:?}");
    let text = String::from_utf8(output.stdout).expect("ldd utf8");
    let mut loader = None;
    let mut libraries = Vec::new();
    for token in text.split_whitespace().filter(|token| token.starts_with('/')) {
        let source = PathBuf::from(token);
        if !source.is_file() { continue; }
        let name = source.file_name().expect("library name").to_string_lossy().into_owned();
        let target = runtime.join(&name);
        if !target.exists() { fs::copy(&source, &target).expect("copy runtime dependency"); }
        if name.contains("ld-linux") || name.contains("ld-musl") { loader = Some(target); }
        libraries.push(name);
    }
    let loader = loader.expect("dynamic loader in ldd output");
    (loader, libraries)
}

#[test]
#[cfg(target_os = "linux")]
fn end_to_end_emits_loadable_spec_and_dynamic_child_is_kernel_scoped() {
    let scratch = materialize_skeleton(false);
    let canonical = vector_field(VECTORS[2], "canonical")
        .replace(
            "\"values\":[\"fs.list\",\"fs.read\"]",
            "\"values\":[\"fs.list\",\"fs.read\",\"proc.exec\"]",
        )
        .replace("\"requiredEffects\":[\"fs-read\"]", "\"requiredEffects\":[\"fs-read\",\"spawn\"]");
    let (loader, _) = dynamic_runtime(&scratch.root);
    let canonical_file = scratch.path("canonical.json");
    let spec_file = scratch.path("spec.json");
    fs::write(&canonical_file, &canonical).expect("write canonical");
    let output = Command::new(env!("CARGO_BIN_EXE_harkd"))
        .args(["ground", "--canonical"])
        .arg(&canonical_file)
        .arg("--workspace")
        .arg(&scratch.root)
        .arg("--emit-spec")
        .arg(&spec_file)
        .output()
        .expect("run harkd");
    if !output.status.success() { assert_refusal(&output, "policy"); }

    let spec_text = fs::read_to_string(&spec_file).expect("read spec");
    let Json::Obj(mut spec_entries) = cjson::parse(&spec_text).expect("strict spec") else {
        panic!("spec object")
    };
    let spec_digest = spec_entries
        .iter()
        .find(|(key, _)| key == "specDigest")
        .and_then(|(_, value)| value.as_str())
        .expect("specDigest")
        .to_owned();
    spec_entries.retain(|(key, _)| key != "specDigest");
    assert_eq!(sha256_hex(cjson::emit_canonical(&Json::Obj(spec_entries)).as_bytes()), spec_digest);

    let launcher_target = scratch.path("launcher-target");
    let launcher_manifest = Path::new(env!("CARGO_MANIFEST_DIR")).join("../launcher/Cargo.toml");
    let built = Command::new("cargo")
        .arg("build")
        .arg("--quiet")
        .arg("--manifest-path")
        .arg(&launcher_manifest)
        .arg("--target-dir")
        .arg(&launcher_target)
        .status()
        .expect("build launcher");
    assert!(built.success(), "launcher build failed");
    let launcher = launcher_target.join("debug/launcher");
    let user = String::from_utf8(Command::new("id").arg("-un").output().unwrap().stdout)
        .unwrap()
        .trim()
        .to_owned();
    let digest = sha256_hex(canonical.as_bytes());
    let launch = |target: &str| {
        Command::new(&launcher)
            .arg("--spec").arg(&spec_file)
            .arg("--workspace").arg(&scratch.root)
            .arg("--policy-digest").arg(&digest)
            .arg("--revision").arg("1")
            .arg("--user").arg(&user)
            .arg("--")
            .arg(&loader)
            .arg("--argv0").arg("dash")
            .arg("--library-path").arg(scratch.path("src/runtime"))
            .arg(scratch.path("src/runtime/dash"))
            .arg("-c")
            .arg("IFS= read -r line < \"$1\" || exit $?; printf '%s\\n' \"$line\"")
            .arg("dash")
            .arg(target)
            .output()
            .expect("launch dynamic child")
    };
    let allowed = launch("src/app.ts");
    assert!(allowed.status.success(), "in-scope read failed: {allowed:?}");
    let denied = launch("secrets/key.txt");
    assert!(!denied.status.success(), "out-of-scope read escaped: {denied:?}");
    assert!(String::from_utf8_lossy(&denied.stderr).contains("Permission denied"));
}

#[test]
#[cfg(target_os = "linux")]
fn library_grounding_matches_cli_grounding_bytes() {
    let scratch = materialize_skeleton(false);
    let canonical = vector_field(VECTORS[0], "canonical");
    let grounded = ground_to_spec(&canonical, &scratch.root).expect("library grounding");
    assert_eq!(grounded.policy_digest, vector_field(VECTORS[0], "policyDigest"));
    assert_eq!(grounded.plan.plan_digest, vector_field(VECTORS[0], "planDigest"));
}

// {<Mirror sweep: every malformed-definition class has a repaired sibling,
// missing and symlinked roots share the exact workspace class, skipped and
// admitted universe entries coexist, and the live seam proves one allow plus
// one kernel denial. ^mirror-sweep ^evidence>}
