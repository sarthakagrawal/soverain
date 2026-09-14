/-!
# CatScript — the one syntax tree

{<Every CatScript value of type `Expr` inside a running program is one of the
constructors below, and every constructor below is a constructor of the prelude's
`data Expr` (Prelude.lean). The bijection `Reify` / `Reflect` in Eval.lean is the
whole of the language's homoiconicity: there is one syntax tree, the compiler's
and the program's, and a macro is an ordinary function on it. ^invariant
^homoiconicity ^one-tree>}

{<This file is the contract between the parser, the evaluator, the macro
expander, the type checker and the Rust emitter. It is frozen for the build:
a change here is a change to five modules. ^constraint ^contract>}
-/

namespace CatScript

/-- Literals. `number` is IEEE double everywhere (Lean `Float`, Rust `f64`),
as in TypeScript. -/
inductive Lit where
  | num (v : Float)
  | str (s : String)
  | bool (b : Bool)
  | unit
deriving Repr, BEq, Inhabited

inductive BinOp where
  | add | sub | mul | div | mod
  | concat            -- `++` on strings and lists
  | eq | ne | lt | le | gt | ge
  | and | or
deriving Repr, BEq, Inhabited, DecidableEq

def BinOp.symbol : BinOp → String
  | .add => "+" | .sub => "-" | .mul => "*" | .div => "/" | .mod => "%"
  | .concat => "++"
  | .eq => "==" | .ne => "!=" | .lt => "<" | .le => "<=" | .gt => ">" | .ge => ">="
  | .and => "&&" | .or => "||"

def BinOp.ofSymbol : String → Option BinOp
  | "+" => some .add | "-" => some .sub | "*" => some .mul | "/" => some .div | "%" => some .mod
  | "++" => some .concat
  | "==" => some .eq | "!=" => some .ne | "<" => some .lt | "<=" => some .le
  | ">" => some .gt | ">=" => some .ge
  | "&&" => some .and | "||" => some .or
  | _ => none

inductive UnOp where
  | not | neg
deriving Repr, BEq, Inhabited, DecidableEq

def UnOp.symbol : UnOp → String
  | .not => "!" | .neg => "-"

/-- Patterns. Constructor names are capitalized identifiers; everything else
lowercase binds. `list items rest` is `[a, b, ...rest]`. -/
inductive Pattern where
  | wild
  | bind (name : String)
  | lit (l : Lit)
  | ctor (name : String) (args : List Pattern)
  | record (fields : List (String × Pattern))
  | tuple (items : List Pattern)
  | list (items : List Pattern) (rest : Option Pattern)
deriving Repr, BEq, Inhabited

/-- Surface type expressions. `dsl` holds an ArkType-style string such as
`"0 <= integer <= 120"`, parsed by TypeDSL.lean into a `TypeSpec`. -/
inductive TypeExpr where
  | named (name : String) (args : List TypeExpr)      -- number, string, List<T>, Person, T
  | fn (params : List TypeExpr) (ret : TypeExpr)      -- (A, B) => C
  | record (fields : List (String × TypeExpr))        -- { a: A, b: B }
  | tuple (items : List TypeExpr)                     -- (A, B)
  | dsl (src : String)                                -- "integer >= 0"
  | inter (a b : TypeExpr)                            -- A & B
  | union (a b : TypeExpr)                            -- A | B
deriving Repr, BEq, Inhabited

/-- Expressions: the homoiconic surface. -/
inductive Expr where
  | lit (l : Lit)
  | var (name : String)                                        -- x, List.map, Person.parse
  | lam (params : List String) (body : Expr)                   -- (x, y) => body
  | app (fn : Expr) (args : List Expr)                         -- f(a, b)
  | let_ (name : String) (ty : Option TypeExpr) (value : Expr) (body : Expr)
  | if_ (cond thenE elseE : Expr)
  | match_ (scrut : Expr) (arms : List (Pattern × Expr))
  | record (fields : List (String × Expr))                     -- { a: 1, b: x }
  | field (e : Expr) (name : String)                           -- e.name
  | list (items : List Expr)                                   -- [1, 2, 3]
  | tuple (items : List Expr)                                  -- (a, b)
  | binop (op : BinOp) (l r : Expr)
  | unop (op : UnOp) (e : Expr)
  | ctor (name : String) (args : List Expr)                    -- Circle(1.0), None
  | quote (e : Expr)                                           -- quote { e }
  | splice (e : Expr)                                          -- $e   (inside quote)
  | escape (e : Expr)                                          -- escape(e) (inside quote): call-site identifiers
  | macroCall (name : String) (args : List Expr)               -- @name(a, b)
  | annot (e : Expr) (ty : TypeExpr)                           -- (e : T)
  | seq (first rest : Expr)                                    -- first; rest
deriving Repr, BEq, Inhabited

/-- A constructor of a `data`, or a position / direction of an `interface`. -/
structure Ctor where
  name : String
  fields : List (String × TypeExpr)
deriving Repr, BEq, Inhabited

inductive Decl where
  /-- `fn name<T>(x: A, y): R = body` or with a block body. Dotted names
  (`Lens.compose`) are permitted and are the namespace convention. -/
  | fn (name : String) (tparams : List String)
       (params : List (String × Option TypeExpr)) (ret : Option TypeExpr) (body : Expr)
  /-- `data Shape = Circle(radius: number) | Rect(width: number, height: number)` -/
  | data (name : String) (tparams : List String) (ctors : List Ctor)
  /-- `type Person = { name: "string", age: "integer >= 0" }` — an ArkType-style
  type: a static shape and a runtime validator, one declaration. -/
  | type (name : String) (tparams : List String) (body : TypeExpr)
  /-- `macro name(a, b) = quote { ... }` — params are bound to argument SYNTAX. -/
  | macro (name : String) (params : List String) (body : Expr)
  /-- `interface Counter { positions: Showing(value: number) | Idle
       directions: Increment | Set(value: number) }` — a monomial polynomial
       `Pos × y^Dir`; declares `data CounterPos` and `data CounterDir`. -/
  | interface (name : String) (positions : List Ctor) (directions : List Ctor)
  /-- `machine M: Counter { state: number = 0  readout(s) = ...  update(s, Increment) = ... }`
       — a lens `S y^S → Counter`; `readout` is `(s) => pos`, `update` is `(s, d) => s'`
       (the parser folds the clauses into one `match` over the tuple `(s, d)`). -/
  | machine (name : String) (iface : String) (stateTy : TypeExpr)
            (init : Expr) (readout : Expr) (update : Expr)
  /-- `lens name: P -> Q { onPos(...) = ...  onDir(p, q) = ... }` — forward on
       positions, backward on directions. -/
  | lens (name : String) (src dst : String) (onPos : Expr) (onDir : Expr)
  /-- `import { a, b } from "std/json"` -/
  | import_ (names : List String) (path : String)
  /-- `let name = value` at top level. -/
  | val (name : String) (ty : Option TypeExpr) (value : Expr)
deriving Repr, BEq, Inhabited

structure Program where
  decls : List Decl
deriving Repr, BEq, Inhabited

/-! ## Refinement specifications (the ArkType layer)

{<A `TypeSpec` is what a `type` declaration means at runtime: a validator over
`Value`. Its erasure (TypeDSL.erase) is what it means statically. The two are
one declaration, which is the whole of ArkType's proposition and the reason
Soverain's README says "types are the interface". ^invariant ^arktype
^one-declaration-two-meanings>} -/

inductive Cmp where
  | lt | le | gt | ge | eq
deriving Repr, BEq, Inhabited, DecidableEq

def Cmp.symbol : Cmp → String
  | .lt => "<" | .le => "<=" | .gt => ">" | .ge => ">=" | .eq => "=="

inductive TypeSpec where
  | number (integer : Bool) (bounds : List (Cmp × Float))   -- "number", "integer", "0 <= number < 10"
  | string (lengthBounds : List (Cmp × Float))              -- "string", "string >= 3" (length)
  | boolean
  | literal (l : Lit)                                       -- "'red'", "42", "true"
  | array (elem : TypeSpec)                                 -- "string[]"
  | object (fields : List (String × TypeSpec))              -- { a: ..., b: ... }
  | optional (t : TypeSpec)                                 -- "T | undefined"
  | union (alts : List TypeSpec)                            -- "'a' | 'b'" (literals only in v0)
  | unknown                                                 -- "unknown": any Value
  | named (name : String)                                   -- another declared type
deriving Repr, BEq, Inhabited

/-! ## The typed core

{<`Ty` is Hindley–Milner with nominal constructors, structural records and
tuples, and n-ary function types. Refinements are erased here and live in the
`TypeSpec` beside a declared record type: the checker proves the shape, the
validator proves the bounds, and neither pretends to do the other's job.
^invariant ^erasure ^hm>} -/

inductive Ty where
  | con (name : String) (args : List Ty)     -- number, string, boolean, unit, List, Option, Result, Person, Lens, Machine, Expr, Value …
  | var (id : Nat)                           -- unification / generic variable
  | fn (params : List Ty) (ret : Ty)
  | record (fields : List (String × Ty))     -- fields sorted by name
  | tuple (items : List Ty)
deriving Repr, BEq, Inhabited

def Ty.number : Ty := .con "number" []
def Ty.string : Ty := .con "string" []
def Ty.boolean : Ty := .con "boolean" []
def Ty.unit : Ty := .con "unit" []
def Ty.list (t : Ty) : Ty := .con "List" [t]
def Ty.option (t : Ty) : Ty := .con "Option" [t]
def Ty.result (t e : Ty) : Ty := .con "Result" [t, e]

/-- A type scheme: the quantified variables and the body. -/
structure Scheme where
  vars : List Nat
  ty : Ty
deriving Repr, BEq, Inhabited

/-- Typed expressions: what the Rust emitter consumes. Every node knows its type. -/
inductive TExpr where
  | lit (l : Lit)
  | var (name : String) (ty : Ty)                                   -- a local
  | global (name : String) (ty : Ty)                                -- a top-level fn / val / builtin used as a VALUE
  | lam (params : List (String × Ty)) (ret : Ty) (body : TExpr)
  | app (fn : TExpr) (args : List TExpr) (ty : Ty)                  -- call of a function VALUE
  | callGlobal (name : String) (args : List TExpr) (ty : Ty)        -- direct call of a top-level fn or builtin
  | let_ (name : String) (ty : Ty) (value : TExpr) (body : TExpr)
  | if_ (cond thenE elseE : TExpr) (ty : Ty)
  | match_ (scrut : TExpr) (arms : List (Pattern × TExpr)) (ty : Ty)
  | record (fields : List (String × TExpr)) (ty : Ty)
  | field (e : TExpr) (name : String) (ty : Ty)
  | list (items : List TExpr) (ty : Ty)
  | tuple (items : List TExpr) (ty : Ty)
  | binop (op : BinOp) (l r : TExpr) (ty : Ty)
  | unop (op : UnOp) (e : TExpr) (ty : Ty)
  | ctor (typeName : String) (name : String) (args : List TExpr) (ty : Ty)
  | seq (first rest : TExpr) (ty : Ty)
deriving Repr, BEq, Inhabited

def TExpr.ty : TExpr → Ty
  | .lit (.num _) => Ty.number
  | .lit (.str _) => Ty.string
  | .lit (.bool _) => Ty.boolean
  | .lit .unit => Ty.unit
  | .var _ t => t
  | .global _ t => t
  | .lam ps r _ => .fn (ps.map (·.2)) r
  | .app _ _ t => t
  | .callGlobal _ _ t => t
  | .let_ _ _ _ b => b.ty
  | .if_ _ _ _ t => t
  | .match_ _ _ t => t
  | .record _ t => t
  | .field _ _ t => t
  | .list _ t => t
  | .tuple _ t => t
  | .binop _ _ _ t => t
  | .unop _ _ t => t
  | .ctor _ _ _ t => t
  | .seq _ _ t => t

structure TFn where
  name : String
  tparams : List Nat                 -- generic type-variable ids
  params : List (String × Ty)
  ret : Ty
  body : TExpr
deriving Repr, BEq, Inhabited

structure TData where
  name : String
  tparams : List Nat
  ctors : List (String × List (String × Ty))
deriving Repr, BEq, Inhabited

/-- A nominal record type from a `type` declaration, with its validator spec. -/
structure TRecord where
  name : String
  tparams : List Nat
  fields : List (String × Ty)
  spec : Option TypeSpec
deriving Repr, BEq, Inhabited

structure TVal where
  name : String
  ty : Ty
  value : TExpr
deriving Repr, BEq, Inhabited

structure TProgram where
  datas : List TData
  records : List TRecord
  fns : List TFn
  vals : List TVal
  hasMain : Bool
deriving Repr, BEq, Inhabited

end CatScript
