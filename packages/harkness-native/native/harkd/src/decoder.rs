#![forbid(unsafe_code)]
//! {<The definition decoder mirrors LocalBroker without importing TS or an IR
//! decoder: closed keys, pinned envelope, closed kernel DSL, canonical arrays,
//! typed re-encoding, and a digest computed only from received bytes.
//! ^decision ^harkd-redecode ^invariant>}

use harkness_policy::compile::cjson::{self, Json};
use harkness_policy::sha256_hex;

use crate::{DecodedDefinition, Form, Refusal, RefusalClass, Rule, Scalar};

const DEFINITION_KEYS: [&str; 12] = [
    "id", "namespace", "kind", "intension", "guidance", "revision", "provenance",
    "schemaVersion", "sourceDigest", "compilerVersion", "importGraph", "requiredEffects",
];
const PROVENANCE_KEYS: [&str; 4] = ["author", "tool", "source", "createdAt"];
const SOURCE_KEYS: [&str; 3] = ["documentId", "startByte", "endByte"];
const CLAUSE_KEYS: [&str; 4] = ["clauseId", "source", "priority", "text"];
const REF_KEYS: [&str; 3] = ["id", "revision", "digest"];
const EFFECTS: [&str; 6] = ["fs-read", "fs-write", "spawn", "net", "clock", "env"];
const SCALAR_FIELDS: [&str; 7] = ["id", "process", "resource", "operation", "method", "before", "after"];
const SET_FIELDS: [&str; 2] = ["labels", "evidence"];

fn refuse(class: RefusalClass, detail: impl Into<String>) -> Refusal {
    Refusal::new(class, detail)
}

fn object<'a>(value: &'a Json, label: &str) -> Result<&'a [(String, Json)], Refusal> {
    value
        .as_obj()
        .ok_or_else(|| refuse(RefusalClass::MalformedDefinition, format!("{label} must be an object")))
}

fn closed(value: &Json, label: &str, keys: &[&str]) -> Result<(), Refusal> {
    let entries = object(value, label)?;
    for (key, _) in entries {
        if !keys.contains(&key.as_str()) {
            return Err(refuse(RefusalClass::UnknownKey, format!("{label} contains unknown key {key:?}")));
        }
    }
    for key in keys {
        if value.get(key).is_none() {
            return Err(refuse(
                RefusalClass::MalformedDefinition,
                format!("{label} is missing required key {key:?}"),
            ));
        }
    }
    Ok(())
}

fn string<'a>(value: &'a Json, key: &str, label: &str) -> Result<&'a str, Refusal> {
    value
        .get(key)
        .and_then(Json::as_str)
        .ok_or_else(|| refuse(RefusalClass::MalformedDefinition, format!("{label}.{key} must be a string")))
}

fn array<'a>(value: &'a Json, key: &str, label: &str) -> Result<&'a [Json], Refusal> {
    value
        .get(key)
        .and_then(Json::as_arr)
        .ok_or_else(|| refuse(RefusalClass::MalformedDefinition, format!("{label}.{key} must be an array")))
}

fn canonical_integer(text: &str) -> bool {
    text == "0" || (!text.is_empty() && text.as_bytes()[0].is_ascii_digit() && text.as_bytes()[0] != b'0'
        && text.bytes().all(|byte| byte.is_ascii_digit()))
}

fn hex64(text: &str) -> bool {
    text.len() == 64 && text.bytes().all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn iso_utc(text: &str) -> bool {
    let bytes = text.as_bytes();
    if bytes.len() != 20
        || bytes[4] != b'-'
        || bytes[7] != b'-'
        || bytes[10] != b'T'
        || bytes[13] != b':'
        || bytes[16] != b':'
        || bytes[19] != b'Z'
    {
        return false;
    }
    let decimal = |start: usize| -> Option<u8> {
        let left = *bytes.get(start)?;
        let right = *bytes.get(start + 1)?;
        if !left.is_ascii_digit() || !right.is_ascii_digit() {
            return None;
        }
        Some((left - b'0') * 10 + right - b'0')
    };
    bytes[..4].iter().all(u8::is_ascii_digit)
        && decimal(5).is_some_and(|value| (1..=12).contains(&value))
        && decimal(8).is_some_and(|value| (1..=31).contains(&value))
        && decimal(11).is_some_and(|value| value <= 23)
        && decimal(14).is_some_and(|value| value <= 59)
        && decimal(17).is_some_and(|value| value <= 59)
}

fn compound_noun(text: &str) -> bool {
    if text.is_empty() || !text.as_bytes()[0].is_ascii_lowercase() {
        return false;
    }
    text.split(['-', '_']).all(|part| {
        !part.is_empty()
            && (part.bytes().all(|byte| byte.is_ascii_lowercase())
                || part.bytes().all(|byte| byte.is_ascii_digit()))
    })
}

fn well_formed_glob(pattern: &str) -> bool {
    let mut open = false;
    for character in pattern.chars() {
        if character == '{' {
            if open { return false; }
            open = true;
        } else if character == '}' && open {
            open = false;
        }
    }
    !open
}

fn sorted_unique(values: &[&str], label: &str) -> Result<(), Refusal> {
    if values.windows(2).any(|pair| pair[0] >= pair[1]) {
        return Err(refuse(
            RefusalClass::NonCanonicalOrder,
            format!("{label} must be sorted by code point and unique"),
        ));
    }
    Ok(())
}

fn scalar(value: &Json, label: &str) -> Result<Scalar, Refusal> {
    match value {
        Json::Null => Ok(Scalar::Null),
        Json::Str(text) => Ok(Scalar::Text(text.clone())),
        _ => Err(refuse(
            RefusalClass::MalformedDefinition,
            format!("{label} must be a string or null"),
        )),
    }
}

fn scalar_field(value: &Json, label: &str) -> Result<String, Refusal> {
    let field = value
        .as_str()
        .ok_or_else(|| refuse(RefusalClass::MalformedDefinition, format!("{label} must be a scalar field")))?;
    if !SCALAR_FIELDS.contains(&field) {
        return Err(refuse(RefusalClass::MalformedDefinition, format!("{label} names unknown scalar field {field:?}")));
    }
    Ok(field.to_owned())
}

fn parse_rule(value: &Json, label: &str) -> Result<Rule, Refusal> {
    object(value, label)?;
    let op = string(value, "op", label)?;
    match op {
        "always" | "never" => {
            closed(value, label, &["op"])?;
            Ok(if op == "always" { Rule::Always } else { Rule::Never })
        }
        "eq" => {
            closed(value, label, &["op", "field", "value"])?;
            Ok(Rule::Eq {
                field: scalar_field(value.get("field").expect("closed"), &format!("{label}.field"))?,
                value: scalar(value.get("value").expect("closed"), &format!("{label}.value"))?,
            })
        }
        "in" => {
            closed(value, label, &["op", "field", "values"])?;
            let field = scalar_field(value.get("field").expect("closed"), &format!("{label}.field"))?;
            let raw = array(value, "values", label)?;
            let values: Vec<Scalar> = raw
                .iter()
                .enumerate()
                .map(|(index, item)| scalar(item, &format!("{label}.values[{index}]")))
                .collect::<Result<_, _>>()?;
            let strings: Vec<&str> = values
                .iter()
                .filter_map(|item| match item { Scalar::Text(text) => Some(text.as_str()), Scalar::Null => None })
                .collect();
            let null_count = values.iter().filter(|item| **item == Scalar::Null).count();
            if null_count > 1 || (null_count == 1 && values.first() != Some(&Scalar::Null)) {
                return Err(refuse(RefusalClass::NonCanonicalOrder, format!("{label}.values must list null first and once")));
            }
            sorted_unique(&strings, &format!("{label}.values"))?;
            Ok(Rule::In { field, values })
        }
        "has" => {
            closed(value, label, &["op", "field", "value"])?;
            let field = string(value, "field", label)?;
            if !SET_FIELDS.contains(&field) {
                return Err(refuse(RefusalClass::MalformedDefinition, format!("{label}.field names unknown set field")));
            }
            Ok(Rule::Has { field: field.to_owned(), value: string(value, "value", label)?.to_owned() })
        }
        "all" | "any" => {
            closed(value, label, &["op", "rules"])?;
            let rules = array(value, "rules", label)?
                .iter()
                .enumerate()
                .map(|(index, item)| parse_rule(item, &format!("{label}.rules[{index}]")))
                .collect::<Result<Vec<_>, _>>()?;
            Ok(if op == "all" { Rule::All(rules) } else { Rule::Any(rules) })
        }
        "not" => {
            closed(value, label, &["op", "rule"])?;
            Ok(Rule::Not(Box::new(parse_rule(value.get("rule").expect("closed"), &format!("{label}.rule"))?)))
        }
        "glob" => {
            closed(value, label, &["op", "field", "pattern"])?;
            let field = scalar_field(value.get("field").expect("closed"), &format!("{label}.field"))?;
            let pattern = string(value, "pattern", label)?;
            if !well_formed_glob(pattern) {
                return Err(refuse(RefusalClass::MalformedDefinition, format!("{label}.pattern is not glob-v1")));
            }
            Ok(Rule::Glob { field, pattern: pattern.to_owned() })
        }
        "prefix" => {
            closed(value, label, &["op", "field", "value"])?;
            Ok(Rule::Prefix {
                field: scalar_field(value.get("field").expect("closed"), &format!("{label}.field"))?,
                value: string(value, "value", label)?.to_owned(),
            })
        }
        _ => Err(refuse(RefusalClass::MalformedDefinition, format!("{label}.op is unknown: {op:?}"))),
    }
}

fn parse_form(value: &Json, label: &str) -> Result<Form, Refusal> {
    object(value, label)?;
    match string(value, "op", label)? {
        "atom" => {
            closed(value, label, &["op", "value"])?;
            let atom = value.get("value").expect("closed");
            closed(atom, &format!("{label}.value"), &["noun", "rule", "guidance"])?;
            let noun = string(atom, "noun", &format!("{label}.value"))?;
            if !compound_noun(noun) {
                return Err(refuse(RefusalClass::MalformedDefinition, format!("{label}.value.noun is invalid")));
            }
            let guidance = string(atom, "guidance", &format!("{label}.value"))?;
            if guidance.is_empty() {
                return Err(refuse(RefusalClass::MalformedDefinition, format!("{label}.value.guidance is empty")));
            }
            Ok(Form::Atom {
                noun: noun.to_owned(),
                rule: parse_rule(atom.get("rule").expect("closed"), &format!("{label}.value.rule"))?,
                guidance: guidance.to_owned(),
            })
        }
        op @ ("all" | "any") => {
            closed(value, label, &["op", "forms"])?;
            let raw = array(value, "forms", label)?;
            if raw.is_empty() {
                return Err(refuse(RefusalClass::MalformedDefinition, format!("{label}.forms must not be empty")));
            }
            let forms = raw
                .iter()
                .enumerate()
                .map(|(index, item)| parse_form(item, &format!("{label}.forms[{index}]")))
                .collect::<Result<Vec<_>, _>>()?;
            Ok(if op == "all" { Form::All(forms) } else { Form::Any(forms) })
        }
        "not" => {
            closed(value, label, &["op", "form"])?;
            Ok(Form::Not(Box::new(parse_form(value.get("form").expect("closed"), &format!("{label}.form"))?)))
        }
        other => Err(refuse(RefusalClass::MalformedDefinition, format!("{label}.op is unknown: {other:?}"))),
    }
}

fn check_scope_rule(rule: &Rule) -> Result<(), Refusal> {
    match rule {
        Rule::Always | Rule::Never => Ok(()),
        Rule::Eq { field, .. }
        | Rule::In { field, .. }
        | Rule::Glob { field, .. }
        | Rule::Prefix { field, .. } => {
            if field == "operation" || field == "resource" {
                Ok(())
            } else {
                Err(refuse(RefusalClass::Scope, format!("scope rule references forbidden field {field:?}")))
            }
        }
        Rule::Has { field, .. } => Err(refuse(RefusalClass::Scope, format!("scope rule references set field {field:?}"))),
        Rule::All(rules) | Rule::Any(rules) => rules.iter().try_for_each(check_scope_rule),
        Rule::Not(rule) => check_scope_rule(rule),
    }
}

fn check_scope_form(form: &Form) -> Result<(), Refusal> {
    match form {
        Form::Atom { rule, .. } => check_scope_rule(rule),
        Form::All(forms) | Form::Any(forms) => forms.iter().try_for_each(check_scope_form),
        Form::Not(form) => check_scope_form(form),
    }
}

pub fn decode_scope_definition(text: &str, claimed_digest: Option<&str>) -> Result<DecodedDefinition, Refusal> {
    let value = cjson::parse(text).map_err(|error| {
        refuse(RefusalClass::MalformedDefinition, format!("definition is not strict JSON: {error}"))
    })?;
    closed(&value, "definition", &DEFINITION_KEYS)?;
    if string(&value, "schemaVersion", "definition")? != "soverain/definition@1" {
        return Err(refuse(RefusalClass::SchemaVersion, "definition.schemaVersion is unsupported"));
    }
    string(&value, "id", "definition")?;
    string(&value, "namespace", "definition")?;
    string(&value, "compilerVersion", "definition")?;
    if !canonical_integer(string(&value, "revision", "definition")?) {
        return Err(refuse(RefusalClass::MalformedDefinition, "definition.revision is not a canonical integer string"));
    }
    if !hex64(string(&value, "sourceDigest", "definition")?) {
        return Err(refuse(RefusalClass::MalformedDefinition, "definition.sourceDigest is not 64 lowercase hex"));
    }

    let provenance = value.get("provenance").expect("closed");
    closed(provenance, "definition.provenance", &PROVENANCE_KEYS)?;
    string(provenance, "author", "definition.provenance")?;
    string(provenance, "tool", "definition.provenance")?;
    if !iso_utc(string(provenance, "createdAt", "definition.provenance")?) {
        return Err(refuse(RefusalClass::MalformedDefinition, "definition.provenance.createdAt is not pinned UTC form"));
    }
    if let Some(source) = provenance.get("source") {
        if *source != Json::Null {
            closed(source, "definition.provenance.source", &SOURCE_KEYS)?;
        }
    }

    for (index, clause) in array(&value, "guidance", "definition")?.iter().enumerate() {
        let label = format!("definition.guidance[{index}]");
        closed(clause, &label, &CLAUSE_KEYS)?;
        string(clause, "clauseId", &label)?;
        string(clause, "source", &label)?;
        string(clause, "text", &label)?;
        if !canonical_integer(string(clause, "priority", &label)?) {
            return Err(refuse(RefusalClass::MalformedDefinition, format!("{label}.priority is invalid")));
        }
    }
    for (index, reference) in array(&value, "importGraph", "definition")?.iter().enumerate() {
        closed(reference, &format!("definition.importGraph[{index}]"), &REF_KEYS)?;
    }
    let effects: Vec<&str> = array(&value, "requiredEffects", "definition")?
        .iter()
        .enumerate()
        .map(|(index, effect)| {
            effect.as_str().ok_or_else(|| refuse(
                RefusalClass::MalformedDefinition,
                format!("definition.requiredEffects[{index}] must be a string"),
            ))
        })
        .collect::<Result<_, _>>()?;
    if effects.iter().any(|effect| !EFFECTS.contains(effect)) {
        return Err(refuse(RefusalClass::MalformedDefinition, "definition.requiredEffects contains an unknown tag"));
    }
    sorted_unique(&effects, "definition.requiredEffects")?;
    if string(&value, "kind", "definition")? != "scope" {
        return Err(refuse(RefusalClass::MalformedDefinition, "definition.kind is not scope"));
    }
    let intension = value.get("intension").expect("closed");
    closed(intension, "definition.intension", &["expr", "form"])?;
    if string(intension, "expr", "definition.intension")? != "form" {
        return Err(refuse(RefusalClass::MalformedDefinition, "scope intension is not a form"));
    }
    let form = parse_form(intension.get("form").expect("closed"), "definition.intension.form")?;
    if cjson::emit_canonical(&value) != text {
        return Err(refuse(
            RefusalClass::NonCanonicalEncoding,
            "typed re-encoding differs from received definition bytes",
        ));
    }
    check_scope_form(&form)?;
    let policy_digest = sha256_hex(text.as_bytes());
    if claimed_digest.is_some_and(|claim| claim != policy_digest) {
        return Err(refuse(
            RefusalClass::DefinitionDigestMismatch,
            "claimed digest differs from digestDefinition(received canonical bytes)",
        ));
    }
    Ok(DecodedDefinition { form, policy_digest })
}

pub fn digest_definition(text: &str) -> Result<String, Refusal> {
    decode_scope_definition(text, None).map(|decoded| decoded.policy_digest)
}
