import CatScript.Syntax
/-!
# RustPrelude — the CatScript runtime, verbatim Rust

{<This module holds the text of the runtime every compiled program carries: the
two traits `Show` and `CatEq`, the impls for the built-in types, and every row
of Builtins.lean under its `rust` name. It is Rust, not Lean: it is written and
tested as Rust (`rustc --edition 2021 -O`) and lives here as a string so that a
CatScript binary depends on nothing but `rustc`. ^invariant ^no-crates>}

{<It comes in two parts. `core` is emitted for every program. `render` defines
`Expr.render` and refers to the `Expr`, `Pat` and `Lit` enums the emitter
produces from the prelude's own `data` declarations, so it is emitted only when
the program declares them — which the real front end always does, because
Main.lean prepends Prelude.source to every program. `rustPrelude` in Rust.lean
is the two parts joined, which is the whole runtime and the definition the
contract names. ^constraint ^two-parts ^conditional-render>}
-/

namespace CatScript.RustPrelude

/-- The runtime every program carries: traits, impls, builtins. -/
def core : String := r##"#![allow(dead_code, unused_variables, unused_imports, non_snake_case, non_camel_case_types, unused_parens, unused_mut, unreachable_code)]
use std::rc::Rc;

// {<The CatScript runtime is this file and nothing else: no crate, no build
// script, one `rustc --edition 2021 -O out.rs`. Everything a compiled program
// needs that is not the program is here. ^invariant ^no-crates>}

// ---------------------------------------------------------------- numbers ---

// {<One text for a number in every backend: the shortest decimal that parses
// back, never in exponent notation, no point after an integral value. Rust's
// `Display` for `f64` is that text already; the three exceptions are negative
// zero, which prints `0`, and the non-finite values. ^invariant ^one-format>}
fn cat_num_text(x: f64) -> String {
    if x.is_nan() {
        "NaN".to_string()
    } else if x.is_infinite() {
        if x < 0.0 { "-inf".to_string() } else { "inf".to_string() }
    } else if x == 0.0 {
        "0".to_string()
    } else {
        format!("{}", x)
    }
}

// {<A number used as an index or a count is truncated toward zero; a negative
// one is zero; nothing indexes far enough to allocate. ^invariant ^total>}
fn cat_idx(n: f64) -> usize {
    if n.is_nan() { return 0; }
    let t = n.trunc();
    if t <= 0.0 { 0 } else if t >= 4_294_967_295.0 { 4_294_967_295 } else { t as usize }
}

// {<An INDEX is not a count: a negative or NaN index names no position and gives
// `None`, where a negative count is zero. Mirrors the evaluator's `Prim.index?`.
// ^invariant ^index-not-count>}
fn cat_index(n: f64) -> Option<usize> {
    if n.is_nan() { return None; }
    let t = n.trunc();
    if t < 0.0 || t >= 9007199254740992.0 { None } else { Some(t as usize) }
}

fn cat_json_quote(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\t' => out.push_str("\\t"),
            '\r' => out.push_str("\\r"),
            _ => out.push(c),
        }
    }
    out.push('"');
    out
}

// ------------------------------------------------------------------- Show ---

// {<`show` is the text of a value at the top level; `show_in` is its text
// inside a structure. They differ for exactly one type: a string is verbatim
// at the top and JSON-quoted inside. ^invariant ^show-format>}
trait Show {
    fn show(&self) -> String;
    fn show_in(&self) -> String { self.show() }
}

impl Show for f64 {
    fn show(&self) -> String { cat_num_text(*self) }
}
impl Show for String {
    fn show(&self) -> String { self.clone() }
    fn show_in(&self) -> String { cat_json_quote(self) }
}
impl Show for bool {
    fn show(&self) -> String { if *self { "true".to_string() } else { "false".to_string() } }
}
impl Show for () {
    fn show(&self) -> String { "()".to_string() }
}
impl<T: Show> Show for Vec<T> {
    fn show(&self) -> String {
        let parts: Vec<String> = self.iter().map(|x| x.show_in()).collect();
        format!("[{}]", parts.join(", "))
    }
}
impl<T: Show> Show for Option<T> {
    fn show(&self) -> String {
        match self {
            None => "None".to_string(),
            Some(x) => format!("Some({})", x.show_in()),
        }
    }
}
impl<T: Show, E: Show> Show for Result<T, E> {
    fn show(&self) -> String {
        match self {
            Ok(x) => format!("Ok({})", x.show_in()),
            Err(e) => format!("Err({})", e.show_in()),
        }
    }
}

// ------------------------------------------------------------------ CatEq ---

// {<`==` is structural on every type and false on every pair of functions:
// the one place the language admits that it cannot decide. ^invariant
// ^structural-equality ^functions-never-equal>}
trait CatEq {
    fn cat_eq(&self, other: &Self) -> bool;
}

impl CatEq for f64 {
    fn cat_eq(&self, other: &Self) -> bool { *self == *other }
}
impl CatEq for String {
    fn cat_eq(&self, other: &Self) -> bool { self == other }
}
impl CatEq for bool {
    fn cat_eq(&self, other: &Self) -> bool { *self == *other }
}
impl CatEq for () {
    fn cat_eq(&self, other: &Self) -> bool { true }
}
impl<T: CatEq> CatEq for Vec<T> {
    fn cat_eq(&self, other: &Self) -> bool {
        if self.len() != other.len() { return false; }
        for i in 0..self.len() {
            if !self[i].cat_eq(&other[i]) { return false; }
        }
        true
    }
}
impl<T: CatEq> CatEq for Option<T> {
    fn cat_eq(&self, other: &Self) -> bool {
        match (self, other) {
            (None, None) => true,
            (Some(a), Some(b)) => a.cat_eq(b),
            _ => false,
        }
    }
}
impl<T: CatEq, E: CatEq> CatEq for Result<T, E> {
    fn cat_eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Ok(a), Ok(b)) => a.cat_eq(b),
            (Err(a), Err(b)) => a.cat_eq(b),
            _ => false,
        }
    }
}

// {<Tuples of arity two to six carry `Show` and `CatEq` element-wise; the
// macro is expanded once per arity and is the only macro in the runtime.
// ^rule ^tuples>}
macro_rules! cat_tuple_impls {
    ($($n:tt : $t:ident),+) => {
        impl<$($t: Show),+> Show for ($($t,)+) {
            fn show(&self) -> String {
                let parts: Vec<String> = vec![$(self.$n.show_in()),+];
                format!("({})", parts.join(", "))
            }
        }
        impl<$($t: CatEq),+> CatEq for ($($t,)+) {
            fn cat_eq(&self, other: &Self) -> bool {
                true $(&& self.$n.cat_eq(&other.$n))+
            }
        }
    };
}
cat_tuple_impls!(0: A, 1: B);
cat_tuple_impls!(0: A, 1: B, 2: C);
cat_tuple_impls!(0: A, 1: B, 2: C, 3: D);
cat_tuple_impls!(0: A, 1: B, 2: C, 3: D, 4: E);
cat_tuple_impls!(0: A, 1: B, 2: C, 3: D, 4: E, 5: F);

// {<A function value is `Rc<dyn Fn(..) -> R>`: it shows as `<fn>` and is never
// equal to anything, itself included. ^rule ^functions>}
macro_rules! cat_fn_impls {
    ($mk:ident $(, $t:ident)*) => {
        impl<$($t: 'static,)* R: 'static> Show for Rc<dyn Fn($($t),*) -> R> {
            fn show(&self) -> String { "<fn>".to_string() }
        }
        impl<$($t: 'static,)* R: 'static> CatEq for Rc<dyn Fn($($t),*) -> R> {
            fn cat_eq(&self, other: &Self) -> bool { false }
        }
        fn $mk<$($t: 'static,)* R: 'static, G: Fn($($t),*) -> R + 'static>(f: G)
            -> Rc<dyn Fn($($t),*) -> R> { Rc::new(f) }
    };
}
cat_fn_impls!(cat_fn0);
cat_fn_impls!(cat_fn1, A);
cat_fn_impls!(cat_fn2, A, B);
cat_fn_impls!(cat_fn3, A, B, C);
cat_fn_impls!(cat_fn4, A, B, C, D);

// ------------------------------------------------- matching on the builtins ---

// {<A `match` compiles to tests and paths, so the two built-in containers need
// the same two operations the emitter generates for every `data`: a test and a
// field. ^rule ^pattern-support>}
fn cat_is_some<T>(o: &Option<T>) -> bool { o.is_some() }
fn cat_some_0<T>(o: &Option<T>) -> &T {
    match o { Some(x) => x, None => unreachable!() }
}
fn cat_is_ok<T, E>(r: &Result<T, E>) -> bool { r.is_ok() }
fn cat_ok_0<T, E>(r: &Result<T, E>) -> &T {
    match r { Ok(x) => x, Err(_) => unreachable!() }
}
fn cat_err_0<T, E>(r: &Result<T, E>) -> &E {
    match r { Err(e) => e, Ok(_) => unreachable!() }
}

// --------------------------------------------------------------- builtins ---

fn cat_print(s: String) { println!("{}", s); }

fn cat_show<T: Show>(x: T) -> String { x.show() }

// {<`fail` is the language's only abrupt exit: the message on stderr with the
// prefix `error: `, status 1, and no unwinding to observe. ^rule ^fail>}
fn cat_fail<T>(message: String) -> T {
    eprintln!("error: {}", message);
    std::process::exit(1)
}

// {<`toNumber` accepts an optional sign, digits with an optional fraction and
// an optional exponent, surrounded by whitespace — and nothing else: not
// `inf`, not `NaN`, not a hexadecimal. ^rule ^to-number>}
fn cat_to_number(s: String) -> Option<f64> {
    let t = s.trim();
    let cs: Vec<char> = t.chars().collect();
    let mut i = 0usize;
    if i < cs.len() && (cs[i] == '+' || cs[i] == '-') { i += 1; }
    let mut digits = 0usize;
    while i < cs.len() && cs[i].is_ascii_digit() { i += 1; digits += 1; }
    if i < cs.len() && cs[i] == '.' {
        i += 1;
        while i < cs.len() && cs[i].is_ascii_digit() { i += 1; digits += 1; }
    }
    if digits == 0 { return None; }
    if i < cs.len() && (cs[i] == 'e' || cs[i] == 'E') {
        i += 1;
        if i < cs.len() && (cs[i] == '+' || cs[i] == '-') { i += 1; }
        let mut e = 0usize;
        while i < cs.len() && cs[i].is_ascii_digit() { i += 1; e += 1; }
        if e == 0 { return None; }
    }
    if i != cs.len() { return None; }
    match t.parse::<f64>() { Ok(v) => Some(v), Err(_) => None }
}

fn cat_floor(n: f64) -> f64 { n.floor() }
fn cat_ceil(n: f64) -> f64 { n.ceil() }
fn cat_round(n: f64) -> f64 { n.round() }
fn cat_sqrt(n: f64) -> f64 { n.sqrt() }
fn cat_abs(n: f64) -> f64 { n.abs() }
fn cat_min(a: f64, b: f64) -> f64 { if a.is_nan() || b.is_nan() { f64::NAN } else { a.min(b) } }
fn cat_max(a: f64, b: f64) -> f64 { if a.is_nan() || b.is_nan() { f64::NAN } else { a.max(b) } }
fn cat_is_integer(n: f64) -> bool { n.is_finite() && n.fract() == 0.0 }

// {<Every string operation counts Unicode scalar values, not UTF-16 units and
// not bytes, and none of them can panic: an index out of range is an empty
// string, `None`, or `NaN`. ^invariant ^unicode-scalars ^total>}
fn cat_string_length(s: String) -> f64 { s.chars().count() as f64 }

fn cat_string_char_at(s: String, i: f64) -> String {
    match cat_index(i).and_then(|k| s.chars().nth(k)) { Some(c) => c.to_string(), None => String::new() }
}

fn cat_string_slice(s: String, start: f64, end: f64) -> String {
    let cs: Vec<char> = s.chars().collect();
    let a = cat_idx(start).min(cs.len());
    let b = cat_idx(end).min(cs.len());
    if b <= a { return String::new(); }
    cs[a..b].iter().collect()
}

fn cat_string_code_at(s: String, i: f64) -> f64 {
    match cat_index(i).and_then(|k| s.chars().nth(k)) { Some(c) => (c as u32) as f64, None => -1.0 }
}

fn cat_string_from_code(code: f64) -> String {
    match cat_index(code).and_then(|k| char::from_u32(k as u32)) { Some(c) => c.to_string(), None => String::new() }
}

fn cat_string_trim(s: String) -> String { s.trim().to_string() }
fn cat_string_to_upper(s: String) -> String { s.to_uppercase() }
fn cat_string_to_lower(s: String) -> String { s.to_lowercase() }

// {<`split` is JavaScript's: an empty separator cuts between characters, a
// non-empty one keeps every empty field, and splitting the empty string on a
// non-empty separator is one empty field. ^rule ^split>}
fn cat_string_split(s: String, sep: String) -> Vec<String> {
    if sep.is_empty() {
        return s.chars().map(|c| c.to_string()).collect();
    }
    s.split(sep.as_str()).map(|p| p.to_string()).collect()
}

fn cat_string_contains(s: String, needle: String) -> bool { s.contains(needle.as_str()) }
fn cat_string_starts_with(s: String, prefix: String) -> bool { s.starts_with(prefix.as_str()) }
fn cat_string_replace(s: String, from: String, to: String) -> String {
    s.replace(from.as_str(), to.as_str())
}
fn cat_string_chars(s: String) -> Vec<String> { s.chars().map(|c| c.to_string()).collect() }
fn cat_string_repeat(s: String, n: f64) -> String { s.repeat(cat_idx(n)) }

fn cat_list_length<T>(xs: Vec<T>) -> f64 { xs.len() as f64 }

fn cat_list_get<T: Clone>(xs: Vec<T>, i: f64) -> Option<T> {
    let k = cat_idx(i);
    if i < 0.0 || k >= xs.len() { None } else { Some(xs[k].clone()) }
}

fn cat_list_map<T: Clone, U>(xs: Vec<T>, f: Rc<dyn Fn(T) -> U>) -> Vec<U> {
    xs.into_iter().map(|x| f(x)).collect()
}

fn cat_list_filter<T: Clone>(xs: Vec<T>, p: Rc<dyn Fn(T) -> bool>) -> Vec<T> {
    let mut out: Vec<T> = Vec::new();
    for x in xs.into_iter() {
        if p(x.clone()) { out.push(x); }
    }
    out
}

fn cat_list_foldl<T: Clone, A: Clone>(xs: Vec<T>, init: A, f: Rc<dyn Fn(A, T) -> A>) -> A {
    let mut acc = init;
    for x in xs.into_iter() { acc = f(acc, x); }
    acc
}

fn cat_list_reverse<T: Clone>(xs: Vec<T>) -> Vec<T> {
    let mut out = xs;
    out.reverse();
    out
}

fn cat_list_take<T: Clone>(xs: Vec<T>, n: f64) -> Vec<T> {
    let k = cat_idx(n).min(xs.len());
    xs[0..k].to_vec()
}

fn cat_list_drop<T: Clone>(xs: Vec<T>, n: f64) -> Vec<T> {
    let k = cat_idx(n).min(xs.len());
    xs[k..].to_vec()
}

// {<`range(a, b)` is the integers from `a` up to but excluding `b`, empty when
// `b <= a`, and empty rather than divergent when either end is not finite.
// ^rule ^range ^total>}
fn cat_list_range(start: f64, end: f64) -> Vec<f64> {
    if !start.is_finite() || !end.is_finite() { return Vec::new(); }
    let mut out: Vec<f64> = Vec::new();
    let mut x = start.trunc();
    while x < end { out.push(x); x += 1.0; }
    out
}

// {<`gensym` is the one impure builtin: a counter in the binary, so a name it
// returns is fresh for the life of the process. ^rule ^gensym>}
static CAT_GENSYM: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
fn cat_gensym(prefix: String) -> String {
    let n = CAT_GENSYM.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
    format!("{}#g{}", prefix, n)
}
"##

/-- `Expr.render`, over the `Expr`, `Pat` and `Lit` enums the emitter produces
from the prelude's `data` declarations. Emitted only when the program declares
all three. -/
def render : String := r##"
// ------------------------------------------------------------ Expr.render ---

// {<`Expr.render` prints a syntax tree as CatScript source. It is written here,
// in the prelude, against the `Expr`, `Pat` and `Lit` enums the emitter
// produces from the prelude's own `data` declarations: the names are fixed by
// the emitter's scheme (a constructor is a variant of its type, a recursive
// field is `Box`ed), so this code and that scheme are one contract.
// ^invariant ^homoiconicity ^render>}

// {<Precedence, lowest to highest: lambda, `||`, `&&`, comparison (which does
// not associate), `++`, `+ -`, `* /  %`, unary, postfix, atom. A subtree is
// parenthesized exactly when its own level is below the level its position
// requires, which is what "minimal parentheses" means. ^rule ^precedence>}
const CAT_P_LAM: usize = 0;
const CAT_P_CMP: usize = 3;
const CAT_P_UNARY: usize = 7;
const CAT_P_POSTFIX: usize = 8;
const CAT_P_ATOM: usize = 9;

fn cat_bin_prec(op: &str) -> usize {
    match op {
        "||" => 1,
        "&&" => 2,
        "==" | "!=" | "<" | "<=" | ">" | ">=" => 3,
        "++" => 4,
        "+" | "-" => 5,
        "*" | "/" | "%" => 6,
        _ => 5,
    }
}

fn cat_wrap(text: String, mine: usize, need: usize) -> String {
    if mine < need { format!("({})", text) } else { text }
}

fn cat_lit_render(l: &Lit) -> String {
    match l {
        Lit::LNum(n) => cat_num_text(*n),
        Lit::LStr(s) => cat_json_quote(s),
        Lit::LBool(b) => if *b { "true".to_string() } else { "false".to_string() },
        Lit::LUnit => "()".to_string(),
    }
}

fn cat_render_each(xs: &Vec<Expr>) -> String {
    let parts: Vec<String> = xs.iter().map(|x| cat_render_expr(x, CAT_P_LAM)).collect();
    parts.join(", ")
}

// {<A `let` chain and a `;` chain are one block, so `let x = 1; let y = 2; x + y`
// renders as one pair of braces rather than as nested blocks. ^rule ^blocks>}
fn cat_render_block(e: &Expr) -> String {
    let mut parts: Vec<String> = Vec::new();
    let mut cur: &Expr = e;
    loop {
        match cur {
            Expr::Let(n, v, b) => {
                parts.push(format!("let {} = {}", n, cat_render_expr(&**v, CAT_P_LAM)));
                cur = &**b;
            }
            Expr::Seq(a, b) => {
                parts.push(cat_render_expr(&**a, CAT_P_LAM));
                cur = &**b;
            }
            _ => {
                parts.push(cat_render_expr(cur, CAT_P_LAM));
                break;
            }
        }
    }
    format!("{{ {} }}", parts.join("; "))
}

fn cat_render_pat(p: &Pat) -> String {
    match p {
        Pat::PWild => "_".to_string(),
        Pat::PBind(n) => n.clone(),
        Pat::PLit(l) => cat_lit_render(l),
        Pat::PCtor(n, args) => {
            if args.is_empty() {
                n.clone()
            } else {
                let parts: Vec<String> = args.iter().map(|a| cat_render_pat(a)).collect();
                format!("{}({})", n, parts.join(", "))
            }
        }
        Pat::PRecord(fs) => {
            let parts: Vec<String> = fs.iter().map(|f| format!("{}: {}", f.0, cat_render_pat(&f.1))).collect();
            if parts.is_empty() { "{}".to_string() } else { format!("{{ {} }}", parts.join(", ")) }
        }
        Pat::PTuple(items) => {
            let parts: Vec<String> = items.iter().map(|a| cat_render_pat(a)).collect();
            format!("({})", parts.join(", "))
        }
        Pat::PList(items, rest) => {
            let mut parts: Vec<String> = items.iter().map(|a| cat_render_pat(a)).collect();
            match &**rest {
                Some(r) => parts.push(format!("...{}", cat_render_pat(r))),
                None => {}
            }
            format!("[{}]", parts.join(", "))
        }
    }
}

fn cat_render_expr(e: &Expr, need: usize) -> String {
    match e {
        Expr::Const(l) => cat_wrap(cat_lit_render(l), CAT_P_ATOM, need),
        Expr::Var(n) => cat_wrap(n.clone(), CAT_P_ATOM, need),
        Expr::Lam(ps, b) => cat_wrap(
            format!("({}) => {}", ps.join(", "), cat_render_expr(&**b, CAT_P_LAM)),
            CAT_P_LAM,
            need,
        ),
        // {<`App(Field(e, m), args)` is method syntax and renders as `e.m(args)`,
        // which is how `List.range(0, 5).map((n) => n * n)` comes back as it went
        // in. ^rule ^method-syntax>}
        Expr::App(f, args) => {
            let text = match &**f {
                Expr::Field(t, m) => format!(
                    "{}.{}({})",
                    cat_render_expr(&**t, CAT_P_POSTFIX),
                    m,
                    cat_render_each(args)
                ),
                _ => format!("{}({})", cat_render_expr(&**f, CAT_P_POSTFIX), cat_render_each(args)),
            };
            cat_wrap(text, CAT_P_POSTFIX, need)
        }
        Expr::Field(t, m) => cat_wrap(
            format!("{}.{}", cat_render_expr(&**t, CAT_P_POSTFIX), m),
            CAT_P_POSTFIX,
            need,
        ),
        Expr::Let(_, _, _) => cat_wrap(cat_render_block(e), CAT_P_ATOM, need),
        Expr::Seq(_, _) => cat_wrap(cat_render_block(e), CAT_P_ATOM, need),
        Expr::If(c, t, f) => cat_wrap(
            format!(
                "if {} {{ {} }} else {{ {} }}",
                cat_render_expr(&**c, CAT_P_LAM),
                cat_render_expr(&**t, CAT_P_LAM),
                cat_render_expr(&**f, CAT_P_LAM)
            ),
            CAT_P_ATOM,
            need,
        ),
        Expr::Match(s, arms) => {
            let parts: Vec<String> = arms
                .iter()
                .map(|a| format!("{} => {}", cat_render_pat(&a.0), cat_render_expr(&a.1, CAT_P_LAM)))
                .collect();
            cat_wrap(
                format!("match {} {{ {} }}", cat_render_expr(&**s, CAT_P_LAM), parts.join(", ")),
                CAT_P_ATOM,
                need,
            )
        }
        Expr::Record(fs) => {
            let parts: Vec<String> = fs
                .iter()
                .map(|f| format!("{}: {}", f.0, cat_render_expr(&f.1, CAT_P_LAM)))
                .collect();
            let text = if parts.is_empty() { "{}".to_string() } else { format!("{{ {} }}", parts.join(", ")) };
            cat_wrap(text, CAT_P_ATOM, need)
        }
        Expr::ListE(items) => cat_wrap(format!("[{}]", cat_render_each(items)), CAT_P_ATOM, need),
        Expr::Tuple(items) => cat_wrap(format!("({})", cat_render_each(items)), CAT_P_ATOM, need),
        // {<Binary operators associate to the left, so the left operand may sit
        // at its own level and the right may not; a comparison associates in
        // neither direction and parenthesizes both. ^rule ^associativity>}
        Expr::BinOp(op, l, r) => {
            let p = cat_bin_prec(op.as_str());
            let lp = if p == CAT_P_CMP { p + 1 } else { p };
            let text = format!(
                "{} {} {}",
                cat_render_expr(&**l, lp),
                op,
                cat_render_expr(&**r, p + 1)
            );
            cat_wrap(text, p, need)
        }
        Expr::UnOp(op, x) => cat_wrap(
            format!("{}{}", op, cat_render_expr(&**x, CAT_P_UNARY)),
            CAT_P_UNARY,
            need,
        ),
        Expr::Ctor(n, args) => {
            let text = if args.is_empty() { n.clone() } else { format!("{}({})", n, cat_render_each(args)) };
            cat_wrap(text, CAT_P_ATOM, need)
        }
        Expr::Quote(b) => cat_wrap(
            format!("quote {{ {} }}", cat_render_expr(&**b, CAT_P_LAM)),
            CAT_P_ATOM,
            need,
        ),
        // {<`$x` for a spliced variable and `$(e)` for anything else: the two
        // surface forms the grammar admits, chosen by what is under the splice.
        // ^rule ^splice>}
        Expr::Splice(b) => {
            let text = match &**b {
                Expr::Var(n) => format!("${}", n),
                other => format!("$({})", cat_render_expr(other, CAT_P_LAM)),
            };
            cat_wrap(text, CAT_P_ATOM, need)
        }
        Expr::Escape(b) => cat_wrap(
            format!("escape({})", cat_render_expr(&**b, CAT_P_LAM)),
            CAT_P_ATOM,
            need,
        ),
        Expr::MacroCall(n, args) => cat_wrap(
            format!("@{}({})", n, cat_render_each(args)),
            CAT_P_ATOM,
            need,
        ),
    }
}

fn cat_expr_render(e: Expr) -> String { cat_render_expr(&e, CAT_P_LAM) }
"##

end CatScript.RustPrelude
