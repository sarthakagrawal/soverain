import CatScript.Syntax
import CatScript.TypeDSL
/-!
# Desugar — the four declarations that are sugar, made ordinary

{<`interface`, `machine`, `lens` and `type` are the four declarations
language.rn §2 says desugar. After this pass a program holds only `data`,
`fn`, `val`, `macro` and `import_`, so the checker, the evaluator and the
emitter each see one small language instead of four large ones. Main runs it
once, before checking and before evaluation, and everything downstream is
blind to the sugar. ^invariant ^desugar ^one-small-language>}

{<An interface leaves no declaration of its own: it becomes `data <I>Pos` and
`data <I>Dir`. The checker still needs to know which names were interfaces, so
that `Lens<Counter, Screen>` can mean `Lens<CounterPos, CounterDir, ScreenPos,
ScreenDir>` — and it recovers them from the program rather than from a side
channel: `I` was an interface exactly when `data IPos` and `data IDir` both
exist with no type parameters. `Decl` is frozen, so the program is the only
channel there is, and making it the only channel keeps the desugarer and the
checker independent. ^invariant ^interface-names-are-recovered
^no-side-channel>}
-/

namespace CatScript

namespace Desugar

/-- The names that were `interface` declarations, recovered from the desugared
program: `I` is one when `data IPos` and `data IDir` both exist and neither
takes type parameters. -/
def interfaceNames (p : Program) : List String :=
  let datas := p.decls.filterMap (fun d => match d with
    | .data n tps _ => if tps.isEmpty then some n else none
    | _ => none)
  let stem (n : String) (suffix : String) : Option String :=
    if n.endsWith suffix && n.length > suffix.length
    then some (n.take (n.length - suffix.length)).toString
    else none
  datas.filterMap (fun n => match stem n "Pos" with
    | some base => if datas.contains (base ++ "Dir") then some base else none
    | none => none)

/-! ## Resolving a `type` body to a spec -/

/-- The `type` declarations of a program, by name. -/
def typeBodies (p : Program) : List (String × TypeExpr) :=
  p.decls.filterMap (fun d => match d with
    | .type n _ body => some (n, body)
    | _ => none)

private def bodyError : String :=
  "a type body may hold DSL strings, records, and other type declarations"

mutual

/-- Resolve a `type` body to the `TypeSpec` it denotes. Another `type`
declaration is INLINED, which is why `Team.spec` in `examples/types.cat`
carries `Person`'s object spec rather than a `TNamed`. A cycle is an error. -/
partial def resolveSpec (tds : List (String × TypeExpr)) (seen : List String)
    (t : TypeExpr) : Except String TypeSpec :=
  match t with
  | .dsl src => parseDSL src
  | .record fs => do
    let fs' ← resolveFields tds seen fs
    return .object (sortByName fs')
  | .inter a b => do
    let sa ← resolveSpec tds seen a
    let sb ← resolveSpec tds seen b
    mergeSpec sa sb
  | .union a b =>
    -- `T | undefined` written outside a string is the same sugar as inside one;
    -- every other union in a type body is outside v0.
    match a, b with
    | _, .named "undefined" [] => do return .optional (← resolveSpec tds seen a)
    | .named "undefined" [], _ => do return .optional (← resolveSpec tds seen b)
    | _, _ => .error "unions in v0 are literal unions or T | undefined"
  | .named "number" [] => .ok (.number false [])
  | .named "integer" [] => .ok (.number true [])
  | .named "string" [] => .ok (.string [])
  | .named "boolean" [] => .ok (.boolean)
  | .named "unknown" [] => .ok .unknown
  | .named "Value" [] => .ok .unknown
  | .named "List" [a] => do return .array (← resolveSpec tds seen a)
  | .named "Option" [a] => do return .optional (← resolveSpec tds seen a)
  | .named n [] =>
    if seen.contains n then .error s!"a type may not refer to itself: {n}"
    else match assoc tds n with
      | some body => resolveSpec tds (n :: seen) body
      | none => .error s!"{bodyError} (found {n})"
  | .named n _ => .error s!"{bodyError} (found {n} with type arguments)"
  | .fn _ _ => .error s!"{bodyError} (found a function type)"
  | .tuple _ => .error s!"{bodyError} (found a tuple type)"

partial def resolveFields (tds : List (String × TypeExpr)) (seen : List String) :
    List (String × TypeExpr) → Except String (List (String × TypeSpec))
  | [] => .ok []
  | (k, t) :: rest => do
    let s ← resolveSpec tds seen t
    let rest' ← resolveFields tds seen rest
    return (k, s) :: rest'

end

/-! ## Decoders and encoders, built from the ERASED type

{<`X.decode` and `X.toValue` are generated from the erasure and not from the
spec, because the erasure is exactly the shape the checker will prove and the
bounds are the validator's business. `X.parse` runs the validator first and the
decoder second, so a decode never sees a value the spec rejected, and
`Value.asNumber` is total on what reaches it. ^invariant ^parse-then-decode>} -/

mutual

/-- `<decode t of src>`: a `Value` expression to a value of the erased type. -/
partial def decodeOf (tds : List String) (t : TypeExpr) (src : Expr) (d : Nat) :
    Except String Expr :=
  match t with
  | .named "number" [] => .ok (.app (.var "Value.asNumber") [src])
  | .named "string" [] => .ok (.app (.var "Value.asString") [src])
  | .named "boolean" [] => .ok (.app (.var "Value.asBool") [src])
  | .named "Value" [] => .ok src
  | .named "Option" [a] => do
    let x := s!"_v{d}"
    let inner ← decodeOf tds a (.var x) (d + 1)
    return .match_ src [(.ctor "Null" [], .ctor "None" []), (.bind x, .ctor "Some" [inner])]
  | .named "List" [a] => do
    let x := s!"_v{d}"
    let inner ← decodeOf tds a (.var x) (d + 1)
    return .app (.var "List.map") [.app (.var "Value.asList") [src], .lam [x] inner]
  | .record fs => do
    let fsName := s!"_f{d}"
    let fields ← decodeFields tds fs fsName (d + 1)
    return .let_ fsName none (.app (.var "Value.asFields") [src]) (.record fields)
  | .named n [] =>
    if tds.contains n then .ok (.app (.var (n ++ ".decode")) [src])
    else .error s!"cannot derive a decoder for {n}"
  | _ => .error "cannot derive a decoder for this type"

partial def decodeFields (tds : List String) (fs : List (String × TypeExpr))
    (fsName : String) (d : Nat) : Except String (List (String × Expr)) :=
  match fs with
  | [] => .ok []
  | (k, t) :: rest => do
    let here ← decodeOf tds t (.app (.var "Value.field") [.var fsName, .lit (.str k)]) d
    let rest' ← decodeFields tds rest fsName d
    return (k, here) :: rest'

end

mutual

/-- `<encode t of src>`: a value of the erased type back to a `Value`. -/
partial def encodeOf (tds : List String) (t : TypeExpr) (src : Expr) (d : Nat) :
    Except String Expr :=
  match t with
  | .named "number" [] => .ok (.ctor "Num" [src])
  | .named "string" [] => .ok (.ctor "Str" [src])
  | .named "boolean" [] => .ok (.ctor "Bool" [src])
  | .named "Value" [] => .ok src
  | .named "Option" [a] => do
    let y := s!"_v{d}"
    let inner ← encodeOf tds a (.var y) (d + 1)
    return .match_ src [(.ctor "None" [], .ctor "Null" []), (.ctor "Some" [.bind y], inner)]
  | .named "List" [a] => do
    let y := s!"_v{d}"
    let inner ← encodeOf tds a (.var y) (d + 1)
    return .ctor "Arr" [.app (.var "List.map") [src, .lam [y] inner]]
  | .record fs => do
    let items ← encodeFields tds fs src (d + 1)
    return .ctor "Obj" [.list items]
  | .named n [] =>
    if tds.contains n then .ok (.app (.var (n ++ ".toValue")) [src])
    else .error s!"cannot derive an encoder for {n}"
  | _ => .error "cannot derive an encoder for this type"

partial def encodeFields (tds : List String) (fs : List (String × TypeExpr))
    (src : Expr) (d : Nat) : Except String (List Expr) :=
  match fs with
  | [] => .ok []
  | (k, t) :: rest => do
    let here ← encodeOf tds t (.field src k) d
    let rest' ← encodeFields tds rest src d
    return (.tuple [.lit (.str k), here]) :: rest'

end

/-! ## The four rules -/

private def resultOf (ok err : TypeExpr) : TypeExpr := .named "Result" [ok, err]
private def valueTy : TypeExpr := .named "Value" []

/-- `type X = …` becomes the alias the checker uses, the spec the validator
reads, and the three functions language.rn §2 says the checker derives. -/
def desugarType (tds : List (String × TypeExpr)) (name : String) (tparams : List String)
    (body : TypeExpr) : Except String (List Decl) := do
  let spec ← resolveSpec tds [name] body
  let erased := spec.erase
  let names := tds.map (·.1)
  let self : TypeExpr := .named name []
  let decodeBody ← decodeOf names erased (.var "v") 0
  let encodeBody ← encodeOf names erased (.var "x") 0
  let parseBody : Expr :=
    .match_ (.app (.var "validate") [.var (name ++ ".spec"), .var "v"])
      [ (.ctor "Err" [.bind "e"], .ctor "Err" [.var "e"]),
        (.ctor "Ok" [.bind "w"], .ctor "Ok" [.app (.var (name ++ ".decode")) [.var "w"]]) ]
  return [
    .type name tparams erased,
    .val (name ++ ".spec") (some (.named "TypeSpec" [])) spec.toExpr,
    .fn (name ++ ".decode") [] [("v", some valueTy)] (some self) decodeBody,
    .fn (name ++ ".parse") [] [("v", some valueTy)]
        (some (resultOf self (.named "TypeError" []))) parseBody,
    .fn (name ++ ".toValue") [] [("x", some self)] (some valueTy) encodeBody
  ]

/-- Desugar every declaration of a program. Imports have been resolved and
macros expanded before this runs; both pass through unchanged. -/
def run (p : Program) : Except String Program := do
  let tds := typeBodies p
  let mut out : List Decl := []
  for d in p.decls do
    match d with
    | .interface name positions directions =>
      out := out ++ [.data (name ++ "Pos") [] positions, .data (name ++ "Dir") [] directions]
    | .machine name iface stateTy init readout update =>
      let ty : TypeExpr := .named "Machine" [stateTy, .named (iface ++ "Pos") [], .named (iface ++ "Dir") []]
      out := out ++ [.val name (some ty) (.ctor "Machine" [init, readout, update])]
    | .lens name src dst onPos onDir =>
      let ty : TypeExpr := .named "Lens"
        [.named (src ++ "Pos") [], .named (src ++ "Dir") [],
         .named (dst ++ "Pos") [], .named (dst ++ "Dir") []]
      out := out ++ [.val name (some ty) (.ctor "Lens" [onPos, onDir])]
    | .type name tparams body =>
      match desugarType tds name tparams body with
      | .error e => throw s!"type {name}: {e}"
      | .ok ds => out := out ++ ds
    | other => out := out ++ [other]
  return ⟨out⟩

end Desugar

/-- Desugar `interface`, `machine`, `lens` and `type` into `data`, `val` and
`fn`. Main runs this once, after macro expansion and before both checking and
evaluation. -/
def desugarProgram (p : Program) : Except String Program := Desugar.run p

end CatScript
