import CatScript.Syntax
import CatScript.Builtins
import CatScript.Prelude
import CatScript.Pretty
import CatScript.TypeDSL
import CatScript.Desugar
/-!
# Infer — Hindley–Milner over the desugared program

{<The checker proves the SHAPE and the validator proves the BOUNDS. A `type`
declaration erases to a record type here and keeps its `TypeSpec` beside it in
the `TRecord`; nothing in this file reads a bound, and nothing in the validator
reads a type. That is language.rn §5 ^two-meanings, made a file boundary.
^invariant ^erasure ^two-meanings>}

{<Generic parameters are RIGID inside the body that declares them and
generalized outside it: a `<T>` is a unification variable that refuses to be
bound, so a body that assumes anything about its own `T` fails, and the scheme
that leaves the declaration quantifies exactly those variables. Local `let` is
monomorphic, as language.rn §5 ^hm says and as TypeScript does. ^invariant
^rigid-tparams ^let-monomorphic>}

{<`match` exhaustiveness is Maranget's usefulness algorithm on the pattern
matrix, run against the scrutinee's type once the arms have fixed it. It is
what makes a `machine` total: `update` is a match over `(state, direction)`,
and a direction the machine forgets is a compile error rather than a run-time
one. The witness it reports is a real uncovered value, not a name.
^invariant ^exhaustive ^machines-are-total>}

{<`quote { e }` is LOWERED here into the constructor tree of the prelude's
`data Expr`, because `TExpr` has no quote node and the Rust emitter consumes
`TExpr`. The homoiconicity is therefore not a special form in the typed core:
it is ordinary data, which is the claim Syntax.lean's ^one-tree makes, dis-
charged. The evaluator still sees the unlowered `quote` and reifies it itself.
^invariant ^quote-is-lowered ^one-tree>}
-/

namespace CatScript

/-! ## Rendering a type

{<TypeScript's spelling, because the developer experience the README asks for
is TypeScript's: `List<string>`, `(number, string) => boolean`,
`{ a: number, b: string }`. A type variable prints as `T` and its id, which is
the only place a compiler-internal number reaches a user. ^rule ^render>} -/

partial def Ty.render : Ty → String
  | .con n [] => n
  | .con n args => n ++ "<" ++ String.intercalate ", " (args.map Ty.render) ++ ">"
  | .var i => s!"T{i}"
  | .fn ps r => "(" ++ String.intercalate ", " (ps.map Ty.render) ++ ") => " ++ Ty.render r
  | .record [] => "{}"
  | .record fs => "{ " ++ String.intercalate ", " (fs.map (fun f => f.1 ++ ": " ++ Ty.render f.2)) ++ " }"
  | .tuple its => "(" ++ String.intercalate ", " (its.map Ty.render) ++ ")"

/-- Record fields are kept in name order everywhere: in the type, in the typed
expression, and in `show`. -/
def Ty.mkRecord (fs : List (String × Ty)) : Ty := .record (sortByName fs)

/-! ## The checker's state -/

/-- What a global name is. A `fn` or a builtin called by name becomes
`callGlobal`; a `val` holding a function becomes an `app` of a `global`. -/
inductive GKind where | fnG | valG | builtinG
deriving Repr, BEq, Inhabited

structure DataDef where
  name : String
  tparams : List String
  ctors : List Ctor
deriving Repr, Inhabited

structure CtorDef where
  name : String
  data : String
  tparams : List String
  fields : List (String × TypeExpr)
deriving Repr, Inhabited

structure CheckCtx where
  datas : List DataDef := []
  ctors : List CtorDef := []
  aliases : List (String × (List String × TypeExpr)) := []
  ifaces : List String := []
  globals : List (String × (Scheme × GKind)) := []
  /-- The generic parameters of the declaration being checked, rigid. -/
  tvars : List (String × Ty) := []
  /-- The declaration being checked, for error messages. -/
  decl : String := "<top level>"
deriving Inhabited

structure St where
  /-- `slots[i]` is what the unification variable `i` stands for, if anything. -/
  slots : Array (Option Ty) := #[]
  /-- `rigid[i]` marks a variable that may not be bound: a declared `<T>`. -/
  rigid : Array Bool := #[]
  ctx : CheckCtx := {}
deriving Inhabited

abbrev M := StateT St (Except String)

def throwErr {α : Type} (msg : String) : M α := fun _ => .error msg

/-- Name the innermost expression an error happened in, once. -/
def attach {α : Type} (ctx : String) (act : M α) : M α := fun s =>
  match act s with
  | .error e => .error (if e.contains '\n' then e else s!"{ctx}\n    {e}")
  | .ok r => .ok r

/-- Name the declaration an error happened in, always. -/
def attachDecl {α : Type} (d : String) (act : M α) : M α := fun s =>
  match act s with
  | .error e => .error s!"{d}: {e}"
  | .ok r => .ok r

def fresh (isRigid : Bool := false) : M Ty := do
  let s ← get
  let id := s.slots.size
  set { s with slots := s.slots.push none, rigid := s.rigid.push isRigid }
  return .var id

def isRigidVar (i : Nat) : M Bool := do
  let s ← get
  return (s.rigid[i]?).getD false

def bindVar (i : Nat) (t : Ty) : M Unit := do
  let s ← get
  set { s with slots := s.slots.set! i (some t) }

/-- Follow bindings at the head only. -/
partial def resolve (t : Ty) : M Ty := do
  match t with
  | .var i => do
    let s ← get
    match s.slots[i]? with
    | some (some t') => resolve t'
    | _ => return t
  | _ => return t

/-- Follow bindings everywhere. -/
partial def zonk (t : Ty) : M Ty := do
  let t ← resolve t
  match t with
  | .con n args => return .con n (← args.mapM zonk)
  | .fn ps r => return .fn (← ps.mapM zonk) (← zonk r)
  | .record fs => return .record (← fs.mapM (fun f => do return (f.1, ← zonk f.2)))
  | .tuple its => return .tuple (← its.mapM zonk)
  | .var i => return .var i

partial def occurs (i : Nat) (t : Ty) : M Bool := do
  let t ← resolve t
  match t with
  | .var j => return i == j
  | .con _ args => return (← args.mapM (occurs i)).any id
  | .fn ps r => return ((← ps.mapM (occurs i)).any id) || (← occurs i r)
  | .record fs => return (← fs.mapM (fun f => occurs i f.2)).any id
  | .tuple its => return (← its.mapM (occurs i)).any id

/-- {<Unification refuses to bind a rigid variable, which is what makes a
declared `<T>` an assumption the body may not narrow. Records are closed: two
record types unify only when their field names agree, because v0 has no row
polymorphism (language.rn §12 ^honest-scope). ^invariant ^rigid ^closed-records>} -/
partial def unify (a b : Ty) : M Unit := do
  let a ← resolve a
  let b ← resolve b
  match a, b with
  | .var i, .var j =>
    if i == j then return ()
    else if ← isRigidVar i then
      if ← isRigidVar j then
        throwErr s!"cannot unify {a.render} with {b.render} (both are declared type parameters)"
      else bindVar j a
    else bindVar i b
  | .var i, _ =>
    if ← isRigidVar i then
      throwErr s!"cannot unify the type parameter {a.render} with {b.render}"
    else if ← occurs i b then
      throwErr s!"a type would contain itself: {a.render} in {(← zonk b).render}"
    else bindVar i b
  | _, .var j =>
    if ← isRigidVar j then
      throwErr s!"cannot unify {a.render} with the type parameter {b.render}"
    else if ← occurs j a then
      throwErr s!"a type would contain itself: {b.render} in {(← zonk a).render}"
    else bindVar j a
  | .con n xs, .con m ys =>
    if n != m || xs.length != ys.length then
      throwErr s!"cannot unify {(← zonk a).render} with {(← zonk b).render}"
    else for (x, y) in xs.zip ys do unify x y
  | .fn ps r, .fn qs s =>
    if ps.length != qs.length then
      throwErr s!"cannot unify {(← zonk a).render} with {(← zonk b).render} (different arities)"
    else
      for (x, y) in ps.zip qs do unify x y
      unify r s
  | .record fs, .record gs =>
    if fs.map (·.1) != gs.map (·.1) then
      throwErr s!"cannot unify {(← zonk a).render} with {(← zonk b).render} (different fields)"
    else for (x, y) in fs.zip gs do unify x.2 y.2
  | .tuple xs, .tuple ys =>
    if xs.length != ys.length then
      throwErr s!"cannot unify {(← zonk a).render} with {(← zonk b).render}"
    else for (x, y) in xs.zip ys do unify x y
  | _, _ => throwErr s!"cannot unify {(← zonk a).render} with {(← zonk b).render}"

def unifyIn (e : Expr) (a b : Ty) : M Unit :=
  attach s!"in {Expr.render e}" (unify a b)

/-! ## Surface types to `Ty` -/

def ifaceOf (t : TypeExpr) : M (Option String) := do
  let s ← get
  match t with
  | .named n [] => return (if s.ctx.ifaces.contains n then some n else none)
  | _ => return none

/-- {<`Lens<P, Q>` and `Machine<S, P>` over interface names expand to the four-
and three-argument forms over `<P>Pos` and `<P>Dir` (language.rn §5
^interface-sugar). The interface names come from the desugared program itself:
`I` is an interface exactly when `data IPos` and `data IDir` both exist.
^invariant ^interface-sugar>} -/
partial def elabTy (tvars : List (String × Ty)) (t : TypeExpr) : M Ty :=
  elabTyIn [] tvars t
where
  elabTyIn (seen : List String) (tvars : List (String × Ty)) (t : TypeExpr) : M Ty := do
    match t with
    | .fn ps r => return .fn (← ps.mapM (elabTyIn seen tvars)) (← elabTyIn seen tvars r)
    | .record fs =>
      return Ty.mkRecord (← fs.mapM (fun f => do return (f.1, ← elabTyIn seen tvars f.2)))
    | .tuple its => return .tuple (← its.mapM (elabTyIn seen tvars))
    | .dsl src =>
      match parseDSL src with
      | .error e => throwErr e
      | .ok spec => elabTyIn seen tvars spec.erase
    | .inter a b => do
      let ta ← elabTyIn seen tvars a
      let tb ← elabTyIn seen tvars b
      match ta, tb with
      | .record f1, .record f2 =>
        return Ty.mkRecord (f2.foldl (fun acc g => (acc.filter (·.1 != g.1)) ++ [g]) f1)
      | _, _ =>
        if ta == tb then return ta
        else throwErr s!"& intersects two records or two equal types, not {ta.render} and {tb.render}"
    | .union a b =>
      match a, b with
      | _, .named "undefined" [] => return .con "Option" [← elabTyIn seen tvars a]
      | .named "undefined" [], _ => return .con "Option" [← elabTyIn seen tvars b]
      | _, _ => throwErr "unions in v0 are literal unions or T | undefined"
    | .named n args => do
      match assoc tvars n with
      | some tv =>
        if args.isEmpty then return tv
        else throwErr s!"the type parameter {n} takes no type arguments"
      | none => do
        let s ← get
        if n == "number" || n == "string" || n == "boolean" || n == "unit" then
          if args.isEmpty then return .con n []
          else throwErr s!"{n} takes no type arguments"
        else if n == "integer" then
          return .con "number" []
        else if n == "unknown" then
          return .con "Value" []
        else if n == "List" then
          match args with
          | [a] => return .con "List" [← elabTyIn seen tvars a]
          | _ => throwErr "List takes one type argument"
        else if n == "Lens" && args.length == 2 then
          match args with
          | [a, b] =>
            match ← ifaceOf a, ← ifaceOf b with
            | some i, some j =>
              return .con "Lens" [.con (i ++ "Pos") [], .con (i ++ "Dir") [],
                                  .con (j ++ "Pos") [], .con (j ++ "Dir") []]
            | _, _ => throwErr "Lens<P, Q> needs two interface names; otherwise Lens takes four types"
          | _ => throwErr "Lens<P, Q> needs two interface names"
        else if n == "Machine" && args.length == 2 then
          match args with
          | [st, b] =>
            match ← ifaceOf b with
            | some i =>
              return .con "Machine" [← elabTyIn seen tvars st,
                                     .con (i ++ "Pos") [], .con (i ++ "Dir") []]
            | none => throwErr "Machine<S, I> needs an interface name"
          | _ => throwErr "Machine<S, I> needs an interface name"
        else match assoc s.ctx.aliases n with
          | some (tps, body) =>
            if seen.contains n then throwErr s!"a type may not refer to itself: {n}"
            else if tps.length != args.length then
              throwErr s!"{n} takes {tps.length} type arguments but is given {args.length}"
            else do
              let args' ← args.mapM (elabTyIn seen tvars)
              elabTyIn (n :: seen) (tps.zip args') body
          | none =>
            match s.ctx.datas.find? (·.name == n) with
            | some d =>
              if d.tparams.length != args.length then
                throwErr s!"{n} takes {d.tparams.length} type arguments but is given {args.length}"
              else return .con n (← args.mapM (elabTyIn seen tvars))
            | none => throwErr s!"unknown type: {n}"

/-- Elaborate a surface type in the declaration currently being checked, where
its `<T>` parameters are in scope. -/
def elabTyHere (t : TypeExpr) : M Ty := do
  let s ← get
  elabTy s.ctx.tvars t

/-! ## Schemes -/

partial def substVars (m : List (Nat × Ty)) (t : Ty) : Ty :=
  match t with
  | .var i => match m.find? (·.1 == i) with
    | some p => p.2
    | none => .var i
  | .con n args => .con n (args.map (substVars m))
  | .fn ps r => .fn (ps.map (substVars m)) (substVars m r)
  | .record fs => .record (fs.map (fun f => (f.1, substVars m f.2)))
  | .tuple its => .tuple (its.map (substVars m))

def varIds (tvs : List (String × Ty)) : List Nat :=
  tvs.filterMap (fun p => match p.2 with | .var i => some i | _ => none)

def instantiate (sc : Scheme) : M Ty := do
  let t ← zonk sc.ty
  let m ← sc.vars.mapM (fun v => do return (v, ← fresh))
  return substVars m t

/-! ## Exhaustiveness

{<Maranget's usefulness algorithm, type-directed. A column's constructor
signature comes from the scrutinee's type, so a list is `[]` and `[_, ..._]`, a
tuple and a record are one constructor each, `boolean` is two, `number` and
`string` are infinite and need a binder, and a `data` is its own constructors
with the declaration's parameters instantiated. The witness returned is a value
the match would not handle. ^invariant ^usefulness ^type-directed>} -/

inductive ConKind where
  | dataC (name : String)
  | tup
  | recC (names : List String)
  | nilC | consC
  | litC (l : Lit)
  | unitC
deriving Repr, BEq, Inhabited

structure ConSig where
  kind : ConKind
  args : List Ty
deriving Repr, Inhabited

def signatureOf (t : Ty) : M (Option (List ConSig)) := do
  let t ← resolve t
  match t with
  | .con "List" [a] => return some [⟨.nilC, []⟩, ⟨.consC, [a, .con "List" [a]]⟩]
  | .con "boolean" [] => return some [⟨.litC (.bool true), []⟩, ⟨.litC (.bool false), []⟩]
  | .con "unit" [] => return some [⟨.unitC, []⟩]
  | .con "number" [] => return none
  | .con "string" [] => return none
  | .con n args => do
    let s ← get
    match s.ctx.datas.find? (·.name == n) with
    | some d =>
      if d.tparams.length != args.length then return none
      else do
        let tvs := d.tparams.zip args
        let sigs ← d.ctors.mapM (fun c => do
          let ats ← c.fields.mapM (fun f => elabTy tvs f.2)
          return (⟨.dataC c.name, ats⟩ : ConSig))
        return some sigs
    | none => return none
  | .tuple its => return some [⟨.tup, its⟩]
  | .record fs => return some [⟨.recC (fs.map (·.1)), fs.map (·.2)⟩]
  | _ => return none

/-- A pattern that matches every value of its type. `[...rest]` with no leading
items binds the whole list and is one of them. -/
def isWildPat : Pattern → Bool
  | .wild | .bind _ => true
  | .list [] (some _) => true
  | _ => false

/-- The sub-patterns a pattern contributes to a constructor's specialization,
or `none` when it is a different constructor. -/
def specialize (c : ConSig) (p : Pattern) : Option (List Pattern) :=
  if isWildPat p then some (List.replicate c.args.length .wild)
  else match c.kind, p with
    | .dataC n, .ctor m args => if n == m then some args else none
    | .tup, .tuple its => some its
    | .recC names, .record fs => some (names.map (fun n => (assoc fs n).getD .wild))
    | .nilC, .list [] none => some []
    | .consC, .list (i :: is) rest => some [i, .list is rest]
    | .litC l, .lit l' => if l == l' then some [] else none
    | .unitC, .lit .unit => some []
    | _, _ => none

def covers (rows : List (List Pattern)) (c : ConSig) : Bool :=
  rows.any (fun row => match row with
    | p :: _ => !isWildPat p && (specialize c p).isSome
    | [] => false)

def renderCon (c : ConSig) (ws : List String) : String :=
  match c.kind with
  | .dataC n => if ws.isEmpty then n else n ++ "(" ++ String.intercalate ", " ws ++ ")"
  | .tup => "(" ++ String.intercalate ", " ws ++ ")"
  | .recC names =>
    "{" ++ String.intercalate ", " ((names.zip ws).map (fun p => p.1 ++ ": " ++ p.2)) ++ "}"
  | .nilC => "[]"
  | .consC => match ws with
    | [h, t] => if t == "[]" then s!"[{h}]" else s!"[{h}, ...{t}]"
    | _ => "[_, ..._]"
  | .litC l => Lit.render l
  | .unitC => "()"

/-- For a type with infinitely many values, a literal none of the patterns
mentions. -/
def freshLiteral (t : Ty) (rows : List (List Pattern)) : M String := do
  let t ← resolve t
  let lits := rows.filterMap (fun row => match row with
    | .lit l :: _ => some l
    | _ => none)
  match t with
  | .con "number" [] =>
    let used := lits.filterMap (fun l => match l with | .num v => some v | _ => none)
    match (List.range (used.length + 1)).find? (fun i => !used.contains (Float.ofNat i)) with
    | some i => return Lit.render (.num (Float.ofNat i))
    | none => return "_"
  | .con "string" [] =>
    let used := lits.filterMap (fun l => match l with | .str s => some s | _ => none)
    let cand :=
      if !used.contains "" then ""
      else (used.foldl (fun a b => if b.length > a.length then b else a) "") ++ "x"
    return Lit.render (.str cand)
  | _ => return "_"

partial def missingRow (tys : List Ty) (rows : List (List Pattern)) : M (Option (List String)) := do
  match tys with
  | [] => return (if rows.isEmpty then some [] else none)
  | t0 :: rest =>
    let defaulted := rows.filterMap (fun row => match row with
      | p :: ps => if isWildPat p then some ps else none
      | [] => none)
    match ← signatureOf t0 with
    | some sigs =>
      if sigs.all (covers rows) then
        for c in sigs do
          let rows' := rows.filterMap (fun row => match row with
            | p :: ps => (specialize c p).map (· ++ ps)
            | [] => none)
          match ← missingRow (c.args ++ rest) rows' with
          | some w =>
            let k := c.args.length
            return some (renderCon c (w.take k) :: w.drop k)
          | none => pure ()
        return none
      else
        match ← missingRow rest defaulted with
        | some w =>
          let label := match sigs.find? (fun c => !covers rows c) with
            | some c => renderCon c (List.replicate c.args.length "_")
            | none => "_"
          return some (label :: w)
        | none => return none
    | none =>
      match ← missingRow rest defaulted with
      | some w => return some ((← freshLiteral t0 rows) :: w)
      | none => return none

/-! ## Patterns -/

def litTy : Lit → Ty
  | .num _ => Ty.number | .str _ => Ty.string | .bool _ => Ty.boolean | .unit => Ty.unit

def flattenBinds (bs : List (List (String × Ty))) : List (String × Ty) :=
  bs.foldl (fun a b => a ++ b) []

partial def checkPattern (p : Pattern) (t : Ty) : M (List (String × Ty)) := do
  match p with
  | .wild => return []
  | .bind n => return [(n, t)]
  | .lit l => do unify t (litTy l); return []
  | .ctor n args => do
    let s ← get
    match s.ctx.ctors.find? (·.name == n) with
    | none => throwErr s!"unknown constructor in a pattern: {n}"
    | some cd =>
      if cd.fields.length != args.length then
        throwErr s!"the constructor {n} takes {cd.fields.length} fields but the pattern gives {args.length}"
      else do
        let tvs ← cd.tparams.mapM (fun tp => do return (tp, ← fresh))
        let ats ← cd.fields.mapM (fun f => elabTy tvs f.2)
        unify t (.con cd.data (tvs.map (·.2)))
        let bs ← (args.zip ats).mapM (fun pa => checkPattern pa.1 pa.2)
        return flattenBinds bs
  | .record fs => do
    let t' ← resolve t
    match t' with
    | .record rfs => do
      let bs ← fs.mapM (fun f =>
        match assoc rfs f.1 with
        | some ft => checkPattern f.2 ft
        | none => throwErr s!"the record {t'.render} has no field {f.1}")
      return flattenBinds bs
    | _ => throwErr s!"a record pattern needs a record type, not {t'.render}"
  | .tuple its => do
    let vs ← its.mapM (fun _ => fresh)
    unify t (.tuple vs)
    let bs ← (its.zip vs).mapM (fun pa => checkPattern pa.1 pa.2)
    return flattenBinds bs
  | .list items rest => do
    let el ← fresh
    unify t (Ty.list el)
    let bs ← items.mapM (fun a => checkPattern a el)
    let rb ← match rest with
      | none => pure []
      | some r => checkPattern r (Ty.list el)
    return flattenBinds bs ++ rb

/-! ## Reifying patterns for `quote` -/

def patTy : Ty := .con "Pat" []
def exprTy : Ty := .con "Expr" []
def litDataTy : Ty := .con "Lit" []

def reifyLitExpr (l : Lit) : TExpr :=
  match l with
  | .num v => .ctor "Lit" "LNum" [.lit (.num v)] litDataTy
  | .str x => .ctor "Lit" "LStr" [.lit (.str x)] litDataTy
  | .bool b => .ctor "Lit" "LBool" [.lit (.bool b)] litDataTy
  | .unit => .ctor "Lit" "LUnit" [] litDataTy

partial def reifyP : Pattern → TExpr
  | .wild => .ctor "Pat" "PWild" [] patTy
  | .bind n => .ctor "Pat" "PBind" [.lit (.str n)] patTy
  | .lit l => .ctor "Pat" "PLit" [reifyLitExpr l] patTy
  | .ctor n args =>
    .ctor "Pat" "PCtor" [.lit (.str n), .list (args.map reifyP) (Ty.list patTy)] patTy
  | .record fs =>
    let pairTy := Ty.tuple [Ty.string, patTy]
    .ctor "Pat" "PRecord"
      [.list (fs.map (fun f => TExpr.tuple [.lit (.str f.1), reifyP f.2] pairTy)) (Ty.list pairTy)]
      patTy
  | .tuple its => .ctor "Pat" "PTuple" [.list (its.map reifyP) (Ty.list patTy)] patTy
  | .list its rest =>
    let restE := match rest with
      | none => TExpr.ctor "Option" "None" [] (Ty.option patTy)
      | some r => TExpr.ctor "Option" "Some" [reifyP r] (Ty.option patTy)
    .ctor "Pat" "PList" [.list (its.map reifyP) (Ty.list patTy), restE] patTy

/-! ## Inference -/

abbrev LEnv := List (String × Ty)

/-- The base of a hygiene-marked name: `helper#5` is `helper`; an unmarked name is itself. -/
def markBase (n : String) : String :=
  match n.splitOn "#" with
  | base :: _ :: _ => base
  | _ => n

def splitDottedName (n : String) : Option (String × String) :=
  let cs := n.toList
  match cs.reverse.findIdx? (· == '.') with
  | some k =>
    let pos := cs.length - 1 - k
    some (String.ofList (cs.take pos), String.ofList (cs.drop (pos + 1)))
  | none => none

def nameResolves (env : LEnv) (n : String) : M Bool := do
  let s ← get
  return (assoc env n).isSome || (assoc s.ctx.globals n).isSome
    || (s.ctx.datas.any (·.name == n)) || (s.ctx.ctors.any (·.name == n))

/-- Apply a function type to argument types, with an arity message that names
the callee. -/
def applyFnTy (who : String) (ft : Ty) (argTys : List Ty) : M Ty := do
  let ftr ← resolve ft
  match ftr with
  | .fn ps _ =>
    if ps.length != argTys.length then
      throwErr s!"{who} takes {ps.length} arguments but is given {argTys.length}"
    else pure ()
  | _ => pure ()
  let ret ← fresh
  unify ftr (.fn argTys ret)
  return ret

/-- A constructor used as a value is eta-expanded into a lambda, because the
typed core has no node for a partially applied constructor. -/
def etaCtor (cd : CtorDef) : M TExpr := do
  let tvs ← cd.tparams.mapM (fun tp => do return (tp, ← fresh))
  let ats ← cd.fields.mapM (fun f => elabTy tvs f.2)
  let res := Ty.con cd.data (tvs.map (·.2))
  if ats.isEmpty then return .ctor cd.data cd.name [] res
  else
    let names := (List.range ats.length).map (fun i => s!"_c{i}")
    let ps := names.zip ats
    let args := ps.map (fun p => TExpr.var p.1 p.2)
    return .lam ps res (.ctor cd.data cd.name args res)

mutual

/-- {<Checking is bidirectional where it costs nothing and buys everything: an
expected type is pushed into a lambda's parameters, into a constructor's data
type, into a list's element, and through `if`, `match`, `let` and `;`. Method
syntax is type-directed, so `xs.get(i)` inside a `machine`'s `update` can only
resolve if the state type the machine DECLARED has reached the lambda's
parameter — which is exactly what pushing the annotation inward does.
^invariant ^bidirectional ^method-syntax-needs-it>} -/
partial def inferExp (env : LEnv) (e : Expr) (expected : Option Ty) : M TExpr := do
  match e with
  | .lit l => return .lit l
  | .var n => do
    match assoc env n with
    | some t => return .var n t
    | none => resolveName env n
  | .ctor name args => do
    let s ← get
    match s.ctx.ctors.find? (·.name == name) with
    | some cd => inferCtorApp env cd args expected
    | none =>
      if (assoc s.ctx.globals name).isSome then applyNamed env name args
      else match splitDottedName name with
        | some (head, member) =>
          if ← nameResolves env head then methodCall env (.var head) member args
          else throwErr s!"unknown constructor: {name}"
        | none => throwErr s!"unknown constructor: {name}"
  | .app f args => do
    match f with
    | .field recv m => methodCall env recv m args
    | .var n => applyNamed env n args
    | .ctor n [] => applyNamed env n args
    | _ => do
      let tf ← infer env f
      let args' ← args.mapM (infer env)
      let ret ← attach s!"in {Expr.render e}"
        (applyFnTy "this function" tf.ty (args'.map (·.ty)))
      return .app tf args' ret
  | .lam ps body => do
    let pushed ← match expected with
      | some ex => do
        match ← resolve ex with
        | .fn ats rt => pure (if ats.length == ps.length then some (ats, rt) else none)
        | _ => pure none
      | none => pure none
    match pushed with
    | some (ats, rt) => do
      let tb ← check ((ps.zip ats) ++ env) body rt
      return .lam (ps.zip ats) tb.ty tb
    | none => do
      let tys ← ps.mapM (fun _ => fresh)
      let tb ← infer ((ps.zip tys) ++ env) body
      return .lam (ps.zip tys) tb.ty tb
  | .let_ n ty value body => do
    let tv ← match ty with
      | some te => do
        let t ← elabTyHere te
        check env value t
      | none => infer env value
    let tb ← inferExp ((n, tv.ty) :: env) body expected
    return .let_ n tv.ty tv tb
  | .if_ c t f => do
    let tc ← check env c Ty.boolean
    let tt ← inferExp env t expected
    let tf ← inferExp env f expected
    unifyIn e tt.ty tf.ty
    return .if_ tc tt tf tt.ty
  | .match_ scrut arms => do
    let ts ← infer env scrut
    let res ← match expected with
      | some ex => pure ex
      | none => fresh
    let mut arms' : List (Pattern × TExpr) := []
    for arm in arms do
      let binds ← checkPattern arm.1 ts.ty
      let tb ← inferExp (binds ++ env) arm.2 expected
      unifyIn arm.2 tb.ty res
      arms' := arms' ++ [(arm.1, tb)]
    let st ← zonk ts.ty
    match ← missingRow [st] (arms.map (fun a => [a.1])) with
    | some (w :: _) => throwErr s!"match is not exhaustive: {w} is not covered"
    | _ => pure ()
    return .match_ ts arms' res
  | .record fs => do
    let names := fs.map (·.1)
    if names.any (fun n => (names.filter (· == n)).length > 1) then
      throwErr "a record repeats a field name"
    else do
      let fs' ← fs.mapM (fun f => do return (f.1, ← infer env f.2))
      let sorted := sortByName fs'
      return .record sorted (Ty.mkRecord (sorted.map (fun f => (f.1, f.2.ty))))
  | .field target name => inferField env target name
  | .list items => do
    let el ← match expected with
      | some ex => do
        match ← resolve ex with
        | .con "List" [a] => pure a
        | _ => fresh
      | none => fresh
    let items' ← items.mapM (fun i => check env i el)
    return .list items' (Ty.list el)
  | .tuple items => do
    let items' ← items.mapM (infer env)
    return .tuple items' (.tuple (items'.map (·.ty)))
  | .binop op l r => do
    let tl ← infer env l
    let tr ← infer env r
    match op with
    | .add | .sub | .mul | .div | .mod => do
      unifyIn l tl.ty Ty.number
      unifyIn r tr.ty Ty.number
      return .binop op tl tr Ty.number
    | .concat => do
      unifyIn e tl.ty tr.ty
      let t ← resolve tl.ty
      match t with
      | .con "string" [] => return .binop op tl tr Ty.string
      | .con "List" [_] => return .binop op tl tr (← zonk t)
      | _ => throwErr s!"++ joins two strings or two lists, not {t.render}"
    | .eq | .ne => do
      unifyIn e tl.ty tr.ty
      return .binop op tl tr Ty.boolean
    | .lt | .le | .gt | .ge => do
      unifyIn e tl.ty tr.ty
      let t ← resolve tl.ty
      match t with
      | .con "number" [] => return .binop op tl tr Ty.boolean
      | .con "string" [] => return .binop op tl tr Ty.boolean
      | _ => throwErr s!"{op.symbol} compares two numbers or two strings, not {t.render}"
    | .and | .or => do
      unifyIn l tl.ty Ty.boolean
      unifyIn r tr.ty Ty.boolean
      return .binop op tl tr Ty.boolean
  | .unop op x => do
    let tx ← infer env x
    match op with
    | .not => do unifyIn x tx.ty Ty.boolean; return .unop op tx Ty.boolean
    | .neg => do unifyIn x tx.ty Ty.number; return .unop op tx Ty.number
  | .quote body => do
    let s ← get
    if !(s.ctx.datas.any (·.name == "Expr")) then
      throwErr "quote needs the prelude's data Expr"
    else reifyE env body
  | .splice _ => throwErr "a splice ($) outside a quote"
  | .escape _ => throwErr "escape outside a quote"
  | .macroCall name _ => throwErr s!"an unexpanded macro call: @{name}"
  | .annot x ty => do
    let t ← elabTyHere ty
    check env x t
  | .seq first rest => do
    let tf ← infer env first
    let tr ← inferExp env rest expected
    return .seq tf tr tr.ty

partial def infer (env : LEnv) (e : Expr) : M TExpr := inferExp env e none

partial def check (env : LEnv) (e : Expr) (expected : Ty) : M TExpr := do
  let te ← inferExp env e (some expected)
  unifyIn e te.ty expected
  return te

/-- A name in head position, applied to arguments: a local function value, a
global call, a constructor application, or method syntax on a dotted name whose
head is a value (`Clicker.through(l)`). -/
partial def applyNamed (env : LEnv) (n : String) (args : List Expr) : M TExpr := do
  match assoc env n with
  | some t => do
    let args' ← args.mapM (infer env)
    let ret ← attach s!"in {n}(…)" (applyFnTy n t (args'.map (·.ty)))
    return .app (.var n t) args' ret
  | none => do
    let s ← get
    -- {<A marked name no binder introduced is the global of its base (language.rn §7):
    -- the mark is what kept it from the call site's local. ^invariant ^hygiene>}
    let g := markBase n
    match assoc s.ctx.globals g with
    | some (sc, kind) => do
      let t ← instantiate sc
      let args' ← args.mapM (infer env)
      let ret ← attach s!"in {g}(…)" (applyFnTy g t (args'.map (·.ty)))
      match kind with
      | .valG => return .app (.global g t) args' ret
      | _ => return .callGlobal g args' ret
    | none =>
      match s.ctx.ctors.find? (·.name == g) with
      | some cd => inferCtorApp env cd args
      | none =>
        match splitDottedName n with
        | some (head, member) =>
          if ← nameResolves env head then methodCall env (.var head) member args
          else throwErr s!"unbound name: {n}"
        | none => throwErr s!"unbound name: {n}"

partial def inferCtorApp (env : LEnv) (cd : CtorDef) (args : List Expr)
    (expected : Option Ty := none) : M TExpr := do
  -- A bare `Some` reaches the checker as `Expr.ctor "Some" []`, which is also
  -- what a zero-argument application would be; the latter is always an error,
  -- so the former wins and the constructor is eta-expanded into a function.
  if args.isEmpty && cd.fields.length > 0 then etaCtor cd
  else if cd.fields.length != args.length then
    throwErr s!"the constructor {cd.name} takes {cd.fields.length} arguments but is given {args.length}"
  else do
    let tvs ← cd.tparams.mapM (fun tp => do return (tp, ← fresh))
    let res := Ty.con cd.data (tvs.map (·.2))
    -- unify with the expected type FIRST, so a declared `Machine<List<string>, …>`
    -- reaches the field types and therefore the lambdas written for them
    match expected with
    | some ex => match ← resolve ex with
      | .con n _ => if n == cd.data then unify res ex else pure ()
      | _ => pure ()
    | none => pure ()
    let ats ← cd.fields.mapM (fun f => elabTy tvs f.2)
    let args' ← (args.zip ats).mapM (fun pa => check env pa.1 pa.2)
    return .ctor cd.data cd.name args' res

/-- {<Method syntax, type-directed (language.rn §3 ^method-syntax): a record
field of function type is called; otherwise the receiver's nominal head names
the namespace, so `xs.map(f)` is `List.map(xs, f)`, `s.length()` is
`String.length(s)`, and `m.through(l)` is `Machine.through(m, l)`. ^invariant
^method-syntax>} -/
partial def methodCall (env : LEnv) (recv : Expr) (m : String) (args : List Expr) : M TExpr := do
  let te ← infer env recv
  let t ← resolve te.ty
  match t with
  | .record fs =>
    match assoc fs m with
    | some ft => do
      let args' ← args.mapM (infer env)
      let ret ← attach s!"in {Expr.render recv}.{m}(…)" (applyFnTy m ft (args'.map (·.ty)))
      return .app (.field te m ft) args' ret
    | none => nominalMethod env te t m args
  | _ => nominalMethod env te t m args

partial def nominalMethod (env : LEnv) (te : TExpr) (t : Ty) (m : String) (args : List Expr) :
    M TExpr := do
  match t with
  | .con c _ => do
    let ns := if c == "string" then "String" else c
    let name := ns ++ "." ++ m
    let s ← get
    match assoc s.ctx.globals name with
    | some (sc, kind) => do
      let ft ← instantiate sc
      let args' ← args.mapM (infer env)
      let all := te :: args'
      let ret ← attach s!"in a call of {name}" (applyFnTy name ft (all.map (·.ty)))
      match kind with
      | .valG => return .app (.global name ft) all ret
      | _ => return .callGlobal name all ret
    | none => throwErr s!"no method {m} on {t.render}: there is no global {name}"
  | _ => throwErr s!"no method {m} on {t.render}"

partial def inferField (env : LEnv) (target : Expr) (name : String) : M TExpr := do
  let te ← infer env target
  let t ← resolve te.ty
  match t with
  | .record fs =>
    match assoc fs name with
    | some ft => return .field te name ft
    | none => throwErr s!"the record {t.render} has no field {name}"
  | _ => throwErr s!"{t.render} has no field {name}; only a record has fields"

/-- Lower a quoted expression into the constructor tree of the prelude's
`data Expr`. A splice is the checked expression itself and must be an `Expr`. -/
partial def reifyE (env : LEnv) (e : Expr) : M TExpr := do
  let mkE (n : String) (as : List TExpr) : TExpr := .ctor "Expr" n as exprTy
  let str (x : String) : TExpr := .lit (.str x)
  let elist (xs : List TExpr) : TExpr := .list xs (Ty.list exprTy)
  match e with
  | .lit l => return mkE "Const" [reifyLitExpr l]
  | .var n => return mkE "Var" [str n]
  | .lam ps b =>
    return mkE "Lam" [.list (ps.map (fun p => TExpr.lit (.str p))) (Ty.list Ty.string), ← reifyE env b]
  | .app f as => return mkE "App" [← reifyE env f, elist (← as.mapM (reifyE env))]
  | .let_ n _ v b => return mkE "Let" [str n, ← reifyE env v, ← reifyE env b]
  | .if_ c t f => return mkE "If" [← reifyE env c, ← reifyE env t, ← reifyE env f]
  | .match_ sc arms => do
    let armTy := Ty.tuple [patTy, exprTy]
    let arms' ← arms.mapM (fun a => do
      return TExpr.tuple [reifyP a.1, ← reifyE env a.2] armTy)
    return mkE "Match" [← reifyE env sc, .list arms' (Ty.list armTy)]
  | .record fs => do
    let fieldTy := Ty.tuple [Ty.string, exprTy]
    let fs' ← fs.mapM (fun f => do
      return TExpr.tuple [.lit (.str f.1), ← reifyE env f.2] fieldTy)
    return mkE "Record" [.list fs' (Ty.list fieldTy)]
  | .field t n => return mkE "Field" [← reifyE env t, str n]
  | .list xs => return mkE "ListE" [elist (← xs.mapM (reifyE env))]
  | .tuple xs => return mkE "Tuple" [elist (← xs.mapM (reifyE env))]
  | .binop op l r => return mkE "BinOp" [str op.symbol, ← reifyE env l, ← reifyE env r]
  | .unop op x => return mkE "UnOp" [str op.symbol, ← reifyE env x]
  | .ctor n as => return mkE "Ctor" [str n, elist (← as.mapM (reifyE env))]
  | .quote inner => return mkE "Quote" [← reifyE env inner]
  | .splice x => do
    let tx ← infer env x
    unifyIn x tx.ty exprTy
    return tx
  | .escape x => return mkE "Escape" [← reifyE env x]
  | .macroCall n as => return mkE "MacroCall" [str n, elist (← as.mapM (reifyE env))]
  | .annot x _ => reifyE env x
  | .seq a b => return mkE "Seq" [← reifyE env a, ← reifyE env b]

/-- A bare name used as a value. -/
partial def resolveName (env : LEnv) (n : String) : M TExpr := do
  let s ← get
  let g := markBase n
  match assoc s.ctx.globals g with
  | some (sc, _) => do
    let t ← instantiate sc
    return .global g t
  | none =>
    match s.ctx.ctors.find? (·.name == g) with
    | some cd => etaCtor cd
    | none =>
      match splitDottedName n with
      | some (head, member) =>
        if ← nameResolves env head then inferField env (.var head) member
        else throwErr s!"unbound name: {n}"
      | none => throwErr s!"unbound name: {n}"

end

/-! ## Finalizing the typed core

{<Every type in the output is fully substituted. A variable that survives and
is rigid is a generalized parameter of the function it sits in; a variable that
survives and is flexible was never determined, and v0 defaults it to `unit`
rather than rejecting the program — `print(show([]))` compiles and prints `[]`.
The alternative, an "ambiguous type" error, would also reject programs a
reader would call obviously fine, and the decision is recorded here rather than
hidden. ^decision ^defaulting ^v0>} -/

partial def finalizeTy (t : Ty) : M Ty := do
  let t ← resolve t
  match t with
  | .var i => if ← isRigidVar i then return .var i else return Ty.unit
  | .con n args => return .con n (← args.mapM finalizeTy)
  | .fn ps r => return .fn (← ps.mapM finalizeTy) (← finalizeTy r)
  | .record fs => return .record (← fs.mapM (fun f => do return (f.1, ← finalizeTy f.2)))
  | .tuple its => return .tuple (← its.mapM finalizeTy)

partial def finalizeTExpr (te : TExpr) : M TExpr := do
  match te with
  | .lit l => return .lit l
  | .var n t => return .var n (← finalizeTy t)
  | .global n t => return .global n (← finalizeTy t)
  | .lam ps r b =>
    return .lam (← ps.mapM (fun p => do return (p.1, ← finalizeTy p.2))) (← finalizeTy r)
      (← finalizeTExpr b)
  | .app f as t => return .app (← finalizeTExpr f) (← as.mapM finalizeTExpr) (← finalizeTy t)
  | .callGlobal n as t => return .callGlobal n (← as.mapM finalizeTExpr) (← finalizeTy t)
  | .let_ n t v b => return .let_ n (← finalizeTy t) (← finalizeTExpr v) (← finalizeTExpr b)
  | .if_ c a b t =>
    return .if_ (← finalizeTExpr c) (← finalizeTExpr a) (← finalizeTExpr b) (← finalizeTy t)
  | .match_ s arms t =>
    return .match_ (← finalizeTExpr s)
      (← arms.mapM (fun a => do return (a.1, ← finalizeTExpr a.2))) (← finalizeTy t)
  | .record fs t =>
    return .record (← fs.mapM (fun f => do return (f.1, ← finalizeTExpr f.2))) (← finalizeTy t)
  | .field e n t => return .field (← finalizeTExpr e) n (← finalizeTy t)
  | .list xs t => return .list (← xs.mapM finalizeTExpr) (← finalizeTy t)
  | .tuple xs t => return .tuple (← xs.mapM finalizeTExpr) (← finalizeTy t)
  | .binop op l r t =>
    return .binop op (← finalizeTExpr l) (← finalizeTExpr r) (← finalizeTy t)
  | .unop op x t => return .unop op (← finalizeTExpr x) (← finalizeTy t)
  | .ctor d n as t => return .ctor d n (← as.mapM finalizeTExpr) (← finalizeTy t)
  | .seq a b t => return .seq (← finalizeTExpr a) (← finalizeTExpr b) (← finalizeTy t)

/-! ## The program -/

structure FnPrep where
  name : String
  tvs : List (String × Ty)
  params : List (String × Ty)
  ret : Ty
  body : Expr
deriving Inhabited

def addGlobal (name : String) (sc : Scheme) (kind : GKind) : M Unit := do
  let s ← get
  if (assoc s.ctx.globals name).isSome then
    throwErr s!"{name} is declared twice"
  else set { s with ctx := { s.ctx with globals := s.ctx.globals ++ [(name, (sc, kind))] } }

def setDecl (d : String) (tvs : List (String × Ty)) : M Unit := do
  modify (fun s => { s with ctx := { s.ctx with decl := d, tvars := tvs } })

private def checkProgramM (p : Program) : M TProgram := do
  for d in p.decls do
    match d with
    | .interface n _ _ => throwErr s!"interface {n} reached the checker: the program was not desugared"
    | .machine n _ _ _ _ _ => throwErr s!"machine {n} reached the checker: the program was not desugared"
    | .lens n _ _ _ _ => throwErr s!"lens {n} reached the checker: the program was not desugared"
    | _ => pure ()
  -- 1. the nominal world
  let datas : List DataDef := p.decls.filterMap (fun d => match d with
    | .data n tps cs => some ⟨n, tps, cs⟩
    | _ => none)
  let dataNames := datas.map (·.name)
  for n in dataNames do
    if (dataNames.filter (· == n)).length > 1 then throwErr s!"data {n} is declared twice"
  let ctors : List CtorDef := datas.flatMap (fun d =>
    d.ctors.map (fun c => ⟨c.name, d.name, d.tparams, c.fields⟩))
  for c in ctors do
    if (ctors.filter (·.name == c.name)).length > 1 then
      throwErr s!"the constructor {c.name} is declared twice"
  let aliases := p.decls.filterMap (fun d => match d with
    | .type n tps body => some (n, (tps, body))
    | _ => none)
  let ifaces := Desugar.interfaceNames p
  modify (fun s => { s with ctx := { s.ctx with
    datas := datas, ctors := ctors, aliases := aliases, ifaces := ifaces } })
  -- 2. the typed data declarations
  let tdatas ← datas.mapM (fun d => attachDecl s!"data {d.name}" do
    setDecl s!"data {d.name}" []
    let tvs ← d.tparams.mapM (fun tp => do return (tp, ← fresh true))
    let cs ← d.ctors.mapM (fun c => do
      let fs ← c.fields.mapM (fun f => do return (f.1, ← elabTy tvs f.2))
      return (c.name, fs))
    return ({ name := d.name, tparams := varIds tvs, ctors := cs } : TData))
  -- 3. the builtins. Their signatures mention `Option<T>` and `Expr`, so the
  --    prelude must be in front of the program, as Main.loadFront puts it.
  for needed in ["Option", "Expr"] do
    if !(datas.any (·.name == needed)) then
      throwErr s!"the program declares no `data {needed}`: the prelude must be in front of it, because a builtin's signature names it"
  for b in builtins do
    attachDecl s!"builtin {b.name}" do
      setDecl s!"builtin {b.name}" []
      let tvs ← b.tparams.mapM (fun tp => do return (tp, ← fresh true))
      let ps ← b.params.mapM (fun pr => elabTy tvs pr.2)
      let r ← elabTy tvs b.ret
      addGlobal b.name ⟨varIds tvs, .fn ps r⟩ .builtinG
  -- 4. the signatures of every top-level function, before any body is inferred,
  --    so that mutual recursion type-checks against the declared signatures
  let mut preps : List FnPrep := []
  for d in p.decls do
    match d with
    | .fn name tparams params ret body => do
      let prep ← attachDecl s!"fn {name}" do
        setDecl s!"fn {name}" []
        let tvs ← tparams.mapM (fun tp => do return (tp, ← fresh true))
        let ps ← params.mapM (fun pr =>
          match pr.2 with
          | some te => do return (pr.1, ← elabTy tvs te)
          | none => throwErr s!"the parameter {pr.1} must be annotated (a top-level function annotates every parameter)")
        let r ← match ret with
          | some te => elabTy tvs te
          | none => fresh
        addGlobal name ⟨varIds tvs, .fn (ps.map (·.2)) r⟩ .fnG
        return ({ name := name, tvs := tvs, params := ps, ret := r, body := body } : FnPrep)
      preps := preps ++ [prep]
    | _ => pure ()
  -- 5. the values, in declaration order and monomorphic
  let mut tvals : List TVal := []
  for d in p.decls do
    match d with
    | .val name ty value => do
      setDecl s!"let {name}" []
      let tv ← attachDecl s!"let {name}" (do
        match ty with
        | some te => do
          let t ← elabTy [] te
          check [] value t
        | none => infer [] value)
      addGlobal name ⟨[], tv.ty⟩ .valG
      tvals := tvals ++ [{ name := name, ty := tv.ty, value := tv }]
    | _ => pure ()
  -- 6. the function bodies
  let mut tfns : List TFn := []
  for prep in preps do
    setDecl s!"fn {prep.name}" prep.tvs
    let tb ← attachDecl s!"fn {prep.name}" (check prep.params prep.body prep.ret)
    tfns := tfns ++ [{ name := prep.name, tparams := varIds prep.tvs,
                       params := prep.params, ret := prep.ret, body := tb }]
  -- 7. the `type` aliases, with the spec the desugarer left in `X.spec`
  let mut trecords : List TRecord := []
  for a in aliases do
    setDecl s!"type {a.1}" []
    let tvs ← a.2.1.mapM (fun tp => do return (tp, ← fresh true))
    let t ← attachDecl s!"type {a.1}" (elabTy tvs a.2.2)
    let fields := match t with
      | .record fs => fs
      | _ => []
    let spec := (p.decls.findSome? (fun d => match d with
      | .val n _ v => if n == a.1 ++ ".spec" then some v else none
      | _ => none)).bind TypeSpec.ofExpr
    trecords := trecords ++ [{ name := a.1, tparams := varIds tvs, fields := fields, spec := spec }]
  -- 8. substitute everything and default what was never determined
  let tdatas' ← tdatas.mapM (fun d => do
    return { d with ctors := ← d.ctors.mapM (fun c => do
      return (c.1, ← c.2.mapM (fun f => do return (f.1, ← finalizeTy f.2)))) })
  let trecords' ← trecords.mapM (fun r => do
    return { r with fields := ← r.fields.mapM (fun f => do return (f.1, ← finalizeTy f.2)) })
  let tfns' ← tfns.mapM (fun f => do
    return { f with
      params := ← f.params.mapM (fun pr => do return (pr.1, ← finalizeTy pr.2)),
      ret := ← finalizeTy f.ret,
      body := ← finalizeTExpr f.body })
  let tvals' ← tvals.mapM (fun v => do
    return { v with ty := ← finalizeTy v.ty, value := ← finalizeTExpr v.value })
  let hasMain := p.decls.any (fun d => match d with
    | .fn "main" _ ps _ _ => ps.isEmpty
    | _ => false)
  return { datas := tdatas', records := trecords', fns := tfns', vals := tvals', hasMain := hasMain }

/-- Type-check an expanded, desugared program (prelude included) and produce the
typed core. -/
def checkProgram (p : Program) : Except String TProgram :=
  match checkProgramM p {} with
  | .error e => .error e
  | .ok (tp, _) => .ok tp

/-- Desugar and then check, which is what `catscript check` does. -/
def desugarAndCheck (p : Program) : Except String TProgram := do
  let p' ← desugarProgram p
  checkProgram p'

end CatScript
