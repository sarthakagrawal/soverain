#![deny(unsafe_code)]
//! {<Spec bytes are hostile: strict canonical JSON is decoded through W1's
//! parser, every object uses a closed key set, a typed spec is rebuilt, canonical
//! bytes are compared, and the digest is recomputed before any syscall.
//! ^decision ^contract>}

use std::fs;
use std::path::Path;

use harkness_policy::compile::cjson::{self, Json};
use harkness_policy::{
    canonical_spec_json, handled_fs, handled_net, sha256_hex, spec_to_json,
    unmet_obligations, AbiLevel, FsRight, LandlockRulesetSpec, NetRight, NetRule,
    PathBeneathRule, ResourceKind, UnmetObligation, SCHEMA_VERSION,
};

use crate::refusal::{Refusal, RefusalClass};

const SPEC_KEYS: [&str; 9] = [
    "abi",
    "handledAccessFs",
    "handledAccessNet",
    "netRules",
    "pathBeneath",
    "planDigest",
    "schemaVersion",
    "specDigest",
    "unmetObligations",
];
const PATH_KEYS: [&str; 3] = ["kind", "path", "rights"];
const NET_KEYS: [&str; 2] = ["port", "rights"];
const OBLIGATION_KEYS: [&str; 3] = ["class", "detail", "mechanism"];

fn refuse(detail: impl Into<String>) -> Refusal {
    Refusal::new(RefusalClass::Spec, detail)
}

fn closed_object<'a>(
    value: &'a Json,
    label: &str,
    keys: &[&str],
) -> Result<&'a [(String, Json)], Refusal> {
    let entries = value.as_obj().ok_or_else(|| refuse(format!("{label} must be an object")))?;
    for (key, _) in entries {
        if !keys.contains(&key.as_str()) {
            return Err(refuse(format!("{label} contains unknown key {key:?}")));
        }
    }
    for key in keys {
        if value.get(key).is_none() {
            return Err(refuse(format!("{label} is missing required key {key:?}")));
        }
    }
    Ok(entries)
}

fn string<'a>(value: &'a Json, key: &str, label: &str) -> Result<&'a str, Refusal> {
    value
        .get(key)
        .and_then(Json::as_str)
        .ok_or_else(|| refuse(format!("{label}.{key} must be a string")))
}

fn array<'a>(value: &'a Json, key: &str, label: &str) -> Result<&'a [Json], Refusal> {
    value
        .get(key)
        .and_then(Json::as_arr)
        .ok_or_else(|| refuse(format!("{label}.{key} must be an array")))
}

fn is_hex64(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn assert_strict_order<'a>(
    values: impl IntoIterator<Item = &'a str>,
    label: &str,
) -> Result<(), Refusal> {
    let mut previous = None;
    for value in values {
        if previous.is_some_and(|prior| prior >= value) {
            return Err(refuse(format!("{label} is not in strict canonical order")));
        }
        previous = Some(value);
    }
    Ok(())
}

fn fs_right(name: &str) -> Result<FsRight, Refusal> {
    FsRight::ALL
        .iter()
        .copied()
        .find(|right| right.name() == name)
        .ok_or_else(|| refuse(format!("unknown filesystem right {name:?}")))
}

fn net_right(name: &str) -> Result<NetRight, Refusal> {
    NetRight::ALL
        .iter()
        .copied()
        .find(|right| right.name() == name)
        .ok_or_else(|| refuse(format!("unknown network right {name:?}")))
}

fn fs_rights(value: &Json, key: &str, label: &str) -> Result<Vec<FsRight>, Refusal> {
    let items = array(value, key, label)?;
    let names: Vec<&str> = items
        .iter()
        .map(|item| item.as_str().ok_or_else(|| refuse(format!("{label}.{key} must contain strings"))))
        .collect::<Result<_, _>>()?;
    assert_strict_order(names.iter().copied(), &format!("{label}.{key}"))?;
    names.into_iter().map(fs_right).collect()
}

fn net_rights(value: &Json, key: &str, label: &str) -> Result<Vec<NetRight>, Refusal> {
    let items = array(value, key, label)?;
    let names: Vec<&str> = items
        .iter()
        .map(|item| item.as_str().ok_or_else(|| refuse(format!("{label}.{key} must contain strings"))))
        .collect::<Result<_, _>>()?;
    assert_strict_order(names.iter().copied(), &format!("{label}.{key}"))?;
    names.into_iter().map(net_right).collect()
}

fn validate_relative_path(path: &str) -> Result<(), Refusal> {
    if path.is_empty() || path.starts_with('/') {
        return Err(refuse(format!("rule path {path:?} is not canonical workspace-relative")));
    }
    for segment in path.split('/') {
        if segment.is_empty()
            || segment == "."
            || segment == ".."
            || segment.starts_with('.')
            || segment.chars().any(|character| (character as u32) < 0x20)
        {
            return Err(refuse(format!("rule path {path:?} has a forbidden segment")));
        }
    }
    Ok(())
}

fn decode_paths(value: &Json, handled: &[FsRight]) -> Result<Vec<PathBeneathRule>, Refusal> {
    let items = array(value, "pathBeneath", "spec")?;
    let mut rules = Vec::with_capacity(items.len());
    for (index, item) in items.iter().enumerate() {
        let label = format!("spec.pathBeneath[{index}]");
        closed_object(item, &label, &PATH_KEYS)?;
        let path = string(item, "path", &label)?.to_owned();
        validate_relative_path(&path)?;
        let kind = match string(item, "kind", &label)? {
            "file" => ResourceKind::File,
            "directory" => ResourceKind::Directory,
            other => return Err(refuse(format!("{label}.kind is unknown: {other:?}"))),
        };
        let rights = fs_rights(item, "rights", &label)?;
        if rights.is_empty() {
            return Err(refuse(format!("{label}.rights must not be empty")));
        }
        if rights.iter().any(|right| !handled.contains(right)) {
            return Err(refuse(format!("{label} grants a right outside handledAccessFs")));
        }
        rules.push(PathBeneathRule { kind, path, rights });
    }
    assert_strict_order(rules.iter().map(|rule| rule.path.as_str()), "spec.pathBeneath")?;
    Ok(rules)
}

fn decode_net_rules(value: &Json, handled: &[NetRight]) -> Result<Vec<NetRule>, Refusal> {
    let items = array(value, "netRules", "spec")?;
    let mut rules = Vec::with_capacity(items.len());
    let mut prior_port = None;
    for (index, item) in items.iter().enumerate() {
        let label = format!("spec.netRules[{index}]");
        closed_object(item, &label, &NET_KEYS)?;
        let port = item
            .get("port")
            .and_then(Json::as_int)
            .and_then(|port| u16::try_from(port).ok())
            .ok_or_else(|| refuse(format!("{label}.port must be an integer in 0..=65535")))?;
        if prior_port.is_some_and(|prior| prior >= port) {
            return Err(refuse("spec.netRules is not in strict port order"));
        }
        prior_port = Some(port);
        let rights = net_rights(item, "rights", &label)?;
        if rights.is_empty() || rights.iter().any(|right| !handled.contains(right)) {
            return Err(refuse(format!("{label}.rights are empty or unhandled")));
        }
        rules.push(NetRule { port, rights });
    }
    Ok(rules)
}

fn known_obligation(class: &str, mechanism: &str, detail: &str) -> Option<UnmetObligation> {
    unmet_obligations(AbiLevel::L1, true)
        .into_iter()
        .find(|known| {
            known.class == class && known.mechanism == mechanism && known.detail == detail
        })
}

fn decode_obligations(value: &Json) -> Result<Vec<UnmetObligation>, Refusal> {
    let items = array(value, "unmetObligations", "spec")?;
    let mut obligations = Vec::with_capacity(items.len());
    for (index, item) in items.iter().enumerate() {
        let label = format!("spec.unmetObligations[{index}]");
        closed_object(item, &label, &OBLIGATION_KEYS)?;
        let class = string(item, "class", &label)?;
        let mechanism = string(item, "mechanism", &label)?;
        let detail = string(item, "detail", &label)?;
        let obligation = known_obligation(class, mechanism, detail)
            .ok_or_else(|| refuse(format!("{label} is not a closed W1 obligation")))?;
        obligations.push(obligation);
    }
    assert_strict_order(
        obligations.iter().map(|obligation| obligation.class),
        "spec.unmetObligations",
    )?;
    Ok(obligations)
}

fn digest_core(spec: &LandlockRulesetSpec) -> String {
    let Json::Obj(mut entries) = spec_to_json(spec) else {
        unreachable!("W1 spec emitter always returns an object")
    };
    entries.retain(|(key, _)| key != "specDigest");
    sha256_hex(cjson::emit_canonical(&Json::Obj(entries)).as_bytes())
}

pub fn load(path: &Path) -> Result<LandlockRulesetSpec, Refusal> {
    let bytes = fs::read(path).map_err(|error| {
        Refusal::new(
            RefusalClass::SpecIo,
            format!("cannot read {}: {error}", path.display()),
        )
    })?;
    let text = std::str::from_utf8(&bytes).map_err(|error| refuse(format!("spec is not UTF-8: {error}")))?;
    let value = cjson::parse(text).map_err(|error| refuse(format!("spec is not strict JSON: {error}")))?;
    closed_object(&value, "spec", &SPEC_KEYS)?;

    if string(&value, "schemaVersion", "spec")? != SCHEMA_VERSION {
        return Err(refuse("spec.schemaVersion is unsupported"));
    }
    let abi_integer = value
        .get("abi")
        .and_then(Json::as_int)
        .ok_or_else(|| refuse("spec.abi must be an integer"))?;
    let abi = AbiLevel::from_int(abi_integer).ok_or_else(|| refuse("spec.abi must be in 1..=4"))?;
    let handled_access_fs = fs_rights(&value, "handledAccessFs", "spec")?;
    let handled_access_net = net_rights(&value, "handledAccessNet", "spec")?;
    let mut expected_fs = handled_fs(abi);
    expected_fs.sort_by_key(|right| right.name());
    if handled_access_fs != expected_fs || handled_access_net != handled_net(abi) {
        return Err(refuse("handled masks do not exactly match the declared ABI"));
    }
    let path_beneath = decode_paths(&value, &handled_access_fs)?;
    let net_rules = decode_net_rules(&value, &handled_access_net)?;
    let unmet = decode_obligations(&value)?;
    let has_write_subtree = path_beneath
        .iter()
        .any(|rule| rule.kind == ResourceKind::Directory && rule.rights.contains(&FsRight::MakeReg));
    if unmet != unmet_obligations(abi, has_write_subtree) {
        return Err(refuse("unmetObligations disagree with ABI and rule capabilities"));
    }
    let plan_digest = string(&value, "planDigest", "spec")?.to_owned();
    let spec_digest = string(&value, "specDigest", "spec")?.to_owned();
    if !is_hex64(&plan_digest) || !is_hex64(&spec_digest) {
        return Err(refuse("planDigest and specDigest must be 64 lowercase hex characters"));
    }

    let spec = LandlockRulesetSpec {
        schema_version: SCHEMA_VERSION,
        abi,
        handled_access_fs,
        handled_access_net,
        path_beneath,
        net_rules,
        unmet_obligations: unmet,
        plan_digest,
        spec_digest,
    };
    let input_canonical = cjson::emit_canonical(&value);
    if canonical_spec_json(&spec) != input_canonical {
        return Err(refuse("typed re-encoding differs from canonical input"));
    }
    if digest_core(&spec) != spec.spec_digest {
        return Err(refuse("specDigest does not match the canonical spec core"));
    }
    Ok(spec)
}
