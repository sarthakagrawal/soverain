import CatScript.Syntax
import CatScript.Lexer
import CatScript.Number
/-!
# Parser — tokens to the one syntax tree

{<The parser is a recursive descent over the token list of Lexer.lean, and it
never skips a newline token: the lexer has already decided which line breaks
are separators, so `parseExpr` stopping at a newline IS the statement rule.
Newlines are skipped only inside brackets that cannot contain a statement —
argument lists, list and record literals, parameter and type-argument lists —
which is a superset no conforming program can tell from the rule.
^invariant ^newlines-are-the-lexer's>}

{<Every surface form that is not a constructor of Syntax.lean is desugared
here, and the shapes are the contract the evaluator, the expander, the checker
and the emitter read: a block is nested `let_`/`seq`, an `if` without `else`
has `lit unit` for its else, an annotated lambda parameter becomes a `let_` of
the parameter to itself at the head of the body, a method call is `app (field
e m) args`, a `machine` is two lambdas over one `match` each, and a `lens` is
the same. A change to a desugaring here is a change to four modules.
^constraint ^desugarings ^contract>}

{<Every error carries `line:col` and what was expected, because a parser that
cannot say where it stopped is not usable by a person. ^invariant ^errors>}
-/

namespace CatScript
namespace Parser

abbrev Toks := List Token

def eofToken : Token := { kind := .eof, text := "", line := 0, col := 0 }

def peek (ts : Toks) : Token := ts.headD eofToken
def peekAt (ts : Toks) (n : Nat) : Token := (ts.drop n).headD eofToken

def isSym (t : Token) (s : String) : Bool := t.kind == .symbol && t.text == s
def isKw (t : Token) (s : String) : Bool := t.kind == .keyword && t.text == s
def isWord (t : Token) (s : String) : Bool := t.kind == .ident && t.text == s

def isCapital (s : String) : Bool :=
  match s.toList with
  | c :: _ => c.isUpper
  | [] => false

def hasDot (s : String) : Bool := s.toList.contains '.'

def describe (t : Token) : String :=
  match t.kind with
  | .eof => "end of input"
  | .newline => "a line break"
  | .string => "a string"
  | .number => s!"the number `{t.text}`"
  | _ => s!"`{t.text}`"

def perr {α : Type} (t : Token) (what : String) : Except String α :=
  .error s!"{t.line}:{t.col}: expected {what}, found {describe t}"

/-! A parse step returns a value and the tokens that remain:
`Except String (α × Toks)`, written out at every signature so that `do`
notation elaborates in `Except String` and not in a phantom monad. -/

def expectSym (s : String) (ts : Toks) : Except String Toks :=
  if isSym (peek ts) s then .ok (ts.drop 1) else perr (peek ts) s!"`{s}`"

def expectWord (w : String) (ts : Toks) : Except String Toks :=
  let t := peek ts
  if (t.kind == .ident || t.kind == .keyword) && t.text == w then .ok (ts.drop 1)
  else perr t s!"`{w}`"

/-- {<A field name may be a reserved word: nothing else can stand where a field
name stands, and the prelude's `App(fn: Expr, args: List<Expr>)` needs it.
TypeScript reads property names the same way. ^rule ^field-names>} -/
def expectFieldName (what : String) (ts : Toks) : Except String (String × Toks) :=
  let t := peek ts
  if t.kind == .ident || t.kind == .keyword then .ok (t.text, ts.drop 1) else perr t what

def isFieldNameTok (t : Token) : Bool := t.kind == .ident || t.kind == .keyword

def expectIdent (what : String) (ts : Toks) : Except String (String × Toks) :=
  let t := peek ts
  if t.kind == .ident then .ok (t.text, ts.drop 1) else perr t what

def skipNewlines (ts : Toks) : Toks := ts.dropWhile (fun t => t.kind == .newline)
def skipSeps (ts : Toks) : Toks :=
  ts.dropWhile (fun t => t.kind == .newline || isSym t ";")

/-- {<Close a type-argument list. `List<T>= e` lexes its `>=` as one token, so the
closer splits it and hands the `=` back. ^invariant ^generic-close>} -/
def closeAngle (ts : Toks) : Except String Toks :=
  let t := peek ts
  if isSym t ">" then .ok (ts.drop 1)
  else if isSym t ">=" then
    .ok ({ t with text := "=", col := t.col + 1 } :: ts.drop 1)
  else perr t "`>`"

/-- {<The value of a numeric literal. It goes through `Number.parseDecimal`, the
same primitive `Number.format` searches with, so `parse ∘ format = id` on every
double by construction rather than by luck. ^invariant ^number-round-trip>} -/
def numberOfText (s : String) : Float :=
  let cs := s.toList
  let mant := cs.takeWhile (fun c => c != 'e' && c != 'E')
  let expCs := (cs.dropWhile (fun c => c != 'e' && c != 'E')).drop 1
  let expVal : Int :=
    match expCs with
    | '+' :: d => ((String.ofList d).toNat?.getD 0 : Int)
    | '-' :: d => - ((String.ofList d).toNat?.getD 0 : Int)
    | d => ((String.ofList d).toNat?.getD 0 : Int)
  let intPart := mant.takeWhile (· != '.')
  let fracPart := (mant.dropWhile (· != '.')).drop 1
  let digits := (String.ofList (intPart ++ fracPart)).toNat?.getD 0
  Number.parseDecimal digits (expVal - (fracPart.length : Int))

/-! ## Types -/

mutual

/-- `type := fnType | union` (language.rn §5). -/
partial def parseTypeExpr (ts : Toks) : Except String (TypeExpr × Toks) := do
  if isSym (peek ts) "(" then
    match tryFnParams ts with
    | some (ps, ts') =>
      let (ret, ts'') ← parseTypeExpr ts'
      return (.fn ps ret, ts'')
    | none => parseTypeUnion ts
  else parseTypeUnion ts

/-- `(A, B) =>` — a parenthesized type list followed by an arrow, or nothing. -/
partial def tryFnParams (ts : Toks) : Option (List TypeExpr × Toks) :=
  match parseTypeListAux ")" (ts.drop 1) [] with
  | .ok (tys, ts') => if isSym (peek ts') "=>" then some (tys, ts'.drop 1) else none
  | .error _ => none

partial def parseTypeListAux (closer : String) (ts : Toks) (acc : List TypeExpr) :
    Except String ((List TypeExpr) × Toks) := do
  let ts := skipNewlines ts
  if isSym (peek ts) closer then return (acc.reverse, ts.drop 1)
  if closer == ">" && isSym (peek ts) ">=" then
    let ts ← closeAngle ts
    return (acc.reverse, ts)
  let (t, ts) ← parseTypeExpr ts
  let acc := t :: acc
  let ts := skipNewlines ts
  if isSym (peek ts) "," then parseTypeListAux closer (ts.drop 1) acc
  else if closer == ">" then
    let ts ← closeAngle ts
    return (acc.reverse, ts)
  else if isSym (peek ts) closer then return (acc.reverse, ts.drop 1)
  else perr (peek ts) s!"`,` or `{closer}`"

partial def parseTypeUnion (ts : Toks) : Except String (TypeExpr × Toks) := do
  let (a, ts) ← parseTypeInter ts
  parseTypeUnionTail a ts

partial def parseTypeUnionTail (a : TypeExpr) (ts : Toks) : Except String (TypeExpr × Toks) := do
  if isSym (peek ts) "|" then
    let (b, ts) ← parseTypeInter (ts.drop 1)
    parseTypeUnionTail (.union a b) ts
  else return (a, ts)

partial def parseTypeInter (ts : Toks) : Except String (TypeExpr × Toks) := do
  let (a, ts) ← parseTypeAtom ts
  parseTypeInterTail a ts

partial def parseTypeInterTail (a : TypeExpr) (ts : Toks) : Except String (TypeExpr × Toks) := do
  if isSym (peek ts) "&" then
    let (b, ts) ← parseTypeAtom (ts.drop 1)
    parseTypeInterTail (.inter a b) ts
  else return (a, ts)

partial def parseTypeAtom (ts : Toks) : Except String (TypeExpr × Toks) := do
  let t := peek ts
  match t.kind with
  | .string => return (.dsl t.text, ts.drop 1)
  | .ident =>
    let ts := ts.drop 1
    if isSym (peek ts) "<" then
      let (args, ts) ← parseTypeListAux ">" (ts.drop 1) []
      return (.named t.text args, ts)
    else return (.named t.text [], ts)
  | .symbol =>
    if t.text == "(" then
      let (items, ts) ← parseTypeListAux ")" (ts.drop 1) []
      match items with
      | [] => perr t "a type inside `( )`"
      | [x] => return (x, ts)                       -- grouping
      | _ => return (.tuple items, ts)
    else if t.text == "{" then
      let (fields, ts) ← parseTypeFields (ts.drop 1) []
      return (.record fields, ts)
    else perr t "a type"
  | _ => perr t "a type"

partial def parseTypeFields (ts : Toks) (acc : List (String × TypeExpr)) :
    Except String ((List (String × TypeExpr)) × Toks) := do
  let ts := skipNewlines ts
  if isSym (peek ts) "}" then return (acc.reverse, ts.drop 1)
  let (name, ts) ← expectFieldName "a field name" ts
  let ts ← expectSym ":" ts
  let (ty, ts) ← parseTypeExpr ts
  let acc := (name, ty) :: acc
  let ts := skipNewlines ts
  if isSym (peek ts) "," then parseTypeFields (ts.drop 1) acc
  else if isSym (peek ts) "}" then return (acc.reverse, ts.drop 1)
  else perr (peek ts) "`,` or `}`"

end

/-! ## Patterns -/

mutual

/-- `pattern` of language.rn §4. -/
partial def parsePattern (ts : Toks) : Except String (Pattern × Toks) := do
  let t := peek ts
  match t.kind with
  | .number => return (.lit (.num (numberOfText t.text)), ts.drop 1)
  | .string => return (.lit (.str t.text), ts.drop 1)
  | .keyword =>
    if t.text == "true" then return (.lit (.bool true), ts.drop 1)
    else if t.text == "false" then return (.lit (.bool false), ts.drop 1)
    else perr t "a pattern"
  | .ident =>
    if t.text == "_" then return (.wild, ts.drop 1)
    else if isCapital t.text then
      if isSym (peekAt ts 1) "(" then
        let (args, ts) ← parsePatternList ")" (ts.drop 2) []
        return (.ctor t.text args, ts)
      else return (.ctor t.text [], ts.drop 1)
    else return (.bind t.text, ts.drop 1)
  | .symbol =>
    if t.text == "(" then
      if isSym (peekAt ts 1) ")" then return (.lit .unit, ts.drop 2)
      else
        let (items, ts) ← parsePatternList ")" (ts.drop 1) []
        match items with
        | [x] => return (x, ts)                    -- grouping
        | _ => return (.tuple items, ts)
    else if t.text == "[" then parseListPattern (ts.drop 1) []
    else if t.text == "{" then parseRecordPattern (ts.drop 1) []
    else perr t "a pattern"
  | _ => perr t "a pattern"

partial def parsePatternList (closer : String) (ts : Toks) (acc : List Pattern) :
    Except String ((List Pattern) × Toks) := do
  let ts := skipNewlines ts
  if isSym (peek ts) closer then return (acc.reverse, ts.drop 1)
  let (p, ts) ← parsePattern ts
  let acc := p :: acc
  let ts := skipNewlines ts
  if isSym (peek ts) "," then parsePatternList closer (ts.drop 1) acc
  else if isSym (peek ts) closer then return (acc.reverse, ts.drop 1)
  else perr (peek ts) s!"`,` or `{closer}`"

/-- `[a, b, ...rest]`: the rest pattern, if there is one, is last. -/
partial def parseListPattern (ts : Toks) (acc : List Pattern) : Except String (Pattern × Toks) := do
  let ts := skipNewlines ts
  if isSym (peek ts) "]" then return (.list acc.reverse none, ts.drop 1)
  if isSym (peek ts) "..." then
    let (r, ts) ← parsePattern (ts.drop 1)
    let ts ← expectSym "]" (skipNewlines ts)
    return (.list acc.reverse (some r), ts)
  let (p, ts) ← parsePattern ts
  let acc := p :: acc
  let ts := skipNewlines ts
  if isSym (peek ts) "," then parseListPattern (ts.drop 1) acc
  else if isSym (peek ts) "]" then return (.list acc.reverse none, ts.drop 1)
  else perr (peek ts) "`,` or `]`"

partial def parseRecordPattern (ts : Toks) (acc : List (String × Pattern)) : Except String (Pattern × Toks) := do
  let ts := skipNewlines ts
  if isSym (peek ts) "}" then return (.record acc.reverse, ts.drop 1)
  let (name, ts) ← expectFieldName "a field name" ts
  let ts ← expectSym ":" ts
  let (p, ts) ← parsePattern ts
  let acc := (name, p) :: acc
  let ts := skipNewlines ts
  if isSym (peek ts) "," then parseRecordPattern (ts.drop 1) acc
  else if isSym (peek ts) "}" then return (.record acc.reverse, ts.drop 1)
  else perr (peek ts) "`,` or `}`"

end

/-! ## Expressions -/

/-- A statement of a block, before it is folded into `let_` and `seq`. -/
inductive Stmt where
  | letS (name : String) (ty : Option TypeExpr) (value : Expr)
  | exprS (e : Expr)
deriving Inhabited

/-- {<`{ let x = v; e; f }` is `let_ x v (seq e f)`; a block whose last statement
is a `let` has unit for its value, and an empty block is unit (language.rn §3).
^invariant ^block-desugaring>} -/
def buildBlock : List Stmt → Expr
  | [] => .lit .unit
  | [.letS n ty v] => .let_ n ty v (.lit .unit)
  | [.exprS e] => e
  | .letS n ty v :: rest => .let_ n ty v (buildBlock rest)
  | .exprS e :: rest => .seq e (buildBlock rest)

/-- {<An annotated lambda parameter `(x: T) => e` becomes `lam ["x"] (let_ "x" T
(var "x") e)`: `Expr.lam` carries no parameter types, and a `let` of the
parameter to itself is where the annotation survives. ^invariant ^lambda-annot>} -/
def mkLambda (ps : List (String × Option TypeExpr)) (body : Expr) : Expr :=
  .lam (ps.map (·.1))
    (ps.foldr (fun p acc =>
      match p.2 with
      | none => acc
      | some t => .let_ p.1 (some t) (.var p.1) acc) body)

/-- The operators of each precedence level, loosest first (language.rn §3). -/
def opsAt : Nat → List String
  | 0 => ["||"]
  | 1 => ["&&"]
  | 2 => ["==", "!=", "<", "<=", ">", ">="]
  | 3 => ["++"]
  | 4 => ["+", "-"]
  | 5 => ["*", "/", "%"]
  | _ => []

mutual

/-- `expr := lambda | or` — the lambda is the loosest form, so `x => a + b`
takes the whole sum as its body. -/
partial def parseExpr (ts : Toks) : Except String (Expr × Toks) := do
  let t := peek ts
  if t.kind == .ident && isSym (peekAt ts 1) "=>" then
    let (body, ts) ← parseExpr (ts.drop 2)
    return (.lam [t.text] body, ts)
  else if isSym t "(" then
    match tryLambdaParams ts with
    | some (ps, ts') =>
      let (body, ts'') ← parseExpr ts'
      return (mkLambda ps body, ts'')
    | none => parseBin 0 ts
  else parseBin 0 ts

/-- `( params ) =>`, or nothing: a parenthesized expression is not a lambda and
the only way to tell is to try. -/
partial def tryLambdaParams (ts : Toks) : Option (List (String × Option TypeExpr) × Toks) :=
  match parseParams (ts.drop 1) [] with
  | .ok (ps, ts') => if isSym (peek ts') "=>" then some (ps, ts'.drop 1) else none
  | .error _ => none

/-- `ident (":" type)? ("," …)* ")"` — a lambda's or a function's parameters. -/
partial def parseParams (ts : Toks) (acc : List (String × Option TypeExpr)) :
    Except String ((List (String × Option TypeExpr)) × Toks) := do
  let ts := skipNewlines ts
  if isSym (peek ts) ")" then return (acc.reverse, ts.drop 1)
  let (name, ts) ← expectIdent "a parameter name" ts
  let (ty, ts) ←
    if isSym (peek ts) ":" then do
      let (ty, ts) ← parseTypeExpr (ts.drop 1)
      pure (some ty, ts)
    else pure (none, ts)
  let acc := (name, ty) :: acc
  let ts := skipNewlines ts
  if isSym (peek ts) "," then parseParams (ts.drop 1) acc
  else if isSym (peek ts) ")" then return (acc.reverse, ts.drop 1)
  else perr (peek ts) "`,` or `)`"

/-- Binary operators by precedence, left-associative, except the comparisons of
level 2, which do not chain. -/
partial def parseBin (level : Nat) (ts : Toks) : Except String (Expr × Toks) := do
  if level ≥ 6 then parseUnary ts
  else
    let (l, ts) ← parseBin (level + 1) ts
    if level == 2 then
      let t := peek ts
      if t.kind == .symbol && (opsAt 2).contains t.text then
        let (r, ts) ← parseBin 3 (ts.drop 1)
        let n := peek ts
        if n.kind == .symbol && (opsAt 2).contains n.text then
          .error s!"{n.line}:{n.col}: comparisons do not chain; parenthesize one of them"
        else
          match BinOp.ofSymbol t.text with
          | some op => return (.binop op l r, ts)
          | none => perr t "a comparison operator"
      else return (l, ts)
    else parseBinTail level l ts

partial def parseBinTail (level : Nat) (l : Expr) (ts : Toks) : Except String (Expr × Toks) := do
  let t := peek ts
  if t.kind == .symbol && (opsAt level).contains t.text then
    let (r, ts) ← parseBin (level + 1) (ts.drop 1)
    match BinOp.ofSymbol t.text with
    | some op => parseBinTail level (.binop op l r) ts
    | none => perr t "an operator"
  else return (l, ts)

partial def parseUnary (ts : Toks) : Except String (Expr × Toks) := do
  let t := peek ts
  if isSym t "!" then
    let (e, ts) ← parseUnary (ts.drop 1)
    return (.unop .not e, ts)
  else if isSym t "-" then
    let (e, ts) ← parseUnary (ts.drop 1)
    return (.unop .neg e, ts)
  else parsePostfix ts

partial def parsePostfix (ts : Toks) : Except String (Expr × Toks) := do
  let (e, ts) ← parsePrimary ts
  parsePostfixTail e ts

/-- {<`f(a)` is a call and `e.m` is a field; `e.m(a)` is therefore `app (field e
m) [a]`, which is what method syntax means (language.rn §3).
^invariant ^method-syntax>} -/
partial def parsePostfixTail (e : Expr) (ts : Toks) : Except String (Expr × Toks) := do
  let t := peek ts
  if isSym t "(" then
    let (args, ts) ← parseArgs ")" (ts.drop 1) []
    parsePostfixTail (.app e args) ts
  else if isSym t "." then
    let n := peekAt ts 1
    if isFieldNameTok n then parsePostfixTail (.field e n.text) (ts.drop 2)
    else perr n "a field name"
  else return (e, ts)

partial def parseArgs (closer : String) (ts : Toks) (acc : List Expr) : Except String ((List Expr) × Toks) := do
  let ts := skipNewlines ts
  if isSym (peek ts) closer then return (acc.reverse, ts.drop 1)
  let (e, ts) ← parseExpr ts
  let acc := e :: acc
  let ts := skipNewlines ts
  if isSym (peek ts) "," then parseArgs closer (ts.drop 1) acc
  else if isSym (peek ts) closer then return (acc.reverse, ts.drop 1)
  else perr (peek ts) s!"`,` or `{closer}`"

partial def parsePrimary (ts : Toks) : Except String (Expr × Toks) := do
  let t := peek ts
  match t.kind with
  | .number => return (.lit (.num (numberOfText t.text)), ts.drop 1)
  | .string => return (.lit (.str t.text), ts.drop 1)
  | .keyword =>
    if t.text == "true" then return (.lit (.bool true), ts.drop 1)
    else if t.text == "false" then return (.lit (.bool false), ts.drop 1)
    else if t.text == "if" then parseIf ts
    else if t.text == "match" then parseMatch ts
    else if t.text == "quote" then do
      let ts ← expectSym "{" (ts.drop 1)
      let (b, ts) ← parseBlockRest ts []
      return (.quote b, ts)
    else if t.text == "escape" then do
      let ts ← expectSym "(" (ts.drop 1)
      let (e, ts) ← parseExpr ts
      let ts ← expectSym ")" ts
      return (.escape e, ts)
    else perr t "an expression"
  | .ident =>
    if isCapital t.text && !hasDot t.text then
      if isSym (peekAt ts 1) "(" then
        let (args, ts) ← parseArgs ")" (ts.drop 2) []
        return (.ctor t.text args, ts)
      else return (.ctor t.text [], ts.drop 1)
    else return (.var t.text, ts.drop 1)
  | .symbol =>
    if t.text == "(" then parseParen ts
    else if t.text == "[" then do
      let (items, ts) ← parseArgs "]" (ts.drop 1) []
      return (.list items, ts)
    else if t.text == "{" then
      if isSym (peekAt ts 1) "}" || (isFieldNameTok (peekAt ts 1) && isSym (peekAt ts 2) ":") then do
        let (fields, ts) ← parseRecordFields (ts.drop 1) []
        return (.record fields, ts)
      else do
        let (e, ts) ← parseBlockRest (ts.drop 1) []
        return (e, ts)
    else if t.text == "$" then do
      let (e, ts) ← parsePrimary (ts.drop 1)
      return (.splice e, ts)
    else if t.text == "@" then do
      let (name, ts) ← expectIdent "a macro name" (ts.drop 1)
      let ts ← expectSym "(" ts
      let (args, ts) ← parseArgs ")" ts []
      return (.macroCall name args, ts)
    else perr t "an expression"
  | _ => perr t "an expression"

/-- `()`, `(e)`, `(e : T)`, `(a, b)` — unit, grouping, annotation, tuple. -/
partial def parseParen (ts : Toks) : Except String (Expr × Toks) := do
  let ts0 := skipNewlines (ts.drop 1)
  if isSym (peek ts0) ")" then return (.lit .unit, ts0.drop 1)
  let (e, ts1) ← parseExpr ts0
  let ts1 := skipNewlines ts1
  let t := peek ts1
  if isSym t ":" then do
    let (ty, ts2) ← parseTypeExpr (ts1.drop 1)
    let ts2 ← expectSym ")" (skipNewlines ts2)
    return (.annot e ty, ts2)
  else if isSym t "," then do
    let (more, ts2) ← parseArgs ")" (ts1.drop 1) []
    if more.isEmpty then perr t "a second item: a tuple has at least two"
    else return (.tuple (e :: more), ts2)
  else do
    let ts2 ← expectSym ")" ts1
    return (e, ts2)

partial def parseRecordFields (ts : Toks) (acc : List (String × Expr)) : Except String ((List (String × Expr)) × Toks) := do
  let ts := skipNewlines ts
  if isSym (peek ts) "}" then return (acc.reverse, ts.drop 1)
  let (name, ts) ← expectFieldName "a field name" ts
  let ts ← expectSym ":" ts
  let (e, ts) ← parseExpr ts
  let acc := (name, e) :: acc
  let ts := skipNewlines ts
  if isSym (peek ts) "," then parseRecordFields (ts.drop 1) acc
  else if isSym (peek ts) "}" then return (acc.reverse, ts.drop 1)
  else perr (peek ts) "`,` or `}`"

/-- The body of a block, after its `{`. -/
partial def parseBlockRest (ts : Toks) (acc : List Stmt) : Except String (Expr × Toks) := do
  let ts := skipSeps ts
  if isSym (peek ts) "}" then return (buildBlock acc.reverse, ts.drop 1)
  if (peek ts).kind == .eof then perr (peek ts) "`}`"
  let (s, ts) ←
    if isKw (peek ts) "let" then do
      let (name, ts) ← expectIdent "a variable name" (ts.drop 1)
      let (ty, ts) ←
        if isSym (peek ts) ":" then do
          let (ty, ts) ← parseTypeExpr (ts.drop 1)
          pure (some ty, ts)
        else pure (none, ts)
      let ts ← expectSym "=" ts
      let (v, ts) ← parseExpr ts
      pure (Stmt.letS name ty v, ts)
    else do
      let (e, ts) ← parseExpr ts
      pure (Stmt.exprS e, ts)
  let acc := s :: acc
  let t := peek ts
  if isSym t "}" then return (buildBlock acc.reverse, ts.drop 1)
  else if isSym t ";" || t.kind == .newline then parseBlockRest ts acc
  else perr t "`;`, a line break, or `}`"

/-- `if c { t }` has `lit unit` for its else; `else if` nests. -/
partial def parseIf (ts : Toks) : Except String (Expr × Toks) := do
  let (c, ts) ← parseExpr (ts.drop 1)
  let ts ← expectSym "{" ts
  let (thenE, ts) ← parseBlockRest ts []
  if isKw (peek ts) "else" then
    let ts := ts.drop 1
    if isKw (peek ts) "if" then do
      let (elseE, ts) ← parseIf ts
      return (.if_ c thenE elseE, ts)
    else do
      let ts ← expectSym "{" ts
      let (elseE, ts) ← parseBlockRest ts []
      return (.if_ c thenE elseE, ts)
  else return (.if_ c thenE (.lit .unit), ts)

partial def parseMatch (ts : Toks) : Except String (Expr × Toks) := do
  let (scrut, ts) ← parseExpr (ts.drop 1)
  let ts ← expectSym "{" ts
  let (arms, ts) ← parseArms ts []
  return (.match_ scrut arms, ts)

partial def parseArms (ts : Toks) (acc : List (Pattern × Expr)) : Except String ((List (Pattern × Expr)) × Toks) := do
  let ts := skipNewlines ts
  if isSym (peek ts) "}" then return (acc.reverse, ts.drop 1)
  if (peek ts).kind == .eof then perr (peek ts) "`}`"
  let (p, ts) ← parsePattern ts
  let ts ← expectSym "=>" ts
  let (e, ts) ← parseExpr ts
  let acc := (p, e) :: acc
  let t := peek ts
  if isSym t "}" then return (acc.reverse, ts.drop 1)
  else if isSym t "," then parseArms (ts.drop 1) acc
  else if t.kind == .newline then parseArms ts acc
  else perr t "`,`, a line break, or `}` after a match arm"

end

/-! ## Declarations -/

partial def parseTypeParamsAux (ts : Toks) (acc : List String) :
    Except String (List String × Toks) := do
  let (name, ts) ← expectIdent "a type parameter" ts
  let acc := name :: acc
  if isSym (peek ts) "," then parseTypeParamsAux (ts.drop 1) acc
  else do
    let ts ← closeAngle ts
    return (acc.reverse, ts)

/-- `<T, U>`, or nothing. -/
def parseTypeParams (ts : Toks) : Except String (List String × Toks) :=
  if isSym (peek ts) "<" then parseTypeParamsAux (ts.drop 1) [] else .ok ([], ts)

partial def parseCtorFields (ts : Toks) (acc : List (String × TypeExpr)) :
    Except String (List (String × TypeExpr) × Toks) := do
  let ts := skipNewlines ts
  if isSym (peek ts) ")" then return (acc.reverse, ts.drop 1)
  let (name, ts) ← expectFieldName "a field name" ts
  let ts ← expectSym ":" ts
  let (ty, ts) ← parseTypeExpr ts
  let acc := (name, ty) :: acc
  let ts := skipNewlines ts
  if isSym (peek ts) "," then parseCtorFields (ts.drop 1) acc
  else if isSym (peek ts) ")" then return (acc.reverse, ts.drop 1)
  else perr (peek ts) "`,` or `)`"

/-- `Circle(radius: number)` — a constructor of a `data` or a position of an
`interface`. -/
def parseCtor (ts : Toks) : Except String (Ctor × Toks) := do
  let t := peek ts
  if t.kind != .ident || !isCapital t.text then perr t "a constructor name"
  else
    let ts := ts.drop 1
    if isSym (peek ts) "(" then do
      let (fields, ts) ← parseCtorFields (ts.drop 1) []
      return ({ name := t.text, fields := fields }, ts)
    else return ({ name := t.text, fields := [] }, ts)

partial def parseCtorAltsAux (ts : Toks) (acc : List Ctor) :
    Except String (List Ctor × Toks) := do
  let (c, ts) ← parseCtor ts
  let acc := c :: acc
  if isSym (peek ts) "|" then parseCtorAltsAux (ts.drop 1) acc
  else return (acc.reverse, ts)

/-- `"|"? ctor ("|" ctor)*` — the leading bar is optional and the alternatives
may continue on the next line, because a line break before `|` is not a
separator. -/
def parseCtorAlts (ts : Toks) : Except String (List Ctor × Toks) :=
  let ts := if isSym (peek ts) "|" then ts.drop 1 else ts
  parseCtorAltsAux ts []

/-- One `readout(p) = e` / `update(p, q) = e` / `onPos(p) = e` / `onDir(p, q) = e`
clause: its patterns and its body. -/
def parseClause (arity : Nat) (ts : Toks) : Except String ((List Pattern × Expr) × Toks) := do
  let ts ← expectSym "(" ts
  let (ps, ts) ← parsePatternList ")" ts []
  if ps.length != arity then
    perr (peek ts) s!"exactly {arity} pattern(s) in this clause"
  else do
    let ts ← expectSym "=" ts
    let (e, ts) ← parseExpr ts
    return ((ps, e), ts)

/-- {<The clauses of a `machine` or a `lens` fold into one `match` each: over the
state for the readout, and over the tuple `(state, direction)` for the update.
That is what makes the checker's exhaustiveness rule the totality of the
machine (language.rn §2). ^invariant ^machine-desugaring>} -/
def foldUnary (param : String) (clauses : List (Pattern × Expr)) : Expr :=
  .lam [param] (.match_ (.var param) clauses)

def foldBinary (p1 p2 : String) (clauses : List (List Pattern × Expr)) : Expr :=
  .lam [p1, p2]
    (.match_ (.tuple [.var p1, .var p2])
      (clauses.map (fun c => (Pattern.tuple c.1, c.2))))

mutual

partial def parseDecl (ts : Toks) : Except String (Decl × Toks) := do
  let t := peek ts
  if isKw t "import" then parseImport ts
  else if isKw t "fn" then parseFn ts
  else if isKw t "let" then parseVal ts
  else if isKw t "data" then parseData ts
  else if isKw t "type" then parseTypeDecl ts
  else if isKw t "macro" then parseMacro ts
  else if isKw t "interface" then parseInterface ts
  else if isKw t "machine" then parseMachine ts
  else if isKw t "lens" then parseLens ts
  else perr t "a declaration: `fn`, `let`, `data`, `type`, `macro`, `interface`, `machine`, `lens` or `import`"

partial def parseImport (ts : Toks) : Except String (Decl × Toks) := do
  let ts ← expectSym "{" (ts.drop 1)
  let (names, ts) ← parseImportNames ts []
  let ts ← expectWord "from" ts
  let t := peek ts
  if t.kind != .string then perr t "a module path in quotes"
  else return (.import_ names t.text, ts.drop 1)

partial def parseImportNames (ts : Toks) (acc : List String) : Except String ((List String) × Toks) := do
  let ts := skipNewlines ts
  if isSym (peek ts) "}" then return (acc.reverse, ts.drop 1)
  let (name, ts) ← expectIdent "an imported name" ts
  let acc := name :: acc
  let ts := skipNewlines ts
  if isSym (peek ts) "," then parseImportNames (ts.drop 1) acc
  else if isSym (peek ts) "}" then return (acc.reverse, ts.drop 1)
  else perr (peek ts) "`,` or `}`"

/-- `fn name<T>(x: A): R = e` or `fn name(…) { … }`. The name may be dotted,
which is the namespace convention. -/
partial def parseFn (ts : Toks) : Except String (Decl × Toks) := do
  let (name, ts) ← expectIdent "a function name" (ts.drop 1)
  let (tparams, ts) ← parseTypeParams ts
  let ts ← expectSym "(" ts
  let (params, ts) ← parseParams ts []
  let (ret, ts) ←
    if isSym (peek ts) ":" then do
      let (ty, ts) ← parseTypeExpr (ts.drop 1)
      pure (some ty, ts)
    else pure (none, ts)
  let (body, ts) ← parseBody ts
  return (.fn name tparams params ret body, ts)

/-- `= expr` or a block. -/
partial def parseBody (ts : Toks) : Except String (Expr × Toks) := do
  if isSym (peek ts) "=" then parseExpr (ts.drop 1)
  else if isSym (peek ts) "{" then parseBlockRest (ts.drop 1) []
  else perr (peek ts) "`=` or a block"

partial def parseVal (ts : Toks) : Except String (Decl × Toks) := do
  let (name, ts) ← expectIdent "a name" (ts.drop 1)
  let (ty, ts) ←
    if isSym (peek ts) ":" then do
      let (ty, ts) ← parseTypeExpr (ts.drop 1)
      pure (some ty, ts)
    else pure (none, ts)
  let ts ← expectSym "=" ts
  let (v, ts) ← parseExpr ts
  return (.val name ty v, ts)

partial def parseData (ts : Toks) : Except String (Decl × Toks) := do
  let (name, ts) ← expectIdent "a type name" (ts.drop 1)
  let (tparams, ts) ← parseTypeParams ts
  let ts ← expectSym "=" ts
  let (ctors, ts) ← parseCtorAlts ts
  return (.data name tparams ctors, ts)

partial def parseTypeDecl (ts : Toks) : Except String (Decl × Toks) := do
  let (name, ts) ← expectIdent "a type name" (ts.drop 1)
  let (tparams, ts) ← parseTypeParams ts
  let ts ← expectSym "=" ts
  let (body, ts) ← parseTypeExpr ts
  return (.type name tparams body, ts)

partial def parseMacro (ts : Toks) : Except String (Decl × Toks) := do
  let (name, ts) ← expectIdent "a macro name" (ts.drop 1)
  let ts ← expectSym "(" ts
  let (params, ts) ← parseParams ts []
  let (body, ts) ← parseBody ts
  return (.macro name (params.map (·.1)) body, ts)

/-- `interface I { positions: … directions: … }` — two labelled lists of
constructors; the labels are contextual words, not keywords. -/
partial def parseInterface (ts : Toks) : Except String (Decl × Toks) := do
  let (name, ts) ← expectIdent "an interface name" (ts.drop 1)
  let ts ← expectSym "{" ts
  let (sections, ts) ← parseSections ts []
  let positions := (sections.find? (fun s => s.1 == "positions")).map (·.2)
  let directions := (sections.find? (fun s => s.1 == "directions")).map (·.2)
  match positions, directions with
  | some p, some d => return (.interface name p d, ts)
  | none, _ => .error s!"{(peek ts).line}:{(peek ts).col}: interface `{name}` has no `positions`"
  | _, none => .error s!"{(peek ts).line}:{(peek ts).col}: interface `{name}` has no `directions`"

partial def parseSections (ts : Toks) (acc : List (String × List Ctor)) :
    Except String ((List (String × List Ctor)) × Toks) := do
  let ts := skipSeps ts
  if isSym (peek ts) "}" then return (acc.reverse, ts.drop 1)
  let t := peek ts
  if !(isWord t "positions" || isWord t "directions") then
    perr t "`positions` or `directions`"
  else do
    let ts ← expectSym ":" (ts.drop 1)
    let (ctors, ts) ← parseCtorAlts ts
    parseSections ts ((t.text, ctors) :: acc)

/-- `machine M: I { state: T = e  readout(p) = e  update(p, d) = e }`. -/
partial def parseMachine (ts : Toks) : Except String (Decl × Toks) := do
  let (name, ts) ← expectIdent "a machine name" (ts.drop 1)
  let ts ← expectSym ":" ts
  let (iface, ts) ← expectIdent "an interface name" ts
  let ts ← expectSym "{" ts
  let ts := skipSeps ts
  let ts ← expectWord "state" ts
  let ts ← expectSym ":" ts
  let (stateTy, ts) ← parseTypeExpr ts
  let ts ← expectSym "=" ts
  let (init, ts) ← parseExpr ts
  let (readouts, updates, ts) ← parseClauses "readout" "update" 1 2 ts [] []
  if readouts.isEmpty then .error s!"machine `{name}` has no `readout` clause"
  else if updates.isEmpty then .error s!"machine `{name}` has no `update` clause"
  else
    let readout := foldUnary "__state" (readouts.map (fun c => (c.1.headD .wild, c.2)))
    let update := foldBinary "__state" "__dir" updates
    return (.machine name iface stateTy init readout update, ts)

/-- `lens l: P -> Q { onPos(p) = e  onDir(p, d) = e }`. -/
partial def parseLens (ts : Toks) : Except String (Decl × Toks) := do
  let (name, ts) ← expectIdent "a lens name" (ts.drop 1)
  let ts ← expectSym ":" ts
  let (src, ts) ← expectIdent "an interface name" ts
  let ts ← expectSym "->" ts
  let (dst, ts) ← expectIdent "an interface name" ts
  let ts ← expectSym "{" ts
  let (poss, dirs, ts) ← parseClauses "onPos" "onDir" 1 2 ts [] []
  if poss.isEmpty then .error s!"lens `{name}` has no `onPos` clause"
  else if dirs.isEmpty then .error s!"lens `{name}` has no `onDir` clause"
  else
    let onPos := foldUnary "__pos" (poss.map (fun c => (c.1.headD .wild, c.2)))
    let onDir := foldBinary "__pos" "__dir" dirs
    return (.lens name src dst onPos onDir, ts)

/-- The clause list of a machine or a lens: two labelled clause kinds, in any
order, each kept in source order. -/
partial def parseClauses (w1 w2 : String) (a1 a2 : Nat) (ts : Toks)
    (acc1 acc2 : List (List Pattern × Expr)) :
    Except String (List (List Pattern × Expr) × List (List Pattern × Expr) × Toks) := do
  let ts := skipSeps ts
  if isSym (peek ts) "}" then return (acc1.reverse, acc2.reverse, ts.drop 1)
  let t := peek ts
  if isWord t w1 then do
    let (c, ts) ← parseClause a1 (ts.drop 1)
    parseClauses w1 w2 a1 a2 ts (c :: acc1) acc2
  else if isWord t w2 then do
    let (c, ts) ← parseClause a2 (ts.drop 1)
    parseClauses w1 w2 a1 a2 ts acc1 (c :: acc2)
  else perr t s!"`{w1}`, `{w2}` or `}}`"

end

partial def parseDecls (ts : Toks) (acc : List Decl) : Except String (List Decl) := do
  let ts := skipSeps ts
  if (peek ts).kind == .eof then return acc.reverse
  let (d, ts) ← parseDecl ts
  let acc := d :: acc
  let t := peek ts
  if t.kind == .eof then return acc.reverse
  else if t.kind == .newline || isSym t ";" then parseDecls ts acc
  else perr t "a line break between declarations"

end Parser

open Parser in
/-- Parse a whole source file. -/
def parseProgram (src : String) : Except String Program := do
  let ts ← tokenize src
  let decls ← parseDecls ts []
  return { decls := decls }

open Parser in
/-- Parse one expression (used by tests and by `catscript eval`). -/
def parseExpr (src : String) : Except String Expr := do
  let ts ← tokenize src
  let (e, ts) ← Parser.parseExpr (skipSeps ts)
  let ts := skipSeps ts
  if (peek ts).kind != .eof then perr (peek ts) "end of input" else return e

open Parser in
/-- Parse one type expression. -/
def parseTypeExpr (src : String) : Except String TypeExpr := do
  let ts ← tokenize src
  let (t, ts) ← Parser.parseTypeExpr (skipSeps ts)
  let ts := skipSeps ts
  if (peek ts).kind != .eof then perr (peek ts) "end of input" else return t

open Parser in
/-- Parse one pattern (used by tests). -/
def parsePattern (src : String) : Except String Pattern := do
  let ts ← tokenize src
  let (p, ts) ← Parser.parsePattern (skipSeps ts)
  let ts := skipSeps ts
  if (peek ts).kind != .eof then perr (peek ts) "end of input" else return p

end CatScript
