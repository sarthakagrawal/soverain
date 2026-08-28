//! The pure `GroundingPlan -> LandlockRulesetSpec` compiler — W1 of the Phase 0 wall.
//!
//! Contract: plans/phase0-wall-contract.rn §1 (the mapping, verbatim: `"read"` ->
//! `path_beneath(path, READ_FILE)`, `"write"` -> read+write, `"none"` -> no rule,
//! `writeSubtrees` -> the creation family, `listableDirs` -> `READ_DIR`,
//! `deniedSymlinks` -> no rule) and `^compiler-projection` (mask to the ABI, report
//! what the ABI cannot express, never silently widen). The TS surface this projects
//! is frozen: `packages/harkness-core/src/types.ts` (`GroundingPlan`,
//! `CanonicalResourceDecision`, `AccessLevel`) and the plan compiler
//! `packages/harkness-run/src/landlock-subset.ts` (`planFromUniverse`, `planDigest`).
//!
//! {<Fail-closed is the load-bearing property of this module: a plan datum the
//! compiler cannot faithfully express as path/right pairs is REFUSED with a named
//! `Refusal`, never skipped — a silently dropped datum could invert a deny into an
//! allow at the system grain (a scope the substrate believes is covered while
//! nothing enforces it). The closed key set is the sharpest instance: a future plan
//! field carrying deny semantics (say `denySubtrees`) read by an older compiler
//! that ignored unknown keys would compile a ruleset WITHOUT the denial the plan
//! expressed. ^invariant ^hazard>}
//!
//! {<Hostile-input discipline mirrors harkd's re-decode step (wall contract
//! `^harkd-redecode`): closed key sets, a strict integer-only JSON decoder,
//! canonical array order enforced (not repaired), and `planDigest` recomputed and
//! compared — a plan only one process could have read never reaches the enforcement
//! seam. ^contract ^harkd-redecode>}
//!
//! Pure module: no IO of any kind. The filesystem, the probe, and the syscalls
//! belong to W2/W3/W4; everything here is data in, data out.

use crate::abi::{
    handled_fs, handled_net, mask_fs, unmet_obligations, AbiLevel, FsRight, NetRight,
    UnmetObligation,
};

// ---------------------------------------------------------------------------
// Strict JSON with canonical emission
// ---------------------------------------------------------------------------

/// Strict JSON: the one hostile-input boundary, plus the canonical encoding the
/// spec digest is defined over.
///
/// {<The canonical form is byte-compatible with the TS discipline in
/// `landlock-subset.ts` (`canonicalJson`): keys sorted by code point, no
/// whitespace, `JSON.stringify` escaping (`"` `\` `\b` `\t` `\n` `\f` `\r`,
/// other controls as `\u00xx`, everything else literal UTF-8). Rust `str`
/// ordering IS code-point ordering for UTF-8, so a plain byte sort is the
/// contract's sort. Integers only — the plan vocabulary has no floats, so a
/// float in input is hostile and the parse refuses it. ^contract ^invariant>}
pub mod cjson {
    /// A parsed JSON value. Numbers are i64 by design (see module doc).
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub enum Json {
        Null,
        Bool(bool),
        Int(i64),
        Str(String),
        Arr(Vec<Json>),
        Obj(Vec<(String, Json)>),
    }

    impl Json {
        pub fn get(&self, key: &str) -> Option<&Json> {
            match self {
                Json::Obj(entries) => entries.iter().find(|(k, _)| k == key).map(|(_, v)| v),
                _ => None,
            }
        }

        pub fn as_str(&self) -> Option<&str> {
            match self {
                Json::Str(s) => Some(s),
                _ => None,
            }
        }

        pub fn as_int(&self) -> Option<i64> {
            match self {
                Json::Int(n) => Some(*n),
                _ => None,
            }
        }

        pub fn as_arr(&self) -> Option<&[Json]> {
            match self {
                Json::Arr(items) => Some(items),
                _ => None,
            }
        }

        pub fn as_obj(&self) -> Option<&[(String, Json)]> {
            match self {
                Json::Obj(entries) => Some(entries),
                _ => None,
            }
        }
    }

    struct Parser<'a> {
        bytes: &'a [u8],
        pos: usize,
    }

    /// Parses strict JSON. Errors are strings — the caller wraps them in its own
    /// refusal vocabulary. Duplicate object keys are an error (hostile input).
    pub fn parse(text: &str) -> Result<Json, String> {
        let mut parser = Parser { bytes: text.as_bytes(), pos: 0 };
        parser.skip_ws();
        let value = parser.value()?;
        parser.skip_ws();
        if parser.pos != parser.bytes.len() {
            return Err(format!("trailing content at byte {}", parser.pos));
        }
        Ok(value)
    }

    impl<'a> Parser<'a> {
        fn skip_ws(&mut self) {
            while let Some(&b) = self.bytes.get(self.pos) {
                if b == b' ' || b == b'\t' || b == b'\n' || b == b'\r' {
                    self.pos += 1;
                } else {
                    break;
                }
            }
        }

        fn peek(&self) -> Option<u8> {
            self.bytes.get(self.pos).copied()
        }

        fn expect(&mut self, byte: u8) -> Result<(), String> {
            if self.peek() == Some(byte) {
                self.pos += 1;
                Ok(())
            } else {
                Err(format!("expected {:?} at byte {}", byte as char, self.pos))
            }
        }

        fn literal(&mut self, word: &str, value: Json) -> Result<Json, String> {
            if self.bytes[self.pos..].starts_with(word.as_bytes()) {
                self.pos += word.len();
                Ok(value)
            } else {
                Err(format!("invalid literal at byte {}", self.pos))
            }
        }

        fn value(&mut self) -> Result<Json, String> {
            match self.peek() {
                Some(b'n') => self.literal("null", Json::Null),
                Some(b't') => self.literal("true", Json::Bool(true)),
                Some(b'f') => self.literal("false", Json::Bool(false)),
                Some(b'"') => self.string().map(Json::Str),
                Some(b'[') => self.array(),
                Some(b'{') => self.object(),
                Some(b'-') | Some(b'0'..=b'9') => self.integer(),
                _ => Err(format!("unexpected byte at {}", self.pos)),
            }
        }

        fn integer(&mut self) -> Result<Json, String> {
            let start = self.pos;
            if self.peek() == Some(b'-') {
                self.pos += 1;
            }
            let digits_start = self.pos;
            while matches!(self.peek(), Some(b'0'..=b'9')) {
                self.pos += 1;
            }
            if self.pos == digits_start {
                return Err(format!("malformed number at byte {}", start));
            }
            // Integers only: the plan vocabulary has no floats or exponents.
            if matches!(self.peek(), Some(b'.') | Some(b'e') | Some(b'E')) {
                return Err(format!("non-integer number at byte {}", start));
            }
            // No leading zeros (canonical JSON numbers).
            let text = &self.bytes[start..self.pos];
            let digits = if text[0] == b'-' { &text[1..] } else { text };
            if digits.len() > 1 && digits[0] == b'0' {
                return Err(format!("leading zero at byte {}", start));
            }
            let as_str = std::str::from_utf8(text).map_err(|e| e.to_string())?;
            as_str
                .parse::<i64>()
                .map(Json::Int)
                .map_err(|_| format!("integer out of range at byte {}", start))
        }

        fn hex4(&mut self) -> Result<u16, String> {
            let mut out: u16 = 0;
            for _ in 0..4 {
                let b = self.peek().ok_or("unterminated \\u escape".to_string())?;
                let digit = match b {
                    b'0'..=b'9' => b - b'0',
                    b'a'..=b'f' => b - b'a' + 10,
                    b'A'..=b'F' => b - b'A' + 10,
                    _ => return Err(format!("invalid \\u escape at byte {}", self.pos)),
                };
                out = (out << 4) | u16::from(digit);
                self.pos += 1;
            }
            Ok(out)
        }

        fn string(&mut self) -> Result<String, String> {
            self.expect(b'"')?;
            let mut out = String::new();
            loop {
                let b = self.peek().ok_or("unterminated string".to_string())?;
                match b {
                    b'"' => {
                        self.pos += 1;
                        return Ok(out);
                    }
                    b'\\' => {
                        self.pos += 1;
                        let esc = self.peek().ok_or("unterminated escape".to_string())?;
                        self.pos += 1;
                        match esc {
                            b'"' => out.push('"'),
                            b'\\' => out.push('\\'),
                            b'/' => out.push('/'),
                            b'b' => out.push('\u{0008}'),
                            b'f' => out.push('\u{000C}'),
                            b'n' => out.push('\n'),
                            b'r' => out.push('\r'),
                            b't' => out.push('\t'),
                            b'u' => {
                                let first = self.hex4()?;
                                let code = if (0xD800..0xDC00).contains(&first) {
                                    // Surrogate pair.
                                    self.expect(b'\\')?;
                                    self.expect(b'u')?;
                                    let second = self.hex4()?;
                                    if !(0xDC00..0xE000).contains(&second) {
                                        return Err("unpaired surrogate".to_string());
                                    }
                                    0x10000
                                        + ((u32::from(first) - 0xD800) << 10)
                                        + (u32::from(second) - 0xDC00)
                                } else if (0xDC00..0xE000).contains(&first) {
                                    return Err("unpaired surrogate".to_string());
                                } else {
                                    u32::from(first)
                                };
                                out.push(
                                    char::from_u32(code)
                                        .ok_or("invalid code point".to_string())?,
                                );
                            }
                            _ => return Err(format!("invalid escape at byte {}", self.pos)),
                        }
                    }
                    0x00..=0x1F => {
                        return Err(format!("raw control byte in string at {}", self.pos))
                    }
                    _ => {
                        // Consume one UTF-8 scalar (input is a &str, so boundaries hold).
                        let rest = std::str::from_utf8(&self.bytes[self.pos..])
                            .map_err(|e| e.to_string())?;
                        let ch = rest.chars().next().ok_or("unterminated string".to_string())?;
                        out.push(ch);
                        self.pos += ch.len_utf8();
                    }
                }
            }
        }

        fn array(&mut self) -> Result<Json, String> {
            self.expect(b'[')?;
            let mut items = Vec::new();
            self.skip_ws();
            if self.peek() == Some(b']') {
                self.pos += 1;
                return Ok(Json::Arr(items));
            }
            loop {
                self.skip_ws();
                items.push(self.value()?);
                self.skip_ws();
                match self.peek() {
                    Some(b',') => {
                        self.pos += 1;
                    }
                    Some(b']') => {
                        self.pos += 1;
                        return Ok(Json::Arr(items));
                    }
                    _ => return Err(format!("expected ',' or ']' at byte {}", self.pos)),
                }
            }
        }

        fn object(&mut self) -> Result<Json, String> {
            self.expect(b'{')?;
            let mut entries: Vec<(String, Json)> = Vec::new();
            self.skip_ws();
            if self.peek() == Some(b'}') {
                self.pos += 1;
                return Ok(Json::Obj(entries));
            }
            loop {
                self.skip_ws();
                let key = self.string()?;
                if entries.iter().any(|(k, _)| *k == key) {
                    return Err(format!("duplicate object key {:?}", key));
                }
                self.skip_ws();
                self.expect(b':')?;
                self.skip_ws();
                let value = self.value()?;
                entries.push((key, value));
                self.skip_ws();
                match self.peek() {
                    Some(b',') => {
                        self.pos += 1;
                    }
                    Some(b'}') => {
                        self.pos += 1;
                        return Ok(Json::Obj(entries));
                    }
                    _ => return Err(format!("expected ',' or '}}' at byte {}", self.pos)),
                }
            }
        }
    }

    /// `JSON.stringify` string escaping, byte-for-byte.
    fn escape_into(out: &mut String, text: &str) {
        out.push('"');
        for ch in text.chars() {
            match ch {
                '"' => out.push_str("\\\""),
                '\\' => out.push_str("\\\\"),
                '\u{0008}' => out.push_str("\\b"),
                '\t' => out.push_str("\\t"),
                '\n' => out.push_str("\\n"),
                '\u{000C}' => out.push_str("\\f"),
                '\r' => out.push_str("\\r"),
                c if (c as u32) < 0x20 => {
                    out.push_str(&format!("\\u{:04x}", c as u32));
                }
                c => out.push(c),
            }
        }
        out.push('"');
    }

    fn emit_into(out: &mut String, value: &Json) {
        match value {
            Json::Null => out.push_str("null"),
            Json::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
            Json::Int(n) => out.push_str(&n.to_string()),
            Json::Str(s) => escape_into(out, s),
            Json::Arr(items) => {
                out.push('[');
                for (index, item) in items.iter().enumerate() {
                    if index > 0 {
                        out.push(',');
                    }
                    emit_into(out, item);
                }
                out.push(']');
            }
            Json::Obj(entries) => {
                let mut sorted: Vec<&(String, Json)> = entries.iter().collect();
                sorted.sort_by(|a, b| a.0.cmp(&b.0));
                out.push('{');
                for (index, (key, held)) in sorted.iter().enumerate() {
                    if index > 0 {
                        out.push(',');
                    }
                    escape_into(out, key);
                    out.push(':');
                    emit_into(out, held);
                }
                out.push('}');
            }
        }
    }

    /// Canonical bytes: keys code-point sorted, no whitespace.
    pub fn emit_canonical(value: &Json) -> String {
        let mut out = String::new();
        emit_into(&mut out, value);
        out
    }

    fn emit_pretty_into(out: &mut String, value: &Json, indent: usize) {
        let pad = "  ".repeat(indent);
        let pad_in = "  ".repeat(indent + 1);
        match value {
            Json::Arr(items) if !items.is_empty() => {
                out.push_str("[\n");
                for (index, item) in items.iter().enumerate() {
                    out.push_str(&pad_in);
                    emit_pretty_into(out, item, indent + 1);
                    if index + 1 < items.len() {
                        out.push(',');
                    }
                    out.push('\n');
                }
                out.push_str(&pad);
                out.push(']');
            }
            Json::Obj(entries) if !entries.is_empty() => {
                let mut sorted: Vec<&(String, Json)> = entries.iter().collect();
                sorted.sort_by(|a, b| a.0.cmp(&b.0));
                out.push_str("{\n");
                for (index, (key, held)) in sorted.iter().enumerate() {
                    out.push_str(&pad_in);
                    escape_into(out, key);
                    out.push_str(": ");
                    emit_pretty_into(out, held, indent + 1);
                    if index + 1 < sorted.len() {
                        out.push(',');
                    }
                    out.push('\n');
                }
                out.push_str(&pad);
                out.push('}');
            }
            other => emit_into(out, other),
        }
    }

    /// Pretty form for the vector files on disk (audit-readable); same key order
    /// as the canonical form, so a pretty file re-parses to identical canonical
    /// bytes.
    pub fn emit_pretty(value: &Json) -> String {
        let mut out = String::new();
        emit_pretty_into(&mut out, value, 0);
        out.push('\n');
        out
    }
}

// ---------------------------------------------------------------------------
// SHA-256 (FIPS 180-4), in-crate
// ---------------------------------------------------------------------------

/// {<In-crate by the zero-dependency ruling (see Cargo.toml). Correctness is not
/// taken on faith: every ok-vector's `planDigest` was computed with node:crypto
/// through the TS `canonicalJson` discipline, and `validate_plan` recomputes it
/// here — a defect in this implementation fails every vector test loudly.
/// ^why ^invariant ^compiler-vectors>}
mod sha256 {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
        0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
        0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
        0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
        0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
        0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
        0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
        0xc67178f2,
    ];

    pub fn digest_hex(message: &[u8]) -> String {
        let mut h: [u32; 8] = [
            0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
            0x5be0cd19,
        ];

        let bit_len = (message.len() as u64).wrapping_mul(8);
        let mut padded = message.to_vec();
        padded.push(0x80);
        while padded.len() % 64 != 56 {
            padded.push(0);
        }
        padded.extend_from_slice(&bit_len.to_be_bytes());

        let mut w = [0u32; 64];
        for block in padded.chunks_exact(64) {
            for (i, word) in w.iter_mut().take(16).enumerate() {
                *word = u32::from_be_bytes([
                    block[4 * i],
                    block[4 * i + 1],
                    block[4 * i + 2],
                    block[4 * i + 3],
                ]);
            }
            for i in 16..64 {
                let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
                let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
                w[i] = w[i - 16]
                    .wrapping_add(s0)
                    .wrapping_add(w[i - 7])
                    .wrapping_add(s1);
            }

            let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
            for i in 0..64 {
                let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
                let ch = (e & f) ^ ((!e) & g);
                let temp1 = hh
                    .wrapping_add(s1)
                    .wrapping_add(ch)
                    .wrapping_add(K[i])
                    .wrapping_add(w[i]);
                let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
                let maj = (a & b) ^ (a & c) ^ (b & c);
                let temp2 = s0.wrapping_add(maj);
                hh = g;
                g = f;
                f = e;
                e = d.wrapping_add(temp1);
                d = c;
                c = b;
                b = a;
                a = temp1.wrapping_add(temp2);
            }

            h[0] = h[0].wrapping_add(a);
            h[1] = h[1].wrapping_add(b);
            h[2] = h[2].wrapping_add(c);
            h[3] = h[3].wrapping_add(d);
            h[4] = h[4].wrapping_add(e);
            h[5] = h[5].wrapping_add(f);
            h[6] = h[6].wrapping_add(g);
            h[7] = h[7].wrapping_add(hh);
        }

        let mut out = String::with_capacity(64);
        for word in h {
            out.push_str(&format!("{:08x}", word));
        }
        out
    }
}

/// Lowercase-hex SHA-256, the digest primitive `planDigest`/`specDigest` use.
pub fn sha256_hex(bytes: &[u8]) -> String {
    sha256::digest_hex(bytes)
}

// ---------------------------------------------------------------------------
// The plan vocabulary (mirrors packages/harkness-core/src/types.ts, frozen)
// ---------------------------------------------------------------------------

/// `AccessLevel` from harkness-core: the closed per-file grant vocabulary.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AccessLevel {
    None,
    Read,
    Write,
}

impl AccessLevel {
    pub fn as_str(self) -> &'static str {
        match self {
            AccessLevel::None => "none",
            AccessLevel::Read => "read",
            AccessLevel::Write => "write",
        }
    }
}

/// `CanonicalResourceDecision`: one per universe file, sorted by path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResourceDecision {
    pub path: String,
    pub access: AccessLevel,
}

/// `GroundingPlan`, field for field. Paths are canonical workspace-relative
/// (forward slashes, no leading `/`, no `.`/`..`/empty segments).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GroundingPlan {
    pub decisions: Vec<ResourceDecision>,
    pub write_subtrees: Vec<String>,
    pub listable_dirs: Vec<String>,
    pub denied_symlinks: Vec<String>,
    pub plan_digest: String,
}

// ---------------------------------------------------------------------------
// Refusals
// ---------------------------------------------------------------------------

/// The closed refusal vocabulary. Every code names a defect class the compiler
/// refuses to compile through; the serialized kebab strings are frozen in the
/// golden vectors.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RefusalCode {
    /// Not decodable as a plan at all (bad JSON, wrong shape, bad digest syntax).
    MalformedPlan,
    /// A key outside the closed set — including any predicate-shaped extension.
    UnknownKey,
    /// An access string outside `none|read|write`.
    UnknownAccessLevel,
    /// A path that is not canonical workspace-relative form.
    NonCanonicalPath,
    /// A path with a dot-led segment: no enumerated universe produces one.
    DotSegmentPath,
    /// A list not in strict code-point order.
    NonCanonicalOrder,
    /// The same path twice in one list.
    DuplicatePath,
    /// Cross-field contradiction no `planFromUniverse` output can carry.
    IncoherentPlan,
    /// The recomputed digest of the four grant fields differs from `planDigest`.
    PlanDigestMismatch,
    /// An ABI level outside 1..=4.
    UnsupportedAbi,
}

impl RefusalCode {
    pub fn as_str(self) -> &'static str {
        match self {
            RefusalCode::MalformedPlan => "malformed-plan",
            RefusalCode::UnknownKey => "unknown-key",
            RefusalCode::UnknownAccessLevel => "unknown-access-level",
            RefusalCode::NonCanonicalPath => "non-canonical-path",
            RefusalCode::DotSegmentPath => "dot-segment-path",
            RefusalCode::NonCanonicalOrder => "non-canonical-order",
            RefusalCode::DuplicatePath => "duplicate-path",
            RefusalCode::IncoherentPlan => "incoherent-plan",
            RefusalCode::PlanDigestMismatch => "plan-digest-mismatch",
            RefusalCode::UnsupportedAbi => "unsupported-abi",
        }
    }
}

/// A loud refusal: the code, the offending datum, and one plain sentence.
///
/// {<A refusal is the compiler's ONLY alternative to a faithful ruleset — there is
/// no "compiled with omissions" state, so no consumer can mistake a partial
/// projection for a covering one. ^invariant>}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Refusal {
    pub code: RefusalCode,
    /// The path, key, or value that triggered the refusal.
    pub context: String,
    pub detail: String,
}

impl std::fmt::Display for Refusal {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{} ({}): {}", self.code.as_str(), self.context, self.detail)
    }
}

impl std::error::Error for Refusal {}

// ---------------------------------------------------------------------------
// The ruleset spec
// ---------------------------------------------------------------------------

/// Pinned schema string carried by every emitted spec.
pub const SCHEMA_VERSION: &str = "harkness/landlock-ruleset@1";

/// What a `path_beneath` rule anchors on. The launcher (W3) asserts the real
/// dirent kind matches at apply time — a spec/reality disagreement is a refusal
/// there, so `kind` strengthens fail-closed rather than decorating.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ResourceKind {
    File,
    Directory,
}

impl ResourceKind {
    pub fn as_str(self) -> &'static str {
        match self {
            ResourceKind::File => "file",
            ResourceKind::Directory => "directory",
        }
    }
}

/// One `path_beneath` rule: a canonical workspace-relative anchor plus its granted
/// rights (name-sorted). The launcher resolves `canonicalRoot + "/" + path`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PathBeneathRule {
    pub kind: ResourceKind,
    pub path: String,
    pub rights: Vec<FsRight>,
}

/// A TCP port rule. W1 emits none — the plan vocabulary carries no network
/// grants, so at ABI 4 the handled net mask with zero rules is a total TCP
/// denial for the restricted thread; the type exists so the spec shape is stable
/// for W3.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NetRule {
    pub port: u16,
    pub rights: Vec<NetRight>,
}

/// The compiled, ABI-projected ruleset: pure data, one `landlock_create_ruleset`
/// + `landlock_add_rule`* + `landlock_restrict_self` invocation's worth.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LandlockRulesetSpec {
    pub schema_version: &'static str,
    pub abi: AbiLevel,
    pub handled_access_fs: Vec<FsRight>,
    pub handled_access_net: Vec<NetRight>,
    pub path_beneath: Vec<PathBeneathRule>,
    pub net_rules: Vec<NetRule>,
    pub unmet_obligations: Vec<UnmetObligation>,
    /// Carried from the validated plan — binds the spec to WHAT was granted.
    pub plan_digest: String,
    /// sha256 of the canonical spec JSON without this field.
    pub spec_digest: String,
}

// ---------------------------------------------------------------------------
// Behavior (W1) — implemented after the test suite runs RED
// ---------------------------------------------------------------------------

fn refuse(code: RefusalCode, context: &str, detail: &str) -> Refusal {
    Refusal { code, context: context.to_owned(), detail: detail.to_owned() }
}

/// sha256 over the canonical JSON of the four grant fields — byte-compatible with
/// `planDigest` in `landlock-subset.ts` (`planDigest` is not part of its own input).
pub fn plan_digest_of(plan: &GroundingPlan) -> String {
    let decisions = cjson::Json::Arr(
        plan.decisions
            .iter()
            .map(|decision| {
                cjson::Json::Obj(vec![
                    ("access".to_owned(), cjson::Json::Str(decision.access.as_str().to_owned())),
                    ("path".to_owned(), cjson::Json::Str(decision.path.clone())),
                ])
            })
            .collect(),
    );
    let strings = |values: &[String]| {
        cjson::Json::Arr(values.iter().map(|v| cjson::Json::Str(v.clone())).collect())
    };
    let four = cjson::Json::Obj(vec![
        ("decisions".to_owned(), decisions),
        ("writeSubtrees".to_owned(), strings(&plan.write_subtrees)),
        ("listableDirs".to_owned(), strings(&plan.listable_dirs)),
        ("deniedSymlinks".to_owned(), strings(&plan.denied_symlinks)),
    ]);
    sha256_hex(cjson::emit_canonical(&four).as_bytes())
}

/// One path's defect, if any. Canonical workspace-relative form only: non-empty,
/// relative, forward slashes, no empty/`.`/`..` segments, no control bytes (a NUL
/// could not cross the C seam), and no dot-led segment (the M3 enumeration skips
/// them, so no honest plan carries one — and `.git` is an escape channel).
fn path_defect(path: &str) -> Option<(RefusalCode, &'static str)> {
    if path.is_empty() {
        return Some((RefusalCode::NonCanonicalPath, "empty path"));
    }
    if path.starts_with('/') {
        return Some((RefusalCode::NonCanonicalPath, "absolute path"));
    }
    for segment in path.split('/') {
        if segment.is_empty() {
            return Some((RefusalCode::NonCanonicalPath, "empty segment"));
        }
        if segment == "." || segment == ".." {
            return Some((RefusalCode::NonCanonicalPath, "dot or dot-dot segment"));
        }
        if segment.starts_with('.') {
            return Some((
                RefusalCode::DotSegmentPath,
                "dot-led segment: the enumerated universe never contains one",
            ));
        }
        if segment.chars().any(|c| (c as u32) < 0x20) {
            return Some((RefusalCode::NonCanonicalPath, "control byte in segment"));
        }
    }
    None
}

/// Strict ascending order (Rust `str` order IS code-point order for UTF-8);
/// an equal neighbour is a duplicate, a descending one is non-canonical order.
fn order_defect<'p>(paths: impl Iterator<Item = &'p str>) -> Option<(RefusalCode, &'p str)> {
    let mut previous: Option<&str> = None;
    for path in paths {
        if let Some(prev) = previous {
            if path == prev {
                return Some((RefusalCode::DuplicatePath, path));
            }
            if path < prev {
                return Some((RefusalCode::NonCanonicalOrder, path));
            }
        }
        previous = Some(path);
    }
    None
}

/// Validates a typed plan. Check order is pinned and observable through refusal
/// codes: (1) path canonicality per list (decisions, writeSubtrees, listableDirs,
/// deniedSymlinks), (2) strict order + duplicates per list, (3) cross-field
/// coherence, (4) digest — so a forger cannot learn a digest from the refusal
/// order, and canonical form is enforced, never repaired.
pub fn validate_plan(plan: &GroundingPlan) -> Result<(), Refusal> {
    let lists: [(&str, Vec<&str>); 4] = [
        ("decisions", plan.decisions.iter().map(|d| d.path.as_str()).collect()),
        ("writeSubtrees", plan.write_subtrees.iter().map(String::as_str).collect()),
        ("listableDirs", plan.listable_dirs.iter().map(String::as_str).collect()),
        ("deniedSymlinks", plan.denied_symlinks.iter().map(String::as_str).collect()),
    ];

    for (list, paths) in &lists {
        for path in paths {
            if let Some((code, why)) = path_defect(path) {
                return Err(refuse(code, path, &format!("{why} (in {list})")));
            }
        }
    }
    for (list, paths) in &lists {
        if let Some((code, path)) = order_defect(paths.iter().copied()) {
            return Err(refuse(code, path, &format!("{list} is not in strict canonical order")));
        }
    }

    // Coherence: contradictions no planFromUniverse output can carry.
    let decision_paths: std::collections::BTreeSet<&str> =
        plan.decisions.iter().map(|d| d.path.as_str()).collect();
    let dir_paths: std::collections::BTreeSet<&str> = plan
        .write_subtrees
        .iter()
        .chain(plan.listable_dirs.iter())
        .map(String::as_str)
        .collect();
    if let Some(path) = decision_paths.intersection(&dir_paths).next() {
        return Err(refuse(
            RefusalCode::IncoherentPlan,
            path,
            "named as both a file decision and a directory grant",
        ));
    }
    for symlink in &plan.denied_symlinks {
        if decision_paths.contains(symlink.as_str()) || dir_paths.contains(symlink.as_str()) {
            return Err(refuse(
                RefusalCode::IncoherentPlan,
                symlink,
                "a denied symlink cannot also be a granted resource",
            ));
        }
    }
    for subtree in &plan.write_subtrees {
        if !plan.listable_dirs.iter().any(|dir| dir == subtree) {
            return Err(refuse(
                RefusalCode::IncoherentPlan,
                subtree,
                "a write subtree is always listable (all-write implies all>=read)",
            ));
        }
    }

    // Digest: the plan's own seal, recomputed here.
    let digest = &plan.plan_digest;
    let is_hex64 = digest.len() == 64
        && digest.chars().all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c));
    if !is_hex64 {
        return Err(refuse(
            RefusalCode::MalformedPlan,
            "planDigest",
            "planDigest is not 64 lowercase hex characters",
        ));
    }
    let recomputed = plan_digest_of(plan);
    if recomputed != *digest {
        return Err(refuse(
            RefusalCode::PlanDigestMismatch,
            "planDigest",
            "the four grant fields do not re-digest to the plan's own planDigest",
        ));
    }
    Ok(())
}

const PLAN_KEYS: [&str; 5] =
    ["decisions", "deniedSymlinks", "listableDirs", "planDigest", "writeSubtrees"];
const DECISION_KEYS: [&str; 2] = ["access", "path"];

fn string_list(value: &cjson::Json, field: &str) -> Result<Vec<String>, Refusal> {
    let items = value.as_arr().ok_or_else(|| {
        refuse(RefusalCode::MalformedPlan, field, "expected an array of strings")
    })?;
    let mut out = Vec::with_capacity(items.len());
    for item in items {
        out.push(
            item.as_str()
                .ok_or_else(|| {
                    refuse(RefusalCode::MalformedPlan, field, "expected an array of strings")
                })?
                .to_owned(),
        );
    }
    Ok(out)
}

/// The hostile-input boundary: strict JSON, closed key sets, then `validate_plan`.
/// A value this returns is a fully validated plan by construction.
pub fn parse_plan(json: &str) -> Result<GroundingPlan, Refusal> {
    let value = cjson::parse(json)
        .map_err(|e| refuse(RefusalCode::MalformedPlan, "json", &format!("not strict JSON: {e}")))?;
    let entries = value
        .as_obj()
        .ok_or_else(|| refuse(RefusalCode::MalformedPlan, "json", "plan is not an object"))?;

    // Closed key set FIRST: an unknown key may carry semantics (a predicate, a
    // deny list) this compiler cannot project, so it is refused before anything
    // else is believed.
    for (key, _) in entries {
        if !PLAN_KEYS.contains(&key.as_str()) {
            return Err(refuse(
                RefusalCode::UnknownKey,
                key,
                "outside the closed GroundingPlan key set; a datum this compiler \
                 cannot project must be refused, never dropped",
            ));
        }
    }
    for key in PLAN_KEYS {
        if value.get(key).is_none() {
            return Err(refuse(RefusalCode::MalformedPlan, key, "required plan field missing"));
        }
    }

    let decisions_value = value.get("decisions").expect("checked");
    let decision_items = decisions_value.as_arr().ok_or_else(|| {
        refuse(RefusalCode::MalformedPlan, "decisions", "expected an array of decisions")
    })?;
    let mut decisions = Vec::with_capacity(decision_items.len());
    for item in decision_items {
        let fields = item.as_obj().ok_or_else(|| {
            refuse(RefusalCode::MalformedPlan, "decisions", "expected a decision object")
        })?;
        for (key, _) in fields {
            if !DECISION_KEYS.contains(&key.as_str()) {
                return Err(refuse(
                    RefusalCode::UnknownKey,
                    key,
                    "outside the closed decision key set; Landlock expresses paths \
                     and rights, so a predicate-shaped clause is unrepresentable \
                     and must be refused, never dropped",
                ));
            }
        }
        let path = item
            .get("path")
            .and_then(cjson::Json::as_str)
            .ok_or_else(|| refuse(RefusalCode::MalformedPlan, "path", "decision path must be a string"))?;
        let access_text = item
            .get("access")
            .and_then(cjson::Json::as_str)
            .ok_or_else(|| refuse(RefusalCode::MalformedPlan, "access", "decision access must be a string"))?;
        let access = match access_text {
            "none" => AccessLevel::None,
            "read" => AccessLevel::Read,
            "write" => AccessLevel::Write,
            other => {
                return Err(refuse(
                    RefusalCode::UnknownAccessLevel,
                    other,
                    "outside the closed access vocabulary none|read|write",
                ))
            }
        };
        decisions.push(ResourceDecision { path: path.to_owned(), access });
    }

    let plan = GroundingPlan {
        decisions,
        write_subtrees: string_list(value.get("writeSubtrees").expect("checked"), "writeSubtrees")?,
        listable_dirs: string_list(value.get("listableDirs").expect("checked"), "listableDirs")?,
        denied_symlinks: string_list(
            value.get("deniedSymlinks").expect("checked"),
            "deniedSymlinks",
        )?,
        plan_digest: value
            .get("planDigest")
            .and_then(cjson::Json::as_str)
            .ok_or_else(|| refuse(RefusalCode::MalformedPlan, "planDigest", "must be a string"))?
            .to_owned(),
    };
    validate_plan(&plan)?;
    Ok(plan)
}

/// Full-ABI rights of one per-file `write` grant; masked to the target ABI.
/// {<`truncate` rides with the write class (wall contract: TRUNCATE=ABI3): with
/// truncate handled but granted nowhere, every O_TRUNC open — the plainest
/// fs.write there is — would fail on the granted file itself, failing the
/// battery's arm A (the in-scope operation must still succeed). ^why>}
const WRITE_FILE_RIGHTS: [FsRight; 3] = [FsRight::ReadFile, FsRight::WriteFile, FsRight::Truncate];

/// Full-ABI rights of a write subtree — v1 `WRITE_SUBTREE_RIGHTS` in name form:
/// creation of not-yet-named siblings exactly where the plan grants creation.
/// {<Excluded by ruling: `execute` (the plan never grants exec by path — proc.exec
/// is template/launcher territory) and `make_char`/`make_block` (device nodes are
/// not workspace artifacts and need CAP_MKNOD besides — granting them would be
/// authority the plan never spoke). Included: `refer` (atomic rename-into-place
/// within the subtree, bounded by Landlock's own both-ends-granted REFER check)
/// and `truncate` (overwrite-in-place). ^decision ^why>}
const WRITE_SUBTREE_RIGHTS: [FsRight; 12] = [
    FsRight::WriteFile,
    FsRight::ReadFile,
    FsRight::ReadDir,
    FsRight::RemoveDir,
    FsRight::RemoveFile,
    FsRight::MakeDir,
    FsRight::MakeReg,
    FsRight::MakeSock,
    FsRight::MakeFifo,
    FsRight::MakeSym,
    FsRight::Refer,
    FsRight::Truncate,
];

fn sorted_by_name(rights: impl IntoIterator<Item = FsRight>) -> Vec<FsRight> {
    let mut out: Vec<FsRight> = rights.into_iter().collect();
    out.sort_by_key(|r| r.name());
    out.dedup();
    out
}

/// The pure projection. Re-validates its input (a hand-built plan gets no trust),
/// then compiles per the wall contract §1 mapping, masked to `abi`:
/// `read` -> read_file; `write` -> read_file+write_file(+truncate); `none` -> no
/// rule; writeSubtrees -> the creation family; listableDirs -> read_dir;
/// deniedSymlinks -> no rule (the plan already denies them; deny-by-default
/// covers every path without a rule).
pub fn compile_plan(plan: &GroundingPlan, abi: AbiLevel) -> Result<LandlockRulesetSpec, Refusal> {
    validate_plan(plan)?;

    use std::collections::BTreeMap;
    let mut rules: BTreeMap<String, (ResourceKind, Vec<FsRight>)> = BTreeMap::new();
    let mut grant = |path: &str, kind: ResourceKind, rights: &[FsRight]| -> Result<(), Refusal> {
        let entry = rules.entry(path.to_owned()).or_insert((kind, Vec::new()));
        if entry.0 != kind {
            // Unreachable after validate_plan; kept as a refusal, never a panic.
            return Err(refuse(RefusalCode::IncoherentPlan, path, "file/directory conflict"));
        }
        entry.1.extend(mask_fs(rights, abi));
        Ok(())
    };

    for decision in &plan.decisions {
        match decision.access {
            AccessLevel::None => {}
            AccessLevel::Read => grant(&decision.path, ResourceKind::File, &[FsRight::ReadFile])?,
            AccessLevel::Write => grant(&decision.path, ResourceKind::File, &WRITE_FILE_RIGHTS)?,
        }
    }
    for dir in &plan.listable_dirs {
        grant(dir, ResourceKind::Directory, &[FsRight::ReadDir])?;
    }
    for dir in &plan.write_subtrees {
        grant(dir, ResourceKind::Directory, &WRITE_SUBTREE_RIGHTS)?;
    }

    let path_beneath: Vec<PathBeneathRule> = rules
        .into_iter()
        .map(|(path, (kind, rights))| PathBeneathRule {
            kind,
            path,
            rights: sorted_by_name(rights),
        })
        .collect();

    let mut spec = LandlockRulesetSpec {
        schema_version: SCHEMA_VERSION,
        abi,
        handled_access_fs: sorted_by_name(handled_fs(abi)),
        handled_access_net: handled_net(abi),
        path_beneath,
        net_rules: Vec::new(),
        unmet_obligations: unmet_obligations(abi, !plan.write_subtrees.is_empty()),
        plan_digest: plan.plan_digest.clone(),
        spec_digest: String::new(),
    };
    spec.spec_digest = sha256_hex(cjson::emit_canonical(&spec_json_core(&spec)).as_bytes());
    Ok(spec)
}

/// The seam the vectors drive: ABI first (`unsupported-abi` outside 1..=4), then
/// `parse_plan`, then `compile_plan`.
pub fn compile_plan_json(
    plan_json: &str,
    abi_level: i64,
) -> Result<LandlockRulesetSpec, Refusal> {
    let abi = AbiLevel::from_int(abi_level).ok_or_else(|| {
        refuse(
            RefusalCode::UnsupportedAbi,
            &abi_level.to_string(),
            "this compiler projects Landlock ABI 1..=4 only; an unruled level is \
             refused rather than guessed at",
        )
    })?;
    let plan = parse_plan(plan_json)?;
    compile_plan(&plan, abi)
}

/// The spec's JSON entries WITHOUT `specDigest` — the digest's exact input.
fn spec_json_core(spec: &LandlockRulesetSpec) -> cjson::Json {
    use cjson::Json;
    let names = |rights: &[FsRight]| {
        Json::Arr(rights.iter().map(|r| Json::Str(r.name().to_owned())).collect())
    };
    let net_names = |rights: &[NetRight]| {
        Json::Arr(rights.iter().map(|r| Json::Str(r.name().to_owned())).collect())
    };
    let rules = Json::Arr(
        spec.path_beneath
            .iter()
            .map(|rule| {
                Json::Obj(vec![
                    ("kind".to_owned(), Json::Str(rule.kind.as_str().to_owned())),
                    ("path".to_owned(), Json::Str(rule.path.clone())),
                    ("rights".to_owned(), names(&rule.rights)),
                ])
            })
            .collect(),
    );
    let net_rules = Json::Arr(
        spec.net_rules
            .iter()
            .map(|rule| {
                Json::Obj(vec![
                    ("port".to_owned(), Json::Int(i64::from(rule.port))),
                    ("rights".to_owned(), net_names(&rule.rights)),
                ])
            })
            .collect(),
    );
    let obligations = Json::Arr(
        spec.unmet_obligations
            .iter()
            .map(|o| {
                Json::Obj(vec![
                    ("class".to_owned(), Json::Str(o.class.to_owned())),
                    ("detail".to_owned(), Json::Str(o.detail.to_owned())),
                    ("mechanism".to_owned(), Json::Str(o.mechanism.to_owned())),
                ])
            })
            .collect(),
    );
    Json::Obj(vec![
        ("abi".to_owned(), Json::Int(spec.abi.as_int())),
        ("handledAccessFs".to_owned(), names(&spec.handled_access_fs)),
        ("handledAccessNet".to_owned(), net_names(&spec.handled_access_net)),
        ("netRules".to_owned(), net_rules),
        ("pathBeneath".to_owned(), rules),
        ("planDigest".to_owned(), Json::Str(spec.plan_digest.clone())),
        ("schemaVersion".to_owned(), Json::Str(spec.schema_version.to_owned())),
        ("unmetObligations".to_owned(), obligations),
    ])
}

/// The spec as a JSON value, `specDigest` included.
pub fn spec_to_json(spec: &LandlockRulesetSpec) -> cjson::Json {
    match spec_json_core(spec) {
        cjson::Json::Obj(mut entries) => {
            entries.push(("specDigest".to_owned(), cjson::Json::Str(spec.spec_digest.clone())));
            cjson::Json::Obj(entries)
        }
        _ => unreachable!("spec_json_core always returns an object"),
    }
}

/// The canonical bytes of the full spec — what determinism is asserted over and
/// what the frozen vectors are compared against.
pub fn canonical_spec_json(spec: &LandlockRulesetSpec) -> String {
    cjson::emit_canonical(&spec_to_json(spec))
}
