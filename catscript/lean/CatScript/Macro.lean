import CatScript.Syntax
import CatScript.Eval
import Std.Data.HashMap
/-!
# Macro — hygienic expansion

{<A macro is an ordinary CatScript function on syntax, run by the evaluator at
compile time: its parameters are bound to the REIFIED argument trees, its body
is evaluated in the program's own global scope with the macros removed, and the
`Expr` value it returns replaces the call. Nothing here interprets a template
specially — `quote` is an expression the evaluator already knows, and this file
only decides which expansion's mark is current and what the returned tree's
marked names mean. ^invariant ^macro-is-a-function>}

{<Hygiene runs in both directions and each direction is one rule. A binder the
macro introduces keeps its mark, so it is a name no user can write and cannot
capture the caller's; a reference the macro makes carries a mark that no marked
binder in scope introduced, so it is resolved to a global — and never to a local
of the call site, even when the call site has one of that name. The identifiers
that arrive through `$` carry no mark at all and mean whatever they mean where
the call was written. ^invariant ^hygiene ^both-directions>}

{<A `macroCall` inside a `quote` template is DATA, not a call: it is the syntax
of a macro call the template is building, and it is expanded if and when that
syntax is spliced into the program. So expansion never descends into a quote,
and "the expanded program contains no macro call" is true of the program and not
of the templates inside it. ^decision ^quote-is-data>}
-/

namespace CatScript

/-- A macro declaration, indexed by name. -/
structure MacroDef where
  params : List String
  body : Expr
deriving Inhabited

abbrev NameSet := Std.HashMap String Unit

/-- Everything a macro body may refer to and every name its output may resolve
to: the top-level functions and values, the constructors of every `data` and of
every `interface`, the globals a `type` declaration derives, the machines and
lenses, and the builtins. -/
def globalNames (p : Program) : NameSet := Id.run do
  let mut out : NameSet := Std.HashMap.emptyWithCapacity 128
  for b in builtins do
    out := out.insert b.name ()
  for d in p.decls do
    match d with
    | .fn name .. => out := out.insert name ()
    | .val name .. => out := out.insert name ()
    | .data _ _ ctors => for c in ctors do out := out.insert c.name ()
    | .interface name pos dir =>
      out := out.insert name ()
      for c in pos ++ dir do out := out.insert c.name ()
    | .machine name .. => out := out.insert name ()
    | .lens name .. => out := out.insert name ()
    | .type name .. =>
      out := out.insert name ()
      out := out.insert (name ++ ".spec") ()
      out := out.insert (name ++ ".parse") ()
      out := out.insert (name ++ ".toValue") ()
    | .macro .. | .import_ .. => pure ()
  return out

def collectMacros (p : Program) : Std.HashMap String MacroDef := Id.run do
  let mut out : Std.HashMap String MacroDef := Std.HashMap.emptyWithCapacity 16
  for d in p.decls do
    match d with
    | .macro name params body => out := out.insert name ⟨params, body⟩
    | _ => pure ()
  return out

/-- The declarations the evaluator can load: a macro body sees the program's
functions, data and values, and nothing that still needs desugaring. -/
def evaluableDecls (p : Program) : Program :=
  ⟨p.decls.filter fun d => match d with
    | .fn .. | .data .. | .val .. => true
    | _ => false⟩

partial def patternBinders : Pattern → List String
  | .wild | .lit _ => []
  | .bind n => [n]
  | .ctor _ args => args.flatMap patternBinders
  | .record fields => fields.flatMap (fun f => patternBinders f.2)
  | .tuple items => items.flatMap patternBinders
  | .list items rest => items.flatMap patternBinders ++ (rest.map patternBinders).getD []

/-- Is there a macro CALL here? A `macroCall` under a `quote` is a template and
does not count. -/
partial def exprHasMacroCall : Expr → Bool
  | .macroCall .. => true
  | .quote _ => false
  | .lit _ | .var _ => false
  | .lam _ b => exprHasMacroCall b
  | .app f args => exprHasMacroCall f || args.any exprHasMacroCall
  | .let_ _ _ v b => exprHasMacroCall v || exprHasMacroCall b
  | .if_ c t e => exprHasMacroCall c || exprHasMacroCall t || exprHasMacroCall e
  | .match_ s arms => exprHasMacroCall s || arms.any (fun a => exprHasMacroCall a.2)
  | .record fs => fs.any (fun f => exprHasMacroCall f.2)
  | .field e _ => exprHasMacroCall e
  | .list items | .tuple items => items.any exprHasMacroCall
  | .binop _ l r => exprHasMacroCall l || exprHasMacroCall r
  | .unop _ e | .annot e _ | .splice e | .escape e => exprHasMacroCall e
  | .ctor _ args => args.any exprHasMacroCall
  | .seq a b => exprHasMacroCall a || exprHasMacroCall b

def declExprs : Decl → List Expr
  | .fn _ _ _ _ body => [body]
  | .val _ _ v => [v]
  | .machine _ _ _ init readout update => [init, readout, update]
  | .lens _ _ _ onPos onDir => [onPos, onDir]
  | .macro _ _ body => [body]
  | .data .. | .type .. | .interface .. | .import_ .. => []

/-- `bodiesOnly` asks only about macro declarations, which are expanded first so
that a macro may use another macro. -/
def programHasMacroCall (bodiesOnly : Bool) (p : Program) : Bool :=
  p.decls.any fun d =>
    match d, bodiesOnly with
    | .macro _ _ body, true => exprHasMacroCall body
    | _, true => false
    | .macro .., false => false
    | d, false => (declExprs d).any exprHasMacroCall

/-! ## Resolution of a macro's output -/

/-- Resolve the marked identifiers of a freshly expanded tree.

{<`scope` is every binder in scope at the point the tree is being planted — the
call site's locals and the tree's own binders as the walk enters them. A marked
name a binder introduced is a local no user can write and is left alone; a
marked name no binder introduced is a reference the macro made, and it means the
global of its base name: the mark is dropped when that is unambiguous, and kept
when the call site happens to bind the base name, because a marked name the
evaluator cannot find locally means the global (Eval.lean, `lookupGlobal`).
Either way the macro gets its global and the caller keeps its local. ^invariant
^resolution ^marked-global>} -/
partial def resolveTree (globals : NameSet) (scope : List String) : Expr → Except String Expr
  | .var name =>
    if isGensymName name then .ok (.var name)
    else if !isExpansionMark name then .ok (.var name)
    else if scope.contains name then .ok (.var name)
    else
      let base := stripMark name
      if globals.contains base then
        .ok (.var (if scope.contains base then name else base))
      else .error s!"macro-introduced identifier `{base}` is unbound"
  | .lit l => .ok (.lit l)
  | .lam params body => return .lam params (← resolveTree globals (params ++ scope) body)
  | .app f args =>
    return .app (← resolveTree globals scope f) (← args.mapM (resolveTree globals scope))
  | .let_ name ty value body =>
    return .let_ name ty (← resolveTree globals scope value)
      (← resolveTree globals (name :: scope) body)
  | .if_ c t e =>
    return .if_ (← resolveTree globals scope c) (← resolveTree globals scope t)
      (← resolveTree globals scope e)
  | .match_ s arms =>
    return .match_ (← resolveTree globals scope s) (← arms.mapM fun a => do
      return (a.1, ← resolveTree globals (patternBinders a.1 ++ scope) a.2))
  | .record fs =>
    return .record (← fs.mapM fun f => do return (f.1, ← resolveTree globals scope f.2))
  | .field e name => return .field (← resolveTree globals scope e) name
  | .list items => return .list (← items.mapM (resolveTree globals scope))
  | .tuple items => return .tuple (← items.mapM (resolveTree globals scope))
  | .binop op l r =>
    return .binop op (← resolveTree globals scope l) (← resolveTree globals scope r)
  | .unop op e => return .unop op (← resolveTree globals scope e)
  | .ctor name args => return .ctor name (← args.mapM (resolveTree globals scope))
  | .macroCall name args => return .macroCall name (← args.mapM (resolveTree globals scope))
  | .annot e ty => return .annot (← resolveTree globals scope e) ty
  | .seq a b => return .seq (← resolveTree globals scope a) (← resolveTree globals scope b)
  -- a quote and its splices are syntax under construction: they are resolved
  -- when they are evaluated, not here.
  | .quote e => .ok (.quote e)
  | .splice e => .ok (.splice e)
  | .escape e => .ok (.escape e)

/-! ## The expansion pass -/

structure ExpandCtx where
  rt : Runtime
  macros : Std.HashMap String MacroDef
  globals : NameSet

structure ExpandState where
  fuel : Nat
  nextMark : Nat
deriving Inhabited

abbrev ExpM := StateT ExpandState EvalM

mutual

/-- Expand one macro call: a fresh mark, the argument SYNTAX bound to the
parameters, the body run by the evaluator, the result reflected and resolved. -/
partial def expandCall (ctx : ExpandCtx) (scope : List String) (name : String)
    (args : List Expr) : ExpM Expr := do
  match ctx.macros[name]? with
  | none => throw s!"unknown macro @{name}"
  | some m =>
    if m.params.length != args.length then
      throw s!"macro @{name}: expected {m.params.length} argument(s), got {args.length}"
    let st ← get
    if st.fuel == 0 then
      throw s!"macro expansion: fuel of 1000 exhausted while expanding @{name}"
    set { st with fuel := st.fuel - 1, nextMark := st.nextMark + 1 }
    let env : Env := m.params.zip (args.map reify)
    let value ← liftM (evalIn { ctx.rt with mark := some st.nextMark } env m.body)
    let tree ← liftM (liftE (reflect value) : EvalM Expr)
    match resolveTree ctx.globals scope tree with
    | .ok e => return e
    | .error msg => throw s!"macro @{name}: {msg}"

/-- Walk an expression, expanding the outermost macro calls. The result of an
expansion is not walked again in this pass; the next pass sees it, which is what
"outermost first, repeated" means. -/
partial def expandExpr (ctx : ExpandCtx) (scope : List String) : Expr → ExpM Expr
  | .macroCall name args => expandCall ctx scope name args
  | .quote e => pure (.quote e)
  | .lit l => pure (.lit l)
  | .var n => pure (.var n)
  | .lam params body => do return .lam params (← expandExpr ctx (params ++ scope) body)
  | .app f args => do
    return .app (← expandExpr ctx scope f) (← args.mapM (expandExpr ctx scope))
  | .let_ name ty value body => do
    return .let_ name ty (← expandExpr ctx scope value)
      (← expandExpr ctx (name :: scope) body)
  | .if_ c t e => do
    return .if_ (← expandExpr ctx scope c) (← expandExpr ctx scope t) (← expandExpr ctx scope e)
  | .match_ s arms => do
    return .match_ (← expandExpr ctx scope s) (← arms.mapM fun a => do
      return (a.1, ← expandExpr ctx (patternBinders a.1 ++ scope) a.2))
  | .record fs => do return .record (← fs.mapM fun f => do return (f.1, ← expandExpr ctx scope f.2))
  | .field e name => do return .field (← expandExpr ctx scope e) name
  | .list items => do return .list (← items.mapM (expandExpr ctx scope))
  | .tuple items => do return .tuple (← items.mapM (expandExpr ctx scope))
  | .binop op l r => do return .binop op (← expandExpr ctx scope l) (← expandExpr ctx scope r)
  | .unop op e => do return .unop op (← expandExpr ctx scope e)
  | .ctor name args => do return .ctor name (← args.mapM (expandExpr ctx scope))
  | .annot e ty => do return .annot (← expandExpr ctx scope e) ty
  | .seq a b => do return .seq (← expandExpr ctx scope a) (← expandExpr ctx scope b)
  | .splice e => do return .splice (← expandExpr ctx scope e)
  | .escape e => do return .escape (← expandExpr ctx scope e)

end

def expandDecl (ctx : ExpandCtx) (bodiesOnly : Bool) : Decl → ExpM Decl
  | .macro name params body => do
    if bodiesOnly then return .macro name params (← expandExpr ctx params body)
    else return .macro name params body
  | d => do
    if bodiesOnly then return d
    else match d with
    | .fn name tp params ret body =>
      return .fn name tp params ret (← expandExpr ctx (params.map (·.1)) body)
    | .val name ty v => return .val name ty (← expandExpr ctx [] v)
    | .machine name iface ty init readout update =>
      return .machine name iface ty (← expandExpr ctx [] init) (← expandExpr ctx [] readout)
        (← expandExpr ctx [] update)
    | .lens name src dst onPos onDir =>
      return .lens name src dst (← expandExpr ctx [] onPos) (← expandExpr ctx [] onDir)
    | d => return d

/-- The scope a macro body runs in: the program's own functions, data and
values, with the values evaluated as far as they can be. -/
def buildCtx (p : Program) : ExpM ExpandCtx := do
  let rt ← liftM (liftE (loadProgram (evaluableDecls p)) : EvalM Runtime)
  let rt ← liftM (rt.instantiate (tolerant := true))
  return { rt, macros := collectMacros p, globals := globalNames p }

partial def expandLoop (bodiesOnly : Bool) (cur : Program) : ExpM Program := do
  if !(programHasMacroCall bodiesOnly cur) then return cur
  let ctx ← buildCtx cur
  let decls ← cur.decls.mapM (expandDecl ctx bodiesOnly)
  expandLoop bodiesOnly ⟨decls⟩

/-- Expand every macro call in the program (macro definitions are kept so that
`expand` output stays a valid program; the checker ignores them).

{<Macro declarations are expanded first, to a fixed point, so that a macro body
is macro-free before it ever runs; then the rest of the program is expanded, to
a fixed point. Both phases draw on one fuel of a thousand expansions, and
exhausting it names the macro that was being expanded. ^invariant
^expansion-order ^fuel>} -/
def expandProgram (p : Program) : IO (Except String Program) :=
  (do
    let (prog, _) ← (do
      let bodies ← expandLoop true p
      expandLoop false bodies).run { fuel := 1000, nextMark := 1 }
    return prog).run

end CatScript
