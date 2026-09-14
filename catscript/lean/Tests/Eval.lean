import CatScript
/-!
# Tests/Eval.lean — the evaluator, the bijection and the expander, against the contract

{<There is no parser in this branch, so every program here is a `Program` built
in Lean out of the builders below. The builders are shaped like the surface
syntax on purpose: `fnD "area" ["s"] (mtch (v "s") [...])` is meant to be read
beside `examples/shapes.cat` and checked line against line. ^method
^hand-built-trees>}

{<The acceptance checks compare the BYTES a program prints against the bytes in
`catscript/examples/*.out`, byte for byte, through the merged parser and
printer: every line of `macros.out` that renders syntax is expected verbatim
through the real `Expr.render`. ^method>}

Run: `lake env lean Tests/Eval.lean` from `catscript/lean` (exit 0 = pass).
-/

open CatScript

namespace CatScript.Tests

/-! ## Builders: the surface syntax, as Lean -/

def n (x : Float) : Expr := .lit (.num x)
def st (x : String) : Expr := .lit (.str x)
def bo (x : Bool) : Expr := .lit (.bool x)
def un : Expr := .lit .unit
def v (name : String) : Expr := .var name
def appE (f : Expr) (args : List Expr) : Expr := .app f args
def call (f : String) (args : List Expr) : Expr := .app (.var f) args
def meth (recv : Expr) (m : String) (args : List Expr) : Expr := .app (.field recv m) args
def lam (ps : List String) (body : Expr) : Expr := .lam ps body
def ite (c t e : Expr) : Expr := .if_ c t e
def mtch (scrut : Expr) (arms : List (Pattern × Expr)) : Expr := .match_ scrut arms
def bin (op : BinOp) (l r : Expr) : Expr := .binop op l r
def ctorE (name : String) (args : List Expr) : Expr := .ctor name args
def listE (items : List Expr) : Expr := .list items
def tupleE (items : List Expr) : Expr := .tuple items
def recE (fs : List (String × Expr)) : Expr := .record fs
def fld (e : Expr) (name : String) : Expr := .field e name
def quo (e : Expr) : Expr := .quote e
def spl (e : Expr) : Expr := .splice e
def esc (e : Expr) : Expr := .escape e
def mac (name : String) (args : List Expr) : Expr := .macroCall name args
def neg (e : Expr) : Expr := .unop .neg e
def notE (e : Expr) : Expr := .unop .not e

def pw : Pattern := .wild
def pb (name : String) : Pattern := .bind name
def pn (x : Float) : Pattern := .lit (.num x)
def ps (x : String) : Pattern := .lit (.str x)
def pc (name : String) (args : List Pattern) : Pattern := .ctor name args
def ptup (items : List Pattern) : Pattern := .tuple items
def plist (items : List Pattern) (rest : Option Pattern) : Pattern := .list items rest
def prec (fs : List (String × Pattern)) : Pattern := .record fs

/-- A block: `let` scopes over the rest, and a block ending in a `let` is unit. -/
inductive Stmt where
  | e (x : Expr)
  | l (name : String) (value : Expr)

def block : List Stmt → Expr
  | [] => un
  | [.e x] => x
  | [.l _ value] => .seq value un
  | .e x :: rest => .seq x (block rest)
  | .l name value :: rest => .let_ name none value (block rest)

def anyTy : TypeExpr := .named "unit" []

def fnD (name : String) (params : List String) (body : Expr) : Decl :=
  .fn name [] (params.map (fun p => (p, none))) none body

def valD (name : String) (value : Expr) : Decl := .val name none value

def macroD (name : String) (params : List String) (body : Expr) : Decl := .macro name params body

/-- `data Name = C0(…) | C1(…)`, given each constructor's arity. -/
def dataD (name : String) (ctors : List (String × Nat)) : Decl :=
  .data name [] (ctors.map fun c =>
    ⟨c.1, (List.range c.2).map (fun i => (s!"f{i}", anyTy))⟩)

/-! ## The report -/

structure Report where
  passed : Nat := 0
  failures : List String := []

abbrev Ref := IO.Ref Report

def ok (r : Ref) : IO Unit := r.modify fun s => { s with passed := s.passed + 1 }

def fail (r : Ref) (msg : String) : IO Unit :=
  r.modify fun s => { s with failures := s.failures ++ [msg] }

def check (r : Ref) (name : String) (cond : Bool) : IO Unit :=
  if cond then ok r else fail r s!"{name}"

def checkEq (r : Ref) (name got want : String) : IO Unit :=
  if got == want then ok r
  else fail r s!"{name}\n     got: {got.replace "\n" "\\n"}\n    want: {want.replace "\n" "\\n"}"

/-! ## Running programs -/

def loadOf (ds : List Decl) : Except String Runtime := loadProgram ⟨ds⟩

/-- Evaluate an expression against a program's globals and show the result, or
the error message prefixed with `!`. -/
def evalStr (ds : List Decl) (e : Expr) : IO String := do
  match loadOf ds with
  | .error msg => return s!"!{msg}"
  | .ok rt =>
    let (_, res) ← IO.FS.withIsolatedStreams (evalExpr rt e)
    match res with
    | .ok val => return Val.show val
    | .error msg => return s!"!{msg}"

/-- Expand, load and run `main`, capturing what it prints; an error becomes `!msg`. -/
def runStr (ds : List Decl) : IO String := do
  match ← expandProgram ⟨ds⟩ with
  | .error msg => return s!"!{msg}"
  | .ok p =>
    match loadProgram p with
    | .error msg => return s!"!{msg}"
    | .ok rt =>
      let (out, res) ← IO.FS.withIsolatedStreams (runMain rt)
      match res with
      | .ok () => return out
      | .error msg => return s!"!{msg}"

def lines (xs : List String) : String := String.intercalate "\n" xs ++ "\n"

/-! ## The prelude, hand-built from `CatScript/Prelude.lean`

{<These are the prelude's own definitions, transcribed constructor for
constructor from `Prelude.source`; they are what Poly.lean's theorems are
about, so the evaluator is tested on the real ones and not on stand-ins.
^method ^prelude-verbatim>} -/

def preludeData : List Decl := [
  dataD "Option" [("None", 0), ("Some", 1)],
  dataD "Result" [("Ok", 1), ("Err", 1)],
  dataD "Lit" [("LNum", 1), ("LStr", 1), ("LBool", 1), ("LUnit", 0)],
  dataD "Pat" [("PWild", 0), ("PBind", 1), ("PLit", 1), ("PCtor", 2), ("PRecord", 1),
               ("PTuple", 1), ("PList", 2)],
  dataD "Expr" [("Const", 1), ("Var", 1), ("Lam", 2), ("App", 2), ("Let", 3), ("If", 3),
                ("Match", 2), ("Record", 1), ("Field", 2), ("ListE", 1), ("Tuple", 1),
                ("BinOp", 3), ("UnOp", 2), ("Ctor", 2), ("Quote", 1), ("Splice", 1),
                ("Escape", 1), ("MacroCall", 2), ("Seq", 2)],
  dataD "Value" [("Null", 0), ("Bool", 1), ("Num", 1), ("Str", 1), ("Arr", 1), ("Obj", 1)],
  dataD "Cmp" [("Lt", 0), ("Le", 0), ("Gt", 0), ("Ge", 0), ("Eq", 0)],
  dataD "TypeSpec" [("TNumber", 2), ("TString", 1), ("TBoolean", 0), ("TLiteral", 1),
                    ("TArray", 1), ("TObject", 1), ("TOptional", 1), ("TUnion", 1),
                    ("TUnknown", 0), ("TNamed", 1)],
  dataD "TypeError" [("TypeError", 2)],
  dataD "Lens" [("Lens", 2)],
  dataD "Machine" [("Machine", 3)]
]

def preludeCore : List Decl := [
  -- fn Lens.id<P, D>(): Lens<P, D, P, D> = Lens((p) => p, (p, d) => d)
  fnD "Lens.id" [] (ctorE "Lens" [lam ["p"] (v "p"), lam ["p", "d"] (v "d")]),
  -- fn Lens.compose(f, g) = match (f, g) { (Lens(fPos, fDir), Lens(gPos, gDir)) => … }
  fnD "Lens.compose" ["f", "g"] (mtch (tupleE [v "f", v "g"]) [
    (ptup [pc "Lens" [pb "fPos", pb "fDir"], pc "Lens" [pb "gPos", pb "gDir"]],
     ctorE "Lens" [
       lam ["p"] (appE (v "gPos") [appE (v "fPos") [v "p"]]),
       lam ["p", "r"] (appE (v "fDir")
         [v "p", appE (v "gDir") [appE (v "fPos") [v "p"], v "r"]])])]),
  -- fn Machine.through(m, l) = match (m, l) { (Machine(s0, readout, update), Lens(onPos, onDir)) => … }
  fnD "Machine.through" ["m", "l"] (mtch (tupleE [v "m", v "l"]) [
    (ptup [pc "Machine" [pb "s0", pb "readout", pb "update"], pc "Lens" [pb "onPos", pb "onDir"]],
     ctorE "Machine" [
       v "s0",
       lam ["s"] (appE (v "onPos") [appE (v "readout") [v "s"]]),
       lam ["s", "e"] (appE (v "update")
         [v "s", appE (v "onDir") [appE (v "readout") [v "s"], v "e"]])])]),
  -- fn Machine.readout(m) = match m { Machine(s, readout, _) => readout(s) }
  fnD "Machine.readout" ["m"] (mtch (v "m") [
    (pc "Machine" [pb "s", pb "readout", pw], appE (v "readout") [v "s"])]),
  -- fn Machine.step(m, d) = match m { Machine(s, readout, update) => Machine(update(s, d), readout, update) }
  fnD "Machine.step" ["m", "d"] (mtch (v "m") [
    (pc "Machine" [pb "s", pb "readout", pb "update"],
     ctorE "Machine" [appE (v "update") [v "s", v "d"], v "readout", v "update"])]),
  -- fn Machine.run(m, ds) = match ds { [] => [Machine.readout(m)], [d, ...rest] => … }
  fnD "Machine.run" ["m", "ds"] (mtch (v "ds") [
    (plist [] none, listE [call "Machine.readout" [v "m"]]),
    (plist [pb "d"] (some (pb "rest")),
     bin .concat (listE [call "Machine.readout" [v "m"]])
       (call "Machine.run" [call "Machine.step" [v "m", v "d"], v "rest"]))]),
  -- fn Option.unwrapOr(o, fallback) = match o { None => fallback, Some(x) => x }
  fnD "Option.unwrapOr" ["o", "fallback"] (mtch (v "o") [
    (pc "None" [], v "fallback"), (pc "Some" [pb "x"], v "x")]),
  -- fn Option.isSome(o) = match o { None => false, Some(_) => true }
  fnD "Option.isSome" ["o"] (mtch (v "o") [
    (pc "None" [], bo false), (pc "Some" [pw], bo true)]),
  -- fn Result.isOk(r) = match r { Ok(_) => true, Err(_) => false }
  fnD "Result.isOk" ["r"] (mtch (v "r") [
    (pc "Ok" [pw], bo true), (pc "Err" [pw], bo false)]),
  -- fn List.any(xs, p) = match xs { [] => false, [x, ...rest] => if p(x) { true } else { List.any(rest, p) } }
  fnD "List.any" ["xs", "p"] (mtch (v "xs") [
    (plist [] none, bo false),
    (plist [pb "x"] (some (pb "rest")),
     ite (appE (v "p") [v "x"]) (bo true) (call "List.any" [v "rest", v "p"]))]),
  -- fn List.join(xs, sep) = match xs { [] => "", [x] => x, [x, ...rest] => x ++ sep ++ List.join(rest, sep) }
  fnD "List.join" ["xs", "sep"] (mtch (v "xs") [
    (plist [] none, st ""),
    (plist [pb "x"] none, v "x"),
    (plist [pb "x"] (some (pb "rest")),
     bin .concat (v "x") (bin .concat (v "sep") (call "List.join" [v "rest", v "sep"])))]),
  -- fn List.insertBy(xs, x, key) = …
  fnD "List.insertBy" ["xs", "x", "key"] (mtch (v "xs") [
    (plist [] none, listE [v "x"]),
    (plist [pb "y"] (some (pb "rest")),
     ite (bin .le (appE (v "key") [v "x"]) (appE (v "key") [v "y"]))
       (bin .concat (listE [v "x", v "y"]) (v "rest"))
       (bin .concat (listE [v "y"]) (call "List.insertBy" [v "rest", v "x", v "key"])))]),
  -- fn List.sortBy(xs, key) = List.foldl(xs, [], (acc, x) => List.insertBy(acc, x, key))
  fnD "List.sortBy" ["xs", "key"] (call "List.foldl"
    [v "xs", listE [], lam ["acc", "x"] (call "List.insertBy" [v "acc", v "x", v "key"])]),
  -- fn TypeError.render(e) = match e { TypeError(path, message) => … }
  fnD "TypeError.render" ["e"] (mtch (v "e") [
    (pc "TypeError" [pb "path", pb "message"],
     ite (bin .eq (v "path") (st "")) (v "message")
       (bin .concat (v "path") (bin .concat (st " ") (v "message"))))])
]

/-- The ArkType validator, transcribed from the prelude. -/
def preludeValidate : List Decl := [
  -- fn Value.quote(s) = "\"" ++ List.join(List.map(String.chars(s), (c) => …), "") ++ "\""
  fnD "Value.quote" ["s"] (bin .concat (st "\"") (bin .concat
    (call "List.join" [call "List.map" [call "String.chars" [v "s"], lam ["c"] (
      ite (bin .eq (v "c") (st "\"")) (st "\\\"")
        (ite (bin .eq (v "c") (st "\\")) (st "\\\\")
          (ite (bin .eq (v "c") (st "\n")) (st "\\n")
            (ite (bin .eq (v "c") (st "\t")) (st "\\t")
              (ite (bin .eq (v "c") (st "\r")) (st "\\r") (v "c"))))))], st ""])
    (st "\""))),
  -- fn Value.render(v) = match v { … }
  fnD "Value.render" ["v"] (mtch (v "v") [
    (pc "Null" [], st "null"),
    (pc "Bool" [pb "b"], call "show" [v "b"]),
    (pc "Num" [pb "x"], call "show" [v "x"]),
    (pc "Str" [pb "s"], call "Value.quote" [v "s"]),
    (pc "Arr" [pb "items"],
     bin .concat (st "[") (bin .concat
       (call "List.join" [call "List.map" [v "items", v "Value.render"], st ","]) (st "]"))),
    (pc "Obj" [pb "fields"],
     bin .concat (st "{") (bin .concat
       (call "List.join" [
          call "List.map" [v "fields", lam ["f"] (mtch (v "f") [
            (ptup [pb "k", pb "x"], bin .concat (call "Value.quote" [v "k"])
              (bin .concat (st ":") (call "Value.render" [v "x"])))])],
          st ","])
       (st "}")))]),
  -- fn Value.lookup(fields, name) = match fields { [] => None, [(k, x), ...rest] => … }
  fnD "Value.lookup" ["fields", "name"] (mtch (v "fields") [
    (plist [] none, ctorE "None" []),
    (plist [ptup [pb "k", pb "x"]] (some (pb "rest")),
     ite (bin .eq (v "k") (v "name")) (ctorE "Some" [v "x"])
       (call "Value.lookup" [v "rest", v "name"]))]),
  -- fn Lit.text(l) = match l { … }
  fnD "Lit.text" ["l"] (mtch (v "l") [
    (pc "LNum" [pb "x"], call "show" [v "x"]),
    (pc "LStr" [pb "s"], bin .concat (st "'") (bin .concat (v "s") (st "'"))),
    (pc "LBool" [pb "b"], call "show" [v "b"]),
    (pc "LUnit" [], st "()")]),
  -- fn Lit.matches(l, v) = match (l, v) { … }
  fnD "Lit.matches" ["l", "x"] (mtch (tupleE [v "l", v "x"]) [
    (ptup [pc "LNum" [pb "a"], pc "Num" [pb "b"]], bin .eq (v "a") (v "b")),
    (ptup [pc "LStr" [pb "a"], pc "Str" [pb "b"]], bin .eq (v "a") (v "b")),
    (ptup [pc "LBool" [pb "a"], pc "Bool" [pb "b"]], bin .eq (v "a") (v "b")),
    (pw, bo false)]),
  -- fn TypeSpec.expected(spec) = match spec { … }
  fnD "TypeSpec.expected" ["spec"] (mtch (v "spec") [
    (pc "TNumber" [pb "integer", pw],
     ite (v "integer") (st "an integer") (st "a number")),
    (pc "TString" [pw], st "a string"),
    (pc "TBoolean" [], st "a boolean"),
    (pc "TLiteral" [pb "l"], call "Lit.text" [v "l"]),
    (pc "TArray" [pw], st "an array"),
    (pc "TObject" [pw], st "an object"),
    (pc "TOptional" [pb "inner"], call "TypeSpec.expected" [v "inner"]),
    (pc "TUnion" [pb "alts"],
     call "List.join" [call "List.map" [v "alts", v "TypeSpec.expected"], st " or "]),
    (pc "TUnknown" [], st "anything"),
    (pc "TNamed" [pb "name"], v "name")]),
  -- fn Cmp.holds(c, x, m) = match c { … }
  fnD "Cmp.holds" ["c", "x", "m"] (mtch (v "c") [
    (pc "Lt" [], bin .lt (v "x") (v "m")),
    (pc "Le" [], bin .le (v "x") (v "m")),
    (pc "Gt" [], bin .gt (v "x") (v "m")),
    (pc "Ge" [], bin .ge (v "x") (v "m")),
    (pc "Eq" [], bin .eq (v "x") (v "m"))]),
  fnD "Cmp.text" ["c"] (mtch (v "c") [
    (pc "Lt" [], st "<"), (pc "Le" [], st "<="), (pc "Gt" [], st ">"),
    (pc "Ge" [], st ">="), (pc "Eq" [], st "==")]),
  fnD "validate" ["spec", "x"] (call "validateAt" [st "", v "spec", v "x"]),
  fnD "joinPath" ["path", "key"] (ite (bin .eq (v "path") (st "")) (v "key")
    (bin .concat (v "path") (bin .concat (st ".") (v "key")))),
  -- fn validateBounds(path, x, bounds, was) = …
  fnD "validateBounds" ["path", "x", "bounds", "was"] (mtch (v "bounds") [
    (plist [] none, ctorE "Ok" [ctorE "Num" [v "x"]]),
    (plist [ptup [pb "c", pb "m"]] (some (pb "rest")),
     ite (call "Cmp.holds" [v "c", v "x", v "m"])
       (call "validateBounds" [v "path", v "x", v "rest", v "was"])
       (ctorE "Err" [ctorE "TypeError" [v "path",
         bin .concat (st "must be ") (bin .concat (call "Cmp.text" [v "c"])
           (bin .concat (st " ") (bin .concat (call "show" [v "m"])
             (bin .concat (st " (was ") (bin .concat (v "was") (st ")"))))))]]))]),
  -- fn validateLength(path, s, bounds) = …
  fnD "validateLength" ["path", "s", "bounds"] (mtch (v "bounds") [
    (plist [] none, ctorE "Ok" [ctorE "Str" [v "s"]]),
    (plist [ptup [pb "c", pb "m"]] (some (pb "rest")),
     ite (call "Cmp.holds" [v "c", call "String.length" [v "s"], v "m"])
       (call "validateLength" [v "path", v "s", v "rest"])
       (ctorE "Err" [ctorE "TypeError" [v "path",
         bin .concat (st "must have length ") (bin .concat (call "Cmp.text" [v "c"])
           (bin .concat (st " ") (bin .concat (call "show" [v "m"])
             (bin .concat (st " (was ")
               (bin .concat (call "show" [call "String.length" [v "s"]]) (st ")"))))))]]))]),
  -- fn validateItems(path, elem, items, i) = …
  fnD "validateItems" ["path", "elem", "items", "i"] (mtch (v "items") [
    (plist [] none, ctorE "Ok" [ctorE "Null" []]),
    (plist [pb "x"] (some (pb "rest")),
     mtch (call "validateAt" [
       bin .concat (v "path") (bin .concat (st "[")
         (bin .concat (call "show" [v "i"]) (st "]"))), v "elem", v "x"]) [
       (pc "Err" [pb "e"], ctorE "Err" [v "e"]),
       (pc "Ok" [pw], call "validateItems"
         [v "path", v "elem", v "rest", bin .add (v "i") (n 1)])])]),
  -- fn validateFields(path, specs, fields) = …
  fnD "validateFields" ["path", "specs", "fields"] (mtch (v "specs") [
    (plist [] none, ctorE "Ok" [ctorE "Null" []]),
    (plist [ptup [pb "k", pb "sp"]] (some (pb "rest")),
     block [
       .l "here" (call "joinPath" [v "path", v "k"]),
       .l "step" (mtch (call "Value.lookup" [v "fields", v "k"]) [
         (pc "None" [], mtch (v "sp") [
           (pc "TOptional" [pw], ctorE "Ok" [ctorE "Null" []]),
           (pc "TUnknown" [], ctorE "Ok" [ctorE "Null" []]),
           (pw, ctorE "Err" [ctorE "TypeError" [v "here",
             bin .concat (st "must be ") (bin .concat (call "TypeSpec.expected" [v "sp"])
               (st " (was missing)"))]])]),
         (pc "Some" [pb "x"], call "validateAt" [v "here", v "sp", v "x"])]),
       .e (mtch (v "step") [
         (pc "Err" [pb "e"], ctorE "Err" [v "e"]),
         (pc "Ok" [pw], call "validateFields" [v "path", v "rest", v "fields"])])])]),
  -- fn validateAt(path, spec, v) = match spec { … }
  fnD "validateAt" ["path", "spec", "x"] (mtch (v "spec") [
    (pc "TUnknown" [], ctorE "Ok" [v "x"]),
    (pc "TNamed" [pb "name"], ctorE "Err" [ctorE "TypeError" [v "path",
      bin .concat (st "unresolved type ") (v "name")]]),
    (pc "TBoolean" [], mtch (v "x") [
      (pc "Bool" [pw], ctorE "Ok" [v "x"]),
      (pw, ctorE "Err" [ctorE "TypeError" [v "path",
        bin .concat (st "must be a boolean (was ")
          (bin .concat (call "Value.render" [v "x"]) (st ")"))]])]),
    (pc "TNumber" [pb "integer", pb "bounds"], mtch (v "x") [
      (pc "Num" [pb "y"],
       ite (bin .and (v "integer") (notE (call "isInteger" [v "y"])))
         (ctorE "Err" [ctorE "TypeError" [v "path",
           bin .concat (st "must be an integer (was ")
             (bin .concat (call "show" [v "y"]) (st ")"))]])
         (call "validateBounds" [v "path", v "y", v "bounds", call "show" [v "y"]])),
      (pw, ctorE "Err" [ctorE "TypeError" [v "path",
        bin .concat (st "must be ") (bin .concat (call "TypeSpec.expected" [v "spec"])
          (bin .concat (st " (was ")
            (bin .concat (call "Value.render" [v "x"]) (st ")"))))]])]),
    (pc "TString" [pb "bounds"], mtch (v "x") [
      (pc "Str" [pb "s"], call "validateLength" [v "path", v "s", v "bounds"]),
      (pw, ctorE "Err" [ctorE "TypeError" [v "path",
        bin .concat (st "must be a string (was ")
          (bin .concat (call "Value.render" [v "x"]) (st ")"))]])]),
    (pc "TLiteral" [pb "l"],
     ite (call "Lit.matches" [v "l", v "x"]) (ctorE "Ok" [v "x"])
       (ctorE "Err" [ctorE "TypeError" [v "path",
         bin .concat (st "must be ") (bin .concat (call "Lit.text" [v "l"])
           (bin .concat (st " (was ")
             (bin .concat (call "Value.render" [v "x"]) (st ")"))))]])),
    (pc "TArray" [pb "elem"], mtch (v "x") [
      (pc "Arr" [pb "items"], mtch (call "validateItems" [v "path", v "elem", v "items", n 0]) [
        (pc "Err" [pb "e"], ctorE "Err" [v "e"]),
        (pc "Ok" [pw], ctorE "Ok" [v "x"])]),
      (pw, ctorE "Err" [ctorE "TypeError" [v "path",
        bin .concat (st "must be an array (was ")
          (bin .concat (call "Value.render" [v "x"]) (st ")"))]])]),
    (pc "TObject" [pb "specs"], mtch (v "x") [
      (pc "Obj" [pb "fields"], mtch (call "validateFields" [v "path", v "specs", v "fields"]) [
        (pc "Err" [pb "e"], ctorE "Err" [v "e"]),
        (pc "Ok" [pw], ctorE "Ok" [v "x"])]),
      (pw, ctorE "Err" [ctorE "TypeError" [v "path",
        bin .concat (st "must be an object (was ")
          (bin .concat (call "Value.render" [v "x"]) (st ")"))]])]),
    (pc "TOptional" [pb "inner"], mtch (v "x") [
      (pc "Null" [], ctorE "Ok" [v "x"]),
      (pw, call "validateAt" [v "path", v "inner", v "x"])]),
    (pc "TUnion" [pb "alts"],
     ite (call "List.any" [v "alts", lam ["a"]
           (call "Result.isOk" [call "validateAt" [v "path", v "a", v "x"]])])
       (ctorE "Ok" [v "x"])
       (ctorE "Err" [ctorE "TypeError" [v "path",
         bin .concat (st "must be ") (bin .concat (call "TypeSpec.expected" [v "spec"])
           (bin .concat (st " (was ")
             (bin .concat (call "Value.render" [v "x"]) (st ")"))))]]))])
]

def prelude : List Decl := preludeData ++ preludeCore

/-! ## 1 — `show`, operators, and the shape of values -/

def test_show (r : Ref) : IO Unit := do
  let e (x : Expr) : IO String := evalStr prelude x
  checkEq r "show: number integral" (← e (call "show" [n 13.5])) "13.5"
  checkEq r "show: string at top level" (← e (call "show" [st "hi"])) "hi"
  checkEq r "show: string inside a list"
    (← e (call "show" [listE [st "a", st "b"]])) "[\"a\", \"b\"]"
  checkEq r "show: tuple"
    (← e (call "show" [tupleE [n 1, st "two", bo true]])) "(1, \"two\", true)"
  checkEq r "show: record in name order"
    (← e (call "show" [recE [("b", st "x"), ("a", n 1)]])) "{a: 1, b: \"x\"}"
  checkEq r "show: nullary constructor" (← e (call "show" [ctorE "None" []])) "None"
  checkEq r "show: constructor" (← e (call "show" [ctorE "Some" [n 3]])) "Some(3)"
  checkEq r "show: unit" (← e (call "show" [un])) "()"
  checkEq r "show: function" (← e (call "show" [lam ["x"] (v "x")])) "<fn>"
  checkEq r "show: empty list" (← e (call "show" [listE []])) "[]"
  checkEq r "show: escapes inside a structure"
    (← e (call "show" [listE [st "a\"b\nc"]])) "[\"a\\\"b\\nc\"]"
  -- the deep value of types.out's last line, as a value
  checkEq r "show: nested tuples and lists (types.out spec line)"
    (← e (call "show" [ctorE "TObject" [listE [
        tupleE [st "age", ctorE "TNumber" [bo true, listE [
          tupleE [ctorE "Ge" [], n 0], tupleE [ctorE "Le" [], n 150]]]],
        tupleE [st "email", ctorE "TOptional" [ctorE "TString" [listE []]]],
        tupleE [st "name", ctorE "TString" [listE [tupleE [ctorE "Ge" [], n 1]]]],
        tupleE [st "role", ctorE "TUnion" [listE [
          ctorE "TLiteral" [ctorE "LStr" [st "admin"]],
          ctorE "TLiteral" [ctorE "LStr" [st "member"]]]]],
        tupleE [st "tags", ctorE "TArray" [ctorE "TString" [listE []]]]]]]))
    "TObject([(\"age\", TNumber(true, [(Ge, 0), (Le, 150)])), (\"email\", TOptional(TString([]))), (\"name\", TString([(Ge, 1)])), (\"role\", TUnion([TLiteral(LStr(\"admin\")), TLiteral(LStr(\"member\"))])), (\"tags\", TArray(TString([])))])"

def test_operators (r : Ref) : IO Unit := do
  let e (x : Expr) : IO String := evalStr prelude x
  let sh (x : Expr) : IO String := evalStr prelude (call "show" [x])
  checkEq r "3 * 4.5" (← sh (bin .mul (n 3) (n 4.5))) "13.5"
  checkEq r "3 / 2" (← sh (bin .div (n 3) (n 2))) "1.5"
  checkEq r "0.1 + 0.2" (← sh (bin .add (n 0.1) (n 0.2))) "0.30000000000000004"
  checkEq r "1 / 3" (← sh (bin .div (n 1) (n 3))) "0.3333333333333333"
  checkEq r "1 / 0 is inf" (← sh (bin .div (n 1) (n 0))) "inf"
  checkEq r "-1 / 0 is -inf" (← sh (bin .div (n (-1)) (n 0))) "-inf"
  checkEq r "0 / 0 is NaN" (← sh (bin .div (n 0) (n 0))) "NaN"
  checkEq r "7 % 3" (← sh (bin .mod (n 7) (n 3))) "1"
  checkEq r "-7 % 3 keeps the dividend's sign" (← sh (bin .mod (n (-7)) (n 3))) "-1"
  checkEq r "7 % -3" (← sh (bin .mod (n 7) (n (-3)))) "1"
  checkEq r "unary minus" (← sh (neg (n 3))) "-3"
  checkEq r "not" (← sh (notE (bo true))) "false"
  checkEq r "string ++" (← e (bin .concat (st "a") (st "b"))) "ab"
  checkEq r "list ++" (← sh (bin .concat (listE [n 1]) (listE [n 2]))) "[1, 2]"
  checkEq r "== on constructors"
    (← sh (bin .eq (ctorE "Some" [n 1]) (ctorE "Some" [n 1]))) "true"
  checkEq r "!= on constructors"
    (← sh (bin .ne (ctorE "Some" [n 1]) (ctorE "None" []))) "true"
  checkEq r "== on records ignores literal order"
    (← sh (bin .eq (recE [("a", n 1), ("b", n 2)]) (recE [("b", n 2), ("a", n 1)]))) "true"
  checkEq r "NaN != NaN"
    (← sh (bin .eq (bin .div (n 0) (n 0)) (bin .div (n 0) (n 0)))) "false"
  checkEq r "functions are never equal"
    (← sh (bin .eq (lam ["x"] (v "x")) (lam ["x"] (v "x")))) "false"
  checkEq r "< on strings is code-point order" (← sh (bin .lt (st "apple") (st "banana"))) "true"
  checkEq r "<= on strings" (← sh (bin .le (st "b") (st "a"))) "false"
  checkEq r ">= on numbers" (← sh (bin .ge (n 2) (n 2))) "true"
  checkEq r "&& short-circuits: the right side is never evaluated"
    (← sh (bin .and (bo false) (call "fail" [st "boom"]))) "false"
  checkEq r "|| short-circuits"
    (← sh (bin .or (bo true) (call "fail" [st "boom"]))) "true"
  checkEq r "&& evaluates the right side when it must"
    (← sh (bin .and (bo true) (bo false))) "false"
  checkEq r "++ on mixed operands is an error"
    (← e (bin .concat (st "a") (n 1))) "!++: expected two strings or two lists, got a and 1"
  checkEq r "< on mixed operands is an error"
    (← e (bin .lt (st "a") (n 1)))
    "!<: expected two numbers or two strings, got a and 1"

/-! ## 2 — every row of Builtins.lean -/

def test_builtins (r : Ref) : IO Unit := do
  let sh (x : Expr) : IO String := evalStr prelude (call "show" [x])
  let e (x : Expr) : IO String := evalStr prelude x
  -- I/O and failure
  checkEq r "print returns unit" (← sh (call "print" [st "x"])) "()"
  checkEq r "fail" (← e (call "fail" [st "boom"])) "!error: boom"
  -- numbers
  checkEq r "toNumber(\"42\")" (← sh (call "toNumber" [st "42"])) "Some(42)"
  checkEq r "toNumber(\" -3.5 \")" (← sh (call "toNumber" [st "  -3.5  "])) "Some(-3.5)"
  checkEq r "toNumber(\"1e3\")" (← sh (call "toNumber" [st "1e3"])) "Some(1000)"
  checkEq r "toNumber(\"forty-two\")" (← sh (call "toNumber" [st "forty-two"])) "None"
  checkEq r "floor" (← sh (call "floor" [n 2.7])) "2"
  checkEq r "floor of a negative" (← sh (call "floor" [n (-2.1)])) "-3"
  checkEq r "ceil" (← sh (call "ceil" [n 2.1])) "3"
  checkEq r "round half away from zero" (← sh (call "round" [n 2.5])) "3"
  checkEq r "round half away from zero, negative" (← sh (call "round" [n (-2.5)])) "-3"
  checkEq r "sqrt" (← sh (call "sqrt" [n 9])) "3"
  checkEq r "abs" (← sh (call "abs" [n (-3.5)])) "3.5"
  checkEq r "min" (← sh (call "min" [n 2, n 3])) "2"
  checkEq r "max" (← sh (call "max" [n 2, n 3])) "3"
  checkEq r "isInteger" (← sh (call "isInteger" [n 40])) "true"
  checkEq r "isInteger of 40.5" (← sh (call "isInteger" [n 40.5])) "false"
  -- strings
  checkEq r "String.length counts scalar values"
    (← sh (call "String.length" [st "héllo"])) "5"
  checkEq r "String.charAt" (← e (call "String.charAt" [st "héllo", n 1])) "é"
  checkEq r "String.charAt out of range" (← e (call "String.charAt" [st "abc", n 9])) ""
  checkEq r "String.charAt with a negative index" (← e (call "String.charAt" [st "abc", n (-1)])) ""
  checkEq r "String.slice" (← e (call "String.slice" [st "héllo", n 1, n 3])) "él"
  checkEq r "String.slice clamps" (← e (call "String.slice" [st "abc", n 2, n 99])) "c"
  checkEq r "String.codeAt" (← sh (call "String.codeAt" [st "A", n 0])) "65"
  checkEq r "String.codeAt out of range" (← sh (call "String.codeAt" [st "A", n 4])) "-1"
  checkEq r "String.fromCode" (← e (call "String.fromCode" [n 233])) "é"
  checkEq r "String.fromCode of a surrogate" (← e (call "String.fromCode" [n 55296])) ""
  checkEq r "String.trim" (← e (call "String.trim" [st "  x y  "])) "x y"
  checkEq r "String.toUpper" (← e (call "String.toUpper" [st "abc"])) "ABC"
  checkEq r "String.toLower" (← e (call "String.toLower" [st "ABC"])) "abc"
  checkEq r "String.split"
    (← sh (call "String.split" [st "a,b,,c", st ","])) "[\"a\", \"b\", \"\", \"c\"]"
  checkEq r "String.split on an empty separator"
    (← sh (call "String.split" [st "abc", st ""])) "[\"a\", \"b\", \"c\"]"
  checkEq r "String.split of an empty string"
    (← sh (call "String.split" [st "", st ","])) "[\"\"]"
  checkEq r "String.contains" (← sh (call "String.contains" [st "hello", st "ell"])) "true"
  checkEq r "String.startsWith" (← sh (call "String.startsWith" [st "hello", st "he"])) "true"
  checkEq r "String.replace replaces every occurrence"
    (← e (call "String.replace" [st "a-b-c", st "-", st "+"])) "a+b+c"
  checkEq r "String.chars" (← sh (call "String.chars" [st "ab"])) "[\"a\", \"b\"]"
  checkEq r "String.repeat" (← e (call "String.repeat" [st "ab", n 3])) "ababab"
  checkEq r "String.repeat with a negative count" (← e (call "String.repeat" [st "ab", n (-2)])) ""
  -- lists
  checkEq r "List.length" (← sh (call "List.length" [listE [n 1, n 2]])) "2"
  checkEq r "List.get" (← sh (call "List.get" [listE [n 1, n 2], n 1])) "Some(2)"
  checkEq r "List.get out of range" (← sh (call "List.get" [listE [n 1], n 5])) "None"
  checkEq r "List.get with a negative index" (← sh (call "List.get" [listE [n 1], n (-1)])) "None"
  checkEq r "List.map"
    (← sh (call "List.map" [listE [n 1, n 2, n 3], lam ["x"] (bin .mul (v "x") (v "x"))]))
    "[1, 4, 9]"
  checkEq r "List.filter"
    (← sh (call "List.filter" [listE [n 1, n 2, n 3, n 4],
      lam ["x"] (bin .eq (bin .mod (v "x") (n 2)) (n 0))])) "[2, 4]"
  checkEq r "List.foldl"
    (← sh (call "List.foldl" [listE [n 1, n 2, n 3], n 0,
      lam ["a", "x"] (bin .add (v "a") (v "x"))])) "6"
  checkEq r "List.foldl folds from the left"
    (← e (call "List.foldl" [listE [st "a", st "b"], st "",
      lam ["a", "x"] (bin .concat (v "a") (v "x"))])) "ab"
  checkEq r "List.reverse" (← sh (call "List.reverse" [listE [n 1, n 2]])) "[2, 1]"
  checkEq r "List.take" (← sh (call "List.take" [listE [n 1, n 2, n 3], n 2])) "[1, 2]"
  checkEq r "List.take beyond the end" (← sh (call "List.take" [listE [n 1], n 9])) "[1]"
  checkEq r "List.drop" (← sh (call "List.drop" [listE [n 1, n 2, n 3], n 2])) "[3]"
  checkEq r "List.range" (← sh (call "List.range" [n 0, n 5])) "[0, 1, 2, 3, 4]"
  checkEq r "List.range is empty when the end is not after the start"
    (← sh (call "List.range" [n 5, n 5])) "[]"
  checkEq r "List.range from a negative start" (← sh (call "List.range" [n (-2), n 1])) "[-2, -1, 0]"
  -- compile-time helpers
  let g1 ← e (call "gensym" [st "t"])
  let g2 ← e (call "gensym" [st "t"])
  check r s!"gensym is fresh each time ({g1}, {g2})" (g1 != g2)
  check r s!"gensym is marked ({g1})" (isGensymName g1)
  checkEq r "Expr.render of a reified tree prints its source"
    (← e (call "Expr.render" [ctorE "Const" [ctorE "LNum" [n 1]]])) "1"
  checkEq r "Expr.render on a value that is not syntax"
    (← e (call "Expr.render" [n 1])) "!reflect: not an Expr: 1"
  -- partial application of a builtin
  checkEq r "a builtin is a value and applies partially"
    (← sh (appE (appE (v "max") [n 2]) [n 7])) "7"
  checkEq r "a builtin used as a function value"
    (← sh (call "List.map" [listE [n 1.5, n 2.5], v "floor"])) "[1, 2]"

/-! ## 3 — patterns -/

def test_patterns (r : Ref) : IO Unit := do
  let sh (x : Expr) : IO String := evalStr prelude (call "show" [x])
  let e (x : Expr) : IO String := evalStr prelude x
  checkEq r "wildcard" (← sh (mtch (n 1) [(pw, st "any")])) "any"
  checkEq r "binder" (← sh (mtch (n 7) [(pb "x", v "x")])) "7"
  checkEq r "literal, first arm wins"
    (← sh (mtch (n 2) [(pn 1, st "one"), (pn 2, st "two"), (pw, st "other")])) "two"
  checkEq r "string literal"
    (← sh (mtch (st "b") [(ps "a", n 1), (ps "b", n 2)])) "2"
  checkEq r "constructor with arguments"
    (← sh (mtch (ctorE "Some" [n 3]) [(pc "None" [], n 0), (pc "Some" [pb "x"], v "x")])) "3"
  checkEq r "tuple"
    (← sh (mtch (tupleE [n 1, n 2]) [(ptup [pb "a", pb "b"], bin .add (v "a") (v "b"))])) "3"
  checkEq r "record matches a record with at least these fields"
    (← sh (mtch (recE [("a", n 1), ("b", n 2)]) [(prec [("b", pb "x")], v "x")])) "2"
  checkEq r "record pattern fails on a missing field"
    (← e (mtch (recE [("a", n 1)]) [(prec [("z", pb "x")], v "x")]))
    "!match: no arm matched {a: 1}"
  checkEq r "empty list"
    (← sh (mtch (listE []) [(plist [] none, st "empty"), (pw, st "more")])) "empty"
  checkEq r "exactly one element"
    (← sh (mtch (listE [n 1]) [(plist [pb "x"] none, v "x"), (pw, n 0)])) "1"
  checkEq r "list with a rest"
    (← sh (mtch (listE [n 1, n 2, n 3])
      [(plist [pb "x"] (some (pb "rest")), tupleE [v "x", v "rest"])])) "(1, [2, 3])"
  checkEq r "a rest pattern matches the exact length too"
    (← sh (mtch (listE [n 1]) [(plist [pb "x"] (some (pb "rest")), v "rest")])) "[]"
  checkEq r "a fixed-length list pattern does not match a longer list"
    (← sh (mtch (listE [n 1, n 2]) [(plist [pb "x"] none, st "one"), (pw, st "other")])) "other"
  checkEq r "nested patterns"
    (← sh (mtch (listE [tupleE [n 1, ctorE "Some" [n 2]]])
      [(plist [ptup [pb "a", pc "Some" [pb "b"]]] none, bin .add (v "a") (v "b"))])) "3"
  checkEq r "no arm matches"
    (← e (mtch (n 9) [(pn 1, n 1)])) "!match: no arm matched 9"

/-! ## 4 — scope, closures, recursion -/

def test_scope (r : Ref) : IO Unit := do
  let sh (x : Expr) : IO String := evalStr prelude (call "show" [x])
  let e (x : Expr) : IO String := evalStr prelude x
  checkEq r "let binds over the rest"
    (← sh (block [.l "x" (n 1), .e (bin .add (v "x") (n 2))])) "3"
  checkEq r "let shadows"
    (← sh (block [.l "x" (n 1), .l "x" (n 2), .e (v "x")])) "2"
  checkEq r "a lambda closes over its environment"
    (← sh (block [.l "k" (n 10), .l "f" (lam ["x"] (bin .add (v "x") (v "k"))),
                  .l "k" (n 99), .e (appE (v "f") [n 1])])) "11"
  checkEq r "a block ending in a let is unit"
    (← sh (block [.e (n 1), .l "x" (n 2)])) "()"
  checkEq r "let is not recursive"
    (← e (block [.l "f" (lam ["x"] (appE (v "f") [v "x"])), .e (appE (v "f") [n 1])]))
    "!unbound variable `f`"
  checkEq r "arity mismatch on a closure"
    (← e (appE (lam ["x"] (v "x")) [n 1, n 2]))
    "!a function of 1 parameter(s) applied to 2 argument(s)"
  checkEq r "calling a non-function" (← e (appE (n 1) [n 2])) "!cannot call 1"
  checkEq r "unbound variable" (← e (v "nope")) "!unbound variable `nope`"
  checkEq r "field access on a record" (← sh (fld (recE [("a", n 1)]) "a")) "1"
  checkEq r "field access on a missing field"
    (← e (fld (recE [("a", n 1)]) "b")) "!field `b`: no such field in {a: 1}"
  checkEq r "field access on a non-record" (← e (fld (n 1) "b")) "!field `b`: not a record: 1"
  -- mutual recursion between top-level functions
  let evenOdd : List Decl := prelude ++ [
    fnD "isEven" ["k"] (ite (bin .eq (v "k") (n 0)) (bo true)
      (call "isOdd" [bin .sub (v "k") (n 1)])),
    fnD "isOdd" ["k"] (ite (bin .eq (v "k") (n 0)) (bo false)
      (call "isEven" [bin .sub (v "k") (n 1)]))]
  checkEq r "mutual recursion between globals"
    (← evalStr evenOdd (call "show" [call "isEven" [n 10]])) "true"
  -- a val may refer to an earlier val and to any fn
  let vals : List Decl := prelude ++ [
    fnD "twice" ["x"] (bin .mul (v "x") (n 2)),
    valD "a" (n 5),
    valD "b" (call "twice" [v "a"])]
  checkEq r "a val sees earlier vals and any fn"
    (← evalStr vals (call "show" [v "b"])) "10"
  let badVals : List Decl := prelude ++ [valD "a" (v "b"), valD "b" (n 1)]
  checkEq r "a val cannot see a later val"
    (← evalStr badVals (call "show" [v "a"])) "!let a: unbound variable `b`"
  -- method syntax, resolved dynamically
  checkEq r "method syntax on a list"
    (← sh (meth (listE [n 1, n 2]) "map" [lam ["x"] (bin .mul (v "x") (n 2))])) "[2, 4]"
  checkEq r "method syntax on a string"
    (← sh (meth (st "héllo") "length" [])) "5"
  checkEq r "method syntax on a constructor's data type"
    (← sh (meth (ctorE "Some" [n 1]) "unwrapOr" [n 0])) "1"
  checkEq r "method syntax on a record field of function type"
    (← sh (meth (recE [("f", lam ["x"] (bin .add (v "x") (n 1)))]) "f" [n 1])) "2"
  checkEq r "an unknown method"
    (← e (meth (listE []) "nope" [])) "!no method `nope` on List"
  checkEq r "an annotation is transparent to the evaluator"
    (← sh (.annot (bin .add (n 1) (n 2)) (.named "number" []))) "3"
  checkEq r "seq evaluates both and keeps the second"
    (← sh (.seq (call "print" [st ""]) (n 7))) "7"
  checkEq r "a splice outside a quote" (← e (spl (n 1))) "!`$` splice outside a quote"
  checkEq r "an escape outside a quote" (← e (esc (n 1))) "!escape() outside a quote"
  checkEq r "a builtin shown as a value" (← e (call "show" [v "print"])) "<fn>"
  checkEq r "an unknown constructor" (← e (ctorE "Nope" [])) "!unknown constructor `Nope`"
  checkEq r "a constructor applied to the wrong number of arguments"
    (← e (ctorE "Some" [n 1, n 2])) "!constructor `Some`: expected 1 argument(s), got 2"
  checkEq r "a bare constructor is the function that builds it"
    (← sh (call "List.map" [listE [n 1, n 2], v "Some"])) "[Some(1), Some(2)]"
  checkEq r "min with NaN propagates, as in JavaScript" (← sh (call "min" [bin .div (n 0) (n 0), n 3])) "NaN"
  checkEq r "max with NaN propagates, as in JavaScript" (← sh (call "max" [n 3, bin .div (n 0) (n 0)])) "NaN"
  checkEq r "if without a boolean condition"
    (← e (ite (n 1) (n 2) (n 3))) "!if: condition must be a boolean, got 1"

/-! ## 5 — `reify` / `reflect` -/

/-- The law: `reflect (reify e) = .ok e`. -/
def roundTrips (e : Expr) : Bool :=
  match reflect (reify e) with
  | .ok e' => e' == e
  | .error _ => false

def test_homoiconicity (r : Ref) : IO Unit := do
  let sh (x : Expr) : IO String := evalStr prelude (call "show" [x])
  -- the exact byte string of macros.out line 8
  checkEq r "show(quote { 1 + 2 * 3 }) is macros.out line 8"
    (← sh (quo (bin .add (n 1) (bin .mul (n 2) (n 3)))))
    "BinOp(\"+\", Const(LNum(1)), BinOp(\"*\", Const(LNum(2)), Const(LNum(3))))"
  checkEq r "a quote evaluated at run time marks nothing"
    (← sh (quo (v "x"))) "Var(\"x\")"
  checkEq r "reify of a pattern"
    (← sh (quo (mtch (v "x") [(plist [pb "a"] (some pw), n 1)])))
    "Match(Var(\"x\"), [(PList([PBind(\"a\")], Some(PWild)), Const(LNum(1)))])"
  -- reflect failures
  checkEq r "reflect of a number"
    (← evalStr prelude (call "Expr.render" [n 1])) "!reflect: not an Expr: 1"
  checkEq r "reflect of a bad literal"
    (← evalStr prelude (call "Expr.render" [ctorE "Const" [n 1]]))
    "!reflect: not a Lit: 1"
  checkEq r "reflect of an unknown operator"
    (← evalStr prelude (call "Expr.render"
      [ctorE "BinOp" [st "@@", ctorE "Const" [ctorE "LNum" [n 1]],
                      ctorE "Const" [ctorE "LNum" [n 1]]]]))
    "!reflect: not a binary operator: @@"
  -- the law, over every constructor
  check r "reflect ∘ reify = id on every annotation-free tree of the corpus"
    ((corpus.filter (fun e => match e with | .annot .. => false | _ => true)).all roundTrips)
  check r "an annotation is the one node reify drops"
    (match reflect (reify (.annot (.var "x") (.named "number" []))) with
     | .ok e => e == Expr.var "x"
     | .error _ => false)
  check r "the corpus covers all 20 Expr constructors"
    ((corpus.map exprTag).eraseDups.length == 20)
  check r "the corpus covers all 7 Pattern constructors"
    ((corpusPatterns.map patTag).eraseDups.length == 7)
  check r "the corpus covers all 4 Lit constructors"
    ((corpus.filterMap (fun e => match e with | .lit l => some (litTag l) | _ => none)).eraseDups.length == 4)
where
  exprTag : Expr → String
    | .lit _ => "lit" | .var _ => "var" | .lam .. => "lam" | .app .. => "app"
    | .let_ .. => "let_" | .if_ .. => "if_" | .match_ .. => "match_"
    | .record _ => "record" | .field .. => "field" | .list _ => "list"
    | .tuple _ => "tuple" | .binop .. => "binop" | .unop .. => "unop"
    | .ctor .. => "ctor" | .quote _ => "quote" | .splice _ => "splice"
    | .escape _ => "escape" | .macroCall .. => "macroCall" | .annot .. => "annot"
    | .seq .. => "seq"
  litTag : Lit → String
    | .num _ => "num" | .str _ => "str" | .bool _ => "bool" | .unit => "unit"
  patTag : Pattern → String
    | .wild => "wild" | .bind _ => "bind" | .lit _ => "lit" | .ctor .. => "ctor"
    | .record _ => "record" | .tuple _ => "tuple" | .list .. => "list"
  corpusPatterns : List Pattern :=
    corpus.flatMap (fun e => match e with
      | .match_ _ arms => arms.map (·.1)
      | _ => [])
  corpus : List Expr := [
    .lit (.num 1), .lit (.str "s"), .lit (.bool true), .lit .unit,
    .var "x",
    .lam ["a", "b"] (.var "a"),
    .app (.var "f") [.var "a", .lit (.num 1)],
    .let_ "x" none (.lit (.num 1)) (.var "x"),
    .if_ (.lit (.bool true)) (.lit (.num 1)) (.lit (.num 2)),
    .match_ (.var "x") [
      (.wild, .lit (.num 0)),
      (.bind "y", .var "y"),
      (.lit (.num 1), .lit (.num 1)),
      (.ctor "Some" [.bind "z"], .var "z"),
      (.record [("a", .wild)], .lit (.num 2)),
      (.tuple [.bind "p", .wild], .var "p"),
      (.list [.bind "h"] (some (.bind "t")), .var "t"),
      (.list [] none, .lit (.num 3))],
    .record [("a", .lit (.num 1)), ("b", .var "x")],
    .field (.var "p") "name",
    .list [.lit (.num 1), .lit (.num 2)],
    .tuple [.lit (.num 1), .lit (.str "a")],
    .binop .add (.lit (.num 1)) (.lit (.num 2)),
    .unop .not (.lit (.bool false)),
    .ctor "Circle" [.lit (.num 1.5)],
    .quote (.var "x"),
    .splice (.var "x"),
    .escape (.var "x"),
    .macroCall "m" [.var "x"],
    .annot (.var "x") (.named "number" []),
    .seq (.lit (.num 1)) (.lit (.num 2))]

/-! ## 6 — hygiene and expansion, mirroring `examples/macros.cat` -/

def macroDecls : List Decl := [
  -- macro unless(cond, body) = quote { if !$cond { $body } else { () } }
  macroD "unless" ["cond", "body"] (quo (ite (notE (spl (v "cond"))) (spl (v "body")) un)),
  -- macro or2(a, b) = quote { let t = $a; if t { t } else { $b } }
  macroD "or2" ["a", "b"] (quo (block [
    .l "t" (spl (v "a")),
    .e (ite (v "t") (v "t") (spl (v "b")))])),
  -- macro twice(e) = quote { $e + $e }
  macroD "twice" ["e"] (quo (bin .add (spl (v "e")) (spl (v "e")))),
  -- macro trace(e) = quote { print($(Const(LStr(Expr.render(e)))) ++ " = " ++ show($e)) }
  macroD "trace" ["e"] (quo (call "print" [bin .concat
    (spl (ctorE "Const" [ctorE "LStr" [call "Expr.render" [v "e"]]]))
    (bin .concat (st " = ") (call "show" [spl (v "e")]))])),
  -- fn helper(n) = n * 10 ; macro tenfold(e) = quote { helper($e) }
  fnD "helper" ["k"] (bin .mul (v "k") (n 10)),
  macroD "tenfold" ["e"] (quo (call "helper" [spl (v "e")]))
]

def test_macros_example (r : Ref) : IO Unit := do
  let ds := prelude ++ macroDecls ++ [
    fnD "main" [] (block [
      .l "t" (bo true),
      .e (call "print" [call "show" [mac "or2" [bo false, v "t"]]]),
      .e (mac "unless" [bin .gt (n 1) (n 2), call "print" [st "one is not greater than two"]]),
      .e (call "print" [call "show" [mac "twice" [bin .mul (n 3) (n 4)]]]),
      .e (mac "trace" [meth (call "List.range" [n 0, n 5]) "map"
            [lam ["k"] (bin .mul (v "k") (v "k"))]]),
      .l "helper" (lam ["k"] (bin .mul (v "k") (n 1000))),
      .e (call "print" [call "show" [mac "tenfold" [n 4]]]),
      .e (call "print" [call "show" [appE (v "helper") [n 4]]]),
      .l "e" (quo (bin .add (n 1) (bin .mul (n 2) (n 3)))),
      .e (call "print" [call "Expr.render" [v "e"]]),
      .e (call "print" [call "show" [v "e"]]),
      .e (mtch (v "e") [
        (pc "BinOp" [pb "op", pb "l", pb "rr"],
         call "print" [bin .concat (v "op") (bin .concat (st " of ")
           (bin .concat (call "Expr.render" [v "l"]) (bin .concat (st " and ")
             (call "Expr.render" [v "rr"]))))]),
        (pw, call "print" [st "not a binop"])]),
      .l "built" (ctorE "App" [ctorE "Var" [st "greet"], listE [ctorE "Const" [ctorE "LStr" [st "world"]]]]),
      .e (call "print" [call "Expr.render" [v "built"]])])]
  -- examples/macros.out, byte for byte, through the real Expr.render.
  checkEq r "examples/macros.cat" (← runStr ds) (lines [
    "true",
    "one is not greater than two",
    "24",
    "List.range(0, 5).map((k) => k * k) = [0, 1, 4, 9, 16]",
    "40",
    "4000",
    "1 + 2 * 3",
    "BinOp(\"+\", Const(LNum(1)), BinOp(\"*\", Const(LNum(2)), Const(LNum(3))))",
    "+ of 1 and 2 * 3",
    "greet(\"world\")"])

def test_hygiene (r : Ref) : IO Unit := do
  -- (a) a binder the macro introduces cannot capture the caller's
  let a := prelude ++ macroDecls ++ [fnD "main" [] (block [
    .l "t" (bo true),
    .e (call "print" [call "show" [mac "or2" [bo false, v "t"]]])])]
  checkEq r "hygiene (a): a macro's `let t` does not capture the caller's `t`"
    (← runStr a) "true\n"
  -- … and the expansion is visibly renamed
  match ← expandProgram ⟨a⟩ with
  | .error msg => fail r s!"hygiene (a): expansion failed: {msg}"
  | .ok p =>
    let mainBody := p.decls.filterMap (fun d => match d with
      | .fn "main" _ _ _ body => some body | _ => none)
    check r "hygiene (a): the introduced binder keeps its mark"
      (mainBody.any (fun b => ((toString (repr b)).splitOn "t#1").length > 1))
  -- (b) a global the macro names is not captured by the caller's local
  let b := prelude ++ macroDecls ++ [fnD "main" [] (block [
    .l "helper" (lam ["k"] (bin .mul (v "k") (n 1000))),
    .e (call "print" [call "show" [mac "tenfold" [n 4]]]),
    .e (call "print" [call "show" [appE (v "helper") [n 4]]])])]
  checkEq r "hygiene (b): the macro gets the global, the caller keeps its local"
    (← runStr b) (lines ["40", "4000"])
  -- (b') with no local of that name, the mark is simply dropped
  let b' := prelude ++ macroDecls ++ [fnD "main" []
    (call "print" [call "show" [mac "tenfold" [n 4]]])]
  checkEq r "hygiene (b'): an unshadowed global reference works too"
    (← runStr b') "40\n"
  -- (c) arguments are syntax: `3 * 4` is spliced twice, not evaluated once
  let c := prelude ++ macroDecls ++ [fnD "main" []
    (call "print" [call "show" [mac "twice" [bin .mul (n 3) (n 4)]]])]
  checkEq r "hygiene (c): @twice(3 * 4) is 24, not 12" (← runStr c) "24\n"
  -- (d) @unless with a unit else branch
  let d := prelude ++ macroDecls ++ [fnD "main" [] (block [
    .e (mac "unless" [bin .gt (n 1) (n 2), call "print" [st "not greater"]]),
    .e (mac "unless" [bin .lt (n 1) (n 2), call "print" [st "never printed"]])])]
  checkEq r "hygiene (d): @unless" (← runStr d) "not greater\n"
  -- (e) a macro that pattern-matches its argument's syntax at expansion time
  let e := prelude ++ [
    macroD "flip" ["e"] (mtch (v "e") [
      (pc "BinOp" [pb "op", pb "l", pb "rr"], ctorE "BinOp" [v "op", v "rr", v "l"]),
      (pw, v "e")]),
    fnD "main" [] (block [
      .e (call "print" [call "show" [mac "flip" [bin .sub (n 1) (n 2)]]]),
      .e (call "print" [call "show" [mac "flip" [n 7]]])])]
  checkEq r "hygiene (e): a macro reads its argument as data"
    (← runStr e) (lines ["1", "7"])
  -- (f) escape() captures on purpose
  let f := prelude ++ [
    macroD "withIt" ["body"] (quo (esc (block [.l "it" (n 42), .e (spl (v "body"))]))),
    fnD "main" [] (call "print" [call "show" [mac "withIt" [bin .add (v "it") (n 1)]]])]
  checkEq r "hygiene (f): escape() lets an anaphoric macro capture"
    (← runStr f) "43\n"
  -- … and without the escape the same macro is an error, because `it` is the
  -- caller's free variable and the macro's binder is marked
  let f' := prelude ++ [
    macroD "withIt" ["body"] (quo (block [.l "it" (n 42), .e (spl (v "body"))])),
    fnD "main" [] (call "print" [call "show" [mac "withIt" [bin .add (v "it") (n 1)]]])]
  checkEq r "hygiene (f'): without escape() the caller's `it` is not captured"
    (← runStr f') "!unbound variable `it`"
  -- (g) an identifier the macro introduces that names no global is an error,
  -- even when the call site has a local of that name
  let g := prelude ++ [
    macroD "bad" [] (quo (bin .add (v "notAGlobal") (n 1))),
    fnD "main" [] (block [
      .l "notAGlobal" (n 5),
      .e (call "print" [call "show" [mac "bad" []]])])]
  checkEq r "hygiene (g): a macro's free identifier cannot capture a caller's local"
    (← runStr g) "!macro @bad: macro-introduced identifier `notAGlobal` is unbound"
  -- (h) fuel
  let h := prelude ++ [
    macroD "forever" ["e"] (quo (mac "forever" [spl (v "e")])),
    fnD "main" [] (call "print" [call "show" [mac "forever" [n 1]]])]
  checkEq r "hygiene (h): expansion fuel is bounded and names the macro"
    (← runStr h) "!macro expansion: fuel of 1000 exhausted while expanding @forever"

def test_expansion (r : Ref) : IO Unit := do
  -- expansion repeats: a macro's output may contain another macro call
  let nested := prelude ++ [
    macroD "inner" ["e"] (quo (bin .add (spl (v "e")) (n 1))),
    macroD "outer" ["e"] (quo (bin .mul (mac "inner" [spl (v "e")]) (n 2))),
    fnD "main" [] (call "print" [call "show" [mac "outer" [n 3]]])]
  checkEq r "expansion repeats until no macro call remains" (← runStr nested) "8\n"
  -- macro bodies are expanded before they run
  -- `@lnum(7)` expands to the EXPRESSION `Const(LNum(7))`, so `seven`'s body,
  -- once expanded, is an expression whose value is syntax — which is what a
  -- macro body must return. Without phase A, `@lnum` would reach the evaluator.
  let bodies := prelude ++ [
    macroD "lnum" ["k"] (quo (ctorE "Const" [ctorE "LNum" [spl (v "k")]])),
    macroD "seven" [] (mac "lnum" [n 7]),
    fnD "main" [] (call "print" [call "show" [mac "seven" []]])]
  checkEq r "a macro may use another macro in its own body" (← runStr bodies) "7\n"
  -- macro calls inside values and inside other declarations
  let inVal := prelude ++ [
    macroD "one" [] (quo (n 1)),
    valD "k" (bin .add (mac "one" []) (n 10)),
    fnD "main" [] (call "print" [call "show" [v "k"]])]
  checkEq r "a macro call inside a top-level value is expanded" (← runStr inVal) "11\n"
  -- outermost-first: the argument of a macro is its unevaluated syntax
  let outermost := prelude ++ [
    macroD "countArgs" ["e"] (mtch (v "e") [
      (pc "MacroCall" [pb "nm", pw], ctorE "Const" [ctorE "LStr" [v "nm"]]),
      (pw, ctorE "Const" [ctorE "LStr" [st "not a macro call"]])]),
    macroD "other" [] (quo (n 1)),
    fnD "main" [] (call "print" [mac "countArgs" [mac "other" []]])]
  checkEq r "expansion is outermost-first: an inner call arrives unexpanded"
    (← runStr outermost) "other\n"
  -- errors
  let unknown := prelude ++ [fnD "main" [] (mac "nope" [])]
  checkEq r "an unknown macro" (← runStr unknown) "!unknown macro @nope"
  let arity := prelude ++ [
    macroD "one" ["a"] (quo (spl (v "a"))),
    fnD "main" [] (mac "one" [n 1, n 2])]
  checkEq r "a macro applied to the wrong number of arguments"
    (← runStr arity) "!macro @one: expected 1 argument(s), got 2"
  let notExpr := prelude ++ [
    macroD "bad" [] (n 1),
    fnD "main" [] (mac "bad" [])]
  checkEq r "a macro body that does not return syntax"
    (← runStr notExpr) "!reflect: not an Expr: 1"
  -- a macro call that survives to run time is an evaluator error
  match loadProgram ⟨prelude ++ [fnD "main" [] (mac "m" [])]⟩ with
  | .error msg => fail r s!"loadProgram rejected an unexpanded program: {msg}"
  | .ok rt =>
    let (_, res) ← IO.FS.withIsolatedStreams (runMain rt)
    checkEq r "a macro call reaching the evaluator is an error"
      (match res with | .error msg => msg | .ok () => "<no error>")
      "macro @m reached the evaluator: expansion runs before evaluation"
  -- gensym gives a macro a binder that resolution leaves alone
  let gen := prelude ++ [
    macroD "withTmp" ["e"] (block [
      .l "g" (call "gensym" [st "tmp"]),
      .e (ctorE "Let" [v "g", v "e",
        ctorE "BinOp" [st "+", ctorE "Var" [v "g"], ctorE "Var" [v "g"]]])]),
    fnD "main" [] (block [
      .l "tmp" (n 100),
      .e (call "print" [call "show" [mac "withTmp" [n 3]]]),
      .e (call "print" [call "show" [v "tmp"]])])]
  checkEq r "a gensym'd binder is unique and does not capture the caller's"
    (← runStr gen) (lines ["6", "100"])
  -- a macro call inside a machine declaration, which is expanded before the
  -- checker desugars it
  let inMachine : Program := ⟨prelude ++ [
    macroD "zero" [] (quo (n 0)),
    .machine "M" "I" anyTy (mac "zero" []) (lam ["s"] (v "s")) (lam ["s", "d"] (v "s"))]⟩
  match ← expandProgram inMachine with
  | .error msg => fail r s!"a macro inside a machine failed to expand: {msg}"
  | .ok p =>
    checkEq r "a macro call inside a machine declaration is expanded"
      (toString (repr (p.decls.filterMap (fun d => match d with
        | .machine _ _ _ init _ _ => some init | _ => none))))
      (toString (repr [Expr.lit (.num 0)]))
  -- a macro call inside a quote is data, not a call
  let quoted := prelude ++ [
    macroD "one" [] (quo (n 1)),
    fnD "main" [] (call "print" [call "show" [quo (mac "one" [])]])]
  checkEq r "a macro call inside a quote is data"
    (← runStr quoted) "MacroCall(\"one\", [])\n"

/-! ## 7 — the acceptance corpus -/

def test_hello (r : Ref) : IO Unit := do
  let ds := prelude ++ [
    fnD "greet" ["name"] (bin .concat (st "Hello, ")
      (bin .concat (v "name") (st "!"))),
    fnD "main" [] (block [
      .e (call "print" [call "greet" [st "CatScript"]]),
      .l "x" (n 3),
      .l "y" (n 4.5),
      .e (call "print" [call "show" [bin .mul (v "x") (v "y")]]),
      .e (call "print" [call "show" [bin .div (v "x") (n 2)]]),
      .e (call "print" [call "show" [meth (listE [n 1, n 2, n 3]) "map"
            [lam ["k"] (bin .mul (v "k") (v "k"))]]]),
      .e (call "print" [call "show" [tupleE [n 1, st "two", bo true]]]),
      .e (call "print" [call "show" [recE [("b", st "x"), ("a", n 1)]]]),
      .e (call "print" [call "show" [call "String.length" [st "héllo"]]]),
      .e (call "print" [ite (bin .gt (v "x") (n 2)) (st "big") (st "small")]),
      .e (call "print" [call "show" [meth (call "List.range" [n 0, n 5]) "filter"
            [lam ["k"] (bin .eq (bin .mod (v "k") (n 2)) (n 0))]]]),
      .e (call "print" [call "show" [bin .add (n 0.1) (n 0.2)]]),
      .e (call "print" [call "show" [bin .div (n 1) (n 3)]]),
      .e (call "print" [call "show" [neg (v "x")]]),
      .e (call "print" [call "show" [call "String.split" [st "a,b,,c", st ","]]]),
      .e (call "print" [call "show" [call "toNumber" [st "42"]]]),
      .e (call "print" [call "show" [call "toNumber" [st "forty-two"]]])])]
  checkEq r "examples/hello.cat" (← runStr ds) (lines [
    "Hello, CatScript!", "13.5", "1.5", "[1, 4, 9]", "(1, \"two\", true)",
    "{a: 1, b: \"x\"}", "5", "big", "[0, 2, 4]", "0.30000000000000004",
    "0.3333333333333333", "-3", "[\"a\", \"b\", \"\", \"c\"]", "Some(42)", "None"])

/-- `examples/shapes.cat`.

{<Line nine of `examples/shapes.out` is the one byte-for-byte disagreement this
branch found between two frozen files: it needs `List.sortBy` to be STABLE, and
the frozen `Prelude.lean` line 173 inserts an equal-keyed element BEFORE the one
already there (`key(x) <= key(y)`), which reverses every run of equal keys. The
first check below records what the prelude as frozen actually computes; the
second shows that changing that one comparison to `<` recovers the corpus line
exactly, which is where the defect is. ^defect ^prelude-173>} -/
def test_shapes (r : Ref) : IO Unit := do
  let shapeDecls : List Decl := [
    dataD "Shape" [("Circle", 1), ("Rect", 2), ("Triangle", 2)],
    fnD "area" ["s"] (mtch (v "s") [
      (pc "Circle" [pb "rad"], bin .mul (bin .mul (n 3) (v "rad")) (v "rad")),
      (pc "Rect" [pb "w", pb "h"], bin .mul (v "w") (v "h")),
      (pc "Triangle" [pb "b0", pb "h"], bin .div (bin .mul (v "b0") (v "h")) (n 2))]),
    fnD "describe" ["s"] (mtch (v "s") [
      (pc "Circle" [pw], st "a circle"),
      (pc "Rect" [pb "w", pb "h"],
       ite (bin .eq (v "w") (v "h")) (st "a square") (st "a rectangle")),
      (pc "Triangle" [pw, pw], st "a triangle")]),
    fnD "total" ["shapes"] (call "List.foldl" [v "shapes", n 0,
      lam ["acc", "s"] (bin .add (v "acc") (call "area" [v "s"]))]),
    fnD "largest" ["shapes"] (mtch (v "shapes") [
      (plist [] none, ctorE "None" []),
      (plist [pb "s"] (some (pb "rest")), mtch (call "largest" [v "rest"]) [
        (pc "None" [], ctorE "Some" [v "s"]),
        (pc "Some" [pb "t"],
         ite (bin .ge (call "area" [v "s"]) (call "area" [v "t"]))
           (ctorE "Some" [v "s"]) (ctorE "Some" [v "t"]))])]),
    fnD "pairs" ["xs"] (mtch (v "xs") [
      (plist [pb "a", pb "b"] (some (pb "rest")),
       bin .concat (listE [tupleE [v "a", v "b"]]) (call "pairs" [v "rest"])),
      (pw, listE [])]),
    fnD "main" [] (block [
      .l "shapes" (listE [ctorE "Circle" [n 1], ctorE "Rect" [n 2, n 2],
                          ctorE "Triangle" [n 4, n 5], ctorE "Rect" [n 3, n 1]]),
      .e (call "print" [call "show" [meth (v "shapes") "map" [v "area"]]]),
      .e (call "print" [call "show" [call "total" [v "shapes"]]]),
      .e (call "print" [meth (meth (v "shapes") "map" [v "describe"]) "join" [st ", "]]),
      .e (call "print" [call "show" [call "largest" [v "shapes"]]]),
      .e (call "print" [call "show" [call "largest" [listE []]]]),
      .e (call "print" [call "show" [meth (meth (v "shapes") "filter"
            [lam ["s"] (bin .gt (call "area" [v "s"]) (n 3.5))]) "length" []]]),
      .e (call "print" [call "show" [call "pairs" [listE [n 1, n 2, n 3, n 4, n 5]]]]),
      .e (call "print" [call "show" [call "pairs" [listE [st "a", st "b"]]]]),
      .e (call "print" [call "show" [meth (meth (v "shapes") "sortBy" [v "area"]) "map"
            [v "describe"]]]),
      .e (call "print" [call "show" [bin .eq (ctorE "Rect" [n 1, n 2]) (ctorE "Rect" [n 1, n 2])]]),
      .e (call "print" [call "show" [bin .eq (ctorE "Rect" [n 1, n 2]) (ctorE "Circle" [n 1])]])])]
  let common := [
    "[3, 4, 10, 3]", "20", "a circle, a square, a triangle, a rectangle",
    "Some(Triangle(4, 5))", "None", "2", "[(1, 2), (3, 4)]", "[(\"a\", \"b\")]"]
  -- `List.insertBy` with `<`: a stable sort, which is what shapes.out records.
  let stableInsertBy := fnD "List.insertBy" ["xs", "x", "key"] (mtch (v "xs") [
    (plist [] none, listE [v "x"]),
    (plist [pb "y"] (some (pb "rest")),
     ite (bin .lt (appE (v "key") [v "x"]) (appE (v "key") [v "y"]))
       (bin .concat (listE [v "x", v "y"]) (v "rest"))
       (bin .concat (listE [v "y"]) (call "List.insertBy" [v "rest", v "x", v "key"])))])
  checkEq r "examples/shapes.cat, with the prelude's `List.insertBy` as frozen"
    (← runStr (prelude ++ shapeDecls)) (lines (common ++
      ["[\"a rectangle\", \"a circle\", \"a square\", \"a triangle\"]", "true", "false"]))
  checkEq r "examples/shapes.out, recovered when `List.insertBy` compares with `<`"
    (← runStr (prelude ++ [stableInsertBy] ++ shapeDecls)) (lines (common ++
      ["[\"a circle\", \"a rectangle\", \"a square\", \"a triangle\"]", "true", "false"]))

/-- `examples/counter.cat`, with the desugaring the checker workstream performs
written out by hand: an interface is two `data`s, a machine and a lens are
`val`s of the prelude's `Machine` and `Lens`. -/
def test_counter (r : Ref) : IO Unit := do
  let ds := prelude ++ [
    dataD "CounterPos" [("Showing", 1)],
    dataD "CounterDir" [("Increment", 0), ("Decrement", 0), ("Reset", 0)],
    dataD "ScreenPos" [("Text", 1)],
    dataD "ScreenDir" [("Tap", 1)],
    dataD "AudioPos" [("Say", 1)],
    dataD "AudioDir" [("Next", 0), ("Back", 0)],
    dataD "FramePos" [("Slots", 1)],
    dataD "FrameDir" [("Focus", 1)],
    -- machine Clicker: Counter { state: number = 0; readout(n) = Showing(n); update(…) }
    valD "Clicker" (ctorE "Machine" [n 0,
      lam ["k"] (ctorE "Showing" [v "k"]),
      lam ["k", "d"] (mtch (tupleE [v "k", v "d"]) [
        (ptup [pb "k", pc "Increment" []], bin .add (v "k") (n 1)),
        (ptup [pb "k", pc "Decrement" []], bin .sub (v "k") (n 1)),
        (ptup [pw, pc "Reset" []], n 0)])]),
    valD "toScreen" (ctorE "Lens" [
      lam ["p"] (mtch (v "p") [
        (pc "Showing" [pb "k"], ctorE "Text" [bin .concat (st "count: ")
          (call "show" [v "k"])])]),
      lam ["p", "q"] (mtch (tupleE [v "p", v "q"]) [
        (ptup [pw, pc "Tap" [ps "plus"]], ctorE "Increment" []),
        (ptup [pw, pc "Tap" [ps "minus"]], ctorE "Decrement" []),
        (ptup [pw, pc "Tap" [pw]], ctorE "Reset" [])])]),
    valD "toAudio" (ctorE "Lens" [
      lam ["p"] (mtch (v "p") [
        (pc "Showing" [pb "k"], ctorE "Say" [bin .concat (st "the count is ")
          (call "show" [v "k"])])]),
      lam ["p", "q"] (mtch (tupleE [v "p", v "q"]) [
        (ptup [pw, pc "Next" []], ctorE "Increment" []),
        (ptup [pw, pc "Back" []], ctorE "Decrement" [])])]),
    valD "Results" (ctorE "Machine" [
      listE [st "alpha", st "beta", st "gamma", st "delta", st "epsilon"],
      lam ["items"] (ctorE "Slots" [v "items"]),
      lam ["items", "d"] (mtch (tupleE [v "items", v "d"]) [
        (ptup [pb "items", pc "Focus" [pb "i"]],
         mtch (meth (v "items") "get" [v "i"]) [
           (pc "None" [], v "items"),
           (pc "Some" [pb "x"], bin .concat (listE [v "x"])
             (meth (v "items") "filter" [lam ["y"] (bin .ne (v "y") (v "x"))]))])])]),
    fnD "truncate" ["k"] (ctorE "Lens" [
      lam ["p"] (mtch (v "p") [
        (pc "Slots" [pb "items"], ctorE "Slots" [meth (v "items") "take" [v "k"]])]),
      lam ["p", "d"] (v "d")]),
    fnD "main" [] (block [
      .l "screen" (call "Clicker.through" [v "toScreen"]),
      .e (call "print" [call "show" [meth (v "screen") "run" [listE [
        ctorE "Tap" [st "plus"], ctorE "Tap" [st "plus"],
        ctorE "Tap" [st "minus"], ctorE "Tap" [st "home"]]]]]),
      .l "audio" (call "Machine.through" [v "Clicker", v "toAudio"]),
      .e (call "print" [call "show" [meth (v "audio") "run" [listE [
        ctorE "Next" [], ctorE "Next" [], ctorE "Next" []]]]]),
      .e (call "print" [call "show" [call "Clicker.run" [listE [
        ctorE "Increment" [], ctorE "Reset" []]]]]),
      .l "visual" (call "Results.through" [call "truncate" [n 4]]),
      .l "spoken" (call "Results.through" [call "truncate" [n 2]]),
      .e (call "print" [call "show" [meth (v "visual") "run" [listE [ctorE "Focus" [n 2]]]]]),
      .e (call "print" [call "show" [meth (v "spoken") "run" [listE [ctorE "Focus" [n 1]]]]]),
      .l "both" (call "Results.through"
        [call "Lens.compose" [call "truncate" [n 4], call "truncate" [n 2]]]),
      .e (call "print" [call "show" [bin .eq (meth (v "both") "readout" [])
        (meth (v "spoken") "readout" [])]]),
      .e (call "print" [call "show" [bin .eq
        (meth (call "Results.through" [call "Lens.id" []]) "readout" [])
        (call "Results.readout" [])]])])]
  checkEq r "examples/counter.cat" (← runStr ds) (lines [
    "[Text(\"count: 0\"), Text(\"count: 1\"), Text(\"count: 2\"), Text(\"count: 1\"), Text(\"count: 0\")]",
    "[Say(\"the count is 0\"), Say(\"the count is 1\"), Say(\"the count is 2\"), Say(\"the count is 3\")]",
    "[Showing(0), Showing(1), Showing(0)]",
    "[Slots([\"alpha\", \"beta\", \"gamma\", \"delta\"]), Slots([\"gamma\", \"alpha\", \"beta\", \"delta\"])]",
    "[Slots([\"alpha\", \"beta\"]), Slots([\"beta\", \"alpha\"])]",
    "true", "true"])

/-- The validator of `examples/types.cat`, on the specs and values whose error
strings `examples/types.out` records. -/
def test_validate (r : Ref) : IO Unit := do
  let ds := prelude ++ preludeValidate
  let personSpec : Expr := ctorE "TObject" [listE [
    tupleE [st "age", ctorE "TNumber" [bo true, listE [
      tupleE [ctorE "Ge" [], n 0], tupleE [ctorE "Le" [], n 150]]]],
    tupleE [st "name", ctorE "TString" [listE [tupleE [ctorE "Ge" [], n 1]]]],
    tupleE [st "role", ctorE "TUnion" [listE [
      ctorE "TLiteral" [ctorE "LStr" [st "admin"]],
      ctorE "TLiteral" [ctorE "LStr" [st "member"]]]]],
    tupleE [st "tags", ctorE "TArray" [ctorE "TString" [listE []]]]]]
  let person (age : Expr) (nm : String) (role : String) (tags : Expr) : Expr :=
    ctorE "Obj" [listE [
      tupleE [st "name", ctorE "Str" [st nm]],
      tupleE [st "age", ctorE "Num" [age]],
      tupleE [st "role", ctorE "Str" [st role]],
      tupleE [st "tags", tags]]]
  let render (spec val : Expr) : Expr :=
    mtch (call "validate" [spec, val]) [
      (pc "Ok" [pw], st "ok"),
      (pc "Err" [pb "e"], call "TypeError.render" [v "e"])]
  checkEq r "validate: a value that satisfies the spec"
    (← evalStr ds (render personSpec (person (n 36) "Ada" "admin"
      (ctorE "Arr" [listE [ctorE "Str" [st "math"], ctorE "Str" [st "engines"]]])))) "ok"
  checkEq r "validate: types.out `age must be <= 150 (was 200)`"
    (← evalStr ds (render personSpec (person (n 200) "" "guest"
      (ctorE "Arr" [listE []])))) "age must be <= 150 (was 200)"
  checkEq r "validate: types.out `tags[1] must be a string (was 3)`"
    (← evalStr ds (render personSpec (person (n 40) "Bob" "member"
      (ctorE "Arr" [listE [ctorE "Str" [st "x"], ctorE "Num" [n 3]]]))))
    "tags[1] must be a string (was 3)"
  checkEq r "validate: types.out `age must be an integer (was 40.5)`"
    (← evalStr ds (render personSpec (person (n 40.5) "Bob" "member"
      (ctorE "Arr" [listE []])))) "age must be an integer (was 40.5)"
  let teamSpec : Expr := ctorE "TObject" [listE [
    tupleE [st "size", ctorE "TNumber" [bo true, listE [tupleE [ctorE "Gt" [], n 0]]]]]]
  checkEq r "validate: types.out `size must be > 0 (was 0)`"
    (← evalStr ds (render teamSpec (ctorE "Obj" [listE [
      tupleE [st "size", ctorE "Num" [n 0]]]]))) "size must be > 0 (was 0)"
  checkEq r "validate: a missing field"
    (← evalStr ds (render personSpec (ctorE "Obj" [listE [
      tupleE [st "name", ctorE "Str" [st "Ada"]]]])))
    "age must be an integer (was missing)"
  checkEq r "validate: a literal union"
    (← evalStr ds (render personSpec (person (n 36) "Ada" "guest"
      (ctorE "Arr" [listE []]))))
    "role must be 'admin' or 'member' (was \"guest\")"
  checkEq r "validate: a length bound"
    (← evalStr ds (render personSpec (person (n 36) "" "admin"
      (ctorE "Arr" [listE []])))) "name must have length >= 1 (was 0)"
  checkEq r "Value.render quotes strings as JSON"
    (← evalStr ds (call "Value.render" [ctorE "Str" [st "a\"b"]])) "\"a\\\"b\""

/-! ## 8 — `runMain` -/

def test_runMain (r : Ref) : IO Unit := do
  checkEq r "a missing main" (← runStr prelude) "!run: no `fn main`"
  checkEq r "a main that takes parameters"
    (← runStr (prelude ++ [fnD "main" ["x"] un]))
    "!run: `main` takes 1 parameter(s); it must take none"
  checkEq r "fail(m) reaches the top as `error: m`"
    (← runStr (prelude ++ [fnD "main" [] (call "fail" [st "boom"])])) "!error: boom"
  checkEq r "loadProgram rejects an interface that was not desugared"
    (match loadProgram ⟨[.interface "I" [] []]⟩ with
     | .error msg => msg | .ok _ => "<accepted>")
    "loadProgram: interface I is not desugared"
  checkEq r "loadProgram rejects a machine that was not desugared"
    (match loadProgram ⟨[.machine "M" "I" anyTy un un un]⟩ with
     | .error msg => msg | .ok _ => "<accepted>")
    "loadProgram: machine M is not desugared"
  checkEq r "loadProgram rejects a lens that was not desugared"
    (match loadProgram ⟨[.lens "l" "P" "Q" un un]⟩ with
     | .error msg => msg | .ok _ => "<accepted>")
    "loadProgram: lens l is not desugared"
  checkEq r "loadProgram ignores a type alias, which carries no runtime content"
    (match loadProgram ⟨[.type "T" [] anyTy]⟩ with
     | .error msg => msg | .ok _ => "<accepted>")
    "<accepted>"
  checkEq r "imports and macros are ignored by loadProgram"
    (match loadProgram ⟨[.import_ ["x"] "std/json", macroD "m" [] un,
                         fnD "main" [] (call "print" [st "ok"])]⟩ with
     | .error msg => msg | .ok _ => "loaded") "loaded"

/-! ## The run -/

def runTests : IO Unit := do
  let r ← IO.mkRef ({} : Report)
  test_show r
  test_operators r
  test_builtins r
  test_patterns r
  test_scope r
  test_homoiconicity r
  test_macros_example r
  test_hygiene r
  test_expansion r
  test_hello r
  test_shapes r
  test_counter r
  test_validate r
  test_runMain r
  let report ← r.get
  IO.println s!"catscript eval: {report.passed} checks passed, {report.failures.length} failed"
  if !report.failures.isEmpty then
    throw (IO.userError ("\n  FAIL: " ++ String.intercalate "\n  FAIL: " report.failures))

#eval runTests

end CatScript.Tests
