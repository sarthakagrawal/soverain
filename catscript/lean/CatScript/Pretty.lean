import CatScript.Syntax
import CatScript.Number
/-!
# Pretty — the canonical surface text of a syntax tree

{<`parseExpr (Expr.render e) = e` for every mark-free `e` the parser produces:
the renderer parenthesizes exactly where precedence or associativity would
otherwise re-associate the tree, and nowhere else, so `1 + 2 * 3` and
`(1 + 2) * 3` each print the way they were written. The law is the test, and
Tests/Parser.lean runs it over the whole expression corpus. ^invariant
^round-trip ^minimal-parentheses>}

{<A marked name — `t#3`, made by the expander's hygiene — renders as itself and
does not lex, which is the point: the user cannot write it. So the round-trip
law is stated over mark-free trees, and `catscript expand` printing marks is a
window into the expansion, not a program to read back. ^constraint ^marks>}

{<`Decl.render` prints a declaration as what it MEANS: an `interface` is its two
`data` declarations, and a `machine` and a `lens` are the `let` of the value
they desugar to. Rendering them back as `interface`/`machine`/`lens` would hide
the desugaring the rest of the compiler works on. ^rule ^decl-rendering>}
-/

namespace CatScript

/-- {<A string in CatScript's own escape set — `\n \t \r \\ \" \0` and nothing
else — so that what is printed is what the lexer reads back. Lean's
`String.quote` is not usable here: it writes `\x0d` for a carriage return and
`\'` for an apostrophe, and neither is a CatScript escape. ^rule ^quoting>} -/
def quoteString (s : String) : String :=
  let esc (c : Char) : String :=
    if c == '"' then "\\\""
    else if c == '\\' then "\\\\"
    else if c == '\n' then "\\n"
    else if c == '\t' then "\\t"
    else if c == '\r' then "\\r"
    else if c.toNat == 0 then "\\0"
    else String.singleton c
  "\"" ++ String.join (s.toList.map esc) ++ "\""

def Lit.render : Lit → String
  | .num v => Number.format v
  | .str s => quoteString s
  | .bool b => toString b
  | .unit => "()"

private def parenIf (b : Bool) (s : String) : String := if b then "(" ++ s ++ ")" else s

private def commas (xs : List String) : String := String.intercalate ", " xs

/-- The precedence level of a binary operator: language.rn §3's grammar, with
`||` loosest at 1 and `* / %` tightest at 6. -/
def BinOp.level : BinOp → Nat
  | .or => 1
  | .and => 2
  | .eq | .ne | .lt | .le | .gt | .ge => 3
  | .concat => 4
  | .add | .sub => 5
  | .mul | .div | .mod => 6

partial def Pattern.render (p : Pattern) : String :=
  match p with
  | .wild => "_"
  | .bind n => n
  | .lit l => Lit.render l
  | .ctor n [] => n
  | .ctor n args => n ++ "(" ++ commas (args.map Pattern.render) ++ ")"
  | .record fields =>
    "{ " ++ commas (fields.map (fun f => f.1 ++ ": " ++ Pattern.render f.2)) ++ " }"
  | .tuple items => "(" ++ commas (items.map Pattern.render) ++ ")"
  | .list items rest =>
    let body := items.map Pattern.render
    match rest with
    | none => "[" ++ commas body ++ "]"
    | some r => "[" ++ commas (body ++ ["..." ++ Pattern.render r]) ++ "]"

/-- `lvl` is what the context admits: 0 a union, 1 an intersection, 2 an atom.
A function type is an atom only in parentheses. -/
partial def TypeExpr.renderAt (lvl : Nat) (t : TypeExpr) : String :=
  match t with
  | .named n [] => n
  | .named n args => n ++ "<" ++ commas (args.map (TypeExpr.renderAt 0)) ++ ">"
  | .fn ps r =>
    parenIf (lvl > 0)
      ("(" ++ commas (ps.map (TypeExpr.renderAt 0)) ++ ") => " ++ TypeExpr.renderAt 0 r)
  | .record fields =>
    "{ " ++ commas (fields.map (fun f => f.1 ++ ": " ++ TypeExpr.renderAt 0 f.2)) ++ " }"
  | .tuple items => "(" ++ commas (items.map (TypeExpr.renderAt 0)) ++ ")"
  | .dsl s => quoteString s
  | .inter a b => parenIf (lvl > 1) (TypeExpr.renderAt 1 a ++ " & " ++ TypeExpr.renderAt 2 b)
  | .union a b => parenIf (lvl > 0) (TypeExpr.renderAt 0 a ++ " | " ++ TypeExpr.renderAt 1 b)

def TypeExpr.render (t : TypeExpr) : String := TypeExpr.renderAt 0 t

private def annotOf (ty : Option TypeExpr) : String :=
  match ty with
  | none => ""
  | some t => ": " ++ TypeExpr.render t

mutual

/-- `lvl` is the precedence the context admits: 0 a lambda, 1 `||`, 2 `&&`,
3 a comparison, 4 `++`, 5 `+ -`, 6 `* / %`, 7 a unary, 8 only a primary. -/
partial def Expr.renderAt (lvl : Nat) (e : Expr) : String :=
  match e with
  | .lit (.num v) => parenIf (lvl > 7 && v < 0) (Lit.render (.num v))
  | .lit l => Lit.render l
  | .var n => n
  | .lam params body =>
    parenIf (lvl > 0) ("(" ++ commas params ++ ") => " ++ Expr.renderAt 0 body)
  | .app f args =>
    let argText := "(" ++ commas (args.map (Expr.renderAt 0)) ++ ")"
    match f with
    | .field target name => Expr.renderAt 8 target ++ "." ++ name ++ argText
    | _ => Expr.renderAt 8 f ++ argText
  | .field target name => Expr.renderAt 8 target ++ "." ++ name
  | .let_ _ _ _ _ => "{ " ++ String.intercalate "; " (Expr.blockStmts e) ++ " }"
  | .seq _ _ => "{ " ++ String.intercalate "; " (Expr.blockStmts e) ++ " }"
  | .if_ c t el => Expr.renderIf c t el
  | .match_ s arms =>
    "match " ++ Expr.renderAt 1 s ++ " { "
      ++ commas (arms.map (fun a => Pattern.render a.1 ++ " => " ++ Expr.renderAt 0 a.2)) ++ " }"
  | .record [] => "{}"
  | .record fields =>
    "{ " ++ commas (fields.map (fun f => f.1 ++ ": " ++ Expr.renderAt 0 f.2)) ++ " }"
  | .list items => "[" ++ commas (items.map (Expr.renderAt 0)) ++ "]"
  | .tuple items => "(" ++ commas (items.map (Expr.renderAt 0)) ++ ")"
  | .binop op l r =>
    let n := BinOp.level op
    -- comparisons do not chain, so both operands are rendered one level tighter
    let ll := if n == 3 then 4 else n
    let rl := if n == 3 then 4 else n + 1
    parenIf (lvl > n)
      (Expr.renderAt ll l ++ " " ++ BinOp.symbol op ++ " " ++ Expr.renderAt rl r)
  | .unop op x => parenIf (lvl > 7) (UnOp.symbol op ++ Expr.renderAt 7 x)
  | .ctor n [] => n
  | .ctor n args => n ++ "(" ++ commas (args.map (Expr.renderAt 0)) ++ ")"
  | .quote b => "quote { " ++ String.intercalate "; " (Expr.blockStmts b) ++ " }"
  | .splice (.var n) => "$" ++ n
  | .splice x => "$(" ++ Expr.renderAt 0 x ++ ")"
  | .escape x => "escape(" ++ Expr.renderAt 0 x ++ ")"
  | .macroCall n args => "@" ++ n ++ "(" ++ commas (args.map (Expr.renderAt 0)) ++ ")"
  | .annot x ty => "(" ++ Expr.renderAt 0 x ++ " : " ++ TypeExpr.render ty ++ ")"

/-- `if c { t }` when the else branch is unit, and `else if` when it is another
`if`: both re-parse to the tree they came from. -/
partial def Expr.renderIf (c t el : Expr) : String :=
  let head := "if " ++ Expr.renderAt 1 c ++ " { " ++ String.intercalate "; " (Expr.blockStmts t) ++ " }"
  match el with
  | .lit .unit => head
  | .if_ c2 t2 e2 => head ++ " else " ++ Expr.renderIf c2 t2 e2
  | _ => head ++ " else { " ++ String.intercalate "; " (Expr.blockStmts el) ++ " }"

/-- {<A `let_`/`seq` chain, flattened back into the statements it came from. A
`let` whose body is unit is the last statement of its block, which is exactly
how the parser folded it. ^invariant ^block-inverse>} -/
partial def Expr.blockStmts (e : Expr) : List String :=
  match e with
  | .let_ n ty v (.lit .unit) => ["let " ++ n ++ annotOf ty ++ " = " ++ Expr.renderAt 0 v]
  | .let_ n ty v body =>
    ("let " ++ n ++ annotOf ty ++ " = " ++ Expr.renderAt 0 v) :: Expr.blockStmts body
  | .seq a b => Expr.renderAt 0 a :: Expr.blockStmts b
  | x => [Expr.renderAt 0 x]

end

def Expr.render (e : Expr) : String := Expr.renderAt 0 e

private def renderParam (p : String × Option TypeExpr) : String := p.1 ++ annotOf p.2

private def renderTParams (ps : List String) : String :=
  if ps.isEmpty then "" else "<" ++ commas ps ++ ">"

private def renderCtorDecl (c : Ctor) : String :=
  if c.fields.isEmpty then c.name
  else c.name ++ "(" ++ commas (c.fields.map (fun f => f.1 ++ ": " ++ TypeExpr.render f.2)) ++ ")"

/-- A function or macro body: the block form when it is a statement sequence,
`= expr` otherwise. Both parse back to the same tree. -/
private def renderDeclBody (body : Expr) : String :=
  match body with
  | .let_ _ _ _ _ => " { " ++ String.intercalate "; " (Expr.blockStmts body) ++ " }"
  | .seq _ _ => " { " ++ String.intercalate "; " (Expr.blockStmts body) ++ " }"
  | _ => " = " ++ Expr.render body

def Decl.render : Decl → String
  | .fn name tparams params ret body =>
    "fn " ++ name ++ renderTParams tparams
      ++ "(" ++ commas (params.map renderParam) ++ ")"
      ++ (match ret with | none => "" | some t => ": " ++ TypeExpr.render t)
      ++ renderDeclBody body
  | .data name tparams ctors =>
    "data " ++ name ++ renderTParams tparams ++ " = "
      ++ String.intercalate " | " (ctors.map renderCtorDecl)
  | .type name tparams body =>
    "type " ++ name ++ renderTParams tparams ++ " = " ++ TypeExpr.render body
  | .macro name params body =>
    "macro " ++ name ++ "(" ++ commas params ++ ")" ++ renderDeclBody body
  | .interface name positions directions =>
    "data " ++ name ++ "Pos = " ++ String.intercalate " | " (positions.map renderCtorDecl)
      ++ "\n\ndata " ++ name ++ "Dir = " ++ String.intercalate " | " (directions.map renderCtorDecl)
  | .machine name iface stateTy init readout update =>
    "let " ++ name ++ ": Machine<" ++ TypeExpr.render stateTy ++ ", "
      ++ iface ++ "Pos, " ++ iface ++ "Dir> = Machine("
      ++ commas [Expr.render init, Expr.render readout, Expr.render update] ++ ")"
  | .lens name src dst onPos onDir =>
    "let " ++ name ++ ": Lens<" ++ src ++ "Pos, " ++ src ++ "Dir, "
      ++ dst ++ "Pos, " ++ dst ++ "Dir> = Lens("
      ++ commas [Expr.render onPos, Expr.render onDir] ++ ")"
  | .import_ names path =>
    "import { " ++ commas names ++ " } from " ++ quoteString path
  | .val name ty value =>
    "let " ++ name ++ annotOf ty ++ " = " ++ Expr.render value

def Program.render (p : Program) : String :=
  String.intercalate "\n\n" (p.decls.map Decl.render)

end CatScript
