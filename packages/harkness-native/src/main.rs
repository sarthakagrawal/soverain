use std::env;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

mod platform;

const PROTOCOL: &str = "renown-harkness-native/1";

#[derive(Debug, PartialEq, Eq)]
struct RunArgs {
    expected_uid: u32,
    cgroup: PathBuf,
    sandbox_root: PathBuf,
    max_bytes: usize,
}

#[derive(Debug, PartialEq, Eq)]
struct RevokeArgs {
    cgroup: PathBuf,
    session_id: String,
    audit_intent_hash: String,
}

fn json_string(value: &str) -> String {
    let mut out = String::from("\"");
    for character in value.chars() {
        match character {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if c <= '\u{001f}' => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn safe_id(value: &str) -> bool {
    let mut chars = value.chars();
    matches!(chars.next(), Some(c) if c.is_ascii_alphanumeric())
        && value.len() <= 128
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | ':' | '-'))
}

fn hex_64(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
}

fn absolute_clean(path: &Path) -> bool {
    path.is_absolute()
        && path
            .components()
            .all(|component| !matches!(component, std::path::Component::ParentDir))
}

fn value_after(arguments: &[String], name: &str) -> Result<String, String> {
    let positions: Vec<usize> = arguments
        .iter()
        .enumerate()
        .filter_map(|(index, value)| (value == name).then_some(index))
        .collect();
    if positions.len() != 1 {
        return Err(format!("{name} must appear exactly once"));
    }
    arguments
        .get(positions[0] + 1)
        .filter(|value| !value.starts_with("--"))
        .cloned()
        .ok_or_else(|| format!("{name} needs a value"))
}

fn parse_run(arguments: &[String]) -> Result<RunArgs, String> {
    if arguments.len() != 8 {
        return Err(
            "run requires exactly --expected-uid, --cgroup, --sandbox-root, and --max-bytes".into(),
        );
    }
    let expected_uid = value_after(arguments, "--expected-uid")?
        .parse::<u32>()
        .map_err(|_| "--expected-uid is not a u32")?;
    let cgroup = PathBuf::from(value_after(arguments, "--cgroup")?);
    let sandbox_root = PathBuf::from(value_after(arguments, "--sandbox-root")?);
    let max_bytes = value_after(arguments, "--max-bytes")?
        .parse::<usize>()
        .map_err(|_| "--max-bytes is not an integer")?;
    if expected_uid == 0
        || !absolute_clean(&cgroup)
        || !absolute_clean(&sandbox_root)
        || !(1..=16 * 1024 * 1024).contains(&max_bytes)
    {
        return Err("run arguments violate the native bounds".into());
    }
    Ok(RunArgs {
        expected_uid,
        cgroup,
        sandbox_root,
        max_bytes,
    })
}

fn parse_revoke(arguments: &[String]) -> Result<RevokeArgs, String> {
    if arguments.len() != 6 {
        return Err(
            "revoke requires exactly --cgroup, --session-id, and --audit-intent-hash".into(),
        );
    }
    let cgroup = PathBuf::from(value_after(arguments, "--cgroup")?);
    let session_id = value_after(arguments, "--session-id")?;
    let audit_intent_hash = value_after(arguments, "--audit-intent-hash")?;
    if !absolute_clean(&cgroup) || !safe_id(&session_id) || !hex_64(&audit_intent_hash) {
        return Err("revoke arguments violate the native bounds".into());
    }
    Ok(RevokeArgs {
        cgroup,
        session_id,
        audit_intent_hash,
    })
}

fn usage() -> &'static str {
    "usage: harkness-native probe | run --expected-uid UID --cgroup PATH --sandbox-root PATH --max-bytes N | revoke --cgroup PATH --session-id ID --audit-intent-hash HEX"
}

fn main() -> ExitCode {
    let arguments: Vec<String> = env::args().skip(1).collect();
    let outcome = match arguments.first().map(String::as_str) {
        Some("probe") if arguments.len() == 1 => {
            println!("{}", platform::probe_json(PROTOCOL));
            Ok(())
        }
        Some("run") => parse_run(&arguments[1..]).and_then(platform::run),
        Some("revoke") => parse_revoke(&arguments[1..]).and_then(|args| {
            platform::revoke(&args)?;
            println!(
                "{{\"schemaVersion\":\"renown/native-revocation@1\",\"sessionId\":{},\"enforcement\":\"native\",\"cgroupEmpty\":true,\"auditIntentHash\":{}}}",
                json_string(&args.session_id),
                json_string(&args.audit_intent_hash),
            );
            Ok(())
        }),
        _ => Err(usage().into()),
    };
    match outcome {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("harkness-native unavailable: {message}");
            ExitCode::from(125)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_only_the_closed_run_surface() {
        let values = [
            "--expected-uid",
            "501",
            "--cgroup",
            "/sys/fs/cgroup/renown/s1",
            "--sandbox-root",
            "/run/renown/sandboxes/s1",
            "--max-bytes",
            "4096",
        ]
        .map(String::from);
        assert_eq!(parse_run(&values).unwrap().max_bytes, 4096);
        let mut extra = values.to_vec();
        extra.extend(["--unknown".into(), "x".into()]);
        assert!(parse_run(&extra).is_err());
        let root = [
            "--expected-uid",
            "0",
            "--cgroup",
            "/x",
            "--sandbox-root",
            "/y",
            "--max-bytes",
            "1",
        ]
        .map(String::from);
        assert!(parse_run(&root).is_err());
    }

    #[test]
    fn revocation_requires_a_bounded_identity_and_lower_hex_digest() {
        let values = [
            "--cgroup",
            "/sys/fs/cgroup/renown/s1",
            "--session-id",
            "agent-1",
            "--audit-intent-hash",
            &"a".repeat(64),
        ]
        .map(String::from);
        assert!(parse_revoke(&values).is_ok());
        let bad = [
            "--cgroup",
            "/x",
            "--session-id",
            "../bad",
            "--audit-intent-hash",
            &"A".repeat(64),
        ]
        .map(String::from);
        assert!(parse_revoke(&bad).is_err());
    }

    #[test]
    fn json_escaping_cannot_inject_attestation_fields() {
        assert_eq!(json_string("x\"\n"), "\"x\\\"\\n\"");
    }
}
