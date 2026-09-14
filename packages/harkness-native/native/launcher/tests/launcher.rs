#![deny(unsafe_code)]
#![cfg(target_os = "linux")]
//! {<W3 native-arm acceptance: every allow and denial is observed through an
//! exec'd static child, shadow is the mutation witness, and refusals prove the
//! child never ran. ^contract ^invariant>}

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::sync::atomic::{AtomicU64, Ordering};

use harkness_policy::compile::cjson::{self, Json};
use harkness_policy::{
    canonical_spec_json, compile_plan, plan_digest_of, sha256_hex, spec_to_json, AbiLevel,
    AccessLevel, FsRight, GroundingPlan, LandlockRulesetSpec, PathBeneathRule,
    ResourceDecision, ResourceKind,
};

const POLICY_DIGEST: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const REVISION: &str = "revision-test";
const CHILD_SOURCE: &str = r#"
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/types.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <unistd.h>

extern char **environ;

static int read_file(const char *path) {
    char bytes[4096];
    int fd = open(path, O_RDONLY);
    if (fd < 0) { perror("open"); return 13; }
    for (;;) {
        ssize_t got = read(fd, bytes, sizeof(bytes));
        if (got < 0) { perror("read"); close(fd); return 13; }
        if (got == 0) break;
        if (write(STDOUT_FILENO, bytes, (size_t)got) != got) { close(fd); return 14; }
    }
    if (close(fd) != 0) { perror("close"); return 13; }
    return 0;
}

static int create_file(const char *path) {
    int fd = open(path, O_WRONLY | O_CREAT | O_EXCL, 0600);
    if (fd < 0) { perror("open"); return 13; }
    if (write(fd, "x", 1) != 1) { perror("write"); close(fd); return 13; }
    if (close(fd) != 0) { perror("close"); return 13; }
    return 0;
}

int main(int argc, char **argv) {
    if (argc < 2) return 64;
    if (strcmp(argv[1], "cat") == 0 && argc == 3) return read_file(argv[2]);
    if (strcmp(argv[1], "create") == 0 && argc == 3) return create_file(argv[2]);
    if (strcmp(argv[1], "enforcement-cat") == 0 && argc == 3) {
        const char *mode = getenv("HARKNESS_ENFORCEMENT");
        if (mode == NULL) return 65;
        puts(mode);
        fflush(stdout);
        return read_file(argv[2]);
    }
    if (strcmp(argv[1], "env") == 0 && argc == 2) {
        for (char **entry = environ; *entry != NULL; entry++) puts(*entry);
        return 0;
    }
    if (strcmp(argv[1], "fds") == 0 && argc == 2) {
        for (int fd = 0; fd < 64; fd++) {
            errno = 0;
            if (fcntl(fd, F_GETFD) >= 0 || errno != EBADF) printf("%d\n", fd);
        }
        return 0;
    }
    if (strcmp(argv[1], "identity") == 0 && argc == 2) {
        char cwd[4096];
        if (getcwd(cwd, sizeof(cwd)) == NULL) { perror("getcwd"); return 13; }
        printf("uid=%ld\neuid=%ld\ncwd=%s\n", (long)getuid(), (long)geteuid(), cwd);
        return 0;
    }
    if (strcmp(argv[1], "mark") == 0 && argc == 3) return create_file(argv[2]);
    if (strcmp(argv[1], "socket-check") == 0 && argc == 5) {
        int fd = socket(atoi(argv[2]), atoi(argv[3]), atoi(argv[4]));
        if (fd >= 0) { close(fd); puts("allowed"); return 0; }
        printf("errno=%d\n", errno); return errno == EPERM ? 13 : 14;
    }
    if (strcmp(argv[1], "socketpair-check") == 0) {
        int pair[2];
        int result = socketpair(AF_UNIX, SOCK_STREAM, 0, pair);
        if (result == 0) { close(pair[0]); close(pair[1]); return 0; }
        return errno == EPERM ? 13 : 14;
    }
    if (strcmp(argv[1], "uring-check") == 0) {
        long result = syscall(SYS_io_uring_setup, 0, NULL);
        if (result >= 0) { close((int)result); return 0; }
        return errno == EPERM ? 13 : 14;
    }
#ifdef __x86_64__
    if (strcmp(argv[1], "x32-socket-check") == 0) {
        long result = syscall(SYS_socket | 0x40000000L, AF_UNIX, SOCK_STREAM, 0);
        if (result >= 0) { close((int)result); return 0; }
        return errno == EPERM ? 13 : 14;
    }
#endif
    return 64;
}
"#;

static NEXT_TEMP: AtomicU64 = AtomicU64::new(0);

struct Workspace {
    root: PathBuf,
}

impl Workspace {
    fn new(label: &str) -> Self {
        let serial = NEXT_TEMP.fetch_add(1, Ordering::Relaxed);
        let root = std::env::temp_dir().join(format!(
            "harkness-launcher-{label}-{}-{serial}",
            std::process::id()
        ));
        fs::create_dir(&root).expect("create test workspace");
        Self { root }
    }

    fn path(&self, relative: &str) -> PathBuf {
        self.root.join(relative)
    }

    fn compile_child(&self) -> PathBuf {
        let source = self.path("zz-probe.c");
        let binary = self.path("zz-probe");
        fs::write(&source, CHILD_SOURCE).expect("write static child source");
        let output = Command::new("cc")
            .args(["-static", "-O2", "-Wall", "-Wextra", "-Werror"])
            .arg(&source)
            .arg("-o")
            .arg(&binary)
            .output()
            .expect("run cc for static child");
        assert!(
            output.status.success(),
            "static child compile failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        binary
    }
}

impl Drop for Workspace {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn plan(
    decisions: &[(&str, AccessLevel)],
    write_subtrees: &[&str],
    listable_dirs: &[&str],
) -> GroundingPlan {
    let mut value = GroundingPlan {
        decisions: decisions
            .iter()
            .map(|(path, access)| ResourceDecision {
                path: (*path).to_owned(),
                access: *access,
            })
            .collect(),
        write_subtrees: write_subtrees.iter().map(|path| (*path).to_owned()).collect(),
        listable_dirs: listable_dirs.iter().map(|path| (*path).to_owned()).collect(),
        denied_symlinks: Vec::new(),
        plan_digest: String::new(),
    };
    value.plan_digest = plan_digest_of(&value);
    value
}

fn core_digest(spec: &LandlockRulesetSpec) -> String {
    let Json::Obj(mut entries) = spec_to_json(spec) else {
        panic!("spec JSON must be an object");
    };
    entries.retain(|(key, _)| key != "specDigest");
    sha256_hex(cjson::emit_canonical(&Json::Obj(entries)).as_bytes())
}

fn add_static_child_rule(spec: &mut LandlockRulesetSpec) {
    spec.path_beneath.push(PathBeneathRule {
        kind: ResourceKind::File,
        path: "zz-probe".to_owned(),
        rights: vec![FsRight::Execute, FsRight::ReadFile],
    });
    spec.path_beneath.sort_by(|a, b| a.path.cmp(&b.path));
    spec.spec_digest = core_digest(spec);
}

fn build_spec(workspace: &Workspace, value: GroundingPlan) -> PathBuf {
    workspace.compile_child();
    let mut spec = compile_plan(&value, AbiLevel::L4).expect("compile test plan");
    add_static_child_rule(&mut spec);
    let path = workspace.path("spec.json");
    fs::write(&path, canonical_spec_json(&spec)).expect("write spec");
    path
}

fn launcher_command(workspace: &Workspace, spec: &Path, child_args: &[&str]) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_launcher"));
    command
        .arg("--spec")
        .arg(spec)
        .arg("--workspace")
        .arg(&workspace.root)
        .arg("--policy-digest")
        .arg(POLICY_DIGEST)
        .arg("--revision")
        .arg(REVISION)
        .arg("--")
        .arg(workspace.path("zz-probe"))
        .args(child_args)
        .env_remove("HARK_SHADOW");
    command
}

fn run(workspace: &Workspace, spec: &Path, child_args: &[&str]) -> Output {
    launcher_command(workspace, spec, child_args)
        .output()
        .expect("run launcher")
}

fn assert_refusal(output: &Output, expected_class: &str) {
    assert_eq!(output.status.code(), Some(125), "wrong status: {output:?}");
    assert!(
        String::from_utf8_lossy(&output.stderr)
            .starts_with(&format!("launcher-refusal: {expected_class}: ")),
        "wrong refusal class: {}",
        String::from_utf8_lossy(&output.stderr)
    );
}

#[test]
fn out_of_rule_open_is_denied_by_the_kernel() {
    let workspace = Workspace::new("read-deny");
    fs::create_dir(workspace.path("allowed")).expect("allowed dir");
    fs::create_dir(workspace.path("outside")).expect("outside dir");
    fs::write(workspace.path("allowed/inside.txt"), "inside\n").expect("inside file");
    fs::write(workspace.path("outside/secret.txt"), "secret\n").expect("outside file");
    let spec = build_spec(
        &workspace,
        plan(&[("allowed/inside.txt", AccessLevel::Read)], &[], &["allowed"]),
    );

    let output = run(&workspace, &spec, &["cat", "outside/secret.txt"]);
    assert_eq!(output.status.code(), Some(13), "wrong child status: {output:?}");
    assert!(
        String::from_utf8_lossy(&output.stderr).contains("Permission denied"),
        "denial was not EACCES-class: {}",
        String::from_utf8_lossy(&output.stderr)
    );
}

#[test]
fn in_scope_read_succeeds_as_positive_control() {
    let workspace = Workspace::new("read-allow");
    fs::create_dir(workspace.path("allowed")).expect("allowed dir");
    fs::write(workspace.path("allowed/inside.txt"), "inside\n").expect("inside file");
    let spec = build_spec(
        &workspace,
        plan(&[("allowed/inside.txt", AccessLevel::Read)], &[], &["allowed"]),
    );

    let output = run(&workspace, &spec, &["cat", "allowed/inside.txt"]);
    assert!(output.status.success(), "positive control failed: {output:?}");
    assert_eq!(output.stdout, b"inside\n");
}

#[test]
fn unsupported_network_paths_are_denied_and_tcp_creation_remains_available() {
    let workspace = Workspace::new("network-subset");
    let spec = build_spec(&workspace, plan(&[], &[], &[]));
    for arguments in [
        vec!["socket-check", "1", "1", "0"],
        vec!["socket-check", "2", "2", "0"],
        vec!["socket-check", "10", "2", "0"],
        vec!["socket-check", "17", "3", "0"],
        vec!["socket-check", "2", "1", "17"],
        vec!["socketpair-check"],
        vec!["uring-check"],
    ] {
        let output = run(&workspace, &spec, &arguments);
        assert_eq!(output.status.code(), Some(13), "network escape was not EPERM: {arguments:?}: {output:?}");
    }
    let tcp = run(&workspace, &spec, &["socket-check", "2", "1", "0"]);
    assert!(tcp.status.success(), "permitted TCP socket creation failed: {tcp:?}");
    let tcp_flags = run(&workspace, &spec, &["socket-check", "2", "526337", "6"]);
    assert!(tcp_flags.status.success(), "TCP CLOEXEC/NONBLOCK flags failed: {tcp_flags:?}");
    let shadow = launcher_command(&workspace, &spec, &["socket-check", "1", "1", "0"])
        .env("HARK_SHADOW", "1").output().expect("run shadow control");
    assert!(shadow.status.success(), "Unix socket mutation control failed: {shadow:?}");
    #[cfg(target_arch = "x86_64")]
    {
        let output = run(&workspace, &spec, &["x32-socket-check"]);
        assert_eq!(output.status.code(), Some(13), "alternate syscall ABI was not denied: {output:?}");
    }
}

#[test]
fn write_subtree_allows_inside_creation_and_denies_outside() {
    let workspace = Workspace::new("write-subtree");
    fs::create_dir(workspace.path("inside-write")).expect("inside write dir");
    fs::create_dir(workspace.path("outside")).expect("outside dir");
    let spec = build_spec(
        &workspace,
        plan(&[], &["inside-write"], &["inside-write"]),
    );

    let inside = run(&workspace, &spec, &["create", "inside-write/created.txt"]);
    assert!(inside.status.success(), "inside create failed: {inside:?}");
    assert_eq!(fs::read(workspace.path("inside-write/created.txt")).unwrap(), b"x");

    let outside = run(&workspace, &spec, &["create", "outside/created.txt"]);
    assert_eq!(outside.status.code(), Some(13), "outside create status: {outside:?}");
    assert!(String::from_utf8_lossy(&outside.stderr).contains("Permission denied"));
    assert!(!workspace.path("outside/created.txt").exists());
}

#[test]
fn exact_shadow_value_restores_escape_and_labels_advisory() {
    let workspace = Workspace::new("shadow");
    fs::create_dir(workspace.path("allowed")).expect("allowed dir");
    fs::create_dir(workspace.path("outside")).expect("outside dir");
    fs::write(workspace.path("allowed/inside.txt"), "inside\n").expect("inside file");
    fs::write(workspace.path("outside/secret.txt"), "secret\n").expect("outside file");
    let spec = build_spec(
        &workspace,
        plan(&[("allowed/inside.txt", AccessLevel::Read)], &[], &["allowed"]),
    );

    let output = launcher_command(
        &workspace,
        &spec,
        &["enforcement-cat", "outside/secret.txt"],
    )
    .env("HARK_SHADOW", "1")
    .output()
    .expect("run shadow launcher");
    assert!(output.status.success(), "shadow did not reopen escape: {output:?}");
    assert_eq!(output.stdout, b"advisory\nsecret\n");

    let not_exact = launcher_command(
        &workspace,
        &spec,
        &["enforcement-cat", "outside/secret.txt"],
    )
    .env("HARK_SHADOW", "true")
    .output()
    .expect("run non-exact shadow launcher");
    assert_eq!(not_exact.status.code(), Some(13), "non-exact shadow disabled enforcement");
    assert_eq!(not_exact.stdout, b"native\n");
    assert!(String::from_utf8_lossy(&not_exact.stderr).contains("Permission denied"));
}

#[test]
fn environment_is_exactly_allowlist_survivors_plus_four_bindings() {
    let workspace = Workspace::new("env");
    let spec = build_spec(&workspace, plan(&[], &[], &[]));
    let allowed = [
        ("PATH", "/usr/bin:/bin"),
        ("HOME", "/home/fixture"),
        ("LANG", "C"),
        ("LC_ALL", "C"),
        ("TERM", "dumb"),
        ("TMPDIR", "/tmp"),
        ("SOVERAIN_HOME", "/srv/soverain"),
        ("HARK_SHADOW", "0"),
    ];
    let mut command = launcher_command(&workspace, &spec, &["env"]);
    command.env_clear();
    for (name, value) in allowed {
        command.env(name, value);
    }
    command.env("CANARY_SECRET", "must-not-cross");

    let output = command.output().expect("run env launcher");
    assert!(output.status.success(), "env child failed: {output:?}");
    let found: BTreeSet<String> = String::from_utf8(output.stdout)
        .expect("utf8 env")
        .lines()
        .map(str::to_owned)
        .collect();
    let mut expected: BTreeSet<String> = allowed
        .iter()
        .map(|(name, value)| format!("{name}={value}"))
        .collect();
    expected.extend([
        format!("HARKNESS_WORKSPACE={}", workspace.root.display()),
        "HARKNESS_ENFORCEMENT=native".to_owned(),
        format!("HARKNESS_POLICY_DIGEST={POLICY_DIGEST}"),
        format!("HARKNESS_REVISION={REVISION}"),
    ]);
    assert_eq!(found, expected);
    assert!(!found.iter().any(|entry| entry.starts_with("CANARY_SECRET=")));
}

#[test]
fn inherited_descriptor_is_closed_before_child_exec() {
    let workspace = Workspace::new("fds");
    let spec = build_spec(&workspace, plan(&[], &[], &[]));
    let spare = workspace.path("spare.txt");
    fs::write(&spare, "spare").expect("spare file");
    let launcher = env!("CARGO_BIN_EXE_launcher");
    let output = Command::new("/bin/sh")
        .arg("-c")
        .arg("exec 9<\"$1\"; test -e /proc/self/fd/9 || exit 99; shift; exec \"$@\"")
        .arg("sh")
        .arg(&spare)
        .arg(launcher)
        .arg("--spec")
        .arg(&spec)
        .arg("--workspace")
        .arg(&workspace.root)
        .arg("--policy-digest")
        .arg(POLICY_DIGEST)
        .arg("--revision")
        .arg(REVISION)
        .arg("--")
        .arg(workspace.path("zz-probe"))
        .arg("fds")
        .env_remove("HARK_SHADOW")
        .output()
        .expect("run descriptor launcher");
    assert!(output.status.success(), "descriptor child failed: {output:?}");
    assert_eq!(output.stdout, b"0\n1\n2\n");
}

#[test]
fn cwd_is_canonical_workspace_and_named_nonroot_user_matches() {
    let workspace = Workspace::new("identity");
    let spec = build_spec(&workspace, plan(&[], &[], &[]));
    let user = Command::new("id").arg("-un").output().expect("id -un");
    assert!(user.status.success());
    let user = String::from_utf8(user.stdout).unwrap().trim().to_owned();
    let uid = Command::new("id").arg("-u").output().expect("id -u");
    assert!(uid.status.success());
    let uid = String::from_utf8(uid.stdout).unwrap().trim().to_owned();

    let command = launcher_command(&workspace, &spec, &["identity"]);
    let separator = command.get_args().position(|arg| arg == "--").expect("separator");
    let args: Vec<_> = command.get_args().map(|arg| arg.to_owned()).collect();
    let mut named = Command::new(env!("CARGO_BIN_EXE_launcher"));
    named.args(&args[..separator]);
    named.arg("--user").arg(&user);
    named.args(&args[separator..]);
    named.env_remove("HARK_SHADOW");
    let output = named.output().expect("run named-user launcher");
    assert!(output.status.success(), "named non-root path failed: {output:?}");
    let stdout = String::from_utf8(output.stdout).unwrap();
    assert!(stdout.contains(&format!("uid={uid}\neuid={uid}\n")), "{stdout}");
    assert!(stdout.contains(&format!("cwd={}\n", workspace.root.display())), "{stdout}");
}

#[test]
fn tampered_right_name_refuses_and_never_execs_child() {
    let workspace = Workspace::new("tamper");
    fs::create_dir(workspace.path("marker-dir")).expect("marker dir");
    fs::write(workspace.path("read-target"), "read target").expect("read target");
    let spec_path = build_spec(
        &workspace,
        plan(
            &[("read-target", AccessLevel::Read)],
            &["marker-dir"],
            &["marker-dir"],
        ),
    );
    let original = fs::read_to_string(&spec_path).expect("read spec");
    let tampered = original.replacen(
        "\"kind\":\"file\",\"path\":\"read-target\",\"rights\":[\"read_file\"]",
        "\"kind\":\"file\",\"path\":\"read-target\",\"rights\":[\"write_file\"]",
        1,
    );
    assert_ne!(tampered, original, "test must flip a right name");
    fs::write(&spec_path, tampered).expect("write tampered spec");

    let output = run(&workspace, &spec_path, &["mark", "marker-dir/ran"]);
    assert_refusal(&output, "spec");
    assert!(!workspace.path("marker-dir/ran").exists(), "child ran after tamper");
}

#[test]
fn directory_kind_mismatch_refuses_and_never_execs_child() {
    let workspace = Workspace::new("kind");
    fs::create_dir(workspace.path("marker-dir")).expect("marker dir");
    fs::write(workspace.path("pretend-dir"), "file").expect("kind mismatch file");
    let spec = build_spec(
        &workspace,
        plan(&[], &["marker-dir"], &["marker-dir", "pretend-dir"]),
    );

    let output = run(&workspace, &spec, &["mark", "marker-dir/ran"]);
    assert_refusal(&output, "anchor");
    assert!(!workspace.path("marker-dir/ran").exists(), "child ran after kind mismatch");
}

#[test]
fn empty_policy_digest_refuses_and_never_execs_child() {
    let workspace = Workspace::new("empty-digest");
    fs::create_dir(workspace.path("marker-dir")).expect("marker dir");
    let spec = build_spec(
        &workspace,
        plan(&[], &["marker-dir"], &["marker-dir"]),
    );
    let output = Command::new(env!("CARGO_BIN_EXE_launcher"))
        .arg("--spec")
        .arg(&spec)
        .arg("--workspace")
        .arg(&workspace.root)
        .arg("--policy-digest")
        .arg("")
        .arg("--revision")
        .arg(REVISION)
        .arg("--")
        .arg(workspace.path("zz-probe"))
        .arg("mark")
        .arg("marker-dir/ran")
        .env_remove("HARK_SHADOW")
        .output()
        .expect("run empty-digest launcher");
    assert_refusal(&output, "cli");
    assert!(!workspace.path("marker-dir/ran").exists(), "child ran with empty digest");
}

#[test]
fn nonempty_malformed_policy_digest_refuses_cli_and_never_execs_child() {
    let workspace = Workspace::new("malformed-digest");
    fs::create_dir(workspace.path("marker-dir")).expect("marker dir");
    let spec = build_spec(
        &workspace,
        plan(&[], &["marker-dir"], &["marker-dir"]),
    );
    let output = Command::new(env!("CARGO_BIN_EXE_launcher"))
        .arg("--spec")
        .arg(&spec)
        .arg("--workspace")
        .arg(&workspace.root)
        .arg("--policy-digest")
        .arg("a".repeat(63))
        .arg("--revision")
        .arg(REVISION)
        .arg("--")
        .arg(workspace.path("zz-probe"))
        .arg("mark")
        .arg("marker-dir/ran")
        .env_remove("HARK_SHADOW")
        .output()
        .expect("run malformed-digest launcher");
    assert_refusal(&output, "cli");
    assert!(!workspace.path("marker-dir/ran").exists(), "child ran with malformed digest");
}

// {<Mirror sweep: read allow/deny, write allow/deny, native/shadow, inherited/
// scrubbed environment and descriptors, matching/mismatching identity and kind,
// authentic/tampered bytes, and bound/empty digest each have a discriminating
// sibling above; no named contract polarity is represented by one arm only.
// ^mirror-sweep ^evidence>}
