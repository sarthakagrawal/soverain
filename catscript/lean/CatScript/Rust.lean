import CatScript.Syntax
import CatScript.Builtins
import CatScript.Number
import CatScript.RustPrelude
/-!
# Rust — the emitter

{<One typed program in, one self-contained `.rs` file out: the runtime of
RustPrelude.lean followed by the program's structs, enums, values and
functions. The output depends on `std` and on nothing else, and
`rustc --edition 2021 -O out.rs` is the whole toolchain. ^invariant ^no-crates>}

{<The naming scheme, which the reader of the output needs and the prelude's
`Expr.render` depends on: a `data D` is `enum D`, a constructor `C` is the
variant `D::C` with positional fields, `Option` and `Result` are Rust's own and
their four constructors keep their names, a structural record type is a generic
struct `Rec<n>__<field>__<field>` over its sorted field names, a dotted name
`Lens.compose` is `Lens__compose`, a marked name `x#3` is `x__h3`, a Rust
keyword gains a trailing underscore, and every identifier beginning `__cat_` is
reserved for the emitter. ^invariant ^naming-scheme>}

{<The boxing rule: a constructor field is `Box<T>` exactly when `T` mentions,
in a position that stores it inline — a tuple, an `Option`, a `Result`, a
record, another data type's argument — a type that can reach the enclosing type
back the same way. `Vec` and `Rc<dyn Fn>` are already indirections and stop the
search, so `Match(Box<Expr>, Vec<(Pat, Expr)>)` boxes its first field and not
its second. The box sits at the field boundary and nowhere else, so a
constructor application wraps with `Box::new` and a pattern reads through the
generated accessor. ^invariant ^boxing-rule ^field-boundary>}
-/

namespace CatScript

namespace RustEmit

/-! ## Small helpers -/

def flatMap {α β : Type} (f : α → List β) (xs : List α) : List β :=
  xs.foldr (fun x acc => f x ++ acc) []

def idxMapAux {α β : Type} (f : Nat → α → β) (i : Nat) : List α → List β
  | [] => []
  | x :: r => f i x :: idxMapAux f (i + 1) r

def idxMap {α β : Type} (f : Nat → α → β) (xs : List α) : List β := idxMapAux f 0 xs

def nlIndent (ind : Nat) : String := "\n" ++ String.ofList (List.replicate ind ' ')

def rustKeywords : List String :=
  ["as", "break", "const", "continue", "crate", "dyn", "else", "enum", "extern", "false",
   "fn", "for", "if", "impl", "in", "let", "loop", "match", "mod", "move", "mut", "pub",
   "ref", "return", "self", "Self", "static", "struct", "super", "trait", "true", "type",
   "unsafe", "use", "where", "while", "async", "await", "dyn", "abstract", "become", "box",
   "do", "final", "macro", "override", "priv", "typeof", "unsized", "virtual", "yield",
   "try", "gen"]

/-- {<The names the emitted code itself uses: a CatScript type or constructor
that spelled one of these would shadow the runtime out from under the boxing
rule, so it takes the same trailing underscore a keyword does. `Option`,
`Result` and their four constructors are not here: they ARE Rust's, by the
mapping, and renaming them would break it. ^rule ^shadowing>} -/
def rustShadowed : List String :=
  ["Box", "String", "Vec", "Rc", "Show", "CatEq", "Clone"]

/-- `.` → `__`, `#` → `__h`, anything else outside `[A-Za-z0-9_]` → `_`, and a
Rust keyword or a runtime name gains a trailing underscore. -/
def ident (s : String) : String :=
  let t := s.foldl (fun acc c =>
    if c == '.' then acc ++ "__"
    else if c == '#' then acc ++ "__h"
    else if c.isAlphanum || c == '_' then acc.push c
    else acc ++ "_") ""
  if rustKeywords.contains t || rustShadowed.contains t then t ++ "_" else t

/-- A Rust string literal for a CatScript string, with `.to_string()`: the
values of type `string` are `String`, never `&str`. -/
def strLitRaw (s : String) : String :=
  let body := s.foldl (fun acc c =>
    if c == '\\' then acc ++ "\\\\"
    else if c == '"' then acc ++ "\\\""
    else if c == '\n' then acc ++ "\\n"
    else if c == '\t' then acc ++ "\\t"
    else if c == '\r' then acc ++ "\\r"
    else if c.toNat == 0 then acc ++ "\\0"
    else if c.toNat < 32 then acc ++ "\\u{" ++ String.ofList (Nat.toDigits 16 c.toNat) ++ "}"
    else acc.push c) ""
  "\"" ++ body ++ "\""

def strLit (s : String) : String := strLitRaw s ++ ".to_string()"

/-- A number literal that parses back to the same double: `Number.format` is the
shortest round-tripping decimal, and the three non-finite values and the
negative zero it prints as `0` are named explicitly. -/
def numLit (v : Float) : String :=
  if v.isNaN then "f64::NAN"
  else if v.isInf then (if v < 0 then "f64::NEG_INFINITY" else "f64::INFINITY")
  else if v == 0 then (if (1.0 / v) < 0 then "(-0.0f64)" else "0f64")
  else
    let t := Number.format v
    if t.startsWith "-" then "(" ++ t ++ "f64)" else t ++ "f64"

/-! ## The environment -/

/-- What the emitter knows about one constructor: the enum it belongs to, that
enum's type parameters, its field types, and which of them are boxed. -/
structure CtorInfo where
  typeName : String
  tparams : List Nat
  fields : List Ty
  boxed : List Bool
  soleVariant : Bool
deriving Inhabited

structure Env where
  datas : List TData
  records : List TRecord
  fns : List TFn
  vals : List TVal
  ctors : List (String × CtorInfo)
  recSets : List (List String)
deriving Inhabited

/-- The emission context: the environment plus the type parameters in scope. -/
structure Ctx where
  env : Env
  tparams : List Nat
deriving Inhabited

def Env.isData (env : Env) (n : String) : Bool := env.datas.any (·.name == n)
def Env.isRecord (env : Env) (n : String) : Bool := env.records.any (·.name == n)
def Env.isVal (env : Env) (n : String) : Bool := env.vals.any (·.name == n)
def Env.findData (env : Env) (n : String) : Option TData := env.datas.find? (·.name == n)
def Env.findFn (env : Env) (n : String) : Option TFn := env.fns.find? (·.name == n)
def Env.ctorInfo (env : Env) (n : String) : Option CtorInfo :=
  (env.ctors.find? (·.1 == n)).map (·.2)

/-- The two built-in containers keep Rust's own names, so they are never
emitted as enums and their constructors are never qualified. -/
def isBuiltinData (n : String) : Bool := n == "Option" || n == "Result"

/-! ## Types -/

/-- The struct name of a structural record type: the field count, then the
sorted field names. The count distinguishes `{a, b}` from a single field
literally named `a__b`. -/
def recName (names : List String) : String :=
  names.foldl (fun acc n => acc ++ "__" ++ ident n) ("Rec" ++ toString names.length)

def sortedFieldNames (fields : List (String × α)) : List String :=
  (fields.map (·.1)).mergeSort (fun a b => a < b)

def isUnitTy : Ty → Bool
  | .con "unit" [] => true
  | _ => false

/-- Types that are `Copy` in the emitted Rust, and so are used rather than
cloned. Everything else is cloned at every use (language.rn §10). -/
def isCopyTy : Ty → Bool
  | .con "number" [] => true
  | .con "boolean" [] => true
  | .con "unit" [] => true
  | _ => false

mutual
  partial def emitTy (c : Ctx) (t : Ty) : String :=
    match t with
    | .con "number" [] => "f64"
    | .con "string" [] => "String"
    | .con "boolean" [] => "bool"
    | .con "unit" [] => "()"
    | .con "List" [a] => "Vec<" ++ emitTy c a ++ ">"
    | .con "Option" [a] => "Option<" ++ emitTy c a ++ ">"
    | .con "Result" [a, b] => "Result<" ++ emitTy c a ++ ", " ++ emitTy c b ++ ">"
    | .con n args =>
      if args.isEmpty then ident n
      else ident n ++ "<" ++ String.intercalate ", " (args.map (emitTy c)) ++ ">"
    | .var id => if c.tparams.contains id then "T" ++ toString id else "()"
    | .fn ps r =>
      "Rc<dyn Fn(" ++ String.intercalate ", " (ps.map (emitTy c)) ++ ") -> " ++ emitTy c r ++ ">"
    | .tuple items =>
      match items with
      | [] => "()"
      | [a] => "(" ++ emitTy c a ++ ",)"
      | _ => "(" ++ String.intercalate ", " (items.map (emitTy c)) ++ ")"
    | .record fields =>
      let sorted := fields.mergeSort (fun a b => a.1 < b.1)
      let nm := recName (sorted.map (·.1))
      if sorted.isEmpty then nm
      else nm ++ "<" ++ String.intercalate ", " (sorted.map (fun f => emitTy c f.2)) ++ ">"
end

/-! ## The boxing rule -/

/-- The data and record names a type mentions in a position that stores them
inline. `Vec` and `Rc<dyn Fn>` are indirections and stop the search. -/
partial def inlineRefs (env : Env) (t : Ty) : List String :=
  match t with
  | .con "List" _ => []
  | .con "Option" args => flatMap (inlineRefs env) args
  | .con "Result" args => flatMap (inlineRefs env) args
  | .con n args =>
    let here := if env.isData n || env.isRecord n then [n] else []
    here ++ flatMap (inlineRefs env) args
  | .tuple items => flatMap (inlineRefs env) items
  | .record fields => flatMap (fun f => inlineRefs env f.2) fields
  | .fn _ _ => []
  | .var _ => []

/-- The inline edges out of one declared type. -/
def inlineEdges (env : Env) (n : String) : List String :=
  match env.findData n with
  | some d => flatMap (fun (ct : String × List (String × Ty)) =>
      flatMap (fun (f : String × Ty) => inlineRefs env f.2) ct.2) d.ctors
  | none =>
    match env.records.find? (·.name == n) with
    | some r => flatMap (fun (f : String × Ty) => inlineRefs env f.2) r.fields
    | none => []

/-- Can `start` reach `target` along inline edges? A yes means the two are
mutually recursive through inline storage, and the field must be boxed. -/
partial def reachesInline (env : Env) (fuel : Nat) (seen : List String)
    (start target : String) : Bool :=
  match fuel with
  | 0 => true      -- out of fuel: box, which is always sound
  | fuel + 1 =>
    if start == target then true
    else if seen.contains start then false
    else (inlineEdges env start).any (fun n => reachesInline env fuel (start :: seen) n target)

/-- A field of `owner` needs a box exactly when its type mentions, inline, a
type that can reach `owner` back. -/
def needsBox (env : Env) (owner : String) (t : Ty) : Bool :=
  (inlineRefs env t).any (fun n => reachesInline env 64 [] n owner)

def emitFieldTy (c : Ctx) (owner : String) (t : Ty) : String :=
  if needsBox c.env owner t then "Box<" ++ emitTy c t ++ ">" else emitTy c t

/-! ## Building the environment -/

def ctorTableOf (env : Env) (d : TData) : List (String × CtorInfo) :=
  d.ctors.map (fun ct =>
    let tys := ct.2.map (·.2)
    (ct.1, { typeName := d.name, tparams := d.tparams, fields := tys,
             boxed := tys.map (needsBox env d.name),
             soleVariant := d.ctors.length == 1 }))

/-- Every structural record type mentioned anywhere in a type. -/
partial def recSetsOfTy (t : Ty) : List (List String) :=
  match t with
  | .con _ args => flatMap recSetsOfTy args
  | .var _ => []
  | .fn ps r => flatMap recSetsOfTy ps ++ recSetsOfTy r
  | .tuple items => flatMap recSetsOfTy items
  | .record fields =>
    let sorted := fields.mergeSort (fun a b => a.1 < b.1)
    [sorted.map (·.1)] ++ flatMap (fun f => recSetsOfTy f.2) sorted

partial def tysOfExpr (e : TExpr) : List Ty :=
  match e with
  | .lit _ => []
  | .var _ t => [t]
  | .global _ t => [t]
  | .lam ps r b => ps.map (·.2) ++ [r] ++ tysOfExpr b
  | .app f args t => t :: tysOfExpr f ++ flatMap tysOfExpr args
  | .callGlobal _ args t => t :: flatMap tysOfExpr args
  | .let_ _ t v b => t :: tysOfExpr v ++ tysOfExpr b
  | .if_ a b c t => t :: tysOfExpr a ++ tysOfExpr b ++ tysOfExpr c
  | .match_ s arms t => t :: tysOfExpr s ++ flatMap (fun a => tysOfExpr a.2) arms
  | .record fields t => t :: flatMap (fun f => tysOfExpr f.2) fields
  | .field e _ t => t :: tysOfExpr e
  | .list items t => t :: flatMap tysOfExpr items
  | .tuple items t => t :: flatMap tysOfExpr items
  | .binop _ l r t => t :: tysOfExpr l ++ tysOfExpr r
  | .unop _ e t => t :: tysOfExpr e
  | .ctor _ _ args t => t :: flatMap tysOfExpr args
  | .seq a b t => t :: tysOfExpr a ++ tysOfExpr b

def dedup (xs : List (List String)) : List (List String) :=
  xs.foldl (fun acc x => if acc.contains x then acc else acc ++ [x]) []

def buildEnv (tp : TProgram) : Env :=
  let base : Env := { datas := tp.datas, records := tp.records, fns := tp.fns,
                      vals := tp.vals, ctors := [], recSets := [] }
  let ctors := flatMap (ctorTableOf base) tp.datas
  let tys :=
    flatMap (fun (d : TData) =>
      flatMap (fun (ct : String × List (String × Ty)) => ct.2.map (·.2)) d.ctors) tp.datas
    ++ flatMap (fun (r : TRecord) => r.fields.map (·.2)) tp.records
    ++ flatMap (fun (f : TFn) => f.params.map (·.2) ++ [f.ret] ++ tysOfExpr f.body) tp.fns
    ++ flatMap (fun (v : TVal) => v.ty :: tysOfExpr v.value) tp.vals
  { base with ctors := ctors, recSets := dedup (flatMap recSetsOfTy tys) }

/-! ## Patterns

{<A pattern compiles to two things and never to a Rust pattern: a list of
boolean tests over the scrutinee, and a list of bindings, each a `let` from a
path into it. That is what makes a box, a `Vec` and a nested constructor all
one case — a path reads through the generated accessor, which derefs the box —
and it is why an arm is an `if` rather than a `match` arm. ^invariant
^tests-and-paths>}

{<A path is always a Rust expression of reference type. The root is
`(&__cat_m<n>)`, a field is `<path>.as_C_<i>()`, a tuple item is
`(&<path>.<i>)`, a record field is `(&<path>.<f>)`, a list element is
`(&<path>[<i>])`, and the two built-in containers go through the prelude's
`cat_some_0`, `cat_ok_0` and `cat_err_0`. A binding is `<path>.clone()`, which
is correct for every type including the `Copy` ones. ^rule ^paths>} -/

partial def patBinders : Pattern → List String
  | .wild => []
  | .bind n => [n]
  | .lit _ => []
  | .ctor _ args => flatMap patBinders args
  | .record fields => flatMap (fun f => patBinders f.2) fields
  | .tuple items => flatMap patBinders items
  | .list items rest =>
    flatMap patBinders items ++ (match rest with | some p => patBinders p | none => [])

/-- The tests and the bindings a pattern makes against one path. -/
partial def compilePat (c : Ctx) (path : String) (p : Pattern)
    : List String × List (String × String) :=
  match p with
  | .wild => ([], [])
  | .bind n => ([], [(n, path ++ ".clone()")])
  | .lit l =>
    match l with
    | .num v => (["(*" ++ path ++ ") == " ++ numLit v], [])
    | .str s => ([path ++ ".as_str() == " ++ strLitRaw s], [])
    | .bool b => ([(if b then "(*" ++ path ++ ")" else "!(*" ++ path ++ ")")], [])
    | .unit => ([], [])
  | .ctor name args =>
    let info := c.env.ctorInfo name
    let typeName := match info with | some i => i.typeName | none => ""
    if typeName == "Option" then
      if name == "Some" then
        let sub := match args with
          | [a] => compilePat c ("cat_some_0(" ++ path ++ ")") a
          | _ => ([], [])
        (["cat_is_some(" ++ path ++ ")"] ++ sub.1, sub.2)
      else (["!cat_is_some(" ++ path ++ ")"], [])
    else if typeName == "Result" then
      let acc := if name == "Ok" then "cat_ok_0" else "cat_err_0"
      let sub := match args with
        | [a] => compilePat c (acc ++ "(" ++ path ++ ")") a
        | _ => ([], [])
      let test := if name == "Ok" then "cat_is_ok(" ++ path ++ ")" else "!cat_is_ok(" ++ path ++ ")"
      ([test] ++ sub.1, sub.2)
    else
      let sole := match info with | some i => i.soleVariant | none => false
      let test := if sole then [] else [path ++ ".is_" ++ ident name ++ "()"]
      let subs := idxMap
        (fun i a => compilePat c (path ++ ".as_" ++ ident name ++ "_" ++ toString i ++ "()") a) args
      (test ++ flatMap (·.1) subs, flatMap (·.2) subs)
  | .record fields =>
    let subs := fields.map (fun f => compilePat c ("(&" ++ path ++ "." ++ ident f.1 ++ ")") f.2)
    (flatMap (·.1) subs, flatMap (·.2) subs)
  | .tuple items =>
    let subs := idxMap (fun i a => compilePat c ("(&" ++ path ++ "." ++ toString i ++ ")") a) items
    (flatMap (·.1) subs, flatMap (·.2) subs)
  | .list items rest =>
    let n := items.length
    let lenTest :=
      match rest with
      | none => [path ++ ".len() == " ++ toString n]
      | some _ => if n == 0 then [] else [path ++ ".len() >= " ++ toString n]
    let subs := idxMap (fun i a => compilePat c ("(&" ++ path ++ "[" ++ toString i ++ "])") a) items
    let restPart : List String × List (String × String) :=
      match rest with
      | none => ([], [])
      | some .wild => ([], [])
      | some (.bind nm) => ([], [(nm, path ++ "[" ++ toString n ++ "..].to_vec()")])
      | some q => compilePat c ("(&" ++ path ++ "[" ++ toString n ++ "..].to_vec())") q
    (lenTest ++ flatMap (·.1) subs ++ restPart.1,
     flatMap (·.2) subs ++ restPart.2)

/-! ## Free variables

{<A lambda becomes a `move` closure, so every local it mentions is cloned into
a shadowing `let` in a block around the closure: the closure owns the clone and
the original is untouched at the call site. A `Copy` local needs no clone,
which is why `(n) => n + bump` over two numbers emits no prologue at all.
^rule ^captures ^move-closures>} -/

partial def freeVars (bound : List String) (e : TExpr) : List (String × Ty) :=
  match e with
  | .lit _ => []
  | .var n t => if bound.contains n then [] else [(n, t)]
  | .global _ _ => []
  | .lam ps _ b => freeVars (bound ++ ps.map (·.1)) b
  | .app f args _ => freeVars bound f ++ flatMap (freeVars bound) args
  | .callGlobal _ args _ => flatMap (freeVars bound) args
  | .let_ n _ v b => freeVars bound v ++ freeVars (n :: bound) b
  | .if_ a b d _ => freeVars bound a ++ freeVars bound b ++ freeVars bound d
  | .match_ s arms _ =>
    freeVars bound s ++ flatMap (fun a => freeVars (patBinders a.1 ++ bound) a.2) arms
  | .record fields _ => flatMap (fun f => freeVars bound f.2) fields
  | .field e _ _ => freeVars bound e
  | .list items _ => flatMap (freeVars bound) items
  | .tuple items _ => flatMap (freeVars bound) items
  | .binop _ l r _ => freeVars bound l ++ freeVars bound r
  | .unop _ e _ => freeVars bound e
  | .ctor _ _ args _ => flatMap (freeVars bound) args
  | .seq a b _ => freeVars bound a ++ freeVars bound b

def dedupVars (xs : List (String × Ty)) : List (String × Ty) :=
  xs.foldl (fun acc x => if acc.any (·.1 == x.1) then acc else acc ++ [x]) []

/-! ## Expressions -/

def nthD {α : Type} (xs : List α) (i : Nat) (d : α) : α :=
  match xs.drop i with
  | [] => d
  | x :: _ => x

def rustFnName (n : String) : String :=
  match Builtin.lookup n with
  | some b => b.rust
  | none => ident n

/-- Match a declared type (with the callee's type parameters as `Ty.var`) against
an actual type, collecting the first binding of each parameter. -/
partial def bindTy (pat act : Ty) (acc : List (Nat × Ty)) : List (Nat × Ty) :=
  match pat, act with
  | .var i, a => if acc.any (·.1 == i) then acc else (i, a) :: acc
  | .con _ ps, .con _ as => bindTys ps as acc
  | .fn ps r, .fn as r' => bindTys (ps ++ [r]) (as ++ [r']) acc
  | .record fs, .record gs => bindTys (fs.map (·.2)) (gs.map (·.2)) acc
  | .tuple ps, .tuple as => bindTys ps as acc
  | _, _ => acc
where
  bindTys (ps as : List Ty) (acc : List (Nat × Ty)) : List (Nat × Ty) :=
    match ps, as with
    | p :: ps', a :: as' => bindTys ps' as' (bindTy p a acc)
    | _, _ => acc

def bindTys (ps as : List Ty) (acc : List (Nat × Ty)) : List (Nat × Ty) :=
  bindTy.bindTys ps as acc

def binOpSymbol : BinOp → String
  | .add => "+" | .sub => "-" | .mul => "*" | .div => "/" | .mod => "%"
  | .lt => "<" | .le => "<=" | .gt => ">" | .ge => ">="
  | .and => "&&" | .or => "||"
  | _ => "+"

mutual
  /-- A `let` chain and a `;` chain become one run of statement lines, so a
  function body, an arm and a branch all read as a block of `let`s. -/
  partial def emitStmts (c : Ctx) (ind : Nat) (e : TExpr) : String :=
    match e with
    | .let_ n t v b =>
      nlIndent ind ++ "let " ++ ident n ++ ": " ++ emitTy c t ++ " = " ++ emitExpr c ind v ++ ";"
        ++ emitStmts c ind b
    | .seq a b _ =>
      -- {<A statement of type unit is a statement; anything else is bound to
      -- `_`, so a discarded value is discarded in the text as well as in the
      -- semantics and no lint has anything to say. ^rule ^statements>}
      let head := match a with
        | .var _ _ => "let _ = " ++ emitExpr c ind a
        | .global _ _ => "let _ = " ++ emitExpr c ind a
        | _ => if isUnitTy a.ty then emitExpr c ind a else "let _ = " ++ emitExpr c ind a
      nlIndent ind ++ head ++ ";" ++ emitStmts c ind b
    | _ => nlIndent ind ++ emitExpr c ind e

  partial def emitArm (c : Ctx) (ind : Nat) (binds : List (String × String)) (body : TExpr)
      : String :=
    String.join (binds.map (fun b => nlIndent ind ++ "let " ++ ident b.1 ++ " = " ++ b.2 ++ ";"))
      ++ emitStmts c ind body

  /-- The arms of a `match`, in order, as an `if`/`else if` chain: the first
  arm with no tests is the final `else` and ends the chain, and a chain that
  never reaches one closes with the failure the checker's exhaustiveness rule
  says is unreachable. -/
  partial def emitArms (c : Ctx) (ind : Nat) (path : String) (first : Bool)
      (arms : List (Pattern × TExpr)) : String :=
    match arms with
    | [] =>
      if first then nlIndent ind ++ "cat_fail(\"non-exhaustive match\".to_string())"
      else " else {" ++ nlIndent (ind + 4) ++ "cat_fail(\"non-exhaustive match\".to_string())"
             ++ nlIndent ind ++ "}"
    | (p, body) :: rest =>
      let (tests, binds) := compilePat c path p
      if tests.isEmpty then
        if first then emitArm c ind binds body
        else " else {" ++ emitArm c (ind + 4) binds body ++ nlIndent ind ++ "}"
      else
        let head := (if first then "" else " else ") ++ "if " ++ String.intercalate " && " tests ++ " {"
        let head := if first then nlIndent ind ++ head else head
        head ++ emitArm c (ind + 4) binds body ++ nlIndent ind ++ "}"
          ++ emitArms c ind path false rest

  /-- An `else` whose branch is another `if` chains rather than nests, which is
  what the same code would look like written by hand. -/
  partial def emitElse (c : Ctx) (ind : Nat) (f : TExpr) : String :=
    match f with
    | .if_ cond t f2 _ =>
      "} else if " ++ emitExpr c ind cond ++ " {" ++ emitStmts c (ind + 4) t ++ nlIndent ind
        ++ emitElse c ind f2
    | _ => "} else {" ++ emitStmts c (ind + 4) f ++ nlIndent ind ++ "}"

  partial def emitExpr (c : Ctx) (ind : Nat) (e : TExpr) : String :=
    match e with
    | .lit l =>
      match l with
      | .num v => numLit v
      | .str s => strLit s
      | .bool b => if b then "true" else "false"
      | .unit => "()"
    | .var n t => if isCopyTy t then ident n else ident n ++ ".clone()"
    | .global n ty => emitGlobalValue c ind n ty
    | .lam ps ret body =>
      let caps := (dedupVars (freeVars (ps.map (·.1)) body)).filter (fun v => !isCopyTy v.2)
      let params := String.intercalate ", " (ps.map (fun p => ident p.1 ++ ": " ++ emitTy c p.2))
      let base := if caps.isEmpty then ind else ind + 4
      let clos := "cat_fn" ++ toString ps.length ++ "(move |" ++ params ++ "| -> " ++ emitTy c ret
        ++ " {" ++ emitStmts c (base + 4) body ++ nlIndent base ++ "})"
      if caps.isEmpty then clos
      else
        "{" ++ String.join (caps.map (fun v =>
            nlIndent base ++ "let " ++ ident v.1 ++ " = " ++ ident v.1 ++ ".clone();"))
          ++ nlIndent base ++ clos ++ nlIndent ind ++ "}"
    | .app f args _ =>
      let fe := match f with
        | .var n _ => ident n
        | _ => "(" ++ emitExpr c ind f ++ ")"
      fe ++ "(" ++ String.intercalate ", " (args.map (emitExpr c ind)) ++ ")"
    | .callGlobal n args ty =>
      let argText := String.intercalate ", " (args.map (emitExpr c ind))
      -- {<A global is called by module path so that a caller's local of the same
      -- base name — the hygiene case `helper#5(4)` beside `let helper = …` — can
      -- never shadow it. ^invariant ^hygiene ^module-path>}
      if c.env.isVal n then "(self::" ++ ident n ++ "())(" ++ argText ++ ")"
      else
        -- {<The checker decided every type; the emitter writes the decision down as a
        -- turbofish wherever rustc could not re-infer it: `fail` from its result, a
        -- generic function from its arguments and result. ^invariant ^turbofish>}
        let turbo :=
          if n == "fail" then "::<" ++ emitTy c ty ++ ">"
          else match c.env.findFn n with
            | some f =>
              if f.tparams.isEmpty then ""
              else
                let binds := bindTys (f.params.map (·.2) ++ [f.ret]) (args.map (·.ty) ++ [ty]) []
                -- a parameter no argument or result mentions (a phantom) is what the
                -- checker defaulted it to: unit (the second gate's A-6)
                let tys := f.tparams.map (fun i => ((binds.find? (·.1 == i)).map (·.2)).getD Ty.unit)
                "::<" ++ String.intercalate ", " (tys.map (emitTy c)) ++ ">"
            | none => ""
        "self::" ++ rustFnName n ++ turbo ++ "(" ++ argText ++ ")"
    | .let_ _ _ _ _ => "{" ++ emitStmts c (ind + 4) e ++ nlIndent ind ++ "}"
    | .seq _ _ _ => "{" ++ emitStmts c (ind + 4) e ++ nlIndent ind ++ "}"
    | .if_ cond t f _ =>
      "if " ++ emitExpr c ind cond ++ " {" ++ emitStmts c (ind + 4) t ++ nlIndent ind
        ++ emitElse c ind f
    | .match_ scrut arms _ =>
      let tmp := "__cat_m" ++ toString ind
      "{" ++ nlIndent (ind + 4) ++ "let " ++ tmp ++ " = " ++ emitExpr c (ind + 4) scrut ++ ";"
        ++ emitArms c (ind + 4) ("(&" ++ tmp ++ ")") true arms
        ++ nlIndent ind ++ "}"
    | .record fields ty =>
      let sorted := fields.mergeSort (fun a b => a.1 < b.1)
      let nm := match ty with
        | .con n _ => ident n
        | .record fs => recName (sortedFieldNames fs)
        | _ => recName (sorted.map (·.1))
      if sorted.isEmpty then nm ++ " {}"
      else nm ++ " { " ++ String.intercalate ", "
        (sorted.map (fun f => ident f.1 ++ ": " ++ emitExpr c ind f.2)) ++ " }"
    | .field e n _ => "(" ++ emitExpr c ind e ++ ")." ++ ident n
    | .list items ty =>
      if items.isEmpty then
        match ty with
        | .con "List" [t] => "Vec::<" ++ emitTy c t ++ ">::new()"
        | _ => "vec![]"
      else "vec![" ++ String.intercalate ", " (items.map (emitExpr c ind)) ++ "]"
    | .tuple items _ =>
      match items with
      | [] => "()"
      | [a] => "(" ++ emitExpr c ind a ++ ",)"
      | _ => "(" ++ String.intercalate ", " (items.map (emitExpr c ind)) ++ ")"
    | .binop op l r _ =>
      let le := emitExpr c ind l
      let re := emitExpr c ind r
      match op with
      | .eq => "(" ++ le ++ ").cat_eq(&(" ++ re ++ "))"
      | .ne => "!(" ++ le ++ ").cat_eq(&(" ++ re ++ "))"
      | .concat =>
        match l.ty with
        | .con "string" [] => "format!(\"{}{}\", " ++ le ++ ", " ++ re ++ ")"
        | _ => "[" ++ le ++ ", " ++ re ++ "].concat()"
      | _ => "(" ++ le ++ " " ++ binOpSymbol op ++ " " ++ re ++ ")"
    | .unop op e _ =>
      match op with
      | .not => "(!" ++ emitExpr c ind e ++ ")"
      | .neg => "(-(" ++ emitExpr c ind e ++ "))"
    | .ctor typeName name args ty =>
      let info := c.env.ctorInfo name
      let boxed := match info with | some i => i.boxed | none => []
      let owner := match info with | some i => i.typeName | none => typeName
      let argTexts := idxMap (fun i a =>
        let s := emitExpr c ind a
        if nthD boxed i false then "Box::new(" ++ s ++ ")" else s) args
      -- {<A constructor of a generic type carries the type the checker gave it, so
      -- `None` at `Option<unit>` is `Option::<()>::None` and never a guess for
      -- rustc to make. ^invariant ^turbofish>}
      let tyArgs := match ty with | .con _ as => as | _ => []
      let turbo := if tyArgs.isEmpty then ""
                   else "::<" ++ String.intercalate ", " (tyArgs.map (emitTy c)) ++ ">"
      let head := if isBuiltinData owner && tyArgs.isEmpty then ident name
                  else ident owner ++ turbo ++ "::" ++ ident name
      if args.isEmpty then head else head ++ "(" ++ String.intercalate ", " argTexts ++ ")"

  /-- A global used as a value: a `val` is called, a constructor and a function
  are wrapped in a closure of their own arity, and the result is the
  `Rc<dyn Fn(..) -> R>` every function value has. -/
  partial def emitGlobalValue (c : Ctx) (_ind : Nat) (n : String) (ty : Ty) : String :=
    if c.env.isVal n then "self::" ++ ident n ++ "()"
    else
      match ty with
      | .fn ps r =>
        let names := idxMap (fun i _ => "__cat_a" ++ toString i) ps
        let params := String.intercalate ", "
          (idxMap (fun i t => nthD names i "_" ++ ": " ++ emitTy c t) ps)
        let body :=
          match c.env.ctorInfo n with
          | some info =>
            let args := idxMap (fun i nm =>
              if nthD info.boxed i false then "Box::new(" ++ nm ++ ")" else nm) names
            let head := if isBuiltinData info.typeName then ident n
                        else ident info.typeName ++ "::" ++ ident n
            head ++ "(" ++ String.intercalate ", " args ++ ")"
          | none => "self::" ++ rustFnName n ++ "(" ++ String.intercalate ", " names ++ ")"
        "cat_fn" ++ toString ps.length ++ "(move |" ++ params ++ "| -> " ++ emitTy c r
          ++ " { " ++ body ++ " })"
      | _ =>
        -- {<A nullary constructor used as a value is the value, not a call: the
        -- only global whose reference is not a function. ^rule ^nullary-ctor>}
        match c.env.ctorInfo n with
        | some info =>
          if isBuiltinData info.typeName then ident n else ident info.typeName ++ "::" ++ ident n
        | none => rustFnName n ++ "()"
end

/-! ## Declarations

{<Every generic parameter of an emitted item is bounded `Clone + Show + CatEq +
'static`: `Clone` because a value is cloned at each use, `Show` and `CatEq`
because they are derived for every type in the language, and `'static` because
a function value is an `Rc<dyn Fn(..)>` that owns its captures. ^rule
^generic-bounds>} -/

def bounds : String := "Clone + Show + CatEq + 'static"

def genericDecl (tparams : List Nat) : String :=
  if tparams.isEmpty then ""
  else "<" ++ String.intercalate ", " (tparams.map (fun i => "T" ++ toString i ++ ": " ++ bounds)) ++ ">"

def genericUse (tparams : List Nat) : String :=
  if tparams.isEmpty then ""
  else "<" ++ String.intercalate ", " (tparams.map (fun i => "T" ++ toString i)) ++ ">"

/-- `Show` and `CatEq` for a product of named fields: one struct, whether it
came from a structural record type or from a `type` declaration. -/
def structImpls (nm decl use : String) (fields : List (String × String)) : String :=
  let sorted := fields.mergeSort (fun a b => a.1 < b.1)
  let showBody :=
    if sorted.isEmpty then "\"{}\".to_string()"
    else
      let fmt := "{{" ++ String.intercalate ", " (sorted.map (fun f => ident f.1 ++ ": {}")) ++ "}}"
      let args := String.intercalate ", " (sorted.map (fun f => "self." ++ ident f.1 ++ ".show_in()"))
      "format!(\"" ++ fmt ++ "\", " ++ args ++ ")"
  let eqBody :=
    if sorted.isEmpty then "true"
    else String.intercalate " && "
      (sorted.map (fun f => "self." ++ ident f.1 ++ ".cat_eq(&other." ++ ident f.1 ++ ")"))
  "impl" ++ decl ++ " Show for " ++ nm ++ use ++ " {\n"
    ++ "    fn show(&self) -> String { " ++ showBody ++ " }\n}\n"
    ++ "impl" ++ decl ++ " CatEq for " ++ nm ++ use ++ " {\n"
    ++ "    fn cat_eq(&self, other: &Self) -> bool { " ++ eqBody ++ " }\n}\n"

/-- A structural record type: one generic struct per distinct field set, named
by the count and the sorted field names. -/
def emitRecStruct (names : List String) : String :=
  let gs := idxMap (fun i _ => "F" ++ toString i) names
  let decl := if names.isEmpty then ""
    else "<" ++ String.intercalate ", " (gs.map (fun g => g ++ ": " ++ bounds)) ++ ">"
  let use := if names.isEmpty then "" else "<" ++ String.intercalate ", " gs ++ ">"
  let nm := recName names
  let fieldDecls := String.intercalate ", "
    (idxMap (fun i n => ident n ++ ": F" ++ toString i) names)
  "#[derive(Clone)]\nstruct " ++ nm ++ decl ++ " { " ++ fieldDecls ++ " }\n"
    ++ structImpls nm decl use (idxMap (fun i n => (n, "F" ++ toString i)) names)

/-- A nominal record from a `type` declaration. -/
def emitRecordDecl (env : Env) (r : TRecord) : String :=
  let c : Ctx := { env := env, tparams := r.tparams }
  let decl := genericDecl r.tparams
  let use := genericUse r.tparams
  let nm := ident r.name
  let sorted := r.fields.mergeSort (fun a b => a.1 < b.1)
  let fieldDecls := String.intercalate ", "
    (sorted.map (fun f => ident f.1 ++ ": " ++ emitFieldTy c r.name f.2))
  "#[derive(Clone)]\nstruct " ++ nm ++ decl ++ " { " ++ fieldDecls ++ " }\n"
    ++ structImpls nm decl use (sorted.map (fun f => (f.1, emitTy c f.2)))

/-- The variant pattern `Name::C(x0, x1)` with one placeholder per field. -/
def variantPat (typeName ctorName : String) (arity : Nat) : String :=
  let xs := (List.range arity).map (fun i => "x" ++ toString i)
  if arity == 0 then ident typeName ++ "::" ++ ident ctorName
  else ident typeName ++ "::" ++ ident ctorName ++ "(" ++ String.intercalate ", " xs ++ ")"

/-- A `data` declaration: the enum, the accessors a compiled `match` reads
through, and the derived `Show` and `CatEq`. -/
def emitData (env : Env) (d : TData) : String :=
  let c : Ctx := { env := env, tparams := d.tparams }
  let decl := genericDecl d.tparams
  let use := genericUse d.tparams
  let nm := ident d.name
  let sole := d.ctors.length == 1
  let variants := String.join (d.ctors.map (fun ct =>
    let tys := ct.2.map (fun f => emitFieldTy c d.name f.2)
    "    " ++ ident ct.1
      ++ (if tys.isEmpty then "" else "(" ++ String.intercalate ", " tys ++ ")") ++ ",\n"))
  let enumText := "#[derive(Clone)]\nenum " ++ nm ++ decl ++ " {\n" ++ variants ++ "}\n"
  let tail := if sole then "" else ",\n            _ => unreachable!()"
  let accessors := String.join (d.ctors.map (fun ct =>
    let arity := ct.2.length
    let isText := "    fn is_" ++ ident ct.1 ++ "(&self) -> bool { matches!(self, " ++ nm
      ++ "::" ++ ident ct.1 ++ (if arity == 0 then "" else "(..)") ++ ") }\n"
    let boxedFlags := ct.2.map (fun f => needsBox env d.name f.2)
    let gets := String.join (idxMap (fun i (f : String × Ty) =>
      let inner := if nthD boxedFlags i false then "&**x" ++ toString i else "x" ++ toString i
      "    fn as_" ++ ident ct.1 ++ "_" ++ toString i ++ "(&self) -> &" ++ emitTy c f.2
        ++ " {\n        match self {\n            " ++ variantPat d.name ct.1 arity
        ++ " => " ++ inner ++ tail ++ "\n        }\n    }\n") ct.2)
    isText ++ gets))
  let implAccessors := "impl" ++ decl ++ " " ++ nm ++ use ++ " {\n" ++ accessors ++ "}\n"
  let showArms := String.join (d.ctors.map (fun ct =>
    let arity := ct.2.length
    let body := if arity == 0 then "\"" ++ ct.1 ++ "\".to_string()"
      else
        let fmt := ct.1 ++ "(" ++ String.intercalate ", " ((List.range arity).map (fun _ => "{}")) ++ ")"
        let args := String.intercalate ", "
          ((List.range arity).map (fun i => "x" ++ toString i ++ ".show_in()"))
        "format!(\"" ++ fmt ++ "\", " ++ args ++ ")"
    "            " ++ variantPat d.name ct.1 arity ++ " => " ++ body ++ ",\n"))
  let showText := "impl" ++ decl ++ " Show for " ++ nm ++ use ++ " {\n"
    ++ "    fn show(&self) -> String {\n        match self {\n" ++ showArms
    ++ "        }\n    }\n}\n"
  let eqArms := String.join (d.ctors.map (fun ct =>
    let arity := ct.2.length
    let pa := (List.range arity).map (fun i => "a" ++ toString i)
    let pb := (List.range arity).map (fun i => "b" ++ toString i)
    let mk := fun (xs : List String) =>
      if arity == 0 then ident d.name ++ "::" ++ ident ct.1
      else ident d.name ++ "::" ++ ident ct.1 ++ "(" ++ String.intercalate ", " xs ++ ")"
    let body := if arity == 0 then "true"
      else String.intercalate " && "
        ((List.range arity).map (fun i => "a" ++ toString i ++ ".cat_eq(b" ++ toString i ++ ")"))
    "            (" ++ mk pa ++ ", " ++ mk pb ++ ") => " ++ body ++ ",\n"))
  let eqTail := if sole then "" else "            _ => false,\n"
  let eqText := "impl" ++ decl ++ " CatEq for " ++ nm ++ use ++ " {\n"
    ++ "    fn cat_eq(&self, other: &Self) -> bool {\n        match (self, other) {\n"
    ++ eqArms ++ eqTail ++ "        }\n    }\n}\n"
  enumText ++ implAccessors ++ showText ++ eqText

/-- A top-level function. `main` is Rust's `main`; everything else keeps its
name, its type parameters and its bounds. -/
def emitFn (env : Env) (f : TFn) : String :=
  let c : Ctx := { env := env, tparams := f.tparams }
  if f.name == "main" && f.params.isEmpty then
    let body := if isUnitTy f.body.ty then emitStmts c 4 f.body
      else nlIndent 4 ++ "let _ = " ++ emitExpr c 4 f.body ++ ";"
    "fn main() {" ++ body ++ "\n}\n"
  else
    let params := String.intercalate ", "
      (f.params.map (fun p => ident p.1 ++ ": " ++ emitTy c p.2))
    "fn " ++ ident f.name ++ genericDecl f.tparams ++ "(" ++ params ++ ") -> "
      ++ emitTy c f.ret ++ " {" ++ emitStmts c 4 f.body ++ "\n}\n"

/-- {<A top-level `let` becomes a function of no arguments, evaluated at each
use. That is sound because every value in the language is pure and every
expression terminates or fails identically each time; it costs the
re-evaluation, and a `static` with lazy initialization is the recorded next
step. ^rule ^val-as-fn ^recorded-cost>} -/
def emitVal (env : Env) (v : TVal) : String :=
  let c : Ctx := { env := env, tparams := [] }
  "fn " ++ ident v.name ++ "() -> " ++ emitTy c v.ty ++ " {" ++ emitStmts c 4 v.value ++ "\n}\n"

def hasExprEnums (tp : TProgram) : Bool :=
  ["Expr", "Pat", "Lit"].all (fun n => tp.datas.any (·.name == n))

def emitProgramText (tp : TProgram) : String :=
  let env := buildEnv tp
  let structs := String.join (env.recSets.map (fun s => emitRecStruct s ++ "\n"))
  let records := String.join (tp.records.map (fun r => emitRecordDecl env r ++ "\n"))
  let datas := String.join
    ((tp.datas.filter (fun d => !isBuiltinData d.name)).map (fun d => emitData env d ++ "\n"))
  let vals := String.join (tp.vals.map (fun v => emitVal env v ++ "\n"))
  let mainFns := tp.fns.filter (fun f => f.name == "main" && f.params.isEmpty)
  let others := tp.fns.filter (fun f => !(f.name == "main" && f.params.isEmpty))
  let fns := String.join (others.map (fun f => emitFn env f ++ "\n"))
  let mainText :=
    match mainFns with
    | f :: _ => emitFn env f
    | [] => "fn main() {}\n"
  "// Generated by catscript. One file, no crates: rustc --edition 2021 -O this.rs\n"
    ++ RustPrelude.core
    ++ (if hasExprEnums tp then RustPrelude.render else "")
    ++ "\n// ---------------------------------------------------------- the program ---\n\n"
    ++ structs ++ records ++ datas ++ vals ++ fns ++ mainText

end RustEmit

/-- The Rust prelude, verbatim: the runtime every compiled program carries. -/
def rustPrelude : String := RustPrelude.core ++ RustPrelude.render

/-- Emit the typed program as a complete Rust source file. -/
def emitProgram (tp : TProgram) : String := RustEmit.emitProgramText tp

end CatScript
