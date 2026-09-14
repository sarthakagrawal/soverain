#![deny(unsafe_code)]
//! {<Apply order is fixed: hostile decode, no-new-privileges, exact-mask
//! ruleset creation, rule application, restrict-self unless exact shadow,
//! conditional privilege handling, descriptor close, environment scrub, cwd
//! pin, then exec. Shadow changes only restrict-self and the honest label.
//! ^decision ^contract>}

use std::ffi::CString;
use std::fs::{self, File};
use std::os::fd::AsRawFd;
use std::path::{Path, PathBuf};

use harkness_policy::{FsRight, NetRight, ResourceKind};

use crate::cli;
use crate::refusal::{Refusal, RefusalClass};
use crate::{spec, syscall};

const ENV_ALLOWLIST: [&str; 8] = [
    "PATH",
    "HOME",
    "LANG",
    "LC_ALL",
    "TERM",
    "TMPDIR",
    "SOVERAIN_HOME",
    "HARK_SHADOW",
];

fn refuse(class: RefusalClass, detail: impl Into<String>) -> Refusal {
    Refusal::new(class, detail)
}

fn fs_bit(name: &str) -> Option<u64> {
    Some(match name {
        "execute" => 1 << 0,
        "write_file" => 1 << 1,
        "read_file" => 1 << 2,
        "read_dir" => 1 << 3,
        "remove_dir" => 1 << 4,
        "remove_file" => 1 << 5,
        "make_char" => 1 << 6,
        "make_dir" => 1 << 7,
        "make_reg" => 1 << 8,
        "make_sock" => 1 << 9,
        "make_fifo" => 1 << 10,
        "make_block" => 1 << 11,
        "make_sym" => 1 << 12,
        "refer" => 1 << 13,
        "truncate" => 1 << 14,
        _ => return None,
    })
}

fn net_bit(name: &str) -> Option<u64> {
    Some(match name {
        "bind_tcp" => 1 << 0,
        "connect_tcp" => 1 << 1,
        _ => return None,
    })
}

fn fs_mask(rights: &[FsRight]) -> Result<u64, Refusal> {
    // {<The W1 vectors freeze names while the UAPI constants here pin bits; all
    // filesystem mappings call FsRight::name and the sibling network mapping
    // calls NetRight::name at this one apply-time seam. ^decision ^contract>}
    rights.iter().try_fold(0_u64, |mask, right| {
        fs_bit(right.name())
            .map(|bit| mask | bit)
            .ok_or_else(|| refuse(RefusalClass::Spec, format!("unmapped fs right {}", right.name())))
    })
}

fn net_mask(rights: &[NetRight]) -> Result<u64, Refusal> {
    rights.iter().try_fold(0_u64, |mask, right| {
        net_bit(right.name())
            .map(|bit| mask | bit)
            .ok_or_else(|| refuse(RefusalClass::Spec, format!("unmapped net right {}", right.name())))
    })
}

fn canonical_workspace(path: &Path) -> Result<PathBuf, Refusal> {
    let canonical = fs::canonicalize(path).map_err(|error| {
        refuse(
            RefusalClass::Workspace,
            format!("cannot canonicalize {}: {error}", path.display()),
        )
    })?;
    if !canonical.is_dir() {
        return Err(refuse(
            RefusalClass::Workspace,
            format!("{} is not a directory", canonical.display()),
        ));
    }
    Ok(canonical)
}

fn open_anchor(root: &Path, relative: &str, kind: ResourceKind) -> Result<File, Refusal> {
    let lexical = root.join(relative);
    let canonical = fs::canonicalize(&lexical).map_err(|error| {
        refuse(
            RefusalClass::Anchor,
            format!("cannot resolve anchor {relative:?}: {error}"),
        )
    })?;
    // {<A rule anchor must resolve to its literal canonical workspace path; a
    // symlink in any component is refused instead of becoming an outside-root
    // capability. ^decision ^hazard>}
    if canonical != lexical || !canonical.starts_with(root) {
        return Err(refuse(
            RefusalClass::Anchor,
            format!("anchor {relative:?} resolves through a symlink or outside the workspace"),
        ));
    }
    let metadata = fs::metadata(&canonical).map_err(|error| {
        refuse(RefusalClass::Anchor, format!("cannot stat anchor {relative:?}: {error}"))
    })?;
    let matches = match kind {
        ResourceKind::File => metadata.is_file(),
        ResourceKind::Directory => metadata.is_dir(),
    };
    if !matches {
        return Err(refuse(
            RefusalClass::Anchor,
            format!("anchor {relative:?} kind disagrees with spec"),
        ));
    }
    File::open(&canonical).map_err(|error| {
        refuse(RefusalClass::Anchor, format!("cannot open anchor {relative:?}: {error}"))
    })
}

fn named_user(name: &str) -> Result<syscall::User, Refusal> {
    let c_name = CString::new(name)
        .map_err(|_| refuse(RefusalClass::Privilege, "service user contains NUL"))?;
    syscall::lookup_user(&c_name).map_err(|error| {
        refuse(RefusalClass::Privilege, format!("cannot resolve service user {name:?}: {error}"))
    })
}

fn resolve_expected_user(expected_name: Option<&str>) -> Result<Option<syscall::User>, Refusal> {
    let euid = syscall::effective_uid();
    if euid == 0 {
        let name = expected_name.ok_or_else(|| {
            refuse(RefusalClass::Privilege, "root launch requires --user")
        })?;
        let user = named_user(name)?;
        if user.uid == 0 {
            return Err(refuse(RefusalClass::Privilege, "service user resolves to uid 0"));
        }
        Ok(Some(user))
    } else if let Some(name) = expected_name {
        Ok(Some(named_user(name)?))
    } else {
        Ok(None)
    }
}

fn handle_privileges(expected: Option<syscall::User>) -> Result<(), Refusal> {
    let euid = syscall::effective_uid();
    if euid == 0 {
        let user = expected.ok_or_else(|| {
            refuse(RefusalClass::Privilege, "root launch requires resolved --user")
        })?;
        syscall::drop_root(user).map_err(|error| {
            refuse(RefusalClass::Privilege, format!("privilege drop failed: {error}"))
        })?;
    } else if let Some(user) = expected {
        if user.uid != euid {
            return Err(refuse(
                RefusalClass::Privilege,
                format!("effective uid {euid} does not match named user uid {}", user.uid),
            ));
        }
    }
    Ok(())
}

fn c_binding(name: &str, value: &str) -> Result<(CString, CString), Refusal> {
    let name = CString::new(name).map_err(|_| refuse(RefusalClass::Environment, "environment name contains NUL"))?;
    let value = CString::new(value).map_err(|_| refuse(RefusalClass::Environment, "environment value contains NUL"))?;
    Ok((name, value))
}

fn child_environment(
    workspace: &Path,
    enforcement: &str,
    policy_digest: &str,
    revision: &str,
) -> Result<Vec<(CString, CString)>, Refusal> {
    let mut bindings = Vec::new();
    for name in ENV_ALLOWLIST {
        if let Some(value) = std::env::var_os(name) {
            let value = value
                .into_string()
                .map_err(|_| refuse(RefusalClass::Environment, format!("{name} is not UTF-8")))?;
            bindings.push(c_binding(name, &value)?);
        }
    }
    let workspace = workspace
        .to_str()
        .ok_or_else(|| refuse(RefusalClass::Environment, "canonical workspace is not UTF-8"))?;
    bindings.push(c_binding("HARKNESS_WORKSPACE", workspace)?);
    bindings.push(c_binding("HARKNESS_ENFORCEMENT", enforcement)?);
    bindings.push(c_binding("HARKNESS_POLICY_DIGEST", policy_digest)?);
    bindings.push(c_binding("HARKNESS_REVISION", revision)?);
    Ok(bindings)
}

fn child_argv(values: &[String]) -> Result<Vec<CString>, Refusal> {
    values
        .iter()
        .map(|value| {
            CString::new(value.as_str())
                .map_err(|_| refuse(RefusalClass::Exec, "child argv contains NUL"))
        })
        .collect()
}

pub fn run() -> Result<(), Refusal> {
    let config = cli::parse()?;
    let spec = spec::load(&config.spec)?;
    syscall::set_no_new_privileges().map_err(|error| {
        refuse(RefusalClass::Landlock, format!("PR_SET_NO_NEW_PRIVS failed: {error}"))
    })?;
    let workspace = canonical_workspace(&config.workspace)?;
    let shadow = std::env::var("HARK_SHADOW").ok().as_deref() == Some("1");
    let enforcement = if shadow { "advisory" } else { "native" };
    let environment = child_environment(
        &workspace,
        enforcement,
        &config.policy_digest,
        &config.revision,
    )?;
    let argv = child_argv(&config.child)?;
    // {<User database lookup occurs before restriction because NSS may open
    // files outside the workspace; the checked identity transition itself stays
    // after restrict-self in the binding sequence. ^decision ^why>}
    let expected_user = resolve_expected_user(config.user.as_deref())?;

    let handled_fs = fs_mask(&spec.handled_access_fs)?;
    let handled_net = net_mask(&spec.handled_access_net)?;
    let ruleset = syscall::create_ruleset(handled_fs, handled_net).map_err(|error| {
        refuse(RefusalClass::Landlock, format!("landlock_create_ruleset failed: {error}"))
    })?;

    for rule in &spec.path_beneath {
        let anchor = open_anchor(&workspace, &rule.path, rule.kind)?;
        let allowed = fs_mask(&rule.rights)?;
        syscall::add_path_rule(ruleset.as_raw_fd(), anchor.as_raw_fd(), allowed).map_err(
            |error| {
                refuse(
                    RefusalClass::Landlock,
                    format!("landlock_add_rule path {:?} failed: {error}", rule.path),
                )
            },
        )?;
        syscall::close_file(anchor).map_err(|error| {
            refuse(
                RefusalClass::Descriptor,
                format!("closing anchor {:?} failed: {error}", rule.path),
            )
        })?;
    }
    for rule in &spec.net_rules {
        let allowed = net_mask(&rule.rights)?;
        syscall::add_net_rule(ruleset.as_raw_fd(), rule.port, allowed).map_err(|error| {
            refuse(
                RefusalClass::Landlock,
                format!("landlock_add_rule port {} failed: {error}", rule.port),
            )
        })?;
    }
    if !shadow {
        syscall::restrict_self(ruleset.as_raw_fd()).map_err(|error| {
            refuse(RefusalClass::Landlock, format!("landlock_restrict_self failed: {error}"))
        })?;
        syscall::restrict_network_syscalls().map_err(|error| {
            refuse(RefusalClass::Landlock, format!("network syscall restriction failed: {error}"))
        })?;
    }

    handle_privileges(expected_user)?;
    syscall::close_owned(ruleset).map_err(|error| {
        refuse(RefusalClass::Descriptor, format!("closing ruleset failed: {error}"))
    })?;
    syscall::close_descriptors_above_stderr().map_err(|error| {
        refuse(RefusalClass::Descriptor, format!("closing inherited descriptors failed: {error}"))
    })?;
    // {<The environment is reconstructed from exactly the advisory twin's eight
    // names plus four authoritative bindings; native is emitted only after an
    // actual restrict-self call. ^decision ^contract>}
    syscall::replace_environment(&environment).map_err(|error| {
        refuse(RefusalClass::Environment, format!("environment scrub failed: {error}"))
    })?;
    std::env::set_current_dir(&workspace).map_err(|error| {
        refuse(
            RefusalClass::Cwd,
            format!("cannot chdir to {}: {error}", workspace.display()),
        )
    })?;
    syscall::execvp(&argv)
        .map_err(|error| refuse(RefusalClass::Exec, format!("execvp failed: {error}")))
}
