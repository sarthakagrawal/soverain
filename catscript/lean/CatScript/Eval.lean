import CatScript.Syntax
import CatScript.Builtins
import CatScript.Prelude
import CatScript.Number
import CatScript.Prim
import CatScript.Pretty
import Std.Data.HashMap
/-!
# Eval — the reference semantics

{<This interpreter is the definition of what a CatScript program means. The Rust
emitter is tested against it, the macro expander runs macro bodies with it, and
`catscript run` is it; where this file and a backend disagree, this file is
right and the backend has a bug. Every operation it performs on a number, a
string or an index is one of `Prim`'s, so there is one place to read what the
language decided. ^invariant ^reference-semantics ^oracle>}

{<Scoping is lexical and in two layers: an environment of locals, searched
first, over a table of globals — the top-level `fn`s, the evaluated top-level
`val`s, the constructors of every `data`, and the builtins. A `fn` is a closure
over the EMPTY local environment and resolves its free names through the global
table at call time, which is what makes mutual recursion work without a fixed
point. `let` is not recursive. ^invariant ^lexical ^two-layer-scope>}

{<One rule of this evaluator is not in `language.rn` and is written down here
because the expander depends on it: a name carrying an expansion mark — `f#3`,
never writable by a user — that no local binder introduced denotes the GLOBAL of
its unmarked base. That is what lets a macro reference a global the call site
happens to shadow, which is the second direction of hygiene and what
`examples/macros.out` requires of `@tenfold`. ^invariant ^hygiene
^marked-global-fallback>}
-/

namespace CatScript

/-! ## Values -/

/-- Runtime values. -/
inductive Val where
  | num (v : Float)
  | str (s : String)
  | bool (b : Bool)
  | unit
  | list (items : List Val)
  | tuple (items : List Val)
  | record (fields : List (String × Val))
  | ctor (name : String) (args : List Val)
  | closure (params : List String) (body : Expr) (env : List (String × Val))
  | builtin (name : String) (applied : List Val)
deriving Repr, Inhabited

/-- A local environment: the innermost binding first. -/
abbrev Env := List (String × Val)

private def insertByName (f : String × Val) : List (String × Val) → List (String × Val)
  | [] => [f]
  | g :: rest => if Prim.strLe f.1 g.1 then f :: g :: rest else g :: insertByName f rest

/-- Record fields in name order, which is the order `show` and `==` use. -/
def sortFields (fs : List (String × Val)) : List (String × Val) :=
  fs.foldl (fun acc f => insertByName f acc) []

mutual

/-- `show`, with `top` saying whether a string is at the top level (verbatim) or
inside a structure (JSON-quoted) — the one difference language.rn §6 draws. -/
partial def Val.showAux (top : Bool) : Val → String
  | .num v => Number.format v
  | .str s => if top then s else Prim.jsonQuote s
  | .bool b => if b then "true" else "false"
  | .unit => "()"
  | .list items => "[" ++ String.intercalate ", " (Val.showEach items) ++ "]"
  | .tuple items => "(" ++ String.intercalate ", " (Val.showEach items) ++ ")"
  | .record fields =>
    "{" ++ String.intercalate ", "
      ((sortFields fields).map (fun f => f.1 ++ ": " ++ Val.showAux false f.2)) ++ "}"
  | .ctor name [] => name
  | .ctor name args => name ++ "(" ++ String.intercalate ", " (Val.showEach args) ++ ")"
  | .closure .. => "<fn>"
  | .builtin .. => "<fn>"

partial def Val.showEach : List Val → List String
  | [] => []
  | v :: rest => Val.showAux false v :: Val.showEach rest

end

/-- Show a value the way `show` shows it in every backend. -/
def Val.show (v : Val) : String := Val.showAux true v

/-! ## Structural equality

{<Two functions are never equal, a record is compared in name order so that
`{a: 1, b: 2} == {b: 2, a: 1}`, and numbers compare as IEEE doubles — so `NaN`
is equal to nothing, itself included. ^invariant ^structural-equality>} -/
mutual

partial def valEq : Val → Val → Bool
  | .num a, .num b => a == b
  | .str a, .str b => a == b
  | .bool a, .bool b => a == b
  | .unit, .unit => true
  | .list a, .list b => valEqAll a b
  | .tuple a, .tuple b => valEqAll a b
  | .ctor n a, .ctor m b => n == m && valEqAll a b
  | .record a, .record b =>
    a.length == b.length && valEqFields (sortFields a) (sortFields b)
  | _, _ => false

partial def valEqAll : List Val → List Val → Bool
  | [], [] => true
  | x :: xs, y :: ys => valEq x y && valEqAll xs ys
  | _, _ => false

partial def valEqFields : List (String × Val) → List (String × Val) → Bool
  | [], [] => true
  | x :: xs, y :: ys => x.1 == y.1 && valEq x.2 y.2 && valEqFields xs ys
  | _, _ => false

end

def Lit.toVal : Lit → Val
  | .num v => .num v
  | .str s => .str s
  | .bool b => .bool b
  | .unit => .unit

/-! ## Marks

{<A mark is the suffix `#k` a hygienic expansion writes on an identifier. `#g…`
is the suffix `gensym` writes, and the two are told apart by the first character
of the suffix: an expansion mark is digits, a gensym is `g` and digits. A user
cannot write either, because `#` is not an identifier character. ^invariant
^marks>} -/

/-- The text after the last `#`, if any. -/
def markSuffix (name : String) : Option String :=
  let cs := name.toList
  match cs.reverse.takeWhile (· != '#') with
  | [] => none
  | suffix => if cs.contains '#' then some (String.ofList suffix.reverse) else none

def stripMark (name : String) : String :=
  let cs := name.toList
  match cs.reverse.dropWhile (· != '#') with
  | [] => name
  | _ :: rest => String.ofList rest.reverse

/-- `f#3`: an identifier an expansion marked. -/
def isExpansionMark (name : String) : Bool :=
  match markSuffix name with
  | none => false
  | some s => !s.isEmpty && s.toList.all Char.isDigit

/-- `t#g7`: an identifier `gensym` made unique. -/
def isGensymName (name : String) : Bool :=
  match markSuffix name with
  | none => false
  | some s => match s.toList with
              | 'g' :: rest => !rest.isEmpty && rest.all Char.isDigit
              | _ => false

/-- Mark one identifier of a quote template. A dotted name is a global path and
is never marked; an already-marked name is never marked twice. -/
def markName (mark : Option Nat) (name : String) : String :=
  match mark with
  | none => name
  | some k =>
    if name.toList.contains '.' || name.toList.contains '#' then name
    else name ++ "#" ++ toString k

/-! ## Homoiconicity: `reify` and `reflect`

{<`reify` sends the compiler's `Expr` to the program's `data Expr` and `reflect`
sends it back; `reflect (reify e) = .ok e` for every `e` that carries no type
annotation, and an annotation is the one thing the surface can say that the
prelude's `Expr` cannot — `(e : T)` reifies as `e`. That single exception is the
whole gap between the two trees. ^invariant ^bijection ^annotation-is-dropped>} -/

def reifyLit : Lit → Val
  | .num v => .ctor "LNum" [.num v]
  | .str s => .ctor "LStr" [.str s]
  | .bool b => .ctor "LBool" [.bool b]
  | .unit => .ctor "LUnit" []

partial def reifyPat : Pattern → Val
  | .wild => .ctor "PWild" []
  | .bind n => .ctor "PBind" [.str n]
  | .lit l => .ctor "PLit" [reifyLit l]
  | .ctor n args => .ctor "PCtor" [.str n, .list (args.map reifyPat)]
  | .record fields => .ctor "PRecord" [.list (fields.map (fun f => .tuple [.str f.1, reifyPat f.2]))]
  | .tuple items => .ctor "PTuple" [.list (items.map reifyPat)]
  | .list items rest =>
    .ctor "PList" [.list (items.map reifyPat),
      match rest with
      | none => .ctor "None" []
      | some p => .ctor "Some" [reifyPat p]]

/-- Syntax as a value of the prelude's `data Expr`. -/
partial def reify : Expr → Val
  | .lit l => .ctor "Const" [reifyLit l]
  | .var name => .ctor "Var" [.str name]
  | .lam params body => .ctor "Lam" [.list (params.map (.str ·)), reify body]
  | .app fn args => .ctor "App" [reify fn, .list (args.map reify)]
  | .let_ name _ value body => .ctor "Let" [.str name, reify value, reify body]
  | .if_ c t e => .ctor "If" [reify c, reify t, reify e]
  | .match_ scrut arms =>
    .ctor "Match" [reify scrut, .list (arms.map (fun a => .tuple [reifyPat a.1, reify a.2]))]
  | .record fields => .ctor "Record" [.list (fields.map (fun f => .tuple [.str f.1, reify f.2]))]
  | .field e name => .ctor "Field" [reify e, .str name]
  | .list items => .ctor "ListE" [.list (items.map reify)]
  | .tuple items => .ctor "Tuple" [.list (items.map reify)]
  | .binop op l r => .ctor "BinOp" [.str op.symbol, reify l, reify r]
  | .unop op e => .ctor "UnOp" [.str op.symbol, reify e]
  | .ctor name args => .ctor "Ctor" [.str name, .list (args.map reify)]
  | .quote e => .ctor "Quote" [reify e]
  | .splice e => .ctor "Splice" [reify e]
  | .escape e => .ctor "Escape" [reify e]
  | .macroCall name args => .ctor "MacroCall" [.str name, .list (args.map reify)]
  | .annot e _ => reify e
  | .seq a b => .ctor "Seq" [reify a, reify b]

private def notATree (what : String) (v : Val) : Except String α :=
  .error s!"reflect: {what}: {Val.show v}"

def reflectLit : Val → Except String Lit
  | .ctor "LNum" [.num v] => .ok (.num v)
  | .ctor "LStr" [.str s] => .ok (.str s)
  | .ctor "LBool" [.bool b] => .ok (.bool b)
  | .ctor "LUnit" [] => .ok .unit
  | v => notATree "not a Lit" v

private def reflectName : Val → Except String String
  | .str s => .ok s
  | v => notATree "not a name" v

partial def reflectPat : Val → Except String Pattern
  | .ctor "PWild" [] => .ok .wild
  | .ctor "PBind" [n] => return .bind (← reflectName n)
  | .ctor "PLit" [l] => return .lit (← reflectLit l)
  | .ctor "PCtor" [n, .list args] => return .ctor (← reflectName n) (← args.mapM reflectPat)
  | .ctor "PRecord" [.list fields] =>
    return .record (← fields.mapM fun f => do match f with
      | .tuple [k, p] => return (← reflectName k, ← reflectPat p)
      | v => notATree "not a (name, pattern) pair" v)
  | .ctor "PTuple" [.list items] => return .tuple (← items.mapM reflectPat)
  | .ctor "PList" [.list items, rest] => do
    let rest' ← match rest with
      | .ctor "None" [] => (pure none : Except String (Option Pattern))
      | .ctor "Some" [p] => Except.map some (reflectPat p)
      | v => notATree "not an Option<Pat>" v
    return .list (← items.mapM reflectPat) rest'
  | v => notATree "not a Pat" v

/-- … and back. Fails on a value that is not a well-formed `Expr`. -/
partial def reflect : Val → Except String Expr
  | .ctor "Const" [l] => return .lit (← reflectLit l)
  | .ctor "Var" [n] => return .var (← reflectName n)
  | .ctor "Lam" [.list params, body] =>
    return .lam (← params.mapM reflectName) (← reflect body)
  | .ctor "App" [fn, .list args] => return .app (← reflect fn) (← args.mapM reflect)
  | .ctor "Let" [n, v, b] => return .let_ (← reflectName n) none (← reflect v) (← reflect b)
  | .ctor "If" [c, t, e] => return .if_ (← reflect c) (← reflect t) (← reflect e)
  | .ctor "Match" [scrut, .list arms] =>
    return .match_ (← reflect scrut) (← arms.mapM fun a => do match a with
      | .tuple [p, e] => return (← reflectPat p, ← reflect e)
      | v => notATree "not a (pattern, expression) arm" v)
  | .ctor "Record" [.list fields] =>
    return .record (← fields.mapM fun f => do match f with
      | .tuple [k, e] => return (← reflectName k, ← reflect e)
      | v => notATree "not a (name, expression) field" v)
  | .ctor "Field" [e, n] => return .field (← reflect e) (← reflectName n)
  | .ctor "ListE" [.list items] => return .list (← items.mapM reflect)
  | .ctor "Tuple" [.list items] => return .tuple (← items.mapM reflect)
  | .ctor "BinOp" [op, l, r] => do
    let sym ← reflectName op
    match BinOp.ofSymbol sym with
    | some o => return .binop o (← reflect l) (← reflect r)
    | none => .error s!"reflect: not a binary operator: {sym}"
  | .ctor "UnOp" [op, e] => do
    let sym ← reflectName op
    match sym with
    | "!" => return .unop .not (← reflect e)
    | "-" => return .unop .neg (← reflect e)
    | _ => .error s!"reflect: not a unary operator: {sym}"
  | .ctor "Ctor" [n, .list args] => return .ctor (← reflectName n) (← args.mapM reflect)
  | .ctor "Quote" [e] => return .quote (← reflect e)
  | .ctor "Splice" [e] => return .splice (← reflect e)
  | .ctor "Escape" [e] => return .escape (← reflect e)
  | .ctor "MacroCall" [n, .list args] => return .macroCall (← reflectName n) (← args.mapM reflect)
  | .ctor "Seq" [a, b] => return .seq (← reflect a) (← reflect b)
  | v => notATree "not an Expr" v

/-! ## The runtime -/

/-- The environment of top-level declarations after loading a program.

{<`pendingVals` are the top-level `let`s, kept unevaluated because loading is
pure and evaluating them is not; `instantiate` runs them, in declaration order,
before anything else looks at the globals. `mark` is the expansion the evaluator
is currently inside, which is what a `quote` reads to mark its template.
^invariant ^runtime>} -/
structure Runtime where
  program : Program
  globals : Std.HashMap String Val := Std.HashMap.emptyWithCapacity 64
  ctorArity : Std.HashMap String Nat := Std.HashMap.emptyWithCapacity 32
  ctorOwner : Std.HashMap String String := Std.HashMap.emptyWithCapacity 32
  pendingVals : List (String × Expr) := []
  mark : Option Nat := none

instance : Inhabited Runtime := ⟨{ program := ⟨[]⟩ }⟩

def builtinArity (name : String) : Option Nat :=
  (Builtin.lookup name).map (·.params.length)

/-- A global, with the hygiene fallback: an expansion-marked name no local
introduced means the global of its base. -/
def Runtime.lookupGlobal (rt : Runtime) (name : String) : Option Val :=
  match rt.globals[name]? with
  | some v => some v
  | none => if isExpansionMark name then rt.globals[stripMark name]? else none

def lookupVar (rt : Runtime) (env : Env) (name : String) : Option Val :=
  match env.find? (·.1 == name) with
  | some (_, v) => some v
  | none => rt.lookupGlobal name

/-- A constructor named but not applied is the value itself when it is nullary,
and the function that builds it when it is not. -/
private def ctorValue (name : String) (arity : Nat) : Val :=
  if arity == 0 then .ctor name []
  else
    let params := (List.range arity).map (fun i => s!"__c{i}")
    .closure params (.ctor name (params.map (fun p => Expr.var p))) []

/-- Load the prelude and a program; `main`, if present, is not run. -/
def loadProgram (p : Program) : Except String Runtime := do
  let mut ctorArity : Std.HashMap String Nat := Std.HashMap.emptyWithCapacity 32
  let mut ctorOwner : Std.HashMap String String := Std.HashMap.emptyWithCapacity 32
  for d in p.decls do
    match d with
    | .data name _ ctors =>
      for c in ctors do
        ctorArity := ctorArity.insert c.name c.fields.length
        ctorOwner := ctorOwner.insert c.name name
    | _ => pure ()
  let mut globals : Std.HashMap String Val := Std.HashMap.emptyWithCapacity 128
  for b in builtins do
    globals := globals.insert b.name (.builtin b.name [])
  for (name, arity) in ctorArity.toList do
    globals := globals.insert name (ctorValue name arity)
  let mut pendingVals : List (String × Expr) := []
  for d in p.decls do
    match d with
    | .fn name _ params _ body => globals := globals.insert name (.closure (params.map (·.1)) body [])
    | .val name _ value => pendingVals := pendingVals ++ [(name, value)]
    | .data .. | .macro .. | .import_ .. => pure ()
    | .interface name .. => throw s!"loadProgram: interface {name} is not desugared"
    | .machine name .. => throw s!"loadProgram: machine {name} is not desugared"
    | .lens name .. => throw s!"loadProgram: lens {name} is not desugared"
    | .type _ .. => pure ()   -- a type alias left by desugaring carries no runtime content
  return { program := p, globals, ctorArity, ctorOwner, pendingVals }

/-! ## Patterns against values

{<`matchPat` yields a pattern's bindings left to right. A record pattern matches
a record that has AT LEAST its fields, which is what lets `{name: n}` read a
`Person`; every other pattern is exact in shape and in length. ^invariant
^patterns ^record-is-partial>} -/
mutual

partial def matchPat : Pattern → Val → Option (List (String × Val))
  | .wild, _ => some []
  | .bind n, v => some [(n, v)]
  | .lit (.num a), .num b => if a == b then some [] else none
  | .lit (.str a), .str b => if a == b then some [] else none
  | .lit (.bool a), .bool b => if a == b then some [] else none
  | .lit .unit, .unit => some []
  | .lit _, _ => none
  | .ctor n ps, .ctor m vs => if n == m then matchAll ps vs else none
  | .ctor .., _ => none
  | .tuple ps, .tuple vs => matchAll ps vs
  | .tuple _, _ => none
  | .record ps, .record fs =>
    ps.foldl (init := some []) fun acc f =>
      match acc with
      | none => none
      | some bs => match fs.find? (·.1 == f.1) with
                   | none => none
                   | some (_, v) => (matchPat f.2 v).map (bs ++ ·)
  | .record _, _ => none
  | .list ps rest, .list vs =>
    match rest with
    | none => if ps.length == vs.length then matchAll ps vs else none
    | some r =>
      if vs.length < ps.length then none
      else match matchAll ps (vs.take ps.length) with
           | none => none
           | some bs => (matchPat r (.list (vs.drop ps.length))).map (bs ++ ·)
  | .list .., _ => none

partial def matchAll : List Pattern → List Val → Option (List (String × Val))
  | [], [] => some []
  | p :: ps, v :: vs => do
    let bs ← matchPat p v
    let rest ← matchAll ps vs
    some (bs ++ rest)
  | _, _ => none

end

/-! ## Evaluation -/

abbrev EvalM := ExceptT String IO

/-- A pure failure, in the evaluator's monad. -/
def liftE (x : Except String α) : EvalM α :=
  match x with
  | .ok a => pure a
  | .error e => throw e

/-- The counter behind `gensym`: one per process, as language.rn §7 requires of
a name no user and no other expansion can collide with. -/
initialize gensymCounter : IO.Ref Nat ← IO.mkRef 1

private def numeric (op : String) (a b : Val) : Except String (Float × Float) :=
  match a, b with
  | .num x, .num y => .ok (x, y)
  | _, _ => .error s!"{op}: expected two numbers, got {Val.show a} and {Val.show b}"

def binopVal (op : BinOp) (a b : Val) : Except String Val := do
  match op with
  | .add => let (x, y) ← numeric "+" a b; return .num (x + y)
  | .sub => let (x, y) ← numeric "-" a b; return .num (x - y)
  | .mul => let (x, y) ← numeric "*" a b; return .num (x * y)
  | .div => let (x, y) ← numeric "/" a b; return .num (x / y)
  | .mod => let (x, y) ← numeric "%" a b; return .num (Prim.fmod x y)
  | .eq => return .bool (valEq a b)
  | .ne => return .bool (!valEq a b)
  | .lt | .le | .gt | .ge =>
    match a, b with
    | .num x, .num y =>
      return .bool (match op with
        | .lt => x < y | .le => x ≤ y | .gt => x > y | _ => x ≥ y)
    | .str x, .str y =>
      let c := Prim.strCompare x y
      return .bool (match op with
        | .lt => c == .lt | .le => c != .gt | .gt => c == .gt | _ => c != .lt)
    | _, _ =>
      .error s!"{op.symbol}: expected two numbers or two strings, got {Val.show a} and {Val.show b}"
  | .concat =>
    match a, b with
    | .str x, .str y => return .str (x ++ y)
    | .list x, .list y => return .list (x ++ y)
    | _, _ => .error s!"++: expected two strings or two lists, got {Val.show a} and {Val.show b}"
  | .and | .or => .error "&&/||: short-circuit operators are evaluated by evalIn"

def unopVal (op : UnOp) (a : Val) : Except String Val :=
  match op, a with
  | .neg, .num x => .ok (.num (-x))
  | .not, .bool b => .ok (.bool (!b))
  | .neg, v => .error s!"unary -: expected a number, got {Val.show v}"
  | .not, v => .error s!"!: expected a boolean, got {Val.show v}"

/-- The nominal namespace of a value, for `e.m(args)` when `e` is not a record:
the type name of a constructor's `data`, `String` for a string, `List` for a
list. This is the run-time shadow of §3's type-directed method syntax. -/
def typeNameOf (rt : Runtime) : Val → Option String
  | .str _ => some "String"
  | .list _ => some "List"
  | .num _ => some "Number"
  | .bool _ => some "Boolean"
  | .ctor n _ => rt.ctorOwner[n]?
  | _ => none

/-- Binders in a pattern carry the mark; field names and constructor names do
not, because they are not identifiers a scope can bind. -/
partial def markPat (mark : Option Nat) : Pattern → Pattern
  | .wild => .wild
  | .bind n => .bind (markName mark n)
  | .lit l => .lit l
  | .ctor n args => .ctor n (args.map (markPat mark))
  | .record fields => .record (fields.map (fun f => (f.1, markPat mark f.2)))
  | .tuple items => .tuple (items.map (markPat mark))
  | .list items rest => .list (items.map (markPat mark)) (rest.map (markPat mark))

/-- `A.b` where no global `A.b` exists: the head may be a value and `b` a method. -/
def splitLastDot (name : String) : Option (String × String) :=
  let cs := name.toList
  let after := cs.reverse.takeWhile (· != '.')
  if cs.contains '.' && !after.isEmpty then
    let head := cs.take (cs.length - after.length - 1)
    if head.isEmpty then none else some (String.ofList head, String.ofList after.reverse)
  else none

mutual

/-- Evaluate an expression in a local environment over the runtime's globals. -/
partial def evalIn (rt : Runtime) (env : Env) : Expr → EvalM Val
  | .lit l => pure (Lit.toVal l)
  | .var name =>
    match lookupVar rt env name with
    | some v => pure v
    | none => throw s!"unbound variable `{name}`"
  | .lam params body => pure (.closure params body env)
  | .app fn args => evalApp rt env fn args
  | .let_ name _ value body => do
    let v ← evalIn rt env value
    evalIn rt ((name, v) :: env) body
  | .if_ c t e => do
    match ← evalIn rt env c with
    | .bool true => evalIn rt env t
    | .bool false => evalIn rt env e
    | v => throw s!"if: condition must be a boolean, got {Val.show v}"
  | .match_ scrut arms => do
    let v ← evalIn rt env scrut
    evalArms rt env v arms
  | .record fields => do
    let vs ← fields.mapM (fun f => do return (f.1, ← evalIn rt env f.2))
    pure (.record vs)
  | .field target name => do
    let v ← evalIn rt env target
    match v with
    | .record fs =>
      match fs.find? (·.1 == name) with
      | some (_, x) => pure x
      | none => throw s!"field `{name}`: no such field in {Val.show v}"
    | _ => throw s!"field `{name}`: not a record: {Val.show v}"
  | .list items => do return .list (← items.mapM (evalIn rt env))
  | .tuple items => do return .tuple (← items.mapM (evalIn rt env))
  | .binop .and l r => do
    match ← evalIn rt env l with
    | .bool false => pure (.bool false)
    | .bool true => do
      match ← evalIn rt env r with
      | .bool b => pure (.bool b)
      | v => throw s!"&&: expected a boolean, got {Val.show v}"
    | v => throw s!"&&: expected a boolean, got {Val.show v}"
  | .binop .or l r => do
    match ← evalIn rt env l with
    | .bool true => pure (.bool true)
    | .bool false => do
      match ← evalIn rt env r with
      | .bool b => pure (.bool b)
      | v => throw s!"||: expected a boolean, got {Val.show v}"
    | v => throw s!"||: expected a boolean, got {Val.show v}"
  | .binop op l r => do
    let a ← evalIn rt env l
    let b ← evalIn rt env r
    liftE (binopVal op a b)
  | .unop op e => do liftE (unopVal op (← evalIn rt env e))
  | .ctor name args => do
    match rt.ctorArity[name]? with
    | none => throw s!"unknown constructor `{name}`"
    | some arity =>
      if args.isEmpty && arity > 0 then pure (ctorValue name arity)
      else if args.length == arity then
        return .ctor name (← args.mapM (evalIn rt env))
      else throw s!"constructor `{name}`: expected {arity} argument(s), got {args.length}"
  | .quote e => do return reify (← evalTemplate rt env rt.mark e)
  | .splice _ => throw "`$` splice outside a quote"
  | .escape _ => throw "escape() outside a quote"
  | .macroCall name _ =>
    throw s!"macro @{name} reached the evaluator: expansion runs before evaluation"
  | .annot e _ => evalIn rt env e
  | .seq a b => do
    let _ ← evalIn rt env a
    evalIn rt env b

partial def evalArms (rt : Runtime) (env : Env) (v : Val) :
    List (Pattern × Expr) → EvalM Val
  | [] => throw s!"match: no arm matched {Val.show v}"
  | (p, body) :: rest =>
    match matchPat p v with
    | some bs => evalIn rt (bs ++ env) body
    | none => evalArms rt env v rest

partial def evalApp (rt : Runtime) (env : Env) (fn : Expr) (args : List Expr) : EvalM Val := do
  match fn with
  | .field target name => do
    let recv ← evalIn rt env target
    let argv ← args.mapM (evalIn rt env)
    methodApply rt recv name argv
  | .var name =>
    match lookupVar rt env name with
    | some f => do applyVal rt f (← args.mapM (evalIn rt env))
    | none =>
      -- `Clicker.through(l)`: a dotted identifier whose head is a value and
      -- whose tail is a method — §3's method syntax, resolved dynamically.
      match splitLastDot name with
      | some (head, method) =>
        match lookupVar rt env head with
        | some recv => do methodApply rt recv method (← args.mapM (evalIn rt env))
        | none => throw s!"unbound variable `{name}`"
      | none => throw s!"unbound variable `{name}`"
  | _ => do
    let f ← evalIn rt env fn
    let argv ← args.mapM (evalIn rt env)
    applyVal rt f argv

/-- `e.m(args)`: a record's field if it has one, otherwise the global `T.m` of
`e`'s nominal type applied to `e` first. -/
partial def methodApply (rt : Runtime) (recv : Val) (name : String) (args : List Val) : EvalM Val := do
  match recv with
  | .record fs =>
    match fs.find? (·.1 == name) with
    | some (_, f) => applyVal rt f args
    | none => methodGlobal rt recv name args
  | _ => methodGlobal rt recv name args

partial def methodGlobal (rt : Runtime) (recv : Val) (name : String) (args : List Val) : EvalM Val := do
  match typeNameOf rt recv with
  | some t =>
    match rt.lookupGlobal (t ++ "." ++ name) with
    | some g => applyVal rt g (recv :: args)
    | none => throw s!"no method `{name}` on {t}"
  | none => throw s!"no method `{name}` on {Val.show recv}"

partial def applyVal (rt : Runtime) (f : Val) (args : List Val) : EvalM Val := do
  match f with
  | .closure params body cenv =>
    if params.length == args.length then evalIn rt (params.zip args ++ cenv) body
    else throw s!"a function of {params.length} parameter(s) applied to {args.length} argument(s)"
  | .builtin name applied =>
    let all := applied ++ args
    match builtinArity name with
    | none => throw s!"unknown builtin `{name}`"
    | some arity =>
      if all.length < arity then pure (.builtin name all)
      else if all.length == arity then callBuiltin rt name all
      else do applyVal rt (← callBuiltin rt name (all.take arity)) (all.drop arity)
  | .ctor name [] =>
    match rt.ctorArity[name]? with
    | some arity =>
      if args.length == arity then pure (.ctor name args)
      else throw s!"constructor `{name}`: expected {arity} argument(s), got {args.length}"
    | none => throw s!"cannot call {Val.show f}"
  | _ => throw s!"cannot call {Val.show f}"

/-- Every row of Builtins.lean, with the semantics of language.rn §6. -/
partial def callBuiltin (rt : Runtime) (name : String) (args : List Val) : EvalM Val := do
  let num (i : Nat) : EvalM Float := match args[i]? with
    | some (.num x) => pure x
    | some v => throw s!"{name}: argument {i + 1} must be a number, got {Val.show v}"
    | none => throw s!"{name}: missing argument {i + 1}"
  let str (i : Nat) : EvalM String := match args[i]? with
    | some (.str s) => pure s
    | some v => throw s!"{name}: argument {i + 1} must be a string, got {Val.show v}"
    | none => throw s!"{name}: missing argument {i + 1}"
  let lst (i : Nat) : EvalM (List Val) := match args[i]? with
    | some (.list xs) => pure xs
    | some v => throw s!"{name}: argument {i + 1} must be a list, got {Val.show v}"
    | none => throw s!"{name}: missing argument {i + 1}"
  let any (i : Nat) : EvalM Val := match args[i]? with
    | some v => pure v
    | none => throw s!"{name}: missing argument {i + 1}"
  let opt (v : Option Val) : Val := match v with
    | none => .ctor "None" []
    | some x => .ctor "Some" [x]
  match name with
  | "print" => do IO.println (← str 0); pure .unit
  | "show" => do return .str (Val.show (← any 0))
  | "fail" => do throw s!"error: {← str 0}"
  | "toNumber" => do return opt ((Prim.parseNumber (← str 0)).map (.num ·))
  | "floor" => do return .num (← num 0).floor
  | "ceil" => do return .num (← num 0).ceil
  | "round" => do return .num (Prim.roundHalfAway (← num 0))
  | "sqrt" => do return .num (← num 0).sqrt
  | "abs" => do return .num (← num 0).abs
  | "min" => do return .num (Prim.fmin (← num 0) (← num 1))
  | "max" => do return .num (Prim.fmax (← num 0) (← num 1))
  | "isInteger" => do return .bool (Prim.isIntegral (← num 0))
  | "String.length" => do return .num (Float.ofNat (Prim.length (← str 0)))
  | "String.charAt" => do return .str (Prim.charAt (← str 0) (← num 1))
  | "String.slice" => do return .str (Prim.slice (← str 0) (← num 1) (← num 2))
  | "String.codeAt" => do return .num (Prim.codeAt (← str 0) (← num 1))
  | "String.fromCode" => do return .str (Prim.fromCode (← num 0))
  | "String.trim" => do return .str (Prim.trim (← str 0))
  | "String.toUpper" => do return .str (Prim.toUpper (← str 0))
  | "String.toLower" => do return .str (Prim.toLower (← str 0))
  | "String.split" => do return .list ((Prim.split (← str 0) (← str 1)).map (.str ·))
  | "String.contains" => do return .bool (Prim.contains (← str 0) (← str 1))
  | "String.startsWith" => do return .bool (Prim.startsWith (← str 0) (← str 1))
  | "String.replace" => do return .str (Prim.replace (← str 0) (← str 1) (← str 2))
  | "String.chars" => do return .list ((Prim.chars (← str 0)).map (.str ·))
  | "String.repeat" => do return .str (Prim.repeatStr (← str 0) (← num 1))
  | "List.length" => do return .num (Float.ofNat (← lst 0).length)
  | "List.get" => do
    let xs ← lst 0
    return opt ((Prim.index? (← num 1)).bind (xs[·]?))
  | "List.map" => do
    let xs ← lst 0
    let f ← any 1
    return .list (← xs.mapM (fun x => applyVal rt f [x]))
  | "List.filter" => do
    let xs ← lst 0
    let p ← any 1
    let mut out : List Val := []
    for x in xs do
      match ← applyVal rt p [x] with
      | .bool true => out := out ++ [x]
      | .bool false => pure ()
      | v => throw s!"List.filter: the predicate must return a boolean, got {Val.show v}"
    return .list out
  | "List.foldl" => do
    let xs ← lst 0
    let mut acc ← any 1
    let f ← any 2
    for x in xs do
      acc ← applyVal rt f [acc, x]
    return acc
  | "List.reverse" => do return .list (← lst 0).reverse
  | "List.take" => do return .list ((← lst 0).take (Prim.count (← num 1)))
  | "List.drop" => do return .list ((← lst 0).drop (Prim.count (← num 1)))
  | "List.range" => do
    let a := Prim.trunc (← num 0)
    let b := Prim.trunc (← num 1)
    return .list ((List.range (Prim.count (b - a))).map (fun i => .num (a + Float.ofNat i)))
  | "gensym" => do
    let p ← str 0
    let n ← gensymCounter.modifyGet (fun k => (k, k + 1))
    return .str s!"{p}#g{n}"
  | "Expr.render" => do return .str (Expr.render (← liftE (reflect (← any 0))))
  | _ => throw s!"unknown builtin `{name}`"

/-- Evaluate a quote template into syntax.

{<Walking the template is where hygiene happens: every identifier literally
present is marked with the current expansion's mark, a `$` splice drops the
caller's syntax in unmarked, `escape` re-enters the template with marking off,
and a nested `quote` is copied verbatim — it is data until someone evaluates it.
^invariant ^hygiene ^quote>} -/
partial def evalTemplate (rt : Runtime) (env : Env) (mark : Option Nat) : Expr → EvalM Expr
  | .splice s => do liftE (reflect (← evalIn rt env s))
  | .escape s => evalTemplate rt env none s
  | .quote e => pure (.quote e)
  | .lit l => pure (.lit l)
  | .var name => pure (.var (markName mark name))
  | .lam params body => do
    return .lam (params.map (markName mark)) (← evalTemplate rt env mark body)
  | .app fn args => do
    return .app (← evalTemplate rt env mark fn) (← args.mapM (evalTemplate rt env mark))
  | .let_ name ty value body => do
    return .let_ (markName mark name) ty (← evalTemplate rt env mark value)
      (← evalTemplate rt env mark body)
  | .if_ c t e => do
    return .if_ (← evalTemplate rt env mark c) (← evalTemplate rt env mark t)
      (← evalTemplate rt env mark e)
  | .match_ scrut arms => do
    return .match_ (← evalTemplate rt env mark scrut)
      (← arms.mapM fun a => do return (markPat mark a.1, ← evalTemplate rt env mark a.2))
  | .record fields => do
    return .record (← fields.mapM fun f => do return (f.1, ← evalTemplate rt env mark f.2))
  | .field e name => do return .field (← evalTemplate rt env mark e) name
  | .list items => do return .list (← items.mapM (evalTemplate rt env mark))
  | .tuple items => do return .tuple (← items.mapM (evalTemplate rt env mark))
  | .binop op l r => do
    return .binop op (← evalTemplate rt env mark l) (← evalTemplate rt env mark r)
  | .unop op e => do return .unop op (← evalTemplate rt env mark e)
  | .ctor name args => do return .ctor name (← args.mapM (evalTemplate rt env mark))
  | .macroCall name args => do
    return .macroCall name (← args.mapM (evalTemplate rt env mark))
  | .annot e ty => do return .annot (← evalTemplate rt env mark e) ty
  | .seq a b => do return .seq (← evalTemplate rt env mark a) (← evalTemplate rt env mark b)

end

/-- Evaluate the top-level `val`s, in declaration order, into the globals.

{<`tolerant` is for the macro expander, which builds a scope out of a program
whose values may still contain unexpanded macro calls: such a value is simply
absent from the expansion scope, and a macro body that names it gets an
`unbound variable` rather than a failure of the whole expansion. ^decision
^expansion-scope>} -/
def Runtime.instantiate (rt : Runtime) (tolerant : Bool := false) : EvalM Runtime := do
  let pending := rt.pendingVals
  let mut cur := { rt with pendingVals := [] }
  for (name, e) in pending do
    let outcome : Except String Val ← liftM ((evalIn cur [] e).run : IO (Except String Val))
    match outcome with
    | .ok v => cur := { cur with globals := cur.globals.insert name v }
    | .error msg => if !tolerant then throw s!"let {name}: {msg}"
  return cur

/-- Evaluate an expression in the runtime's global scope. -/
def evalExpr (rt : Runtime) (e : Expr) : IO (Except String Val) :=
  (do evalIn (← rt.instantiate) [] e).run

/-- Run `main`; output goes to stdout. -/
def runMain (rt : Runtime) : IO (Except String Unit) :=
  (do
    let rt ← rt.instantiate
    match rt.globals["main"]? with
    | some (.closure [] body cenv) => do let _ ← evalIn rt cenv body; pure ()
    | some (.closure ps _ _) =>
      throw s!"run: `main` takes {ps.length} parameter(s); it must take none"
    | some v => throw s!"run: `main` is not a function: {Val.show v}"
    | none => throw "run: no `fn main`").run

/-! ## The laws of `show`, as examples -/

#guard Val.show (.str "hi") == "hi"
#guard Val.show (.list [.num 1, .num 4, .num 9]) == "[1, 4, 9]"
#guard Val.show (.tuple [.num 1, .str "two", .bool true]) == "(1, \"two\", true)"
#guard Val.show (.record [("b", .str "x"), ("a", .num 1)]) == "{a: 1, b: \"x\"}"
#guard Val.show (.ctor "None" []) == "None"
#guard Val.show (.ctor "Some" [.num 3]) == "Some(3)"
#guard Val.show (.ctor "Circle" [.num 1.5]) == "Circle(1.5)"
#guard Val.show (.closure [] (.lit .unit) []) == "<fn>"
#guard Val.show .unit == "()"
#guard !(valEq (.closure [] (.lit .unit) []) (.closure [] (.lit .unit) []))
#guard valEq (.record [("a", .num 1), ("b", .num 2)]) (.record [("b", .num 2), ("a", .num 1)])
#guard !(valEq (.num (0.0 / 0.0)) (.num (0.0 / 0.0)))
#guard stripMark "helper#3" == "helper"
#guard isExpansionMark "helper#3" && !(isExpansionMark "helper") && !(isExpansionMark "t#g1")
#guard isGensymName "t#g1" && !(isGensymName "t#1")
#guard markName (some 2) "t" == "t#2"
#guard markName (some 2) "List.map" == "List.map"
#guard markName none "t" == "t"
#guard splitLastDot "Clicker.through" == some ("Clicker", "through")
#guard splitLastDot "plain" == none

end CatScript
