#![deny(unsafe_code)]
//! {<The launcher accepts one exact flag grammar: unknown flags, duplicates,
//! missing values, non-UTF-8 values, and missing child argv are refusals rather
//! than compatibility guesses. ^decision ^contract>}

use std::path::PathBuf;

use crate::refusal::{Refusal, RefusalClass};

pub struct Config {
    pub spec: PathBuf,
    pub workspace: PathBuf,
    pub policy_digest: String,
    pub revision: String,
    pub user: Option<String>,
    pub child: Vec<String>,
}

fn cli(detail: impl Into<String>) -> Refusal {
    Refusal::new(RefusalClass::Cli, detail)
}

fn take_value(args: &[String], index: &mut usize, flag: &str) -> Result<String, Refusal> {
    *index += 1;
    let value = args.get(*index).ok_or_else(|| cli(format!("{flag} requires a value")))?;
    if value.is_empty() {
        return Err(cli(format!("{flag} value is empty")));
    }
    Ok(value.clone())
}

fn assign(slot: &mut Option<String>, value: String, flag: &str) -> Result<(), Refusal> {
    if slot.replace(value).is_some() {
        return Err(cli(format!("{flag} appears more than once")));
    }
    Ok(())
}

pub fn parse() -> Result<Config, Refusal> {
    let args: Vec<String> = std::env::args_os()
        .skip(1)
        .map(|value| value.into_string().map_err(|_| cli("CLI contains non-UTF-8 bytes")))
        .collect::<Result<_, _>>()?;
    let mut spec = None;
    let mut workspace = None;
    let mut policy_digest = None;
    let mut revision = None;
    let mut user = None;
    let mut index = 0;
    let mut separator = None;

    while index < args.len() {
        let flag = &args[index];
        if flag == "--" {
            separator = Some(index);
            break;
        }
        match flag.as_str() {
            "--spec" => {
                let value = take_value(&args, &mut index, flag)?;
                assign(&mut spec, value, flag)?;
            }
            "--workspace" => {
                let value = take_value(&args, &mut index, flag)?;
                assign(&mut workspace, value, flag)?;
            }
            "--policy-digest" => {
                let value = take_value(&args, &mut index, flag)?;
                assign(&mut policy_digest, value, flag)?;
            }
            "--revision" => {
                let value = take_value(&args, &mut index, flag)?;
                assign(&mut revision, value, flag)?;
            }
            "--user" => {
                let value = take_value(&args, &mut index, flag)?;
                assign(&mut user, value, flag)?;
            }
            _ => return Err(cli(format!("unknown launcher flag {flag:?}"))),
        }
        index += 1;
    }

    let separator = separator.ok_or_else(|| cli("missing `--` child separator"))?;
    let child = args[(separator + 1)..].to_vec();
    if child.is_empty() || child[0].is_empty() {
        return Err(cli("child argv is empty"));
    }
    let policy_digest = policy_digest.ok_or_else(|| cli("missing --policy-digest"))?;
    if policy_digest.len() != 64
        || !policy_digest
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    {
        return Err(cli("--policy-digest must be 64 lowercase hex characters"));
    }

    Ok(Config {
        spec: PathBuf::from(spec.ok_or_else(|| cli("missing --spec"))?),
        workspace: PathBuf::from(workspace.ok_or_else(|| cli("missing --workspace"))?),
        policy_digest,
        revision: revision.ok_or_else(|| cli("missing --revision"))?,
        user,
        child,
    })
}
