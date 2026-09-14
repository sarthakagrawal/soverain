import CatScript.Syntax
/-!
# TypeDSL — the ArkType dialect: one string, two meanings

{<A `type` declaration carries a string in the ArkType dialect. `parseDSL` reads
it into a `TypeSpec`; `TypeSpec.erase` gives the static meaning the checker
proves; `TypeSpec.toExpr` gives the run-time value the validator reads. The
three functions are the whole of language.rn §5: one declaration, two meanings,
and neither pretends to do the other's job. ^invariant ^arktype
^one-declaration-two-meanings>}

{<`TypeSpec.ofExpr` inverts `TypeSpec.toExpr`. It is not decoration: it is the
only channel by which a spec reaches the checker, because `Decl` is frozen and
a desugared program carries the spec as the ordinary value `X.spec`. The
round-trip `ofExpr (toExpr s) = some s` is tested, and it is what lets the
desugarer and the checker share nothing but the program. ^invariant
^round-trip ^no-side-channel>}
-/

namespace CatScript

/-! ## Sorting: an object's fields are kept in name order

{<Object fields are sorted by name at every point where an object spec is
built. `examples/types.out` is the witness: `Person` is declared
name/age/email/role/tags and shows as age/email/name/role/tags, and the
validator's first complaint about a doubly-invalid person is about `age`, not
`name`. Name order is therefore observable, and it is the same order
`Ty.record` and `show` use. ^invariant ^name-order ^observable>} -/

/-- Insert into a list kept in name order. -/
def insertByName {α : Type} (x : String × α) : List (String × α) → List (String × α)
  | [] => [x]
  | y :: ys => if x.1 < y.1 then x :: y :: ys else y :: insertByName x ys

/-- Sort an association list by name. Stable enough for our use: duplicate
names are resolved before sorting. -/
def sortByName {α : Type} (fs : List (String × α)) : List (String × α) :=
  fs.foldr (fun x acc => insertByName x acc) []

/-- Look a name up in an association list. -/
def assoc {α : Type} (fs : List (String × α)) (k : String) : Option α :=
  match fs.find? (·.1 == k) with
  | some (_, v) => some v
  | none => none

/-! ## Tokens -/

inductive DTok where
  | ident (s : String)
  | num (v : Float)
  | str (s : String)          -- 'text'
  | cmp (c : Cmp)
  | bar | amp | lparen | rparen | brack
deriving Repr, BEq, Inhabited

private def digitsOf : List Char → Nat → Nat → Nat × Nat × List Char
  | c :: rest, acc, n =>
    if c.isDigit then digitsOf rest (acc * 10 + (c.toNat - 48)) (n + 1)
    else (acc, n, c :: rest)
  | [], acc, n => (acc, n, [])

/-- `m * 10 ^ dexp`, correctly rounded, through the same primitive Lean uses
for numeric literals. -/
private def mkFloat (neg : Bool) (m : Nat) (dexp : Int) : Float :=
  let v :=
    if dexp ≥ 0 then Float.ofScientific m false dexp.toNat
    else Float.ofScientific m true (-dexp).toNat
  if neg then -v else v

private def readIdent : List Char → List Char → String × List Char
  | c :: rest, acc =>
    if c.isAlphanum || c == '_' then readIdent rest (c :: acc)
    else (String.ofList acc.reverse, c :: rest)
  | [], acc => (String.ofList acc.reverse, [])

private def readQuoted : List Char → List Char → Except String (String × List Char)
  | [], _ => .error "unterminated literal in the type dialect (expected a closing ')"
  | c :: rest, acc =>
    if c == '\'' then .ok (String.ofList acc.reverse, rest)
    else readQuoted rest (c :: acc)

/-- A decimal number: digits, optional fraction, optional exponent. -/
private def readNumber (neg : Bool) (cs : List Char) : Except String (Float × List Char) :=
  let (whole, wn, cs) := digitsOf cs 0 0
  if wn == 0 then .error "expected a number in the type dialect" else
  let (m, k, cs) :=
    match cs with
    | '.' :: rest =>
      let (frac, fn, rest') := digitsOf rest 0 0
      if fn == 0 then (whole, 0, '.' :: rest)
      else (whole * (10 ^ fn) + frac, fn, rest')
    | _ => (whole, 0, cs)
  let (e, cs) :=
    match cs with
    | 'e' :: rest => readExp rest
    | 'E' :: rest => readExp rest
    | _ => ((0 : Int), cs)
  .ok (mkFloat neg m (e - (k : Int)), cs)
where
  readExp (cs : List Char) : Int × List Char :=
    match cs with
    | '-' :: rest => let (v, _, r) := digitsOf rest 0 0; (-(v : Int), r)
    | '+' :: rest => let (v, _, r) := digitsOf rest 0 0; ((v : Int), r)
    | _ => let (v, _, r) := digitsOf cs 0 0; ((v : Int), r)

/-- Tokenize an ArkType string. -/
partial def lexDSL (cs : List Char) (acc : List DTok) : Except String (List DTok) :=
  match cs with
  | [] => .ok acc.reverse
  | c :: rest =>
    if c == ' ' || c == '\t' || c == '\n' || c == '\r' then lexDSL rest acc
    else if c == '|' then lexDSL rest (.bar :: acc)
    else if c == '&' then lexDSL rest (.amp :: acc)
    else if c == '(' then lexDSL rest (.lparen :: acc)
    else if c == ')' then lexDSL rest (.rparen :: acc)
    else if c == '[' then
      match rest with
      | ']' :: rest' => lexDSL rest' (.brack :: acc)
      | _ => .error "expected [] in the type dialect"
    else if c == '\'' then
      match readQuoted rest [] with
      | .error e => .error e
      | .ok (s, rest') => lexDSL rest' (.str s :: acc)
    else if c == '<' then
      match rest with
      | '=' :: rest' => lexDSL rest' (.cmp .le :: acc)
      | _ => lexDSL rest (.cmp .lt :: acc)
    else if c == '>' then
      match rest with
      | '=' :: rest' => lexDSL rest' (.cmp .ge :: acc)
      | _ => lexDSL rest (.cmp .gt :: acc)
    else if c == '=' then
      match rest with
      | '=' :: rest' => lexDSL rest' (.cmp .eq :: acc)
      | _ => .error "expected == in the type dialect"
    else if c == '-' then
      match readNumber true rest with
      | .error e => .error e
      | .ok (v, rest') => lexDSL rest' (.num v :: acc)
    else if c.isDigit then
      match readNumber false (c :: rest) with
      | .error e => .error e
      | .ok (v, rest') => lexDSL rest' (.num v :: acc)
    else if c.isAlpha || c == '_' then
      let (s, rest') := readIdent (c :: rest) []
      lexDSL rest' (.ident s :: acc)
    else .error s!"unexpected character '{c}' in the type dialect"

/-! ## Assembling specs -/

/-- A bound written to the LEFT of the keyword reads as a bound on the keyword:
`0 <= integer` is `integer >= 0`. -/
def Cmp.flip : Cmp → Cmp
  | .lt => .gt | .le => .ge | .gt => .lt | .ge => .le | .eq => .eq

/-- `undefined` is not a type; it is the mark that makes a union optional. It
never escapes `parseDSL`. -/
def undefinedMark : TypeSpec := .named "undefined"

def TypeSpec.isUndefinedMark : TypeSpec → Bool
  | .named "undefined" => true
  | _ => false

def Lit.kind : Lit → String
  | .num _ => "number" | .str _ => "string" | .bool _ => "boolean" | .unit => "unit"

/-- `&`: bounds conjoin on numbers and strings, fields merge right over left on
objects, and nothing else intersects in v0 (language.rn §5 ^intersection). -/
def mergeSpec : TypeSpec → TypeSpec → Except String TypeSpec
  | .number i1 b1, .number i2 b2 => .ok (.number (i1 || i2) (b1 ++ b2))
  | .string b1, .string b2 => .ok (.string (b1 ++ b2))
  | .object f1, .object f2 =>
    .ok (.object (sortByName (f2.foldl (fun acc (k, s) => (acc.filter (·.1 != k)) ++ [(k, s)]) f1)))
  | .unknown, b => .ok b
  | a, .unknown => .ok a
  | _, _ => .error "& in v0 intersects two numbers, two strings or two objects"

/-- A union of literals of one base kind, in source order; anything else is
outside v0 (language.rn §5 ^v0-unions). -/
def mkPlainUnion (alts : List TypeSpec) : Except String TypeSpec :=
  match alts with
  | [] => .error "an empty union"
  | [a] => .ok a
  | _ =>
    let kinds := alts.filterMap (fun a => match a with | .literal l => some l.kind | _ => none)
    match kinds with
    | k :: _ =>
      if kinds.length == alts.length && kinds.all (· == k) then .ok (.union alts)
      else .error "unions in v0 are literal unions or T | undefined"
    | [] => .error "unions in v0 are literal unions or T | undefined"

/-- `T | undefined`, in either order and at any position, is `Option<T>`. -/
def mkUnion (alts : List TypeSpec) : Except String TypeSpec :=
  let undef := alts.any TypeSpec.isUndefinedMark
  let rest := alts.filter (fun a => !a.isUndefinedMark)
  if rest.isEmpty then .error "`undefined` is a type only as `T | undefined`"
  else match mkPlainUnion rest with
    | .error e => .error e
    | .ok inner => .ok (if undef then .optional inner else inner)

/-! ## The recursive-descent parser -/

mutual

/-- `union := inter ('|' inter)*` — the alternatives, unassembled. -/
partial def pUnion (ts : List DTok) : Except String (List TypeSpec × List DTok) :=
  match pInter ts with
  | .error e => .error e
  | .ok (a, ts) =>
    match ts with
    | .bar :: rest =>
      match pUnion rest with
      | .error e => .error e
      | .ok (as, ts') => .ok (a :: as, ts')
    | _ => .ok ([a], ts)

/-- `inter := atom ('&' atom)*` -/
partial def pInter (ts : List DTok) : Except String (TypeSpec × List DTok) :=
  match pAtom ts with
  | .error e => .error e
  | .ok (a, ts) =>
    match ts with
    | .amp :: rest =>
      match pInter rest with
      | .error e => .error e
      | .ok (b, ts') =>
        match mergeSpec a b with
        | .error e => .error e
        | .ok m => .ok (m, ts')
    | _ => .ok (a, ts)

/-- `atom := base | literal | '(' union ')'`, with a repeatable postfix `[]`. -/
partial def pAtom (ts : List DTok) : Except String (TypeSpec × List DTok) :=
  match pBase ts with
  | .error e => .error e
  | .ok (b, ts) => .ok (pPostfix b ts)

partial def pPostfix (s : TypeSpec) (ts : List DTok) : TypeSpec × List DTok :=
  match ts with
  | .brack :: rest => pPostfix (.array s) rest
  | _ => (s, ts)

partial def pBase (ts : List DTok) : Except String (TypeSpec × List DTok) :=
  match ts with
  | .lparen :: rest =>
    match pUnion rest with
    | .error e => .error e
    | .ok (alts, ts') =>
      match ts' with
      | .rparen :: ts'' =>
        match mkUnion alts with
        | .error e => .error e
        | .ok u => .ok (u, ts'')
      | _ => .error "expected ) in the type dialect"
  | .str s :: rest => .ok (.literal (.str s), rest)
  | .num v :: .cmp c :: rest =>
    match rest with
    | .ident k :: rest' =>
      if k == "number" then pBounded false [(c.flip, v)] rest'
      else if k == "integer" then pBounded true [(c.flip, v)] rest'
      else if k == "string" then pStrBounded [(c.flip, v)] rest'
      else .error s!"a bound may only stand before number, integer or string, not {k}"
    | _ => .error "a bound must stand before number, integer or string"
  | .num v :: rest => .ok (.literal (.num v), rest)
  | .ident k :: rest =>
    if k == "number" then pBounded false [] rest
    else if k == "integer" then pBounded true [] rest
    else if k == "string" then pStrBounded [] rest
    else if k == "boolean" then .ok (.boolean, rest)
    else if k == "unknown" then .ok (.unknown, rest)
    else if k == "undefined" then .ok (undefinedMark, rest)
    else if k == "true" then .ok (.literal (.bool true), rest)
    else if k == "false" then .ok (.literal (.bool false), rest)
    else .error s!"unknown type in the ArkType dialect: {k}"
  | _ => .error "expected a type in the ArkType dialect"

/-- Bounds after the keyword, kept in written order. -/
partial def pBounded (isInt : Bool) (bs : List (Cmp × Float)) (ts : List DTok) :
    Except String (TypeSpec × List DTok) :=
  match ts with
  | .cmp c :: .num v :: rest => pBounded isInt (bs ++ [(c, v)]) rest
  | _ => .ok (.number isInt bs, ts)

/-- A bound on a string is a bound on its length (language.rn §5 ^dsl). -/
partial def pStrBounded (bs : List (Cmp × Float)) (ts : List DTok) :
    Except String (TypeSpec × List DTok) :=
  match ts with
  | .cmp c :: .num v :: rest => pStrBounded (bs ++ [(c, v)]) rest
  | _ => .ok (.string bs, ts)

end

/-- `"0 <= integer <= 120"`, `"'red' | 'green'"`, `"string[]"`, `"string | undefined"` … -/
def parseDSL (src : String) : Except String TypeSpec :=
  match lexDSL src.toList [] with
  | .error e => .error s!"{e} (in \"{src}\")"
  | .ok toks =>
    match pUnion toks with
    | .error e => .error s!"{e} (in \"{src}\")"
    | .ok (alts, rest) =>
      if !rest.isEmpty then .error s!"unexpected input at the end of \"{src}\""
      else match mkUnion alts with
        | .error e => .error s!"{e} (in \"{src}\")"
        | .ok s => .ok s

/-! ## Erasure: the static meaning -/

mutual

/-- The static type a spec denotes: numbers to `number`, literal unions to their
base type, `T | undefined` to `Option<T>`, arrays to `List<T>`, objects to
records, `unknown` to `Value` (language.rn §5 ^erasure). -/
partial def TypeSpec.erase : TypeSpec → TypeExpr
  | .number _ _ => .named "number" []
  | .string _ => .named "string" []
  | .boolean => .named "boolean" []
  | .literal (.num _) => .named "number" []
  | .literal (.str _) => .named "string" []
  | .literal (.bool _) => .named "boolean" []
  | .literal .unit => .named "unit" []
  | .array e => .named "List" [e.erase]
  | .object fs => .record (eraseFields fs)
  | .optional t => .named "Option" [t.erase]
  | .union alts => match alts with
    | a :: _ => a.erase
    | [] => .named "unit" []
  | .unknown => .named "Value" []
  | .named n => .named n []

partial def eraseFields : List (String × TypeSpec) → List (String × TypeExpr)
  | [] => []
  | (k, s) :: rest => (k, s.erase) :: eraseFields rest

end

/-! ## Reification: the run-time meaning -/

def Cmp.ctorName : Cmp → String
  | .lt => "Lt" | .le => "Le" | .gt => "Gt" | .ge => "Ge" | .eq => "Eq"

def Cmp.ofCtorName : String → Option Cmp
  | "Lt" => some .lt | "Le" => some .le | "Gt" => some .gt
  | "Ge" => some .ge | "Eq" => some .eq | _ => none

/-- A `Lit` as the prelude's `data Lit`. -/
def Lit.toExpr : Lit → Expr
  | .num v => .ctor "LNum" [.lit (.num v)]
  | .str s => .ctor "LStr" [.lit (.str s)]
  | .bool b => .ctor "LBool" [.lit (.bool b)]
  | .unit => .ctor "LUnit" []

def Lit.ofExpr : Expr → Option Lit
  | .ctor "LNum" [.lit (.num v)] => some (.num v)
  | .ctor "LStr" [.lit (.str s)] => some (.str s)
  | .ctor "LBool" [.lit (.bool b)] => some (.bool b)
  | .ctor "LUnit" [] => some .unit
  | _ => none

def boundToExpr : Cmp × Float → Expr
  | (c, v) => .tuple [.ctor c.ctorName [], .lit (.num v)]

def boundOfExpr : Expr → Option (Cmp × Float)
  | .tuple [.ctor c [], .lit (.num v)] =>
    match Cmp.ofCtorName c with
    | some c' => some (c', v)
    | none => none
  | _ => none

mutual

/-- The spec as a CatScript expression building the prelude's `TypeSpec` value,
so a program can read `Person.spec` at run time. -/
partial def TypeSpec.toExpr : TypeSpec → Expr
  | .number i bs => .ctor "TNumber" [.lit (.bool i), .list (bs.map boundToExpr)]
  | .string bs => .ctor "TString" [.list (bs.map boundToExpr)]
  | .boolean => .ctor "TBoolean" []
  | .literal l => .ctor "TLiteral" [l.toExpr]
  | .array e => .ctor "TArray" [e.toExpr]
  | .object fs => .ctor "TObject" [.list (fieldsToExpr fs)]
  | .optional t => .ctor "TOptional" [t.toExpr]
  | .union alts => .ctor "TUnion" [.list (altsToExpr alts)]
  | .unknown => .ctor "TUnknown" []
  | .named n => .ctor "TNamed" [.lit (.str n)]

partial def fieldsToExpr : List (String × TypeSpec) → List Expr
  | [] => []
  | (k, s) :: rest => .tuple [.lit (.str k), s.toExpr] :: fieldsToExpr rest

partial def altsToExpr : List TypeSpec → List Expr
  | [] => []
  | a :: rest => a.toExpr :: altsToExpr rest

end

mutual

/-- The inverse of `TypeSpec.toExpr`: how a spec reaches the checker from a
desugared program, with no channel but the program itself. -/
partial def TypeSpec.ofExpr : Expr → Option TypeSpec
  | .ctor "TNumber" [.lit (.bool i), .list bs] => do
    let bs' ← bs.mapM boundOfExpr
    return .number i bs'
  | .ctor "TString" [.list bs] => do
    let bs' ← bs.mapM boundOfExpr
    return .string bs'
  | .ctor "TBoolean" [] => some .boolean
  | .ctor "TLiteral" [l] => do return .literal (← Lit.ofExpr l)
  | .ctor "TArray" [e] => do return .array (← TypeSpec.ofExpr e)
  | .ctor "TObject" [.list fs] => do return .object (← fieldsOfExpr fs)
  | .ctor "TOptional" [e] => do return .optional (← TypeSpec.ofExpr e)
  | .ctor "TUnion" [.list alts] => do return .union (← altsOfExpr alts)
  | .ctor "TUnknown" [] => some .unknown
  | .ctor "TNamed" [.lit (.str n)] => some (.named n)
  | _ => none

partial def fieldsOfExpr : List Expr → Option (List (String × TypeSpec))
  | [] => some []
  | .tuple [.lit (.str k), s] :: rest => do
    let s' ← TypeSpec.ofExpr s
    let rest' ← fieldsOfExpr rest
    return (k, s') :: rest'
  | _ => none

partial def altsOfExpr : List Expr → Option (List TypeSpec)
  | [] => some []
  | a :: rest => do
    let a' ← TypeSpec.ofExpr a
    let rest' ← altsOfExpr rest
    return a' :: rest'

end

end CatScript
