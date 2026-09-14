import CatScript
/-!
# Tests — the lexer, the parser and the pretty-printer

Run from `catscript/lean`:

    lake env lean Tests/Parser.lean

Exit code 0 with no output is a pass. A `#guard` that is false is a compile
error; an `#eval` that throws is a compile error; both fail the run.

{<Nothing here is vacuous: every assertion names the exact tree the parser must
produce, or a round trip that a constant-returning parser would fail, or an
input that must NOT parse. A parser that returned `Expr.lit .unit` for
everything fails on the first line of §2. ^invariant ^no-vacuous-tests>}
-/

namespace CatScript.Tests
open CatScript

/-! ## 0 — Harness -/

def expr (s : String) (want : Expr) : Bool :=
  match parseExpr s with
  | .ok e => e == want
  | .error _ => false

def ty (s : String) (want : TypeExpr) : Bool :=
  match parseTypeExpr s with
  | .ok t => t == want
  | .error _ => false

def pat (s : String) (want : Pattern) : Bool :=
  match parsePattern s with
  | .ok p => p == want
  | .error _ => false

def decl (s : String) (want : Decl) : Bool :=
  match parseProgram s with
  | .ok p => p.decls == [want]
  | .error _ => false

def decls (s : String) (want : List Decl) : Bool :=
  match parseProgram s with
  | .ok p => p.decls == want
  | .error _ => false

/-- `parseExpr (render (parseExpr s)) = parseExpr s`: the round-trip law of
Pretty.lean, over the text `s`. -/
def roundTrips (s : String) : Bool :=
  match parseExpr s with
  | .error _ => false
  | .ok e =>
    match parseExpr (Expr.render e) with
    | .ok e2 => e2 == e
    | .error _ => false

/-- The message must begin `line:col: `. -/
def hasLineCol (msg : String) : Bool :=
  match msg.splitOn ":" with
  | a :: b :: _ :: _ => a.toNat?.isSome && b.toNat?.isSome
  | _ => false

/-- The input must not parse, and the error must say where. -/
def rejectsWithPosition (s : String) : Bool :=
  match parseProgram s with
  | .ok _ => false
  | .error e => hasLineCol e

def num (v : Float) : Expr := .lit (.num v)
def str (s : String) : Expr := .lit (.str s)
def tnum : TypeExpr := .named "number" []
def tstr : TypeExpr := .named "string" []

def expect (name : String) (b : Bool) : IO Unit :=
  if b then pure () else throw (IO.userError s!"FAILED: {name}")

/-! ## 1 — Lexing: the join rule of language.rn §1 -/

-- A newline after a binary operator is not a separator: one declaration.
#guard decl "let x = 1 +\n  2" (.val "x" none (.binop .add (num 1) (num 2)))
-- A newline before a binary operator is not a separator either.
#guard decl "let x = 1\n  + 2" (.val "x" none (.binop .add (num 1) (num 2)))
-- but a newline before `-` IS a separator, since `-x` may begin a statement
#guard decls "let x = 1\nlet y = 2" [.val "x" none (num 1), .val "y" none (num 2)]
-- a line break before `-` or `!` IS a separator, so a statement may begin with one
#guard expr "{ a\n- 2 }" (.seq (.var "a") (.unop .neg (num 2)))
#guard expr "{ a\n!b }" (.seq (.var "a") (.unop .not (.var "b")))
#guard expr "{ a\n* 2 }" (.binop .mul (.var "a") (num 2))
-- a leading `.` continues a method chain
#guard decl "let x = List.range(0, 5)\n  .map(f)"
  (.val "x" none (.app (.field (.app (.var "List.range") [num 0, num 5]) "map") [.var "f"]))
-- a leading `else` continues an `if`
#guard decl "let x = if a { 1 }\n  else { 2 }" (.val "x" none (.if_ (.var "a") (num 1) (num 2)))
-- a leading `|` continues a `data`
#guard decl "data D =\n  | A\n  | B(v: number)"
  (.data "D" [] [{ name := "A", fields := [] }, { name := "B", fields := [("v", tnum)] }])
-- two statements of a block, separated by a line break and by a semicolon
#guard expr "{ f(1)\ng(2) }" (.seq (.app (.var "f") [num 1]) (.app (.var "g") [num 2]))
#guard expr "{ f(1); g(2) }" (.seq (.app (.var "f") [num 1]) (.app (.var "g") [num 2]))
-- comments are whitespace, and a line comment does not eat the line break
#guard decls "let x = 1 // one\nlet y = 2 /* two */"
  [.val "x" none (num 1), .val "y" none (num 2)]
-- a block comment that crosses a line is a line break, and the join rule then
-- decides: suppressed after `=`, a separator between two declarations
#guard decl "let x = /* a\n b */ 1" (.val "x" none (num 1))
#guard decls "let x = 1 /* a\n b */ let y = 2"
  [.val "x" none (num 1), .val "y" none (num 2)]
-- contextual words are identifiers everywhere else
#guard expr "state" (.var "state")
#guard expr "update(readout, onPos)" (.app (.var "update") [.var "readout", .var "onPos"])
-- `#` is not an identifier character: a marked name does not lex
#guard (match parseExpr "x#3" with | .error _ => true | .ok _ => false)

/-! ## 2 — Literals, names, and the constructor rule -/

#guard expr "1" (num 1)
#guard expr "3.5" (num 3.5)
#guard expr "1e9" (num 1000000000)
#guard expr "2.5e-3" (num 0.0025)
#guard expr "\"a\\nb\"" (str "a\nb")
#guard expr "\"$x is literal\"" (str "$x is literal")
#guard expr "true" (.lit (.bool true))
#guard expr "()" (.lit .unit)
#guard expr "x" (.var "x")
#guard expr "List.map" (.var "List.map")            -- dotted capitalized head: one name
#guard expr "p.name" (.field (.var "p") "name")      -- lowercase head: field access
#guard expr "None" (.ctor "None" [])                 -- bare capitalized: constructor
#guard expr "Circle(1)" (.ctor "Circle" [num 1])
#guard expr "Person.parse(v)" (.app (.var "Person.parse") [.var "v"])

/-! ## 3 — Precedence and associativity -/

#guard expr "1 + 2 * 3" (.binop .add (num 1) (.binop .mul (num 2) (num 3)))
#guard expr "(1 + 2) * 3" (.binop .mul (.binop .add (num 1) (num 2)) (num 3))
#guard expr "a - b - c" (.binop .sub (.binop .sub (.var "a") (.var "b")) (.var "c"))
#guard expr "a - (b - c)" (.binop .sub (.var "a") (.binop .sub (.var "b") (.var "c")))
#guard expr "a + b < c + d"
  (.binop .lt (.binop .add (.var "a") (.var "b")) (.binop .add (.var "c") (.var "d")))
#guard expr "a && b || c" (.binop .or (.binop .and (.var "a") (.var "b")) (.var "c"))
#guard expr "a ++ b ++ c" (.binop .concat (.binop .concat (.var "a") (.var "b")) (.var "c"))
#guard expr "!f(x)" (.unop .not (.app (.var "f") [.var "x"]))
#guard expr "-x.y" (.unop .neg (.field (.var "x") "y"))
#guard expr "-a * b" (.binop .mul (.unop .neg (.var "a")) (.var "b"))
#guard expr "a.b(1).c" (.field (.app (.field (.var "a") "b") [num 1]) "c")
#guard expr "f(a)(b)" (.app (.app (.var "f") [.var "a"]) [.var "b"])

/-! ## 4 — The desugarings the other workstreams read -/

-- a block is nested `let_` and `seq`
#guard expr "{ let x = 1; x + 1 }"
  (.let_ "x" none (num 1) (.binop .add (.var "x") (num 1)))
#guard expr "{ let x: number = 1; x }" (.let_ "x" (some tnum) (num 1) (.var "x"))
#guard expr "{ print(1); let y = 2; y }"
  (.seq (.app (.var "print") [num 1]) (.let_ "y" none (num 2) (.var "y")))
-- a trailing `let` has unit for its value
#guard expr "{ let x = 1 }" (.let_ "x" none (num 1) (.lit .unit))
-- an empty block is unit (a `{}` in primary position is the empty record, so
-- the empty block is written where a block is demanded)
#guard decl "fn f() {}" (.fn "f" [] [] none (.lit .unit))
#guard expr "{}" (.record [])
-- `if` without `else`
#guard expr "if c { t }" (.if_ (.var "c") (.var "t") (.lit .unit))
#guard expr "if a { 1 } else if b { 2 } else { 3 }"
  (.if_ (.var "a") (num 1) (.if_ (.var "b") (num 2) (num 3)))
-- lambdas
#guard expr "(a, b) => a" (.lam ["a", "b"] (.var "a"))
#guard expr "x => x" (.lam ["x"] (.var "x"))
#guard expr "(x: number) => x"
  (.lam ["x"] (.let_ "x" (some tnum) (.var "x") (.var "x")))
#guard expr "(x: number, y: string) => x"
  (.lam ["x", "y"] (.let_ "x" (some tnum) (.var "x") (.let_ "y" (some tstr) (.var "y") (.var "x"))))
-- method syntax, calls, fields
#guard expr "e.m(1)" (.app (.field (.var "e") "m") [num 1])
#guard expr "e.m" (.field (.var "e") "m")
-- grouping, annotation, tuple, unit, list, record
#guard expr "(a)" (.var "a")
#guard expr "(a : number)" (.annot (.var "a") tnum)
#guard expr "(a, b)" (.tuple [.var "a", .var "b"])
#guard expr "[a, b]" (.list [.var "a", .var "b"])
#guard expr "[]" (.list [])
#guard expr "{ a: 1, b: x }" (.record [("a", num 1), ("b", .var "x")])
-- a `{` opens a record only before `ident :` or `}`
#guard expr "{ x }" (.var "x")
-- a `{` that opens a function body, an `if` branch or a `match` arm is a
-- block, never a record: a record body is written after `=` or inside braces
#guard decl "fn f() = { a: 1 }" (.fn "f" [] [] none (.record [("a", num 1)]))
#guard rejectsWithPosition "fn f() { a: 1 }"
#guard expr "(x) => { a: 1 }" (.lam ["x"] (.record [("a", num 1)]))
#guard expr "if c { { a: 1 } }" (.if_ (.var "c") (.record [("a", num 1)]) (.lit .unit))
-- quote, splice, escape, macro call
#guard expr "quote { 1 + 2 }" (.quote (.binop .add (num 1) (num 2)))
#guard expr "$x" (.splice (.var "x"))
#guard expr "$(f(1))" (.splice (.app (.var "f") [num 1]))
#guard expr "escape(e)" (.escape (.var "e"))
#guard expr "@m(a, b)" (.macroCall "m" [.var "a", .var "b"])
#guard expr "quote {\n  let t = $a\n  if t { t } else { $b }\n}"
  (.quote (.let_ "t" none (.splice (.var "a"))
    (.if_ (.var "t") (.var "t") (.splice (.var "b")))))

/-! ## 5 — Patterns (language.rn §4) -/

#guard pat "_" .wild
#guard pat "x" (.bind "x")
#guard pat "3" (.lit (.num 3))
#guard pat "\"a\"" (.lit (.str "a"))
#guard pat "true" (.lit (.bool true))
#guard pat "()" (.lit .unit)
#guard pat "None" (.ctor "None" [])
#guard pat "Some(x)" (.ctor "Some" [.bind "x"])
#guard pat "(a, b)" (.tuple [.bind "a", .bind "b"])
#guard pat "[]" (.list [] none)
#guard pat "[x]" (.list [.bind "x"] none)
#guard pat "[x, ...rest]" (.list [.bind "x"] (some (.bind "rest")))
#guard pat "[a, b, ..._]" (.list [.bind "a", .bind "b"] (some .wild))
#guard pat "{ a: p }" (.record [("a", .bind "p")])
-- match arms separate on commas, on line breaks, and tolerate a trailing comma
#guard expr "match s { A => 1, B => 2 }"
  (.match_ (.var "s") [(.ctor "A" [], num 1), (.ctor "B" [], num 2)])
#guard expr "match s {\n  A => 1\n  B => 2\n}"
  (.match_ (.var "s") [(.ctor "A" [], num 1), (.ctor "B" [], num 2)])
#guard expr "match s { A => 1, }" (.match_ (.var "s") [(.ctor "A" [], num 1)])

/-! ## 6 — Types (language.rn §5) -/

#guard ty "number" tnum
#guard ty "List<T>" (.named "List" [.named "T" []])
#guard ty "Result<T, E>" (.named "Result" [.named "T" [], .named "E" []])
#guard ty "(A, B) => C" (.fn [.named "A" [], .named "B" []] (.named "C" []))
#guard ty "() => C" (.fn [] (.named "C" []))
#guard ty "(A, B)" (.tuple [.named "A" [], .named "B" []])
#guard ty "(A)" (.named "A" [])
#guard ty "{ a: number, b: string }" (.record [("a", tnum), ("b", tstr)])
#guard ty "\"0 <= integer <= 150\"" (.dsl "0 <= integer <= 150")
-- `&` binds tighter than `|`
#guard ty "A | B & C"
  (.union (.named "A" []) (.inter (.named "B" []) (.named "C" [])))
#guard ty "A & B | C"
  (.union (.inter (.named "A" []) (.named "B" [])) (.named "C" []))
#guard ty "List<(T, T)>" (.named "List" [.tuple [.named "T" [], .named "T" []]])
-- `List<number>= 3` lexes its `>=` as one token; the closer splits it back
#guard decl "let x: List<number>= 3" (.val "x" (some (.named "List" [tnum])) (num 3))
-- and `<` in an expression is a comparison, not the start of type arguments
#guard expr "f(a < b)" (.app (.var "f") [.binop .lt (.var "a") (.var "b")])

/-! ## 7 — The nine declarations, exactly -/

-- 1. fn
#guard decl "fn add<T>(x: number, y): number = x + y"
  (.fn "add" ["T"] [("x", some tnum), ("y", none)] (some tnum)
    (.binop .add (.var "x") (.var "y")))
#guard decl "fn List.sum(xs: List<number>): number { sum(xs) }"
  (.fn "List.sum" [] [("xs", some (.named "List" [tnum]))] (some tnum)
    (.app (.var "sum") [.var "xs"]))
-- 2. val
#guard decl "let x: number = 3" (.val "x" (some tnum) (num 3))
-- 3. data
#guard decl "data Shape =\n  | Circle(radius: number)\n  | Rect(width: number, height: number)"
  (.data "Shape" []
    [{ name := "Circle", fields := [("radius", tnum)] },
     { name := "Rect", fields := [("width", tnum), ("height", tnum)] }])
#guard decl "data Option<T> = None | Some(value: T)"
  (.data "Option" ["T"]
    [{ name := "None", fields := [] },
     { name := "Some", fields := [("value", .named "T" [])] }])
-- 4. type
#guard decl "type Person = { name: \"string >= 1\", age: \"integer\" }"
  (.type "Person" [] (.record [("name", .dsl "string >= 1"), ("age", .dsl "integer")]))
-- 5. macro
#guard decl "macro twice(e) = quote { $e + $e }"
  (.macro "twice" ["e"]
    (.quote (.binop .add (.splice (.var "e")) (.splice (.var "e")))))
-- 6. import
#guard decl "import { Json.parse, Json.stringify } from \"std/json\""
  (.import_ ["Json.parse", "Json.stringify"] "std/json")
-- 7. interface
#guard decl "interface Counter {\n  positions: Showing(value: number)\n  directions: Increment | Set(value: number)\n}"
  (.interface "Counter"
    [{ name := "Showing", fields := [("value", tnum)] }]
    [{ name := "Increment", fields := [] },
     { name := "Set", fields := [("value", tnum)] }])
-- an interface's alternatives may span lines
#guard decl "interface I {\n  positions: A\n    | B(v: number)\n  directions: C\n}"
  (.interface "I"
    [{ name := "A", fields := [] }, { name := "B", fields := [("v", tnum)] }]
    [{ name := "C", fields := [] }])
-- 8. machine: the clauses fold into one `match` over the state and one over
--    the tuple `(state, direction)`, in source order
#guard decl "machine Clicker: Counter {\n  state: number = 0\n  readout(n) = Showing(n)\n  update(n, Increment) = n + 1\n  update(_, Reset) = 0\n}"
  (.machine "Clicker" "Counter" tnum (num 0)
    (.lam ["__state"] (.match_ (.var "__state")
      [(.bind "n", .ctor "Showing" [.var "n"])]))
    (.lam ["__state", "__dir"] (.match_ (.tuple [.var "__state", .var "__dir"])
      [(.tuple [.bind "n", .ctor "Increment" []], .binop .add (.var "n") (num 1)),
       (.tuple [.wild, .ctor "Reset" []], num 0)])))
-- 9. lens
#guard decl "lens toScreen: Counter -> Screen {\n  onPos(Showing(n)) = Text(show(n))\n  onDir(_, Tap(b)) = Increment\n}"
  (.lens "toScreen" "Counter" "Screen"
    (.lam ["__pos"] (.match_ (.var "__pos")
      [(.ctor "Showing" [.bind "n"], .ctor "Text" [.app (.var "show") [.var "n"]])]))
    (.lam ["__pos", "__dir"] (.match_ (.tuple [.var "__pos", .var "__dir"])
      [(.tuple [.wild, .ctor "Tap" [.bind "b"]], .ctor "Increment" [])])))

/-! ## 8 — The round-trip law, over every constructor of `Expr` -/

#guard roundTrips "1"
#guard roundTrips "3.5"
#guard roundTrips "0.30000000000000004"
#guard roundTrips "1000000000000000000000"
#guard roundTrips "1e300"
#guard roundTrips "5e-324"
#guard roundTrips "1.7976931348623157e308"
#guard roundTrips "\"a\\n\\t\\\"b\""
#guard roundTrips "true"
#guard roundTrips "()"
#guard roundTrips "x"
#guard roundTrips "List.map"
#guard roundTrips "1 + 2 * 3"
#guard roundTrips "(1 + 2) * 3"
#guard roundTrips "a - (b - c)"
#guard roundTrips "(a - b) - c"
#guard roundTrips "a * (b / c)"
#guard roundTrips "a + b < c + d"
#guard roundTrips "a && b || c"
#guard roundTrips "a || b && c"
#guard roundTrips "x ++ y ++ z"
#guard roundTrips "x ++ (y ++ z)"
#guard roundTrips "!a && b"
#guard roundTrips "-x.y"
#guard roundTrips "!f(x)"
#guard roundTrips "-(a + b)"
#guard roundTrips "a * -b"
#guard roundTrips "f(a, b)"
#guard roundTrips "f()"
#guard roundTrips "List.range(0, 5).map((n) => n * n)"
#guard roundTrips "xs.map(f).filter(g).length()"
#guard roundTrips "p.lead.name"
#guard roundTrips "(a, b) => a + b"
#guard roundTrips "(x) => (y) => x + y"
#guard roundTrips "(x: number) => x * 2"
#guard roundTrips "((x) => x)(1)"
#guard roundTrips "[1, 2, 3]"
#guard roundTrips "[[1], [2, 3]]"
#guard roundTrips "(1, \"two\", true)"
#guard roundTrips "(a, (b, c))"
#guard roundTrips "{ a: 1, b: 2 }"
#guard roundTrips "{}"
#guard roundTrips "{ a: { b: 1 } }"
#guard roundTrips "{ let x = 1; x + 1 }"
#guard roundTrips "{ let x: number = 1; x }"
#guard roundTrips "{ f(1); g(2) }"
#guard roundTrips "{ let x = 1 }"
#guard roundTrips "if c { 1 } else { 2 }"
#guard roundTrips "if c { 1 }"
#guard roundTrips "if a { 1 } else if b { 2 } else { 3 }"
#guard roundTrips "if c { let x = 1; x } else { 2 }"
#guard roundTrips "match s { Circle(r) => r, _ => 0 }"
#guard roundTrips "match xs { [] => 0, [x, ...rest] => x }"
#guard roundTrips "match p { (a, b) => a, { x: k } => k }"
#guard roundTrips "match v { 1 => \"one\", true => \"t\", () => \"u\" }"
#guard roundTrips "Circle(1)"
#guard roundTrips "None"
#guard roundTrips "Lens((p) => p, (p, d) => d)"
#guard roundTrips "quote { 1 + 2 }"
#guard roundTrips "quote { let t = $a; if t { t } else { $b } }"
#guard roundTrips "$x"
#guard roundTrips "$(Const(LStr(s)))"
#guard roundTrips "escape(e)"
#guard roundTrips "@m(a, b)"
#guard roundTrips "@m()"
#guard roundTrips "(e : List<number>)"
#guard roundTrips "(x : (A, B) => C)"
#guard roundTrips "(x : A | B & C)"
#guard roundTrips "(x : { a: number })"
#guard roundTrips "(x : \"0 <= integer <= 150\")"
#guard roundTrips "quote { print($(Const(LStr(Expr.render(e)))) ++ \" = \" ++ show($e)) }"

/-- The law, over the whole corpus above and then some, as one number. -/
def rtCorpus : List String :=
  ["1", "3.5", "1e9", "-3", "\"hi\"", "true", "false", "()", "x", "List.map",
   "1 + 2 * 3", "(1 + 2) * 3", "a - (b - c)", "(a - b) - c", "a + b < c + d",
   "a && b || c", "x ++ y ++ z", "-x.y", "!f(x)", "- -x", "!!b",
   "f(a, b)", "f()", "List.range(0, 5).map((n) => n * n)", "o.unwrapOr(0)",
   "(a, b) => a + b", "(x) => x", "x => x * 2", "(x: number) => x * 2",
   "[1, 2, 3]", "[]", "(1, \"two\", true)", "{ a: 1, b: 2 }", "{}",
   "{ let x = 1; x + 1 }", "{ f(1); g(2) }", "{ let x = 1 }",
   "if c { 1 } else { 2 }", "if c { 1 }", "if a { 1 } else if b { 2 } else { 3 }",
   "match s { Circle(r) => r, _ => 0 }", "match xs { [] => 0, [x, ...rest] => x }",
   "Circle(1)", "None", "quote { 1 + 2 }", "$x", "$(f(1))", "escape(e)", "@m(a, b)",
   "(e : List<number>)", "x.y(1).z", "((x) => x)(1)", "{ a: 1 }.a"]

#guard rtCorpus.length ≥ 40
#guard rtCorpus.all roundTrips

/-! ## 9 — Errors name the line and the column -/

#guard rejectsWithPosition "let x = 1 +"
#guard rejectsWithPosition "let x = f(1, 2"
#guard rejectsWithPosition "let x = match y { 1 }"
#guard rejectsWithPosition "fn f( = 1"
#guard rejectsWithPosition "let x = { a: 1"
#guard rejectsWithPosition "data = X"
#guard rejectsWithPosition "let x = \"unterminated"
#guard rejectsWithPosition "let x = 1 < 2 < 3"
#guard rejectsWithPosition "let x = 1 @ 2"
#guard rejectsWithPosition "machine M: I { readout(s) = s }"
-- and the position is the real one: the `)` of `f(1, 2` is missing at 1:15
#guard (match parseProgram "let x = f(1, 2" with
        | .error e => e.startsWith "1:15:"
        | .ok _ => false)
#guard (match parseProgram "let x = 1\nlet y = *" with
        | .error e => e.startsWith "2:9:"
        | .ok _ => false)

/-! ## 10 — The acceptance corpus: the prelude and every example file -/

#eval do
  match parseProgram Prelude.source with
  | .error e => throw (IO.userError s!"FAILED: the prelude does not parse: {e}")
  | .ok p => do
    expect "the prelude has its declarations" (p.decls.length == 61)
    -- and the prelude's text is stable through render and re-parse
    match parseProgram p.render with
    | .error e => throw (IO.userError s!"FAILED: the rendered prelude does not parse: {e}")
    | .ok p2 => expect "the prelude renders stably" (p2.render == p.render)

/-- The corpus directory: `CATSCRIPT_EXAMPLES` if set, else `../examples` from
catscript/lean, else `catscript/examples` from the repository root. -/
def exampleDir : IO String := do
  match ← IO.getEnv "CATSCRIPT_EXAMPLES" with
  | some d => return d
  | none =>
    if ← System.FilePath.pathExists "../examples" then return "../examples"
    else if ← System.FilePath.pathExists "catscript/examples" then return "catscript/examples"
    else return "examples"

#eval do
  let dir ← exampleDir
  for f in ["hello", "shapes", "macros", "types", "counter"] do
    let src ← IO.FS.readFile s!"{dir}/{f}.cat"
    match parseProgram src with
    | .error e => throw (IO.userError s!"FAILED: examples/{f}.cat: {e}")
    | .ok p => do
      expect s!"{f}.cat has declarations" (p.decls.length > 0)
      match parseProgram p.render with
      | .error e => throw (IO.userError s!"FAILED: rendered examples/{f}.cat: {e}")
      | .ok p2 => expect s!"{f}.cat renders stably" (p2.render == p.render)

#eval do
  -- the decl counts are the ones the files have, so a parser that dropped a
  -- declaration would fail here
  let counts := [("hello", 2), ("shapes", 7), ("macros", 7), ("types", 5), ("counter", 10)]
  let dir ← exampleDir
  for (f, n) in counts do
    let src ← IO.FS.readFile s!"{dir}/{f}.cat"
    match parseProgram src with
    | .error e => throw (IO.userError s!"FAILED: examples/{f}.cat: {e}")
    | .ok p => expect s!"{f}.cat has {n} declarations" (p.decls.length == n)

end CatScript.Tests
