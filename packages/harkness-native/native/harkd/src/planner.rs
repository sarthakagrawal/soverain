#![forbid(unsafe_code)]
//! {<The planner is a from-scratch Rust mirror of planFromUniverse. It evaluates
//! the closed kernel DSL over each enumerated file, then delegates plan sealing
//! and validation to the frozen W1 crate. ^contract ^parity>}

use harkness_policy::{plan_digest_of, AccessLevel, GroundingPlan, ResourceDecision};

use crate::{Form, Refusal, RefusalClass, ResourceKind, ResourceUniverse, Rule, Scalar};

const CREATION_OPERATIONS: [&str; 3] = ["fs.write", "fs.create", "fs.delete"];

fn refuse(detail: impl Into<String>) -> Refusal {
    Refusal::new(RefusalClass::Scope, detail)
}

#[derive(Clone)]
enum GlobToken {
    Literal(char),
    One,
    Star,
    GlobStar,
    Alternatives(Vec<Vec<GlobToken>>),
}

fn compile_glob(chars: &[char], braces_allowed: bool) -> Result<Vec<GlobToken>, Refusal> {
    let mut tokens = Vec::new();
    let mut index = 0;
    while index < chars.len() {
        match chars[index] {
            '*' if chars.get(index + 1) == Some(&'*') => {
                tokens.push(GlobToken::GlobStar);
                index += 2;
            }
            '*' => {
                tokens.push(GlobToken::Star);
                index += 1;
            }
            '?' => {
                tokens.push(GlobToken::One);
                index += 1;
            }
            '{' => {
                if !braces_allowed {
                    return Err(refuse("nested brace in glob-v1 pattern"));
                }
                let mut branches: Vec<Vec<char>> = vec![Vec::new()];
                let mut cursor = index + 1;
                let mut closed = false;
                while cursor < chars.len() {
                    match chars[cursor] {
                        '}' => { closed = true; break; }
                        '{' => return Err(refuse("nested brace in glob-v1 pattern")),
                        ',' => branches.push(Vec::new()),
                        character => branches.last_mut().expect("one branch").push(character),
                    }
                    cursor += 1;
                }
                if !closed {
                    return Err(refuse("unmatched brace in glob-v1 pattern"));
                }
                let alternatives = branches
                    .iter()
                    .map(|branch| compile_glob(branch, false))
                    .collect::<Result<_, _>>()?;
                tokens.push(GlobToken::Alternatives(alternatives));
                index = cursor + 1;
            }
            character => {
                tokens.push(GlobToken::Literal(character));
                index += 1;
            }
        }
    }
    Ok(tokens)
}

fn match_tokens(
    tokens: &[GlobToken],
    token_index: usize,
    chars: &[char],
    string_index: usize,
    continuation: &dyn Fn(usize) -> bool,
) -> bool {
    if token_index == tokens.len() {
        return continuation(string_index);
    }
    let next = |at| match_tokens(tokens, token_index + 1, chars, at, continuation);
    match &tokens[token_index] {
        GlobToken::Literal(character) => {
            chars.get(string_index) == Some(character) && next(string_index + 1)
        }
        GlobToken::One => {
            chars.get(string_index).is_some_and(|character| *character != '/') && next(string_index + 1)
        }
        GlobToken::Star => {
            let mut cursor = string_index;
            loop {
                if next(cursor) { return true; }
                if match chars.get(cursor) {
                    None => true,
                    Some(character) => *character == '/',
                } {
                    return false;
                }
                cursor += 1;
            }
        }
        GlobToken::GlobStar => (string_index..=chars.len()).any(next),
        GlobToken::Alternatives(branches) => branches
            .iter()
            .any(|branch| match_tokens(branch, 0, chars, string_index, &next)),
    }
}

fn glob_match(pattern: &str, value: &str) -> Result<bool, Refusal> {
    let pattern_chars: Vec<char> = pattern.chars().collect();
    let tokens = compile_glob(&pattern_chars, true)?;
    let value_chars: Vec<char> = value.chars().collect();
    Ok(match_tokens(&tokens, 0, &value_chars, 0, &|at| at == value_chars.len()))
}

fn scalar_value<'a>(field: &str, operation: &'a str, resource: &'a str) -> Option<&'a str> {
    match field {
        "id" => Some("action"),
        "process" => Some("harkness"),
        "resource" => Some(resource),
        "operation" => Some(operation),
        "method" => Some("propose"),
        "before" | "after" => None,
        _ => None,
    }
}

fn equals(value: Option<&str>, expected: &Scalar) -> bool {
    match expected {
        Scalar::Null => value.is_none(),
        Scalar::Text(expected) => value == Some(expected),
    }
}

fn evaluate_rule(rule: &Rule, operation: &str, resource: &str) -> Result<bool, Refusal> {
    match rule {
        Rule::Always => Ok(true),
        Rule::Never => Ok(false),
        Rule::Eq { field, value } => Ok(equals(scalar_value(field, operation, resource), value)),
        Rule::In { field, values } => {
            let held = scalar_value(field, operation, resource);
            Ok(values.iter().any(|value| equals(held, value)))
        }
        Rule::Has { .. } => Ok(false),
        Rule::All(rules) => {
            for operand in rules {
                if !evaluate_rule(operand, operation, resource)? { return Ok(false); }
            }
            Ok(true)
        }
        Rule::Any(rules) => {
            for operand in rules {
                if evaluate_rule(operand, operation, resource)? { return Ok(true); }
            }
            Ok(false)
        }
        Rule::Not(rule) => Ok(!evaluate_rule(rule, operation, resource)?),
        Rule::Glob { field, pattern } => scalar_value(field, operation, resource)
            .map(|value| glob_match(pattern, value))
            .unwrap_or(Ok(false)),
        Rule::Prefix { field, value } => Ok(scalar_value(field, operation, resource)
            .is_some_and(|held| held.starts_with(value))),
    }
}

pub(crate) fn evaluate_form(form: &Form, operation: &str, resource: &str) -> Result<bool, Refusal> {
    match form {
        Form::Atom { rule, .. } => evaluate_rule(rule, operation, resource),
        Form::All(forms) => {
            for operand in forms {
                if !evaluate_form(operand, operation, resource)? { return Ok(false); }
            }
            Ok(true)
        }
        Form::Any(forms) => {
            for operand in forms {
                if evaluate_form(operand, operation, resource)? { return Ok(true); }
            }
            Ok(false)
        }
        Form::Not(form) => Ok(!evaluate_form(form, operation, resource)?),
    }
}

fn mentions_resource(rule: &Rule) -> bool {
    match rule {
        Rule::Eq { field, .. }
        | Rule::In { field, .. }
        | Rule::Glob { field, .. }
        | Rule::Prefix { field, .. } => field == "resource",
        Rule::All(rules) | Rule::Any(rules) => rules.iter().any(mentions_resource),
        Rule::Not(rule) => mentions_resource(rule),
        Rule::Always | Rule::Never | Rule::Has { .. } => false,
    }
}

fn admits_creation(rule: &Rule) -> bool {
    let Rule::All(rules) = rule else { return true };
    for conjunct in rules {
        match conjunct {
            Rule::Eq { field, value } if field == "operation" => {
                if !matches!(value, Scalar::Text(value) if CREATION_OPERATIONS.contains(&value.as_str())) {
                    return false;
                }
            }
            Rule::In { field, values } if field == "operation" => {
                if !values.iter().any(|value| {
                    matches!(value, Scalar::Text(value) if CREATION_OPERATIONS.contains(&value.as_str()))
                }) {
                    return false;
                }
            }
            _ => {}
        }
    }
    true
}

fn subtree_glob(pattern: &str) -> bool {
    pattern == "**"
        || pattern.strip_suffix("/**").is_some_and(|prefix| {
            !prefix.is_empty() && !prefix.contains('*') && !prefix.contains('?')
        })
}

fn check_resource_predicates(rule: &Rule, noun: &str) -> Result<(), Refusal> {
    match rule {
        Rule::Glob { field, pattern } if field == "resource" => {
            if (pattern.contains('*') || pattern.contains('?')) && !subtree_glob(pattern) {
                return Err(refuse(format!("{noun}: creation-admitting resource glob is not a subtree")));
            }
            Ok(())
        }
        Rule::All(rules) | Rule::Any(rules) => {
            rules.iter().try_for_each(|rule| check_resource_predicates(rule, noun))
        }
        Rule::Not(rule) if mentions_resource(rule) => {
            Err(refuse(format!("{noun}: creation-admitting resource negation is open-ended")))
        }
        _ => Ok(()),
    }
}

fn validate_representable(form: &Form) -> Result<(), Refusal> {
    match form {
        Form::Atom { noun, rule, .. } => {
            if admits_creation(rule) { check_resource_predicates(rule, noun) } else { Ok(()) }
        }
        Form::All(forms) | Form::Any(forms) => forms.iter().try_for_each(validate_representable),
        Form::Not(form) => validate_representable(form),
    }
}

fn access_for(form: &Form, path: &str) -> Result<AccessLevel, Refusal> {
    for operation in CREATION_OPERATIONS {
        if evaluate_form(form, operation, path)? { return Ok(AccessLevel::Write); }
    }
    if evaluate_form(form, "fs.read", path)? { Ok(AccessLevel::Read) } else { Ok(AccessLevel::None) }
}

fn under(path: &str, directory: &str) -> bool {
    path == directory || path.starts_with(&format!("{directory}/"))
}

pub fn plan_from_universe(form: &Form, universe: &ResourceUniverse) -> Result<GroundingPlan, Refusal> {
    validate_representable(form)?;
    let files: Vec<&str> = universe
        .entries
        .iter()
        .filter(|entry| entry.kind == ResourceKind::File)
        .map(|entry| entry.path.as_str())
        .collect();
    let mut decisions = Vec::with_capacity(files.len());
    for path in &files {
        decisions.push(ResourceDecision { path: (*path).to_owned(), access: access_for(form, path)? });
    }
    decisions.sort_by(|left, right| left.path.cmp(&right.path));
    let mut write_subtrees = Vec::new();
    let mut listable_dirs = Vec::new();
    for directory in universe.entries.iter().filter(|entry| entry.kind == ResourceKind::Directory) {
        let held: Vec<&ResourceDecision> = decisions.iter().filter(|decision| under(&decision.path, &directory.path)).collect();
        if held.is_empty() { continue; }
        if held.iter().all(|decision| decision.access == AccessLevel::Write) {
            write_subtrees.push(directory.path.clone());
        }
        if held.iter().all(|decision| decision.access != AccessLevel::None) {
            listable_dirs.push(directory.path.clone());
        }
    }
    write_subtrees.sort();
    listable_dirs.sort();
    let mut denied_symlinks = universe.denied_symlinks.clone();
    denied_symlinks.sort();
    let mut plan = GroundingPlan {
        decisions,
        write_subtrees,
        listable_dirs,
        denied_symlinks,
        plan_digest: String::new(),
    };
    plan.plan_digest = plan_digest_of(&plan);
    harkness_policy::validate_plan(&plan)
        .map_err(|error| Refusal::new(RefusalClass::Policy, error.to_string()))?;
    Ok(plan)
}
