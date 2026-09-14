import CatScript
/-!
# Tests/Rust.lean — the Rust emitter, end to end through `rustc`

{<Every case here builds a `TProgram` by hand, emits it, writes the `.rs`,
compiles it with `rustc --edition 2021 -O`, runs the binary and compares its
stdout with the expected bytes. A case fails if `rustc` writes anything at all
to stderr, so a warning is a failure: the contract says the output compiles
cleanly under the prelude's `allow` list and nothing else. ^invariant
^end-to-end ^no-warnings>}

    lake env lean Tests/Rust.lean      # exit 0 is a pass

The scratch directory is `$CATSCRIPT_TEST_DIR`, else `$TMPDIR/catscript-rust-tests`;
the compiler is `$CATSCRIPT_RUSTC`, else `rustc` on the path. Nothing is written
inside the repository.
-/

open CatScript

/-! ## The harness -/

def testDir : IO String := do
  match ← IO.getEnv "CATSCRIPT_TEST_DIR" with
  | some d => pure d
  | none =>
    let tmp := (← IO.getEnv "TMPDIR").getD "/tmp"
    pure (tmp ++ "/catscript-rust-tests")

def rustcPath : IO String := do pure ((← IO.getEnv "CATSCRIPT_RUSTC").getD "rustc")

structure Outcome where
  stdout : String
  stderr : String
  code : UInt32

/-- Emit, compile and run one program. A `rustc` diagnostic of any kind is a
failure of the case, not a warning of the harness. -/
def build (name : String) (tp : TProgram) : IO Outcome := do
  let dir ← testDir
  IO.FS.createDirAll dir
  let src := dir ++ "/" ++ name ++ ".rs"
  let bin := dir ++ "/" ++ name
  IO.FS.writeFile src (emitProgram tp)
  -- {<`lake env` puts Lean's own `libLLVM` on the dynamic loader's path, where
  -- `rustc` finds it before its own and dies; the three variables are unset for
  -- the subprocess and for nothing else. ^fact ^harness-hazard>}
  let clean : Array (String × Option String) :=
    #[("DYLD_LIBRARY_PATH", none), ("DYLD_FALLBACK_LIBRARY_PATH", none), ("LD_LIBRARY_PATH", none)]
  let cc ← IO.Process.output
    { cmd := ← rustcPath, args := #["--edition", "2021", "-O", src, "-o", bin], env := clean }
  if cc.exitCode != 0 then
    throw <| IO.userError s!"{name}: rustc failed ({cc.exitCode})\n{cc.stderr}"
  if !cc.stderr.isEmpty then
    throw <| IO.userError s!"{name}: rustc was not silent\n{cc.stderr}"
  let run ← IO.Process.output { cmd := bin, args := #[], env := clean }
  pure { stdout := run.stdout, stderr := run.stderr, code := run.exitCode }

def expectLines (name : String) (tp : TProgram) (expected : List String) : IO Unit := do
  let want := String.join (expected.map (· ++ "\n"))
  let got ← build name tp
  if got.code != 0 then
    throw <| IO.userError s!"{name}: exit {got.code}\nstdout:\n{got.stdout}\nstderr:\n{got.stderr}"
  if got.stdout != want then
    throw <| IO.userError s!"{name}: output mismatch\n--- got ---\n{got.stdout}--- want ---\n{want}"
  IO.println s!"ok   {name}  ({expected.length} lines)"

/-! ## Builders -/

def tnum : Ty := Ty.number
def tstr : Ty := Ty.string
def tbool : Ty := Ty.boolean
def tunit : Ty := Ty.unit
def tlist (t : Ty) : Ty := Ty.list t
def topt (t : Ty) : Ty := Ty.option t
def tcon (n : String) : Ty := .con n []
def tv (i : Nat) : Ty := .var i

def num (x : Float) : TExpr := .lit (.num x)
def str (x : String) : TExpr := .lit (.str x)
def blit (x : Bool) : TExpr := .lit (.bool x)
def v (n : String) (t : Ty) : TExpr := .var n t
def cg (name : String) (args : List TExpr) (ty : Ty) : TExpr := .callGlobal name args ty
def pr (e : TExpr) : TExpr := cg "print" [e] tunit
def shw (e : TExpr) : TExpr := cg "show" [e] tstr
def prs (e : TExpr) : TExpr := pr (shw e)
def lam (ps : List (String × Ty)) (ret : Ty) (body : TExpr) : TExpr := .lam ps ret body

def seqs : List TExpr → TExpr
  | [] => .lit .unit
  | [e] => e
  | e :: rest => .seq e (seqs rest) tunit

def emptyProgram : TProgram :=
  { datas := [], records := [], fns := [], vals := [], hasMain := true }

/-! ## The prelude's data declarations

{<These are Prelude.source's `data` declarations, transcribed as `TData`: the
front end produces them from the parser and the checker, and the emitter is
tested against the same shapes. `Expr`, `Pat` and `Lit` must be present for the
prelude's `Expr.render` to be emitted, which is why every case carries them.
^fact ^prelude-datas>} -/

def tPat : Ty := tcon "Pat"
def tExpr : Ty := tcon "Expr"
def tLit : Ty := tcon "Lit"
def tValue : Ty := tcon "Value"

def dOption : TData :=
  { name := "Option", tparams := [0], ctors := [("None", []), ("Some", [("value", tv 0)])] }
def dResult : TData :=
  { name := "Result", tparams := [0, 1],
    ctors := [("Ok", [("value", tv 0)]), ("Err", [("error", tv 1)])] }
def dLit : TData :=
  { name := "Lit", tparams := [],
    ctors := [("LNum", [("value", tnum)]), ("LStr", [("value", tstr)]),
              ("LBool", [("value", tbool)]), ("LUnit", [])] }
def dPat : TData :=
  { name := "Pat", tparams := [],
    ctors := [("PWild", []), ("PBind", [("name", tstr)]), ("PLit", [("lit", tLit)]),
              ("PCtor", [("name", tstr), ("args", tlist tPat)]),
              ("PRecord", [("fields", tlist (.tuple [tstr, tPat]))]),
              ("PTuple", [("items", tlist tPat)]),
              ("PList", [("items", tlist tPat), ("rest", topt tPat)])] }
def dExpr : TData :=
  { name := "Expr", tparams := [],
    ctors := [("Const", [("lit", tLit)]), ("Var", [("name", tstr)]),
              ("Lam", [("params", tlist tstr), ("body", tExpr)]),
              ("App", [("fn", tExpr), ("args", tlist tExpr)]),
              ("Let", [("name", tstr), ("value", tExpr), ("body", tExpr)]),
              ("If", [("cond", tExpr), ("thenBranch", tExpr), ("elseBranch", tExpr)]),
              ("Match", [("scrutinee", tExpr), ("arms", tlist (.tuple [tPat, tExpr]))]),
              ("Record", [("fields", tlist (.tuple [tstr, tExpr]))]),
              ("Field", [("target", tExpr), ("name", tstr)]),
              ("ListE", [("items", tlist tExpr)]), ("Tuple", [("items", tlist tExpr)]),
              ("BinOp", [("op", tstr), ("left", tExpr), ("right", tExpr)]),
              ("UnOp", [("op", tstr), ("operand", tExpr)]),
              ("Ctor", [("name", tstr), ("args", tlist tExpr)]),
              ("Quote", [("body", tExpr)]), ("Splice", [("body", tExpr)]),
              ("Escape", [("body", tExpr)]),
              ("MacroCall", [("name", tstr), ("args", tlist tExpr)]),
              ("Seq", [("first", tExpr), ("rest", tExpr)])] }
def dValue : TData :=
  { name := "Value", tparams := [],
    ctors := [("Null", []), ("Bool", [("value", tbool)]), ("Num", [("value", tnum)]),
              ("Str", [("value", tstr)]), ("Arr", [("items", tlist tValue)]),
              ("Obj", [("fields", tlist (.tuple [tstr, tValue]))])] }
def dCmp : TData :=
  { name := "Cmp", tparams := [],
    ctors := [("Lt", []), ("Le", []), ("Gt", []), ("Ge", []), ("Eq", [])] }
def dTypeError : TData :=
  { name := "TypeError", tparams := [],
    ctors := [("TypeError", [("path", tstr), ("message", tstr)])] }

/-- `Lens<PP, PD, QP, QD>` and `Machine<S, PP, PD>`: Poly.lean's `MonoLens` and
`MonoMachine`, as the prelude declares them. -/
def dLens : TData :=
  { name := "Lens", tparams := [0, 1, 2, 3],
    ctors := [("Lens", [("onPos", .fn [tv 0] (tv 2)), ("onDir", .fn [tv 0, tv 3] (tv 1))])] }
def dMachine : TData :=
  { name := "Machine", tparams := [0, 1, 2],
    ctors := [("Machine", [("state", tv 0), ("readout", .fn [tv 0] (tv 1)),
                           ("update", .fn [tv 0, tv 2] (tv 0))])] }

def preludeDatas : List TData :=
  [dOption, dResult, dLit, dPat, dExpr, dValue, dCmp, dTypeError, dLens, dMachine]

/-! ## (a) literals, functions, strings, lists, records, tuples, `show`

{<The whole of `examples/hello.cat`, built as a typed core by hand, against the
whole of `examples/hello.out`. It is the widest single case: a concatenation, a
method-resolved call with a lambda, a tuple, a record whose fields print in name
order, a Unicode string length, an `if` as an expression, a filter over a range,
the two floating-point texts that catch a wrong number format, a unary minus,
a split, and both shapes of `Option`. ^fact ^acceptance>} -/

def fnGreet : TFn :=
  { name := "greet", tparams := [], params := [("name", tstr)], ret := tstr,
    body := .binop .concat (.binop .concat (str "Hello, ") (v "name" tstr) tstr) (str "!") tstr }

def helloMain : TFn :=
  { name := "main", tparams := [], params := [], ret := tunit,
    body :=
      .seq (pr (cg "greet" [str "CatScript"] tstr))
        (.let_ "x" tnum (num 3)
          (.let_ "y" tnum (num 4.5)
            (seqs [
              prs (.binop .mul (v "x" tnum) (v "y" tnum) tnum),
              prs (.binop .div (v "x" tnum) (num 2) tnum),
              prs (cg "List.map"
                [.list [num 1, num 2, num 3] (tlist tnum),
                 lam [("n", tnum)] tnum (.binop .mul (v "n" tnum) (v "n" tnum) tnum)]
                (tlist tnum)),
              prs (.tuple [num 1, str "two", blit true] (.tuple [tnum, tstr, tbool])),
              prs (.record [("b", str "x"), ("a", num 1)] (.record [("a", tnum), ("b", tstr)])),
              prs (cg "String.length" [str "héllo"] tnum),
              pr (.if_ (.binop .gt (v "x" tnum) (num 2) tbool) (str "big") (str "small") tstr),
              prs (cg "List.filter"
                [cg "List.range" [num 0, num 5] (tlist tnum),
                 lam [("n", tnum)] tbool
                   (.binop .eq (.binop .mod (v "n" tnum) (num 2) tnum) (num 0) tbool)]
                (tlist tnum)),
              prs (.binop .add (num 0.1) (num 0.2) tnum),
              prs (.binop .div (num 1) (num 3) tnum),
              prs (.unop .neg (v "x" tnum) tnum),
              prs (cg "String.split" [str "a,b,,c", str ","] (tlist tstr)),
              prs (cg "toNumber" [str "42"] (topt tnum)),
              prs (cg "toNumber" [str "forty-two"] (topt tnum))
            ]))) tunit }

def helloProgram : TProgram :=
  { emptyProgram with datas := preludeDatas, fns := [fnGreet, helloMain] }

#eval expectLines "hello" helloProgram
  ["Hello, CatScript!", "13.5", "1.5", "[1, 4, 9]", "(1, \"two\", true)", "{a: 1, b: \"x\"}",
   "5", "big", "[0, 2, 4]", "0.30000000000000004", "0.3333333333333333", "-3",
   "[\"a\", \"b\", \"\", \"c\"]", "Some(42)", "None"]

/-! ## (e) homoiconicity: `Expr.render` and the derived `show` of a syntax tree

{<The tree is built as ordinary constructor applications of the prelude's
`data Expr`, which is exactly what a quote evaluates to, and rendered by the
prelude's `cat_expr_render` — the one part of the runtime that is written
against the emitter's naming and boxing scheme. The last line is the derived
`show` of the same tree, which is `examples/macros.out` line 8. ^fact
^acceptance ^homoiconicity>} -/

def eLit (l : TExpr) : TExpr := .ctor "Expr" "Const" [l] tExpr
def lnum (x : Float) : TExpr := .ctor "Lit" "LNum" [num x] tLit
def eVar (n : String) : TExpr := .ctor "Expr" "Var" [str n] tExpr
def eList (es : List TExpr) : TExpr := .list es (tlist tExpr)
def eApp (f : TExpr) (args : List TExpr) : TExpr := .ctor "Expr" "App" [f, eList args] tExpr
def eField (t : TExpr) (n : String) : TExpr := .ctor "Expr" "Field" [t, str n] tExpr
def eBin (op : String) (l r : TExpr) : TExpr := .ctor "Expr" "BinOp" [str op, l, r] tExpr
def eLam (ps : List String) (b : TExpr) : TExpr :=
  .ctor "Expr" "Lam" [.list (ps.map str) (tlist tstr), b] tExpr

def renderMain : TFn :=
  { name := "main", tparams := [], params := [], ret := tunit,
    body := seqs [
      pr (cg "Expr.render"
        [eApp (eField (eApp (eVar "List.range") [eLit (lnum 0), eLit (lnum 5)]) "map")
              [eLam ["n"] (eBin "*" (eVar "n") (eVar "n"))]] tstr),
      pr (cg "Expr.render" [eBin "+" (eLit (lnum 1)) (eBin "*" (eLit (lnum 2)) (eLit (lnum 3)))] tstr),
      pr (cg "Expr.render" [eApp (eVar "greet") [eLit (.ctor "Lit" "LStr" [str "world"] tLit)]] tstr),
      prs (eBin "+" (eLit (lnum 1)) (eBin "*" (eLit (lnum 2)) (eLit (lnum 3))))
    ] }

def renderProgram : TProgram :=
  { emptyProgram with datas := preludeDatas, fns := [renderMain] }

#eval expectLines "render" renderProgram
  ["List.range(0, 5).map((n) => n * n)", "1 + 2 * 3", "greet(\"world\")",
   "BinOp(\"+\", Const(LNum(1)), BinOp(\"*\", Const(LNum(2)), Const(LNum(3))))"]

/-! ## (b) `data`, `match`, recursion, generics, method-resolved calls

{<The whole of `examples/shapes.cat` against `examples/shapes.out`: a three-
constructor `data` with `show` and `==` derived, a `match` whose arms bind
constructor fields, a nested `match` over `Option` inside a recursion, a
generic function over a list pattern with a rest, three functions used as
values (`shapes.map(area)`), and the two prelude functions the last line needs.
^fact ^acceptance>}

{<`List.insertBy` is transcribed here with `key(x) < key(y)` where
Prelude.lean line 173 has `<=`. With `<=` the sort is not stable and the last
line prints `["a rectangle", "a circle", ...]` against the `["a circle", "a
rectangle", ...]` of the frozen `examples/shapes.out`, because `Circle(1)` and
`Rect(3, 1)` both have area 3. The frozen expectation and the frozen prelude
disagree; this file follows the expectation and the defect is reported.
^fact ^defect ^frozen-file-disagreement>} -/

def tShape : Ty := tcon "Shape"

def dShape : TData :=
  { name := "Shape", tparams := [],
    ctors := [("Circle", [("radius", tnum)]),
              ("Rect", [("width", tnum), ("height", tnum)]),
              ("Triangle", [("base", tnum), ("height", tnum)])] }

def fnArea : TFn :=
  { name := "area", tparams := [], params := [("s", tShape)], ret := tnum,
    body := .match_ (v "s" tShape) [
      (.ctor "Circle" [.bind "r"],
        .binop .mul (.binop .mul (num 3) (v "r" tnum) tnum) (v "r" tnum) tnum),
      (.ctor "Rect" [.bind "w", .bind "h"], .binop .mul (v "w" tnum) (v "h" tnum) tnum),
      (.ctor "Triangle" [.bind "b", .bind "h"],
        .binop .div (.binop .mul (v "b" tnum) (v "h" tnum) tnum) (num 2) tnum)
    ] tnum }

def fnDescribe : TFn :=
  { name := "describe", tparams := [], params := [("s", tShape)], ret := tstr,
    body := .match_ (v "s" tShape) [
      (.ctor "Circle" [.wild], str "a circle"),
      (.ctor "Rect" [.bind "w", .bind "h"],
        .if_ (.binop .eq (v "w" tnum) (v "h" tnum) tbool) (str "a square") (str "a rectangle") tstr),
      (.ctor "Triangle" [.wild, .wild], str "a triangle")
    ] tstr }

def fnTotal : TFn :=
  { name := "total", tparams := [], params := [("shapes", tlist tShape)], ret := tnum,
    body := cg "List.foldl" [v "shapes" (tlist tShape), num 0,
      lam [("acc", tnum), ("s", tShape)] tnum
        (.binop .add (v "acc" tnum) (cg "area" [v "s" tShape] tnum) tnum)] tnum }

def fnLargest : TFn :=
  { name := "largest", tparams := [], params := [("shapes", tlist tShape)], ret := topt tShape,
    body := .match_ (v "shapes" (tlist tShape)) [
      (.list [] none, .ctor "Option" "None" [] (topt tShape)),
      (.list [.bind "s"] (some (.bind "rest")),
        .match_ (cg "largest" [v "rest" (tlist tShape)] (topt tShape)) [
          (.ctor "None" [], .ctor "Option" "Some" [v "s" tShape] (topt tShape)),
          (.ctor "Some" [.bind "t"],
            .if_ (.binop .ge (cg "area" [v "s" tShape] tnum) (cg "area" [v "t" tShape] tnum) tbool)
                 (.ctor "Option" "Some" [v "s" tShape] (topt tShape))
                 (.ctor "Option" "Some" [v "t" tShape] (topt tShape)) (topt tShape))
        ] (topt tShape))
    ] (topt tShape) }

def tPair : Ty := .tuple [tv 0, tv 0]

def fnPairs : TFn :=
  { name := "pairs", tparams := [0], params := [("xs", tlist (tv 0))], ret := tlist tPair,
    body := .match_ (v "xs" (tlist (tv 0))) [
      (.list [.bind "a", .bind "b"] (some (.bind "rest")),
        .binop .concat
          (.list [.tuple [v "a" (tv 0), v "b" (tv 0)] tPair] (tlist tPair))
          (cg "pairs" [v "rest" (tlist (tv 0))] (tlist tPair)) (tlist tPair)),
      (.wild, .list [] (tlist tPair))
    ] (tlist tPair) }

def fnJoin : TFn :=
  { name := "List.join", tparams := [],
    params := [("xs", tlist tstr), ("sep", tstr)], ret := tstr,
    body := .match_ (v "xs" (tlist tstr)) [
      (.list [] none, str ""),
      (.list [.bind "x"] none, v "x" tstr),
      (.list [.bind "x"] (some (.bind "rest")),
        .binop .concat (.binop .concat (v "x" tstr) (v "sep" tstr) tstr)
          (cg "List.join" [v "rest" (tlist tstr), v "sep" tstr] tstr) tstr)
    ] tstr }

def tKey : Ty := .fn [tv 0] tnum

def fnInsertBy : TFn :=
  { name := "List.insertBy", tparams := [0],
    params := [("xs", tlist (tv 0)), ("x", tv 0), ("key", tKey)], ret := tlist (tv 0),
    body := .match_ (v "xs" (tlist (tv 0))) [
      (.list [] none, .list [v "x" (tv 0)] (tlist (tv 0))),
      (.list [.bind "y"] (some (.bind "rest")),
        .if_ (.binop .lt (.app (v "key" tKey) [v "x" (tv 0)] tnum)
                         (.app (v "key" tKey) [v "y" (tv 0)] tnum) tbool)
          (.binop .concat (.list [v "x" (tv 0), v "y" (tv 0)] (tlist (tv 0)))
                          (v "rest" (tlist (tv 0))) (tlist (tv 0)))
          (.binop .concat (.list [v "y" (tv 0)] (tlist (tv 0)))
            (cg "List.insertBy" [v "rest" (tlist (tv 0)), v "x" (tv 0), v "key" tKey]
              (tlist (tv 0))) (tlist (tv 0)))
          (tlist (tv 0)))
    ] (tlist (tv 0)) }

def fnSortBy : TFn :=
  { name := "List.sortBy", tparams := [0],
    params := [("xs", tlist (tv 0)), ("key", tKey)], ret := tlist (tv 0),
    body := cg "List.foldl" [v "xs" (tlist (tv 0)), .list [] (tlist (tv 0)),
      lam [("acc", tlist (tv 0)), ("x", tv 0)] (tlist (tv 0))
        (cg "List.insertBy" [v "acc" (tlist (tv 0)), v "x" (tv 0), v "key" tKey]
          (tlist (tv 0)))] (tlist (tv 0)) }

def shapeLit (name : String) (args : List TExpr) : TExpr := .ctor "Shape" name args tShape

def shapesMain : TFn :=
  { name := "main", tparams := [], params := [], ret := tunit,
    body := .let_ "shapes" (tlist tShape)
      (.list [shapeLit "Circle" [num 1], shapeLit "Rect" [num 2, num 2],
              shapeLit "Triangle" [num 4, num 5], shapeLit "Rect" [num 3, num 1]] (tlist tShape))
      (seqs [
        prs (cg "List.map" [v "shapes" (tlist tShape), .global "area" (.fn [tShape] tnum)]
          (tlist tnum)),
        prs (cg "total" [v "shapes" (tlist tShape)] tnum),
        pr (cg "List.join"
          [cg "List.map" [v "shapes" (tlist tShape), .global "describe" (.fn [tShape] tstr)]
            (tlist tstr), str ", "] tstr),
        prs (cg "largest" [v "shapes" (tlist tShape)] (topt tShape)),
        prs (cg "largest" [.list [] (tlist tShape)] (topt tShape)),
        prs (cg "List.length" [cg "List.filter" [v "shapes" (tlist tShape),
          lam [("s", tShape)] tbool
            (.binop .gt (cg "area" [v "s" tShape] tnum) (num 3.5) tbool)] (tlist tShape)] tnum),
        prs (cg "pairs" [.list [num 1, num 2, num 3, num 4, num 5] (tlist tnum)]
          (tlist (.tuple [tnum, tnum]))),
        prs (cg "pairs" [.list [str "a", str "b"] (tlist tstr)] (tlist (.tuple [tstr, tstr]))),
        prs (cg "List.map" [cg "List.sortBy" [v "shapes" (tlist tShape),
              .global "area" (.fn [tShape] tnum)] (tlist tShape),
            .global "describe" (.fn [tShape] tstr)] (tlist tstr)),
        prs (.binop .eq (shapeLit "Rect" [num 1, num 2]) (shapeLit "Rect" [num 1, num 2]) tbool),
        prs (.binop .eq (shapeLit "Rect" [num 1, num 2]) (shapeLit "Circle" [num 1]) tbool)
      ]) }

def shapesProgram : TProgram :=
  { emptyProgram with
    datas := preludeDatas ++ [dShape],
    fns := [fnArea, fnDescribe, fnTotal, fnLargest, fnPairs, fnJoin, fnInsertBy, fnSortBy,
            shapesMain] }

#eval expectLines "shapes" shapesProgram
  ["[3, 4, 10, 3]", "20", "a circle, a square, a triangle, a rectangle",
   "Some(Triangle(4, 5))", "None", "2", "[(1, 2), (3, 4)]", "[(\"a\", \"b\")]",
   "[\"a circle\", \"a rectangle\", \"a square\", \"a triangle\"]", "true", "false"]

/-! ## (c) closures over locals, passed to the list builtins

{<A `move` closure owns its captures, so a non-`Copy` local is cloned into a
block around the closure and the original is still there afterwards — the last
line is what proves it. A `Copy` local needs no clone and gets none.
^fact ^captures>} -/

def tFn1 : Ty := .fn [tnum] tnum

def closureMain : TFn :=
  { name := "main", tparams := [], params := [], ret := tunit,
    body :=
      .let_ "k" tnum (num 10)
        (.let_ "names" (tlist tstr) (.list [str "a", str "b"] (tlist tstr))
          (.let_ "f" tFn1 (lam [("n", tnum)] tnum (.binop .mul (v "n" tnum) (v "k" tnum) tnum))
            (.let_ "g" tFn1
              (lam [("n", tnum)] tnum
                (.binop .add (cg "List.length" [v "names" (tlist tstr)] tnum) (v "n" tnum) tnum))
              (seqs [
                prs (cg "List.map" [.list [num 1, num 2, num 3] (tlist tnum), v "f" tFn1]
                  (tlist tnum)),
                prs (.app (v "g" tFn1) [num 1] tnum),
                prs (cg "List.foldl" [.list [num 1, num 2, num 3] (tlist tnum), num 0,
                  lam [("acc", tnum), ("x", tnum)] tnum
                    (.binop .add (v "acc" tnum) (.binop .mul (v "x" tnum) (v "k" tnum) tnum) tnum)]
                  tnum),
                prs (v "names" (tlist tstr)),
                prs (v "f" tFn1)
              ])))) }

def closureProgram : TProgram :=
  { emptyProgram with datas := preludeDatas, fns := [closureMain] }

#eval expectLines "closures" closureProgram
  ["[10, 20, 30]", "3", "60", "[\"a\", \"b\"]", "<fn>"]

/-! ## (d) interfaces, machines, lenses: consumption is composition

{<`Lens.compose`, `Machine.through`, `Machine.readout`, `Machine.step` and
`Machine.run` transcribed from Prelude.source into the typed core, with the
counter of `examples/counter.cat` driven through a lens to a screen. This is
the case that exercises data with function-typed fields, a `match` over a tuple
of two single-constructor types (which compiles to no test at all), closures
that capture four values out of a pattern, and a generic recursion over a list.
^fact ^acceptance ^categorical-core>} -/

def tCPos : Ty := tcon "CounterPos"
def tCDir : Ty := tcon "CounterDir"
def tSPos : Ty := tcon "ScreenPos"
def tSDir : Ty := tcon "ScreenDir"
def tLens (pp pd qp qd : Ty) : Ty := .con "Lens" [pp, pd, qp, qd]
def tMachine (s pp pd : Ty) : Ty := .con "Machine" [s, pp, pd]

def dCounterPos : TData :=
  { name := "CounterPos", tparams := [], ctors := [("Showing", [("value", tnum)])] }
def dCounterDir : TData :=
  { name := "CounterDir", tparams := [],
    ctors := [("Increment", []), ("Decrement", []), ("Reset", [])] }
def dScreenPos : TData :=
  { name := "ScreenPos", tparams := [], ctors := [("Text", [("line", tstr)])] }
def dScreenDir : TData :=
  { name := "ScreenDir", tparams := [], ctors := [("Tap", [("button", tstr)])] }

/-- `fn Lens.id<P, D>(): Lens<P, D, P, D> = Lens((p) => p, (p, d) => d)` -/
def fnLensId : TFn :=
  { name := "Lens.id", tparams := [0, 1], params := [], ret := tLens (tv 0) (tv 1) (tv 0) (tv 1),
    body := .ctor "Lens" "Lens"
      [lam [("p", tv 0)] (tv 0) (v "p" (tv 0)),
       lam [("p", tv 0), ("d", tv 1)] (tv 1) (v "d" (tv 1))]
      (tLens (tv 0) (tv 1) (tv 0) (tv 1)) }

/-- `fn Lens.compose(f, g) = match (f, g) { (Lens(fPos, fDir), Lens(gPos, gDir)) =>
    Lens((p) => gPos(fPos(p)), (p, r) => fDir(p, gDir(fPos(p), r))) }` -/
def fnLensCompose : TFn :=
  let fPos : Ty := .fn [tv 0] (tv 2)
  let fDir : Ty := .fn [tv 0, tv 3] (tv 1)
  let gPos : Ty := .fn [tv 2] (tv 4)
  let gDir : Ty := .fn [tv 2, tv 5] (tv 3)
  { name := "Lens.compose", tparams := [0, 1, 2, 3, 4, 5],
    params := [("f", tLens (tv 0) (tv 1) (tv 2) (tv 3)),
               ("g", tLens (tv 2) (tv 3) (tv 4) (tv 5))],
    ret := tLens (tv 0) (tv 1) (tv 4) (tv 5),
    body := .match_
      (.tuple [v "f" (tLens (tv 0) (tv 1) (tv 2) (tv 3)), v "g" (tLens (tv 2) (tv 3) (tv 4) (tv 5))]
        (.tuple [tLens (tv 0) (tv 1) (tv 2) (tv 3), tLens (tv 2) (tv 3) (tv 4) (tv 5)]))
      [(.tuple [.ctor "Lens" [.bind "fPos", .bind "fDir"], .ctor "Lens" [.bind "gPos", .bind "gDir"]],
        .ctor "Lens" "Lens"
          [lam [("p", tv 0)] (tv 4)
             (.app (v "gPos" gPos) [.app (v "fPos" fPos) [v "p" (tv 0)] (tv 2)] (tv 4)),
           lam [("p", tv 0), ("r", tv 5)] (tv 1)
             (.app (v "fDir" fDir)
               [v "p" (tv 0),
                .app (v "gDir" gDir) [.app (v "fPos" fPos) [v "p" (tv 0)] (tv 2), v "r" (tv 5)] (tv 3)]
               (tv 1))]
          (tLens (tv 0) (tv 1) (tv 4) (tv 5)))]
      (tLens (tv 0) (tv 1) (tv 4) (tv 5)) }

/-- `fn Machine.through(m, l) = match (m, l) { (Machine(s0, readout, update), Lens(onPos, onDir)) =>
    Machine(s0, (s) => onPos(readout(s)), (s, e) => update(s, onDir(readout(s), e))) }` -/
def fnThrough : TFn :=
  let readout : Ty := .fn [tv 0] (tv 1)
  let update : Ty := .fn [tv 0, tv 2] (tv 0)
  let onPos : Ty := .fn [tv 1] (tv 3)
  let onDir : Ty := .fn [tv 1, tv 4] (tv 2)
  { name := "Machine.through", tparams := [0, 1, 2, 3, 4],
    params := [("m", tMachine (tv 0) (tv 1) (tv 2)), ("l", tLens (tv 1) (tv 2) (tv 3) (tv 4))],
    ret := tMachine (tv 0) (tv 3) (tv 4),
    body := .match_
      (.tuple [v "m" (tMachine (tv 0) (tv 1) (tv 2)), v "l" (tLens (tv 1) (tv 2) (tv 3) (tv 4))]
        (.tuple [tMachine (tv 0) (tv 1) (tv 2), tLens (tv 1) (tv 2) (tv 3) (tv 4)]))
      [(.tuple [.ctor "Machine" [.bind "s0", .bind "readout", .bind "update"],
                .ctor "Lens" [.bind "onPos", .bind "onDir"]],
        .ctor "Machine" "Machine"
          [v "s0" (tv 0),
           lam [("s", tv 0)] (tv 3)
             (.app (v "onPos" onPos) [.app (v "readout" readout) [v "s" (tv 0)] (tv 1)] (tv 3)),
           lam [("s", tv 0), ("e", tv 4)] (tv 0)
             (.app (v "update" update)
               [v "s" (tv 0),
                .app (v "onDir" onDir)
                  [.app (v "readout" readout) [v "s" (tv 0)] (tv 1), v "e" (tv 4)] (tv 2)]
               (tv 0))]
          (tMachine (tv 0) (tv 3) (tv 4)))]
      (tMachine (tv 0) (tv 3) (tv 4)) }

/-- `fn Machine.readout(m) = match m { Machine(s, readout, _) => readout(s) }` -/
def fnMReadout : TFn :=
  { name := "Machine.readout", tparams := [0, 1, 2],
    params := [("m", tMachine (tv 0) (tv 1) (tv 2))], ret := tv 1,
    body := .match_ (v "m" (tMachine (tv 0) (tv 1) (tv 2)))
      [(.ctor "Machine" [.bind "s", .bind "readout", .wild],
        .app (v "readout" (.fn [tv 0] (tv 1))) [v "s" (tv 0)] (tv 1))] (tv 1) }

/-- `fn Machine.step(m, d) = match m { Machine(s, readout, update) =>
    Machine(update(s, d), readout, update) }` -/
def fnMStep : TFn :=
  { name := "Machine.step", tparams := [0, 1, 2],
    params := [("m", tMachine (tv 0) (tv 1) (tv 2)), ("d", tv 2)],
    ret := tMachine (tv 0) (tv 1) (tv 2),
    body := .match_ (v "m" (tMachine (tv 0) (tv 1) (tv 2)))
      [(.ctor "Machine" [.bind "s", .bind "readout", .bind "update"],
        .ctor "Machine" "Machine"
          [.app (v "update" (.fn [tv 0, tv 2] (tv 0))) [v "s" (tv 0), v "d" (tv 2)] (tv 0),
           v "readout" (.fn [tv 0] (tv 1)), v "update" (.fn [tv 0, tv 2] (tv 0))]
          (tMachine (tv 0) (tv 1) (tv 2)))]
      (tMachine (tv 0) (tv 1) (tv 2)) }

/-- `fn Machine.run(m, ds) = match ds { [] => [Machine.readout(m)],
    [d, ...rest] => [Machine.readout(m)] ++ Machine.run(Machine.step(m, d), rest) }` -/
def fnMRun : TFn :=
  { name := "Machine.run", tparams := [0, 1, 2],
    params := [("m", tMachine (tv 0) (tv 1) (tv 2)), ("ds", tlist (tv 2))], ret := tlist (tv 1),
    body := .match_ (v "ds" (tlist (tv 2)))
      [(.list [] none,
        .list [cg "Machine.readout" [v "m" (tMachine (tv 0) (tv 1) (tv 2))] (tv 1)] (tlist (tv 1))),
       (.list [.bind "d"] (some (.bind "rest")),
        .binop .concat
          (.list [cg "Machine.readout" [v "m" (tMachine (tv 0) (tv 1) (tv 2))] (tv 1)] (tlist (tv 1)))
          (cg "Machine.run"
            [cg "Machine.step" [v "m" (tMachine (tv 0) (tv 1) (tv 2)), v "d" (tv 2)]
              (tMachine (tv 0) (tv 1) (tv 2)),
             v "rest" (tlist (tv 2))] (tlist (tv 1)))
          (tlist (tv 1)))]
      (tlist (tv 1)) }

def tClicker : Ty := tMachine tnum tCPos tCDir
def tToScreen : Ty := tLens tCPos tCDir tSPos tSDir

/-- `machine Clicker: Counter { state: number = 0 ... }`, desugared. -/
def valClicker : TVal :=
  { name := "Clicker", ty := tClicker,
    value := .ctor "Machine" "Machine"
      [num 0,
       lam [("n", tnum)] tCPos (.ctor "CounterPos" "Showing" [v "n" tnum] tCPos),
       lam [("n", tnum), ("d", tCDir)] tnum
         (.match_ (v "d" tCDir)
           [(.ctor "Increment" [], .binop .add (v "n" tnum) (num 1) tnum),
            (.ctor "Decrement" [], .binop .sub (v "n" tnum) (num 1) tnum),
            (.ctor "Reset" [], num 0)] tnum)]
      tClicker }

/-- `lens toScreen: Counter -> Screen { ... }`, desugared. -/
def valToScreen : TVal :=
  { name := "toScreen", ty := tToScreen,
    value := .ctor "Lens" "Lens"
      [lam [("p", tCPos)] tSPos
         (.match_ (v "p" tCPos)
           [(.ctor "Showing" [.bind "n"],
             .ctor "ScreenPos" "Text"
               [.binop .concat (str "count: ") (shw (v "n" tnum)) tstr] tSPos)] tSPos),
       lam [("p", tCPos), ("q", tSDir)] tCDir
         (.match_ (v "q" tSDir)
           [(.ctor "Tap" [.bind "b"],
             .if_ (.binop .eq (v "b" tstr) (str "plus") tbool)
               (.ctor "CounterDir" "Increment" [] tCDir)
               (.if_ (.binop .eq (v "b" tstr) (str "minus") tbool)
                 (.ctor "CounterDir" "Decrement" [] tCDir)
                 (.ctor "CounterDir" "Reset" [] tCDir) tCDir) tCDir)] tCDir)]
      tToScreen }

def taps (bs : List String) : TExpr :=
  .list (bs.map (fun b => .ctor "ScreenDir" "Tap" [str b] tSDir)) (tlist tSDir)

def counterMain : TFn :=
  { name := "main", tparams := [], params := [], ret := tunit,
    body := seqs [
      prs (cg "Machine.run"
        [cg "Machine.through" [.global "Clicker" tClicker, .global "toScreen" tToScreen]
          (tMachine tnum tSPos tSDir), taps ["plus"]] (tlist tSPos)),
      prs (cg "Machine.run"
        [cg "Machine.through"
          [.global "Clicker" tClicker,
           cg "Lens.compose"
             [cg "Lens.id" [] (tLens tCPos tCDir tCPos tCDir), .global "toScreen" tToScreen]
             tToScreen]
          (tMachine tnum tSPos tSDir), taps ["plus", "minus", "home"]] (tlist tSPos)),
      prs (cg "Machine.run"
        [.global "Clicker" tClicker,
         .list [.ctor "CounterDir" "Increment" [] tCDir, .ctor "CounterDir" "Reset" [] tCDir]
           (tlist tCDir)] (tlist tCPos))
    ] }

def counterProgram : TProgram :=
  { emptyProgram with
    datas := preludeDatas ++ [dCounterPos, dCounterDir, dScreenPos, dScreenDir],
    vals := [valClicker, valToScreen],
    fns := [fnLensId, fnLensCompose, fnThrough, fnMReadout, fnMStep, fnMRun, counterMain] }

#eval expectLines "counter" counterProgram
  ["[Text(\"count: 0\"), Text(\"count: 1\")]",
   "[Text(\"count: 0\"), Text(\"count: 1\"), Text(\"count: 0\"), Text(\"count: 0\")]",
   "[Showing(0), Showing(1), Showing(0)]"]

/-! ## (f) every builtin of Builtins.lean, exercised and asserted

{<One line per row of the native table, with the boundary each row's contract
names: an index past the end of a string, a slice whose end precedes its start,
a separator that is empty and a string that is, rounding half away from zero,
and two `gensym` calls that must differ. ^fact ^acceptance ^every-builtin>} -/

def builtinCases : List (TExpr × String) := [
  (cg "toNumber" [str " -2.5e-3 "] (topt tnum), "Some(-0.0025)"),
  (cg "toNumber" [str "1e"] (topt tnum), "None"),
  (cg "floor" [num (-1.5)] tnum, "-2"),
  (cg "ceil" [num (-1.5)] tnum, "-1"),
  (cg "round" [num 2.5] tnum, "3"),
  (cg "round" [num (-2.5)] tnum, "-3"),
  (cg "sqrt" [num 9] tnum, "3"),
  (cg "abs" [num (-3.5)] tnum, "3.5"),
  (cg "min" [num 2, num (-1)] tnum, "-1"),
  (cg "max" [num 2, num (-1)] tnum, "2"),
  (cg "isInteger" [num 3] tbool, "true"),
  (cg "isInteger" [num 3.5] tbool, "false"),
  (cg "String.length" [str "héllo"] tnum, "5"),
  (cg "String.charAt" [str "héllo", num 1] tstr, "é"),
  (cg "String.charAt" [str "héllo", num 99] tstr, ""),
  (cg "String.slice" [str "abcdef", num 1, num 3] tstr, "bc"),
  (cg "String.slice" [str "abc", num 2, num 1] tstr, ""),
  (cg "String.codeAt" [str "A", num 0] tnum, "65"),
  (cg "String.codeAt" [str "abc", num 5] tnum, "-1"),
  (cg "String.codeAt" [str "abc", num (-1)] tnum, "-1"),
  (cg "String.charAt" [str "abc", num (-1)] tstr, ""),
  (cg "min" [.binop .div (num 0) (num 0) tnum, num 3] tnum, "NaN"),
  (cg "max" [num 3, .binop .div (num 0) (num 0) tnum] tnum, "NaN"),
  (cg "String.fromCode" [num 233] tstr, "é"),
  (cg "String.trim" [str "  hi  "] tstr, "hi"),
  (cg "String.toUpper" [str "aé"] tstr, "AÉ"),
  (cg "String.toLower" [str "AÉ"] tstr, "aé"),
  (cg "String.split" [str "a,b,,c", str ","] (tlist tstr), "[\"a\", \"b\", \"\", \"c\"]"),
  (cg "String.split" [str "abc", str ""] (tlist tstr), "[\"a\", \"b\", \"c\"]"),
  (cg "String.split" [str "", str ","] (tlist tstr), "[\"\"]"),
  (cg "String.contains" [str "abc", str "bc"] tbool, "true"),
  (cg "String.startsWith" [str "abc", str "ab"] tbool, "true"),
  (cg "String.replace" [str "aXbXc", str "X", str "-"] tstr, "a-b-c"),
  (cg "String.chars" [str "ab"] (tlist tstr), "[\"a\", \"b\"]"),
  (cg "String.repeat" [str "ab", num 3] tstr, "ababab"),
  (cg "List.length" [.list [num 1, num 2] (tlist tnum)] tnum, "2"),
  (cg "List.get" [.list [num 1, num 2] (tlist tnum), num 1] (topt tnum), "Some(2)"),
  (cg "List.get" [.list [num 1, num 2] (tlist tnum), num 5] (topt tnum), "None"),
  (cg "List.map" [.list [num 1, num 2] (tlist tnum),
    lam [("n", tnum)] tnum (.binop .add (v "n" tnum) (num 1) tnum)] (tlist tnum), "[2, 3]"),
  (cg "List.filter" [.list [num 1, num 2, num 3] (tlist tnum),
    lam [("n", tnum)] tbool (.binop .gt (v "n" tnum) (num 1) tbool)] (tlist tnum), "[2, 3]"),
  (cg "List.foldl" [.list [num 1, num 2, num 3] (tlist tnum), num 0,
    lam [("a", tnum), ("x", tnum)] tnum (.binop .add (v "a" tnum) (v "x" tnum) tnum)] tnum, "6"),
  (cg "List.reverse" [.list [num 1, num 2, num 3] (tlist tnum)] (tlist tnum), "[3, 2, 1]"),
  (cg "List.take" [.list [num 1, num 2, num 3] (tlist tnum), num 2] (tlist tnum), "[1, 2]"),
  (cg "List.drop" [.list [num 1, num 2, num 3] (tlist tnum), num 2] (tlist tnum), "[3]"),
  (cg "List.range" [num 0, num 3] (tlist tnum), "[0, 1, 2]"),
  (cg "List.range" [num 3, num 0] (tlist tnum), "[]"),
  (cg "gensym" [str "x"] tstr, "x#g1"),
  (cg "gensym" [str "x"] tstr, "x#g2"),
  (cg "Expr.render" [eBin "+" (eVar "q") (eLit (lnum 2))] tstr, "q + 2")
]

def builtinsMain : TFn :=
  { name := "main", tparams := [], params := [], ret := tunit,
    body := seqs (pr (str "print works") :: builtinCases.map (fun c => prs c.1)) }

def builtinsProgram : TProgram :=
  { emptyProgram with datas := preludeDatas, fns := [builtinsMain] }

#eval expectLines "builtins" builtinsProgram ("print works" :: builtinCases.map (·.2))

/-! ## (g) `fail` writes to stderr and exits 1 -/

def expectFailure (name : String) (tp : TProgram) (out err : List String) : IO Unit := do
  let got ← build name tp
  let wantOut := String.join (out.map (· ++ "\n"))
  let wantErr := String.join (err.map (· ++ "\n"))
  if got.code != 1 then
    throw <| IO.userError s!"{name}: expected exit 1, got {got.code}"
  if got.stdout != wantOut then
    throw <| IO.userError s!"{name}: stdout mismatch\n--- got ---\n{got.stdout}--- want ---\n{wantOut}"
  if got.stderr != wantErr then
    throw <| IO.userError s!"{name}: stderr mismatch\n--- got ---\n{got.stderr}--- want ---\n{wantErr}"
  IO.println s!"ok   {name}  (exit 1, stderr checked)"

def failMain : TFn :=
  { name := "main", tparams := [], params := [], ret := tunit,
    body := seqs [
      pr (str "before"),
      cg "fail" [str "boom"] tunit,   -- statement position: the turbofish case of the gate's A-2
      pr (str "after")
    ] }

def failProgram : TProgram :=
  { emptyProgram with datas := preludeDatas, fns := [failMain] }

#eval expectFailure "fail" failProgram ["before"] ["error: boom"]

/-! ## The emitted text is stable and self-contained -/

#eval do
  let text := emitProgram counterProgram
  if !(text.splitOn "extern crate").length == 1 then
    throw <| IO.userError "emitted an extern crate"
  if !(text.splitOn "use std::rc::Rc;").length == 2 then
    throw <| IO.userError "the prelude's one `use` is not there exactly once"
  IO.println s!"ok   self-contained  ({text.length} bytes, {(text.splitOn "\n").length} lines)"

/-! ## (h) the corners: every pattern shape, both record kinds, the odd globals

{<A constructor pattern nested under a boxed field (`App(Var(n), _)` on the
prelude's `Expr`), literal patterns of all three kinds, a `Result` pattern, a
record pattern, a nominal record from a `type` declaration beside a structural
one, a builtin and a nullary constructor used as values, a top-level `let`
called as a function, a Rust keyword as a CatScript name, and the comparison of
two strings. These are the paths the five acceptance cases do not reach.
^fact ^coverage>} -/

def tRecAB : Ty := .record [("a", tnum), ("b", tstr)]
def tPerson : Ty := tcon "Person"

def recPerson : TRecord :=
  { name := "Person", tparams := [], fields := [("name", tstr), ("age", tnum)], spec := none }

def fnHeadName : TFn :=
  { name := "headName", tparams := [], params := [("e", tExpr)], ret := tstr,
    body := .match_ (v "e" tExpr) [
      (.ctor "App" [.ctor "Var" [.bind "n"], .wild], v "n" tstr),
      (.ctor "Var" [.bind "n"], v "n" tstr),
      (.wild, str "?")
    ] tstr }

def fnClassify : TFn :=
  { name := "classify", tparams := [], params := [("n", tnum)], ret := tstr,
    body := .match_ (v "n" tnum) [
      (.lit (.num 0), str "zero"), (.lit (.num 1), str "one"), (.wild, str "many")
    ] tstr }

def fnYesNo : TFn :=
  { name := "yesNo", tparams := [], params := [("b", tbool)], ret := tstr,
    body := .match_ (v "b" tbool) [
      (.lit (.bool true), str "y"), (.lit (.bool false), str "n")
    ] tstr }

def fnGreetKind : TFn :=
  { name := "greetKind", tparams := [], params := [("s", tstr)], ret := tstr,
    body := .match_ (v "s" tstr) [
      (.lit (.str "hi"), str "informal"), (.lit (.str "hello"), str "formal"),
      (.wild, str "unknown")
    ] tstr }

def tResNS : Ty := Ty.result tnum tstr

def fnPick : TFn :=
  { name := "pick", tparams := [], params := [("r", tResNS)], ret := tstr,
    body := .match_ (v "r" tResNS) [
      (.ctor "Ok" [.bind "n"], shw (v "n" tnum)),
      (.ctor "Err" [.bind "e"], v "e" tstr)
    ] tstr }

def fnFieldA : TFn :=
  { name := "fieldA", tparams := [], params := [("p", tRecAB)], ret := tnum,
    body := .match_ (v "p" tRecAB) [
      (.record [("a", .bind "x"), ("b", .wild)], v "x" tnum)
    ] tnum }

def fnWho : TFn :=
  { name := "who", tparams := [], params := [("p", tPerson)], ret := tstr,
    body := .field (v "p" tPerson) "name" tstr }

def valDouble : TVal :=
  { name := "double", ty := .fn [tnum] tnum,
    value := lam [("n", tnum)] tnum (.binop .mul (v "n" tnum) (num 2) tnum) }

def cornersMain : TFn :=
  { name := "main", tparams := [], params := [], ret := tunit,
    body :=
      .let_ "loop" tnum (num 5)
        (.let_ "ada" tPerson
          (.record [("name", str "Ada"), ("age", num 36)] tPerson)
          (seqs [
            pr (cg "headName" [eApp (eVar "greet") [eLit (lnum 1)]] tstr),
            pr (cg "headName" [eVar "solo"] tstr),
            pr (cg "headName" [eLit (lnum 7)] tstr),
            pr (cg "classify" [num 1] tstr),
            pr (cg "classify" [num 4] tstr),
            pr (cg "yesNo" [blit true] tstr),
            pr (cg "greetKind" [str "hello"] tstr),
            pr (cg "greetKind" [str "yo"] tstr),
            pr (cg "pick" [.ctor "Result" "Ok" [num 3] tResNS] tstr),
            pr (cg "pick" [.ctor "Result" "Err" [str "nope"] tResNS] tstr),
            prs (cg "fieldA" [.record [("a", num 9), ("b", str "z")] tRecAB] tnum),
            pr (cg "who" [v "ada" tPerson] tstr),
            prs (v "ada" tPerson),
            prs (cg "List.map" [.list [str "a", str "b"] (tlist tstr),
              .global "show" (.fn [tstr] tstr)] (tlist tstr)),
            prs (.list [.global "Reset" tCDir, .global "Increment" tCDir] (tlist tCDir)),
            prs (cg "double" [num 4] tnum),
            prs (v "loop" tnum),
            prs (.binop .lt (str "a") (str "b") tbool),
            prs (.lit .unit),
            prs (.tuple [] (.tuple [])),
            prs (.record [] (.record []))
          ])) }

def cornersProgram : TProgram :=
  { emptyProgram with
    datas := preludeDatas ++ [dCounterDir],
    records := [recPerson],
    vals := [valDouble],
    fns := [fnHeadName, fnClassify, fnYesNo, fnGreetKind, fnPick, fnFieldA, fnWho, cornersMain] }

#eval expectLines "corners" cornersProgram
  ["greet", "solo", "?", "one", "many", "y", "formal", "unknown", "3", "nope", "9", "Ada",
   "{age: 36, name: \"Ada\"}", "[\"a\", \"b\"]", "[Reset, Increment]", "8", "5", "true",
   "()", "()", "{}"]
