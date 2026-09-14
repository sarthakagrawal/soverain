import CatScript.Infer
/-!
# Tests — the types workstream

{<There is no parser in this branch, so every program here is a `Program` value
built by hand from Syntax.lean's constructors. The prelude below is a
transcription of `Prelude.source`, declaration for declaration, and the test
that it type-checks is the acceptance criterion the contract states: the
prelude MUST type-check under this checker. Where a transcription differs from
the source the difference is named in a comment. ^method ^hand-built
^no-parser>}

Run:  lake env lean Tests/Infer.lean     (exit 0 = every test passed)
-/

open CatScript

namespace Build

abbrev E := Expr
abbrev P := Pattern
abbrev T := TypeExpr

def ev (s : String) : E := .var s
def en (x : Float) : E := .lit (.num x)
def es (s : String) : E := .lit (.str s)
def eb (b : Bool) : E := .lit (.bool b)
def eunit : E := .lit .unit
def ap (f : String) (args : List E) : E := .app (.var f) args
def apx (f : E) (args : List E) : E := .app f args
def ctor (n : String) (args : List E := []) : E := .ctor n args
def mtch (s : E) (arms : List (P × E)) : E := .match_ s arms
def lam (ps : List String) (b : E) : E := .lam ps b
def iff (c t e : E) : E := .if_ c t e
def bop (o : BinOp) (a b : E) : E := .binop o a b
def cat (a b : E) : E := .binop .concat a b
def tup (xs : List E) : E := .tuple xs
def lst (xs : List E) : E := .list xs
def letE (n : String) (val body : E) : E := .let_ n none val body
def seqE : List E → E
  | [] => eunit
  | [x] => x
  | x :: rest => .seq x (seqE rest)
def dot (e : E) (f : String) : E := .field e f
def meth (e : E) (m : String) (args : List E) : E := .app (.field e m) args

def pw : P := .wild
def pb (s : String) : P := .bind s
def pc (n : String) (args : List P := []) : P := .ctor n args
def pt (xs : List P) : P := .tuple xs
def pl (xs : List P) (r : Option P := none) : P := .list xs r
def pnil : P := .list [] none
def pls (s : String) : P := .lit (.str s)
def pln (x : Float) : P := .lit (.num x)

def tn (s : String) (args : List T := []) : T := .named s args
def tnum : T := tn "number"
def tstr : T := tn "string"
def tbool : T := tn "boolean"
def tunit : T := tn "unit"
def tlist (a : T) : T := tn "List" [a]
def topt (a : T) : T := tn "Option" [a]
def tres (a b : T) : T := tn "Result" [a, b]
def tfun (ps : List T) (r : T) : T := .fn ps r
def ttup (xs : List T) : T := .tuple xs
def tvar (s : String) : T := tn s
def tvalue : T := tn "Value"

def dfn (name : String) (tps : List String) (params : List (String × T)) (ret : T) (body : E) : Decl :=
  .fn name tps (params.map (fun p => (p.1, some p.2))) (some ret) body
/-- A function whose return type is inferred. -/
def dfn' (name : String) (params : List (String × T)) (body : E) : Decl :=
  .fn name [] (params.map (fun p => (p.1, some p.2))) none body
def ddata (name : String) (tps : List String) (cs : List (String × List (String × T))) : Decl :=
  .data name tps (cs.map (fun c => ⟨c.1, c.2⟩))

end Build

open Build

/-! ## The prelude, transcribed from `CatScript.Prelude.source` -/

def preludeData : List Decl := [
  ddata "Option" ["T"] [("None", []), ("Some", [("value", tvar "T")])],
  ddata "Result" ["T", "E"] [("Ok", [("value", tvar "T")]), ("Err", [("error", tvar "E")])],
  ddata "Lit" [] [("LNum", [("value", tnum)]), ("LStr", [("value", tstr)]),
                  ("LBool", [("value", tbool)]), ("LUnit", [])],
  ddata "Pat" [] [
    ("PWild", []), ("PBind", [("name", tstr)]), ("PLit", [("lit", tn "Lit")]),
    ("PCtor", [("name", tstr), ("args", tlist (tn "Pat"))]),
    ("PRecord", [("fields", tlist (ttup [tstr, tn "Pat"]))]),
    ("PTuple", [("items", tlist (tn "Pat"))]),
    ("PList", [("items", tlist (tn "Pat")), ("rest", topt (tn "Pat"))])],
  ddata "Expr" [] [
    ("Const", [("lit", tn "Lit")]),
    ("Var", [("name", tstr)]),
    ("Lam", [("params", tlist tstr), ("body", tn "Expr")]),
    ("App", [("fn", tn "Expr"), ("args", tlist (tn "Expr"))]),
    ("Let", [("name", tstr), ("value", tn "Expr"), ("body", tn "Expr")]),
    ("If", [("cond", tn "Expr"), ("thenBranch", tn "Expr"), ("elseBranch", tn "Expr")]),
    ("Match", [("scrutinee", tn "Expr"), ("arms", tlist (ttup [tn "Pat", tn "Expr"]))]),
    ("Record", [("fields", tlist (ttup [tstr, tn "Expr"]))]),
    ("Field", [("target", tn "Expr"), ("name", tstr)]),
    ("ListE", [("items", tlist (tn "Expr"))]),
    ("Tuple", [("items", tlist (tn "Expr"))]),
    ("BinOp", [("op", tstr), ("left", tn "Expr"), ("right", tn "Expr")]),
    ("UnOp", [("op", tstr), ("operand", tn "Expr")]),
    ("Ctor", [("name", tstr), ("args", tlist (tn "Expr"))]),
    ("Quote", [("body", tn "Expr")]),
    ("Splice", [("body", tn "Expr")]),
    ("Escape", [("body", tn "Expr")]),
    ("MacroCall", [("name", tstr), ("args", tlist (tn "Expr"))]),
    ("Seq", [("first", tn "Expr"), ("rest", tn "Expr")])],
  ddata "Value" [] [
    ("Null", []), ("Bool", [("value", tbool)]), ("Num", [("value", tnum)]),
    ("Str", [("value", tstr)]), ("Arr", [("items", tlist tvalue)]),
    ("Obj", [("fields", tlist (ttup [tstr, tvalue]))])],
  ddata "Cmp" [] [("Lt", []), ("Le", []), ("Gt", []), ("Ge", []), ("Eq", [])],
  ddata "TypeSpec" [] [
    ("TNumber", [("integer", tbool), ("bounds", tlist (ttup [tn "Cmp", tnum]))]),
    ("TString", [("lengthBounds", tlist (ttup [tn "Cmp", tnum]))]),
    ("TBoolean", []),
    ("TLiteral", [("lit", tn "Lit")]),
    ("TArray", [("elem", tn "TypeSpec")]),
    ("TObject", [("fields", tlist (ttup [tstr, tn "TypeSpec"]))]),
    ("TOptional", [("inner", tn "TypeSpec")]),
    ("TUnion", [("alts", tlist (tn "TypeSpec"))]),
    ("TUnknown", []),
    ("TNamed", [("name", tstr)])],
  ddata "TypeError" [] [("TypeError", [("path", tstr), ("message", tstr)])],
  ddata "Lens" ["PP", "PD", "QP", "QD"]
    [("Lens", [("onPos", tfun [tvar "PP"] (tvar "QP")),
               ("onDir", tfun [tvar "PP", tvar "QD"] (tvar "PD"))])],
  ddata "Machine" ["S", "PP", "PD"]
    [("Machine", [("state", tvar "S"),
                  ("readout", tfun [tvar "S"] (tvar "PP")),
                  ("update", tfun [tvar "S", tvar "PD"] (tvar "S"))])]
]

/-- The categorical core: Poly.lean's `MonoLens` and `MonoMachine`, in CatScript. -/
def preludeCategory : List Decl := [
  dfn "Lens.id" ["P", "D"] [] (tn "Lens" [tvar "P", tvar "D", tvar "P", tvar "D"])
    (ctor "Lens" [lam ["p"] (ev "p"), lam ["p", "d"] (ev "d")]),
  dfn "Lens.compose" ["PP", "PD", "QP", "QD", "RP", "RD"]
    [("f", tn "Lens" [tvar "PP", tvar "PD", tvar "QP", tvar "QD"]),
     ("g", tn "Lens" [tvar "QP", tvar "QD", tvar "RP", tvar "RD"])]
    (tn "Lens" [tvar "PP", tvar "PD", tvar "RP", tvar "RD"])
    (mtch (tup [ev "f", ev "g"])
      [(pt [pc "Lens" [pb "fPos", pb "fDir"], pc "Lens" [pb "gPos", pb "gDir"]],
        ctor "Lens"
          [lam ["p"] (ap "gPos" [ap "fPos" [ev "p"]]),
           lam ["p", "r"] (ap "fDir" [ev "p", ap "gDir" [ap "fPos" [ev "p"], ev "r"]])])]),
  dfn "Machine.through" ["S", "PP", "PD", "QP", "QD"]
    [("m", tn "Machine" [tvar "S", tvar "PP", tvar "PD"]),
     ("l", tn "Lens" [tvar "PP", tvar "PD", tvar "QP", tvar "QD"])]
    (tn "Machine" [tvar "S", tvar "QP", tvar "QD"])
    (mtch (tup [ev "m", ev "l"])
      [(pt [pc "Machine" [pb "s0", pb "readout", pb "update"], pc "Lens" [pb "onPos", pb "onDir"]],
        ctor "Machine"
          [ev "s0",
           lam ["s"] (ap "onPos" [ap "readout" [ev "s"]]),
           lam ["s", "e"] (ap "update" [ev "s", ap "onDir" [ap "readout" [ev "s"], ev "e"]])])]),
  dfn "Machine.readout" ["S", "P", "D"]
    [("m", tn "Machine" [tvar "S", tvar "P", tvar "D"])] (tvar "P")
    (mtch (ev "m") [(pc "Machine" [pb "s", pb "readout", pw], ap "readout" [ev "s"])]),
  dfn "Machine.step" ["S", "P", "D"]
    [("m", tn "Machine" [tvar "S", tvar "P", tvar "D"]), ("d", tvar "D")]
    (tn "Machine" [tvar "S", tvar "P", tvar "D"])
    (mtch (ev "m")
      [(pc "Machine" [pb "s", pb "readout", pb "update"],
        ctor "Machine" [ap "update" [ev "s", ev "d"], ev "readout", ev "update"])]),
  dfn "Machine.run" ["S", "P", "D"]
    [("m", tn "Machine" [tvar "S", tvar "P", tvar "D"]), ("ds", tlist (tvar "D"))]
    (tlist (tvar "P"))
    (mtch (ev "ds")
      [(pnil, lst [ap "Machine.readout" [ev "m"]]),
       (pl [pb "d"] (some (pb "rest")),
        cat (lst [ap "Machine.readout" [ev "m"]])
            (ap "Machine.run" [ap "Machine.step" [ev "m", ev "d"], ev "rest"]))])
]

def preludeOptionResult : List Decl := [
  dfn "Option.map" ["T", "U"] [("o", topt (tvar "T")), ("f", tfun [tvar "T"] (tvar "U"))]
    (topt (tvar "U"))
    (mtch (ev "o") [(pc "None", ctor "None"), (pc "Some" [pb "x"], ctor "Some" [ap "f" [ev "x"]])]),
  dfn "Option.flatMap" ["T", "U"] [("o", topt (tvar "T")), ("f", tfun [tvar "T"] (topt (tvar "U")))]
    (topt (tvar "U"))
    (mtch (ev "o") [(pc "None", ctor "None"), (pc "Some" [pb "x"], ap "f" [ev "x"])]),
  dfn "Option.unwrapOr" ["T"] [("o", topt (tvar "T")), ("fallback", tvar "T")] (tvar "T")
    (mtch (ev "o") [(pc "None", ev "fallback"), (pc "Some" [pb "x"], ev "x")]),
  dfn "Option.isSome" ["T"] [("o", topt (tvar "T"))] tbool
    (mtch (ev "o") [(pc "None", eb false), (pc "Some" [pw], eb true)]),
  dfn "Result.map" ["T", "U", "E"]
    [("r", tres (tvar "T") (tvar "E")), ("f", tfun [tvar "T"] (tvar "U"))]
    (tres (tvar "U") (tvar "E"))
    (mtch (ev "r") [(pc "Ok" [pb "x"], ctor "Ok" [ap "f" [ev "x"]]),
                    (pc "Err" [pb "e"], ctor "Err" [ev "e"])]),
  dfn "Result.mapErr" ["T", "E", "F"]
    [("r", tres (tvar "T") (tvar "E")), ("f", tfun [tvar "E"] (tvar "F"))]
    (tres (tvar "T") (tvar "F"))
    (mtch (ev "r") [(pc "Ok" [pb "x"], ctor "Ok" [ev "x"]),
                    (pc "Err" [pb "e"], ctor "Err" [ap "f" [ev "e"]])]),
  dfn "Result.flatMap" ["T", "U", "E"]
    [("r", tres (tvar "T") (tvar "E")), ("f", tfun [tvar "T"] (tres (tvar "U") (tvar "E")))]
    (tres (tvar "U") (tvar "E"))
    (mtch (ev "r") [(pc "Ok" [pb "x"], ap "f" [ev "x"]),
                    (pc "Err" [pb "e"], ctor "Err" [ev "e"])]),
  dfn "Result.isOk" ["T", "E"] [("r", tres (tvar "T") (tvar "E"))] tbool
    (mtch (ev "r") [(pc "Ok" [pw], eb true), (pc "Err" [pw], eb false)]),
  dfn "Result.unwrapOr" ["T", "E"]
    [("r", tres (tvar "T") (tvar "E")), ("fallback", tvar "T")] (tvar "T")
    (mtch (ev "r") [(pc "Ok" [pb "x"], ev "x"), (pc "Err" [pw], ev "fallback")])
]

def preludeList : List Decl := [
  dfn "List.head" ["T"] [("xs", tlist (tvar "T"))] (topt (tvar "T"))
    (mtch (ev "xs") [(pnil, ctor "None"), (pl [pb "x"] (some pw), ctor "Some" [ev "x"])]),
  dfn "List.tail" ["T"] [("xs", tlist (tvar "T"))] (tlist (tvar "T"))
    (mtch (ev "xs") [(pnil, lst []), (pl [pw] (some (pb "rest")), ev "rest")]),
  dfn "List.isEmpty" ["T"] [("xs", tlist (tvar "T"))] tbool
    (mtch (ev "xs") [(pnil, eb true), (pw, eb false)]),
  dfn "List.push" ["T"] [("xs", tlist (tvar "T")), ("x", tvar "T")] (tlist (tvar "T"))
    (cat (ev "xs") (lst [ev "x"])),
  dfn "List.any" ["T"] [("xs", tlist (tvar "T")), ("p", tfun [tvar "T"] tbool)] tbool
    (mtch (ev "xs")
      [(pnil, eb false),
       (pl [pb "x"] (some (pb "rest")),
        iff (ap "p" [ev "x"]) (eb true) (ap "List.any" [ev "rest", ev "p"]))]),
  dfn "List.all" ["T"] [("xs", tlist (tvar "T")), ("p", tfun [tvar "T"] tbool)] tbool
    (mtch (ev "xs")
      [(pnil, eb true),
       (pl [pb "x"] (some (pb "rest")),
        iff (ap "p" [ev "x"]) (ap "List.all" [ev "rest", ev "p"]) (eb false))]),
  dfn "List.find" ["T"] [("xs", tlist (tvar "T")), ("p", tfun [tvar "T"] tbool)] (topt (tvar "T"))
    (mtch (ev "xs")
      [(pnil, ctor "None"),
       (pl [pb "x"] (some (pb "rest")),
        iff (ap "p" [ev "x"]) (ctor "Some" [ev "x"]) (ap "List.find" [ev "rest", ev "p"]))]),
  dfn "List.zip" ["T", "U"] [("xs", tlist (tvar "T")), ("ys", tlist (tvar "U"))]
    (tlist (ttup [tvar "T", tvar "U"]))
    (mtch (tup [ev "xs", ev "ys"])
      [(pt [pl [pb "x"] (some (pb "xr")), pl [pb "y"] (some (pb "yr"))],
        cat (lst [tup [ev "x", ev "y"]]) (ap "List.zip" [ev "xr", ev "yr"])),
       (pw, lst [])]),
  dfn "List.flatMap" ["T", "U"]
    [("xs", tlist (tvar "T")), ("f", tfun [tvar "T"] (tlist (tvar "U")))] (tlist (tvar "U"))
    (ap "List.foldl" [ev "xs", lst [], lam ["acc", "x"] (cat (ev "acc") (ap "f" [ev "x"]))]),
  dfn "List.sum" [] [("xs", tlist tnum)] tnum
    (ap "List.foldl" [ev "xs", en 0, lam ["acc", "x"] (bop .add (ev "acc") (ev "x"))]),
  dfn "List.join" [] [("xs", tlist tstr), ("sep", tstr)] tstr
    (mtch (ev "xs")
      [(pnil, es ""),
       (pl [pb "x"], ev "x"),
       (pl [pb "x"] (some (pb "rest")),
        cat (cat (ev "x") (ev "sep")) (ap "List.join" [ev "rest", ev "sep"]))]),
  dfn "List.insertBy" ["T"]
    [("xs", tlist (tvar "T")), ("x", tvar "T"), ("key", tfun [tvar "T"] tnum)] (tlist (tvar "T"))
    (mtch (ev "xs")
      [(pnil, lst [ev "x"]),
       (pl [pb "y"] (some (pb "rest")),
        iff (bop .le (ap "key" [ev "x"]) (ap "key" [ev "y"]))
            (cat (lst [ev "x", ev "y"]) (ev "rest"))
            (cat (lst [ev "y"]) (ap "List.insertBy" [ev "rest", ev "x", ev "key"])))]),
  dfn "List.sortBy" ["T"] [("xs", tlist (tvar "T")), ("key", tfun [tvar "T"] tnum)]
    (tlist (tvar "T"))
    (ap "List.foldl"
      [ev "xs", lst [], lam ["acc", "x"] (ap "List.insertBy" [ev "acc", ev "x", ev "key"])])
]

def preludeValue : List Decl := [
  dfn "TypeError.render" [] [("e", tn "TypeError")] tstr
    (mtch (ev "e")
      [(pc "TypeError" [pb "path", pb "message"],
        iff (bop .eq (ev "path") (es "")) (ev "message")
            (cat (cat (ev "path") (es " ")) (ev "message")))]),
  dfn "Value.quote" [] [("s", tstr)] tstr
    (cat (cat (es "\"")
      (ap "List.join"
        [ap "List.map" [ap "String.chars" [ev "s"],
          lam ["c"]
            (iff (bop .eq (ev "c") (es "\"")) (es "\\\"")
            (iff (bop .eq (ev "c") (es "\\")) (es "\\\\")
            (iff (bop .eq (ev "c") (es "\n")) (es "\\n")
            (iff (bop .eq (ev "c") (es "\t")) (es "\\t")
            (iff (bop .eq (ev "c") (es "\r")) (es "\\r")
                 (ev "c"))))))],
         es ""])) (es "\"")),
  dfn "Value.render" [] [("v", tvalue)] tstr
    (mtch (ev "v")
      [(pc "Null", es "null"),
       (pc "Bool" [pb "b"], ap "show" [ev "b"]),
       (pc "Num" [pb "n"], ap "show" [ev "n"]),
       (pc "Str" [pb "s"], ap "Value.quote" [ev "s"]),
       (pc "Arr" [pb "items"],
        cat (cat (es "[") (ap "List.join" [ap "List.map" [ev "items", ev "Value.render"], es ","]))
            (es "]")),
       (pc "Obj" [pb "fields"],
        cat (cat (es "{")
          (ap "List.join"
            [ap "List.map" [ev "fields",
               lam ["f"] (mtch (ev "f")
                 [(pt [pb "k", pb "x"],
                   cat (cat (ap "Value.quote" [ev "k"]) (es ":")) (ap "Value.render" [ev "x"]))])],
             es ","]))
          (es "}"))]),
  dfn "Value.lookup" [] [("fields", tlist (ttup [tstr, tvalue])), ("name", tstr)] (topt tvalue)
    (mtch (ev "fields")
      [(pnil, ctor "None"),
       (pl [pt [pb "k", pb "x"]] (some (pb "rest")),
        iff (bop .eq (ev "k") (ev "name")) (ctor "Some" [ev "x"])
            (ap "Value.lookup" [ev "rest", ev "name"]))]),
  dfn "Value.field" [] [("fields", tlist (ttup [tstr, tvalue])), ("name", tstr)] tvalue
    (ap "Option.unwrapOr" [ap "Value.lookup" [ev "fields", ev "name"], ctor "Null"]),
  dfn "Value.asNumber" [] [("v", tvalue)] tnum
    (mtch (ev "v") [(pc "Num" [pb "x"], ev "x"), (pw, ap "fail" [es "expected a number"])]),
  dfn "Value.asString" [] [("v", tvalue)] tstr
    (mtch (ev "v") [(pc "Str" [pb "x"], ev "x"), (pw, ap "fail" [es "expected a string"])]),
  dfn "Value.asBool" [] [("v", tvalue)] tbool
    (mtch (ev "v") [(pc "Bool" [pb "x"], ev "x"), (pw, ap "fail" [es "expected a boolean"])]),
  dfn "Value.asList" [] [("v", tvalue)] (tlist tvalue)
    (mtch (ev "v") [(pc "Arr" [pb "xs"], ev "xs"), (pw, ap "fail" [es "expected an array"])]),
  dfn "Value.asFields" [] [("v", tvalue)] (tlist (ttup [tstr, tvalue]))
    (mtch (ev "v") [(pc "Obj" [pb "fs"], ev "fs"), (pw, ap "fail" [es "expected an object"])])
]

def preludeValidator : List Decl := [
  dfn "Lit.text" [] [("l", tn "Lit")] tstr
    (mtch (ev "l")
      [(pc "LNum" [pb "n"], ap "show" [ev "n"]),
       (pc "LStr" [pb "s"], cat (cat (es "'") (ev "s")) (es "'")),
       (pc "LBool" [pb "b"], ap "show" [ev "b"]),
       (pc "LUnit", es "()")]),
  dfn "Lit.matches" [] [("l", tn "Lit"), ("v", tvalue)] tbool
    (mtch (tup [ev "l", ev "v"])
      [(pt [pc "LNum" [pb "n"], pc "Num" [pb "x"]], bop .eq (ev "n") (ev "x")),
       (pt [pc "LStr" [pb "s"], pc "Str" [pb "x"]], bop .eq (ev "s") (ev "x")),
       (pt [pc "LBool" [pb "b"], pc "Bool" [pb "x"]], bop .eq (ev "b") (ev "x")),
       (pw, eb false)]),
  dfn "TypeSpec.expected" [] [("spec", tn "TypeSpec")] tstr
    (mtch (ev "spec")
      [(pc "TNumber" [pb "integer", pw],
        iff (ev "integer") (es "an integer") (es "a number")),
       (pc "TString" [pw], es "a string"),
       (pc "TBoolean", es "a boolean"),
       (pc "TLiteral" [pb "l"], ap "Lit.text" [ev "l"]),
       (pc "TArray" [pw], es "an array"),
       (pc "TObject" [pw], es "an object"),
       (pc "TOptional" [pb "inner"], ap "TypeSpec.expected" [ev "inner"]),
       (pc "TUnion" [pb "alts"],
        ap "List.join" [ap "List.map" [ev "alts", ev "TypeSpec.expected"], es " or "]),
       (pc "TUnknown", es "anything"),
       (pc "TNamed" [pb "name"], ev "name")]),
  dfn "Cmp.holds" [] [("c", tn "Cmp"), ("x", tnum), ("n", tnum)] tbool
    (mtch (ev "c")
      [(pc "Lt", bop .lt (ev "x") (ev "n")),
       (pc "Le", bop .le (ev "x") (ev "n")),
       (pc "Gt", bop .gt (ev "x") (ev "n")),
       (pc "Ge", bop .ge (ev "x") (ev "n")),
       (pc "Eq", bop .eq (ev "x") (ev "n"))]),
  dfn "Cmp.text" [] [("c", tn "Cmp")] tstr
    (mtch (ev "c")
      [(pc "Lt", es "<"), (pc "Le", es "<="), (pc "Gt", es ">"),
       (pc "Ge", es ">="), (pc "Eq", es "==")]),
  dfn "validate" [] [("spec", tn "TypeSpec"), ("v", tvalue)] (tres tvalue (tn "TypeError"))
    (ap "validateAt" [es "", ev "spec", ev "v"]),
  dfn "joinPath" [] [("path", tstr), ("key", tstr)] tstr
    (iff (bop .eq (ev "path") (es "")) (ev "key") (cat (cat (ev "path") (es ".")) (ev "key"))),
  dfn "validateBounds" []
    [("path", tstr), ("x", tnum), ("bounds", tlist (ttup [tn "Cmp", tnum])), ("was", tstr)]
    (tres tvalue (tn "TypeError"))
    (mtch (ev "bounds")
      [(pnil, ctor "Ok" [ctor "Num" [ev "x"]]),
       (pl [pt [pb "c", pb "n"]] (some (pb "rest")),
        iff (ap "Cmp.holds" [ev "c", ev "x", ev "n"])
            (ap "validateBounds" [ev "path", ev "x", ev "rest", ev "was"])
            (ctor "Err" [ctor "TypeError" [ev "path",
              cat (cat (cat (cat (cat (es "must be ") (ap "Cmp.text" [ev "c"])) (es " "))
                   (ap "show" [ev "n"])) (es " (was ")) (cat (ev "was") (es ")"))]]))]),
  dfn "validateLength" []
    [("path", tstr), ("s", tstr), ("bounds", tlist (ttup [tn "Cmp", tnum]))]
    (tres tvalue (tn "TypeError"))
    (mtch (ev "bounds")
      [(pnil, ctor "Ok" [ctor "Str" [ev "s"]]),
       (pl [pt [pb "c", pb "n"]] (some (pb "rest")),
        iff (ap "Cmp.holds" [ev "c", ap "String.length" [ev "s"], ev "n"])
            (ap "validateLength" [ev "path", ev "s", ev "rest"])
            (ctor "Err" [ctor "TypeError" [ev "path",
              cat (cat (cat (cat (cat (es "must have length ") (ap "Cmp.text" [ev "c"])) (es " "))
                   (ap "show" [ev "n"])) (es " (was "))
                  (cat (ap "show" [ap "String.length" [ev "s"]]) (es ")"))]]))]),
  dfn "validateItems" []
    [("path", tstr), ("elem", tn "TypeSpec"), ("items", tlist tvalue), ("i", tnum)]
    (tres tvalue (tn "TypeError"))
    (mtch (ev "items")
      [(pnil, ctor "Ok" [ctor "Null"]),
       (pl [pb "x"] (some (pb "rest")),
        mtch (ap "validateAt"
               [cat (cat (cat (ev "path") (es "[")) (ap "show" [ev "i"])) (es "]"),
                ev "elem", ev "x"])
          [(pc "Err" [pb "e"], ctor "Err" [ev "e"]),
           (pc "Ok" [pw],
            ap "validateItems" [ev "path", ev "elem", ev "rest", bop .add (ev "i") (en 1)])])]),
  dfn "validateFields" []
    [("path", tstr), ("specs", tlist (ttup [tstr, tn "TypeSpec"])),
     ("fields", tlist (ttup [tstr, tvalue]))]
    (tres tvalue (tn "TypeError"))
    (mtch (ev "specs")
      [(pnil, ctor "Ok" [ctor "Null"]),
       (pl [pt [pb "k", pb "s"]] (some (pb "rest")),
        letE "here" (ap "joinPath" [ev "path", ev "k"])
          (letE "step"
            (mtch (ap "Value.lookup" [ev "fields", ev "k"])
              [(pc "None",
                mtch (ev "s")
                  [(pc "TOptional" [pw], ctor "Ok" [ctor "Null"]),
                   (pc "TUnknown", ctor "Ok" [ctor "Null"]),
                   (pw, ctor "Err" [ctor "TypeError" [ev "here",
                      cat (cat (es "must be ") (ap "TypeSpec.expected" [ev "s"]))
                          (es " (was missing)")]])]),
               (pc "Some" [pb "x"], ap "validateAt" [ev "here", ev "s", ev "x"])])
            (mtch (ev "step")
              [(pc "Err" [pb "e"], ctor "Err" [ev "e"]),
               (pc "Ok" [pw], ap "validateFields" [ev "path", ev "rest", ev "fields"])])))]),
  dfn "validateAt" [] [("path", tstr), ("spec", tn "TypeSpec"), ("v", tvalue)]
    (tres tvalue (tn "TypeError"))
    (mtch (ev "spec")
      [(pc "TUnknown", ctor "Ok" [ev "v"]),
       (pc "TNamed" [pb "name"],
        ctor "Err" [ctor "TypeError" [ev "path", cat (es "unresolved type ") (ev "name")]]),
       (pc "TBoolean",
        mtch (ev "v")
          [(pc "Bool" [pw], ctor "Ok" [ev "v"]),
           (pw, ctor "Err" [ctor "TypeError" [ev "path",
              cat (cat (es "must be a boolean (was ") (ap "Value.render" [ev "v"])) (es ")")]])]),
       (pc "TNumber" [pb "integer", pb "bounds"],
        mtch (ev "v")
          [(pc "Num" [pb "x"],
            iff (bop .and (ev "integer") (.unop .not (ap "isInteger" [ev "x"])))
              (ctor "Err" [ctor "TypeError" [ev "path",
                cat (cat (es "must be an integer (was ") (ap "show" [ev "x"])) (es ")")]])
              (ap "validateBounds" [ev "path", ev "x", ev "bounds", ap "show" [ev "x"]])),
           (pw, ctor "Err" [ctor "TypeError" [ev "path",
              cat (cat (cat (es "must be ") (ap "TypeSpec.expected" [ev "spec"])) (es " (was "))
                  (cat (ap "Value.render" [ev "v"]) (es ")"))]])]),
       (pc "TString" [pb "bounds"],
        mtch (ev "v")
          [(pc "Str" [pb "s"], ap "validateLength" [ev "path", ev "s", ev "bounds"]),
           (pw, ctor "Err" [ctor "TypeError" [ev "path",
              cat (cat (es "must be a string (was ") (ap "Value.render" [ev "v"])) (es ")")]])]),
       (pc "TLiteral" [pb "l"],
        iff (ap "Lit.matches" [ev "l", ev "v"]) (ctor "Ok" [ev "v"])
            (ctor "Err" [ctor "TypeError" [ev "path",
              cat (cat (cat (es "must be ") (ap "Lit.text" [ev "l"])) (es " (was "))
                  (cat (ap "Value.render" [ev "v"]) (es ")"))]])),
       (pc "TArray" [pb "elem"],
        mtch (ev "v")
          [(pc "Arr" [pb "items"],
            mtch (ap "validateItems" [ev "path", ev "elem", ev "items", en 0])
              [(pc "Err" [pb "e"], ctor "Err" [ev "e"]),
               (pc "Ok" [pw], ctor "Ok" [ev "v"])]),
           (pw, ctor "Err" [ctor "TypeError" [ev "path",
              cat (cat (es "must be an array (was ") (ap "Value.render" [ev "v"])) (es ")")]])]),
       (pc "TObject" [pb "specs"],
        mtch (ev "v")
          [(pc "Obj" [pb "fields"],
            mtch (ap "validateFields" [ev "path", ev "specs", ev "fields"])
              [(pc "Err" [pb "e"], ctor "Err" [ev "e"]),
               (pc "Ok" [pw], ctor "Ok" [ev "v"])]),
           (pw, ctor "Err" [ctor "TypeError" [ev "path",
              cat (cat (es "must be an object (was ") (ap "Value.render" [ev "v"])) (es ")")]])]),
       (pc "TOptional" [pb "inner"],
        mtch (ev "v")
          [(pc "Null", ctor "Ok" [ev "v"]),
           (pw, ap "validateAt" [ev "path", ev "inner", ev "v"])]),
       (pc "TUnion" [pb "alts"],
        iff (ap "List.any" [ev "alts",
              lam ["a"] (ap "Result.isOk" [ap "validateAt" [ev "path", ev "a", ev "v"]])])
            (ctor "Ok" [ev "v"])
            (ctor "Err" [ctor "TypeError" [ev "path",
              cat (cat (cat (es "must be ") (ap "TypeSpec.expected" [ev "spec"])) (es " (was "))
                  (cat (ap "Value.render" [ev "v"]) (es ")"))]]))])
]

def preludeDecls : List Decl :=
  preludeData ++ preludeCategory ++ preludeOptionResult ++ preludeList
    ++ preludeValue ++ preludeValidator

def withPrelude (ds : List Decl) : Program := ⟨preludeDecls ++ ds⟩

/-! ## A `show` for the reified spec, so the golden bytes can be compared

{<The evaluator is a stub in this branch, so this renders the constructor tree
`TypeSpec.toExpr` builds by language.rn §6's rules — numbers as JavaScript
prints them, strings JSON-quoted inside a structure, lists `[a, b]`, tuples
`(a, b)`, constructors `Name(args)` — and the test compares the result with the
last line of `examples/types.out`. ^method ^golden ^stand-in-for-show>} -/

partial def showSpecExpr : Expr → String
  | .lit l => Lit.render l
  | .ctor n [] => n
  | .ctor n args => n ++ "(" ++ String.intercalate ", " (args.map showSpecExpr) ++ ")"
  | .list xs => "[" ++ String.intercalate ", " (xs.map showSpecExpr) ++ "]"
  | .tuple xs => "(" ++ String.intercalate ", " (xs.map showSpecExpr) ++ ")"
  | _ => "<not a spec>"

/-! ## The test harness -/

abbrev Case := String × Bool × String

def ok (name : String) : Case := (name, true, "")
def bad (name : String) (why : String) : Case := (name, false, why)

def expectTrue (name : String) (cond : Bool) (why : String := "was false") : Case :=
  if cond then ok name else bad name why

def expectOk {α : Type} (name : String) (r : Except String α) : Case :=
  match r with
  | .ok _ => ok name
  | .error e => bad name e

def expectErrOn {α : Type} (name : String) (needle : String) (r : Except String α) : Case :=
  match r with
  | .ok _ => bad name "expected an error, got ok"
  | .error e =>
    if (e.splitOn needle).length > 1 then ok name
    else bad name s!"the error did not mention \"{needle}\": {e}"

def expectSpec (name : String) (src : String) (want : TypeSpec) : Case :=
  match parseDSL src with
  | .error e => bad name e
  | .ok got => if got == want then ok name else bad name s!"got {repr got}"

def expectErase (name : String) (src : String) (want : TypeExpr) : Case :=
  match parseDSL src with
  | .error e => bad name e
  | .ok got =>
    let g := got.erase
    if g == want then ok name else bad name s!"got {repr g}"

/-! ## §5 — the ArkType dialect, every form -/

def dslCases : List Case := [
  expectSpec "dsl/string" "string" (.string []),
  expectSpec "dsl/number" "number" (.number false []),
  expectSpec "dsl/integer" "integer" (.number true []),
  expectSpec "dsl/boolean" "boolean" .boolean,
  expectSpec "dsl/unknown" "unknown" .unknown,
  expectSpec "dsl/number > 0" "number > 0" (.number false [(.gt, 0)]),
  expectSpec "dsl/0 <= integer <= 120" "0 <= integer <= 120" (.number true [(.ge, 0), (.le, 120)]),
  expectSpec "dsl/0 <= number < 10" "0 <= number < 10" (.number false [(.ge, 0), (.lt, 10)]),
  expectSpec "dsl/string >= 3 is a length bound" "string >= 3" (.string [(.ge, 3)]),
  expectSpec "dsl/integer == 7" "integer == 7" (.number true [(.eq, 7)]),
  expectSpec "dsl/negative bound" "number > -5" (.number false [(.gt, -5)]),
  expectSpec "dsl/fraction bound" "number <= 40.5" (.number false [(.le, 40.5)]),
  expectSpec "dsl/'red'" "'red'" (.literal (.str "red")),
  expectSpec "dsl/42" "42" (.literal (.num 42)),
  expectSpec "dsl/true" "true" (.literal (.bool true)),
  expectSpec "dsl/false" "false" (.literal (.bool false)),
  expectSpec "dsl/string[]" "string[]" (.array (.string [])),
  expectSpec "dsl/string[][]" "string[][]" (.array (.array (.string []))),
  expectSpec "dsl/literal union of strings" "'admin' | 'member'"
    (.union [.literal (.str "admin"), .literal (.str "member")]),
  expectSpec "dsl/literal union of numbers" "1 | 2 | 3"
    (.union [.literal (.num 1), .literal (.num 2), .literal (.num 3)]),
  expectSpec "dsl/T | undefined" "string | undefined" (.optional (.string [])),
  expectSpec "dsl/undefined | T" "undefined | string" (.optional (.string [])),
  expectSpec "dsl/optional literal union" "'a' | 'b' | undefined"
    (.optional (.union [.literal (.str "a"), .literal (.str "b")])),
  expectSpec "dsl/parenthesised union in an array" "('a' | 'b')[]"
    (.array (.union [.literal (.str "a"), .literal (.str "b")])),
  expectSpec "dsl/& merges bounds and the integer flag" "number > 0 & integer"
    (.number true [(.gt, 0)]),
  expectSpec "dsl/& merges string length bounds" "string >= 1 & string <= 5"
    (.string [(.ge, 1), (.le, 5)]),
  -- errors
  expectErrOn "dsl/rejects a mixed literal union" "literal unions" (parseDSL "'a' | 42"),
  expectErrOn "dsl/rejects a union of base types" "literal unions" (parseDSL "number | string"),
  expectErrOn "dsl/rejects a bare undefined" "only as" (parseDSL "undefined"),
  expectErrOn "dsl/rejects an unknown keyword" "unknown type" (parseDSL "Person"),
  expectErrOn "dsl/rejects & on a literal and a number" "intersects" (parseDSL "'a' & number"),
  expectErrOn "dsl/rejects an unterminated literal" "unterminated" (parseDSL "'red"),
  expectErrOn "dsl/rejects a missing )" "expected )" (parseDSL "('a' | 'b'"),
  -- erasure (§5 ^erasure)
  expectErase "erase/bounded number is number" "0 <= integer <= 150" (.named "number" []),
  expectErase "erase/bounded string is string" "string >= 1" (.named "string" []),
  expectErase "erase/boolean" "boolean" (.named "boolean" []),
  expectErase "erase/string literal is string" "'red'" (.named "string" []),
  expectErase "erase/number literal is number" "42" (.named "number" []),
  expectErase "erase/bool literal is boolean" "true" (.named "boolean" []),
  expectErase "erase/array is List" "string[]" (.named "List" [.named "string" []]),
  expectErase "erase/T | undefined is Option" "string | undefined"
    (.named "Option" [.named "string" []]),
  expectErase "erase/a literal union is its base type" "'admin' | 'member'" (.named "string" []),
  expectErase "erase/unknown is Value" "unknown" (.named "Value" [])
]

/-! ## The Person spec of `examples/types.cat` -/

def personBody : TypeExpr := .record [
  ("name", .dsl "string >= 1"),
  ("age", .dsl "0 <= integer <= 150"),
  ("email", .dsl "string | undefined"),
  ("role", .dsl "'admin' | 'member'"),
  ("tags", .dsl "string[]")
]

def teamBody : TypeExpr := .record [
  ("lead", .named "Person" []),
  ("size", .dsl "integer > 0")
]

def personSpec : Except String TypeSpec :=
  Desugar.resolveSpec [("Person", personBody), ("Team", teamBody)] ["Person"] personBody

/-- The last line of `examples/types.out`, byte for byte. -/
def personSpecGolden : String :=
  "TObject([(\"age\", TNumber(true, [(Ge, 0), (Le, 150)])), (\"email\", TOptional(TString([]))), (\"name\", TString([(Ge, 1)])), (\"role\", TUnion([TLiteral(LStr(\"admin\")), TLiteral(LStr(\"member\"))])), (\"tags\", TArray(TString([])))])"

def wantedPersonSpec : TypeSpec := .object [
  ("age", .number true [(.ge, 0), (.le, 150)]),
  ("email", .optional (.string [])),
  ("name", .string [(.ge, 1)]),
  ("role", .union [.literal (.str "admin"), .literal (.str "member")]),
  ("tags", .array (.string []))
]

def specCases : List Case :=
  match personSpec with
  | .error e => [bad "spec/Person resolves" e]
  | .ok s => [
      expectTrue "spec/Person is sorted by name and exact" (s == wantedPersonSpec) s!"got {repr s}",
      expectTrue "spec/Person.toExpr shows as examples/types.out's last line"
        (showSpecExpr s.toExpr == personSpecGolden) s!"got {showSpecExpr s.toExpr}",
      expectTrue "spec/toExpr and ofExpr are inverse"
        (TypeSpec.ofExpr s.toExpr == some s) "round trip failed",
      expectTrue "spec/Person erases to a record of five fields"
        (s.erase == TypeExpr.record [
            ("age", .named "number" []),
            ("email", .named "Option" [.named "string" []]),
            ("name", .named "string" []),
            ("role", .named "string" []),
            ("tags", .named "List" [.named "string" []])])
        s!"got {repr s.erase}"
    ]

/-- `type Team = { lead: Person, … }` inlines Person's spec. -/
def teamSpec : Except String TypeSpec :=
  Desugar.resolveSpec [("Person", personBody), ("Team", teamBody)] ["Team"] teamBody

def teamCases : List Case :=
  match teamSpec, personSpec with
  | .ok t, .ok p => [
      expectTrue "spec/Team inlines Person"
        (t == .object [("lead", p), ("size", .number true [(.gt, 0)])]) s!"got {repr t}"
    ]
  | _, _ => [bad "spec/Team inlines Person" "did not resolve"]

/-! ## Desugaring (language.rn §2 ^desugar) -/

def ifaceCounter : Decl :=
  .interface "Counter" [⟨"Showing", [("value", tnum)]⟩]
    [⟨"Increment", []⟩, ⟨"Decrement", []⟩, ⟨"Reset", []⟩]

def ifaceScreen : Decl :=
  .interface "Screen" [⟨"Text", [("line", tstr)]⟩] [⟨"Tap", [("button", tstr)]⟩]

def ifaceFrame : Decl :=
  .interface "Frame" [⟨"Slots", [("items", tlist tstr)]⟩] [⟨"Focus", [("index", tnum)]⟩]

def machineClicker : Decl :=
  .machine "Clicker" "Counter" tnum (en 0)
    (lam ["s"] (mtch (ev "s") [(pb "n", ctor "Showing" [ev "n"])]))
    (lam ["s", "d"] (mtch (tup [ev "s", ev "d"])
      [(pt [pb "n", pc "Increment"], bop .add (ev "n") (en 1)),
       (pt [pb "n", pc "Decrement"], bop .sub (ev "n") (en 1)),
       (pt [pw, pc "Reset"], en 0)]))

def machineResults : Decl :=
  .machine "Results" "Frame" (tlist tstr)
    (lst [es "alpha", es "beta", es "gamma", es "delta", es "epsilon"])
    (lam ["items"] (mtch (ev "items") [(pb "xs", ctor "Slots" [ev "xs"])]))
    (lam ["items", "d"] (mtch (tup [ev "items", ev "d"])
      [(pt [pb "xs", pc "Focus" [pb "i"]],
        mtch (meth (ev "xs") "get" [ev "i"])
          [(pc "None", ev "xs"),
           (pc "Some" [pb "x"],
            cat (lst [ev "x"])
                (meth (ev "xs") "filter" [lam ["y"] (bop .ne (ev "y") (ev "x"))]))])]))

def lensToScreen : Decl :=
  .lens "toScreen" "Counter" "Screen"
    (lam ["p"] (mtch (ev "p")
      [(pc "Showing" [pb "n"], ctor "Text" [cat (es "count: ") (ap "show" [ev "n"])])]))
    (lam ["p", "q"] (mtch (tup [ev "p", ev "q"])
      [(pt [pw, pc "Tap" [pls "plus"]], ctor "Increment"),
       (pt [pw, pc "Tap" [pls "minus"]], ctor "Decrement"),
       (pt [pw, pc "Tap" [pw]], ctor "Reset")]))

def desugaredCounter : Except String Program :=
  desugarProgram ⟨[ifaceCounter, machineClicker, ifaceScreen, lensToScreen]⟩

def desugarCases : List Case :=
  match desugaredCounter with
  | .error e => [bad "desugar/counter" e]
  | .ok p =>
    let ds := p.decls
    [ expectTrue "desugar/interface becomes IPos and IDir"
        (ds.any (fun d => match d with
          | .data "CounterPos" [] [c] => c.name == "Showing"
          | _ => false)
         && ds.any (fun d => match d with
          | .data "CounterDir" [] cs => cs.map (·.name) == ["Increment", "Decrement", "Reset"]
          | _ => false))
        "the two data declarations were not produced",
      expectTrue "desugar/machine becomes an annotated val"
        (ds.any (fun d => match d with
          | .val "Clicker" (some ty) (.ctor "Machine" [_, _, _]) =>
            ty == .named "Machine" [tnum, .named "CounterPos" [], .named "CounterDir" []]
          | _ => false))
        "the machine did not become Machine<S, IPos, IDir>",
      expectTrue "desugar/lens becomes an annotated val"
        (ds.any (fun d => match d with
          | .val "toScreen" (some ty) (.ctor "Lens" [_, _]) =>
            ty == .named "Lens" [.named "CounterPos" [], .named "CounterDir" [],
                                 .named "ScreenPos" [], .named "ScreenDir" []]
          | _ => false))
        "the lens did not become Lens<PPos, PDir, QPos, QDir>",
      expectTrue "desugar/interface names are recovered from the program"
        (Desugar.interfaceNames p == ["Counter", "Screen"])
        s!"got {Desugar.interfaceNames p}",
      expectTrue "desugar/no interface, machine or lens declaration survives"
        (!ds.any (fun d => match d with
          | .interface _ _ _ | .machine _ _ _ _ _ _ | .lens _ _ _ _ _ => true
          | _ => false))
        "sugar survived"
    ]

/-! ## `type Person` desugars to spec, decode, parse and toValue -/

def desugaredPerson : Except String Program :=
  desugarProgram ⟨[.type "Person" [] personBody]⟩

/-- The decoder this build must produce for `Person`, written out. -/
def wantedPersonDecode : Expr :=
  .let_ "_f0" none (.app (.var "Value.asFields") [.var "v"])
    (.record [
      ("age", .app (.var "Value.asNumber") [.app (.var "Value.field") [.var "_f0", es "age"]]),
      ("email", .match_ (.app (.var "Value.field") [.var "_f0", es "email"])
        [(.ctor "Null" [], .ctor "None" []),
         (.bind "_v1", .ctor "Some" [.app (.var "Value.asString") [.var "_v1"]])]),
      ("name", .app (.var "Value.asString") [.app (.var "Value.field") [.var "_f0", es "name"]]),
      ("role", .app (.var "Value.asString") [.app (.var "Value.field") [.var "_f0", es "role"]]),
      ("tags", .app (.var "List.map")
        [.app (.var "Value.asList") [.app (.var "Value.field") [.var "_f0", es "tags"]],
         .lam ["_v1"] (.app (.var "Value.asString") [.var "_v1"])])])

def wantedPersonEncode : Expr :=
  .ctor "Obj" [.list [
    .tuple [es "age", .ctor "Num" [.field (.var "x") "age"]],
    .tuple [es "email", .match_ (.field (.var "x") "email")
      [(.ctor "None" [], .ctor "Null" []),
       (.ctor "Some" [.bind "_v1"], .ctor "Str" [.var "_v1"])]],
    .tuple [es "name", .ctor "Str" [.field (.var "x") "name"]],
    .tuple [es "role", .ctor "Str" [.field (.var "x") "role"]],
    .tuple [es "tags", .ctor "Arr" [.app (.var "List.map")
      [.field (.var "x") "tags", .lam ["_v1"] (.ctor "Str" [.var "_v1"])]]]]]

def wantedPersonParse : Expr :=
  .match_ (.app (.var "validate") [.var "Person.spec", .var "v"])
    [(.ctor "Err" [.bind "e"], .ctor "Err" [.var "e"]),
     (.ctor "Ok" [.bind "w"], .ctor "Ok" [.app (.var "Person.decode") [.var "w"]])]

def typeDesugarCases : List Case :=
  match desugaredPerson, personSpec with
  | .error e, _ => [bad "desugar/type Person" e]
  | _, .error e => [bad "desugar/type Person spec" e]
  | .ok p, .ok spec =>
    let ds := p.decls
    [ expectTrue "desugar/type emits alias, spec, decode, parse, toValue"
        (ds.length == 5
         && (ds.map (fun d => match d with
              | .type n _ _ => n | .val n _ _ => n | .fn n _ _ _ _ => n | _ => "?"))
            == ["Person", "Person.spec", "Person.decode", "Person.parse", "Person.toValue"])
        s!"got {ds.length} declarations",
      expectTrue "desugar/the alias is the erasure"
        (ds.any (fun d => match d with
          | .type "Person" [] body => body == spec.erase
          | _ => false)) "the alias is not the erasure",
      expectTrue "desugar/Person.spec is the reified spec, annotated TypeSpec"
        (ds.any (fun d => match d with
          | .val "Person.spec" (some (.named "TypeSpec" [])) e => e == spec.toExpr
          | _ => false)) "the spec val is wrong",
      expectTrue "desugar/Person.decode is built from the erasure"
        (ds.any (fun d => match d with
          | .fn "Person.decode" [] [("v", some (.named "Value" []))] (some (.named "Person" [])) b =>
            b == wantedPersonDecode
          | _ => false)) "the decoder is not the expected shape",
      expectTrue "desugar/Person.parse validates then decodes"
        (ds.any (fun d => match d with
          | .fn "Person.parse" [] [("v", some (.named "Value" []))]
              (some (.named "Result" [.named "Person" [], .named "TypeError" []])) b =>
            b == wantedPersonParse
          | _ => false)) "the parser is not the expected shape",
      expectTrue "desugar/Person.toValue encodes in name order"
        (ds.any (fun d => match d with
          | .fn "Person.toValue" [] [("x", some (.named "Person" []))]
              (some (.named "Value" [])) b => b == wantedPersonEncode
          | _ => false)) "the encoder is not the expected shape"
    ]

partial def containsGlobal : TExpr → String → Bool
  | .global n _, want => n == want
  | .lam _ _ b, want => containsGlobal b want
  | .app f as _, want => containsGlobal f want || as.any (containsGlobal · want)
  | .callGlobal _ as _, want => as.any (containsGlobal · want)
  | .let_ _ _ v b, want => containsGlobal v want || containsGlobal b want
  | .if_ c a b _, want =>
    containsGlobal c want || containsGlobal a want || containsGlobal b want
  | .match_ s arms _, want =>
    containsGlobal s want || arms.any (fun a => containsGlobal a.2 want)
  | .record fs _, want => fs.any (fun f => containsGlobal f.2 want)
  | .field e _ _, want => containsGlobal e want
  | .list xs _, want => xs.any (containsGlobal · want)
  | .tuple xs _, want => xs.any (containsGlobal · want)
  | .binop _ l r _, want => containsGlobal l want || containsGlobal r want
  | .unop _ e _, want => containsGlobal e want
  | .ctor _ _ as _, want => as.any (containsGlobal · want)
  | .seq a b _, want => containsGlobal a want || containsGlobal b want
  | _, _ => false
partial def containsCallGlobal : TExpr → String → Bool
  | .callGlobal n as _, want => n == want || as.any (containsCallGlobal · want)
  | .lam _ _ b, want => containsCallGlobal b want
  | .app f as _, want => containsCallGlobal f want || as.any (containsCallGlobal · want)
  | .let_ _ _ v b, want => containsCallGlobal v want || containsCallGlobal b want
  | .if_ c a b _, want =>
    containsCallGlobal c want || containsCallGlobal a want || containsCallGlobal b want
  | .match_ s arms _, want =>
    containsCallGlobal s want || arms.any (fun a => containsCallGlobal a.2 want)
  | .record fs _, want => fs.any (fun f => containsCallGlobal f.2 want)
  | .field e _ _, want => containsCallGlobal e want
  | .list xs _, want => xs.any (containsCallGlobal · want)
  | .tuple xs _, want => xs.any (containsCallGlobal · want)
  | .binop _ l r _, want => containsCallGlobal l want || containsCallGlobal r want
  | .unop _ e _, want => containsCallGlobal e want
  | .ctor _ _ as _, want => as.any (containsCallGlobal · want)
  | .seq a b _, want => containsCallGlobal a want || containsCallGlobal b want
  | _, _ => false

/-! ## Checking: the prelude itself -/

def preludeCases : List Case :=
  match checkProgram ⟨preludeDecls⟩ with
  | .error e => [bad "check/the prelude type-checks" e]
  | .ok tp => [
      ok "check/the prelude type-checks",
      expectTrue "check/every prelude data reaches the typed core"
        (tp.datas.length == preludeData.length) s!"got {tp.datas.length}",
      expectTrue "check/Lens.compose is generic in six parameters"
        (match tp.fns.find? (·.name == "Lens.compose") with
         | some f => f.tparams.length == 6
         | none => false) "Lens.compose was not generalized",
      expectTrue "check/Machine.run returns a list of positions"
        (match tp.fns.find? (·.name == "Machine.run") with
         | some f => match f.ret with
           | .con "List" [.var _] => true
           | _ => false
         | none => false) "Machine.run's return type is wrong",
      expectTrue "check/validateAt is checked before it is defined"
        (tp.fns.any (·.name == "validateAt") && tp.fns.any (·.name == "validateFields"))
        "the mutually recursive validator is missing",
      expectTrue "check/a global used as a value becomes TExpr.global"
        (match tp.fns.find? (·.name == "TypeSpec.expected") with
         | some f => containsGlobal f.body "TypeSpec.expected"
         | none => false) "List.map(alts, TypeSpec.expected) did not produce a global",
      expectTrue "check/a prelude call becomes callGlobal"
        (match tp.fns.find? (·.name == "List.sortBy") with
         | some f => containsCallGlobal f.body "List.foldl"
         | none => false) "List.foldl was not a callGlobal",
      expectTrue "check/no main in the prelude" (!tp.hasMain) "hasMain was true"
    ]

/-! ## Checking: `examples/shapes.cat` -/

def shapesDecls : List Decl := [
  ddata "Shape" [] [
    ("Circle", [("radius", tnum)]),
    ("Rect", [("width", tnum), ("height", tnum)]),
    ("Triangle", [("base", tnum), ("height", tnum)])],
  dfn "area" [] [("s", tn "Shape")] tnum
    (mtch (ev "s")
      [(pc "Circle" [pb "r"], bop .mul (bop .mul (en 3) (ev "r")) (ev "r")),
       (pc "Rect" [pb "w", pb "h"], bop .mul (ev "w") (ev "h")),
       (pc "Triangle" [pb "b", pb "h"], bop .div (bop .mul (ev "b") (ev "h")) (en 2))]),
  dfn "describe" [] [("s", tn "Shape")] tstr
    (mtch (ev "s")
      [(pc "Circle" [pw], es "a circle"),
       (pc "Rect" [pb "w", pb "h"],
        iff (bop .eq (ev "w") (ev "h")) (es "a square") (es "a rectangle")),
       (pc "Triangle" [pw, pw], es "a triangle")]),
  dfn "total" [] [("shapes", tlist (tn "Shape"))] tnum
    (ap "List.foldl" [ev "shapes", en 0,
      lam ["acc", "s"] (bop .add (ev "acc") (ap "area" [ev "s"]))]),
  dfn "largest" [] [("shapes", tlist (tn "Shape"))] (topt (tn "Shape"))
    (mtch (ev "shapes")
      [(pnil, ctor "None"),
       (pl [pb "s"] (some (pb "rest")),
        mtch (ap "largest" [ev "rest"])
          [(pc "None", ctor "Some" [ev "s"]),
           (pc "Some" [pb "t"],
            iff (bop .ge (ap "area" [ev "s"]) (ap "area" [ev "t"]))
                (ctor "Some" [ev "s"]) (ctor "Some" [ev "t"]))])]),
  dfn "pairs" ["T"] [("xs", tlist (tvar "T"))] (tlist (ttup [tvar "T", tvar "T"]))
    (mtch (ev "xs")
      [(pl [pb "a", pb "b"] (some (pb "rest")),
        cat (lst [tup [ev "a", ev "b"]]) (ap "pairs" [ev "rest"])),
       (pw, lst [])]),
  .fn "main" [] [] none
    (letE "shapes" (lst [ctor "Circle" [en 1], ctor "Rect" [en 2, en 2],
                         ctor "Triangle" [en 4, en 5], ctor "Rect" [en 3, en 1]])
      (seqE [
        ap "print" [ap "show" [meth (ev "shapes") "map" [ev "area"]]],
        ap "print" [ap "show" [ap "total" [ev "shapes"]]],
        ap "print" [meth (meth (ev "shapes") "map" [ev "describe"]) "join" [es ", "]],
        ap "print" [ap "show" [ap "largest" [ev "shapes"]]],
        ap "print" [ap "show" [ap "largest" [lst []]]],
        ap "print" [ap "show" [meth (meth (ev "shapes") "filter"
          [lam ["s"] (bop .gt (ap "area" [ev "s"]) (en 3.5))]) "length" []]],
        ap "print" [ap "show" [ap "pairs" [lst [en 1, en 2, en 3, en 4, en 5]]]],
        ap "print" [ap "show" [ap "pairs" [lst [es "a", es "b"]]]],
        ap "print" [ap "show" [meth (meth (ev "shapes") "sortBy" [ev "area"]) "map" [ev "describe"]]],
        ap "print" [ap "show" [bop .eq (ctor "Rect" [en 1, en 2]) (ctor "Rect" [en 1, en 2])]],
        ap "print" [ap "show" [bop .eq (ctor "Rect" [en 1, en 2]) (ctor "Circle" [en 1])]]]))
]

def shapesCases : List Case :=
  match checkProgram (withPrelude shapesDecls) with
  | .error e => [bad "check/shapes.cat" e]
  | .ok tp => [
      ok "check/shapes.cat",
      expectTrue "check/shapes has a main" tp.hasMain "hasMain was false",
      expectTrue "check/pairs is generic in one parameter"
        (match tp.fns.find? (·.name == "pairs") with
         | some f => f.tparams.length == 1
         | none => false) "pairs was not generalized",
      expectTrue "check/largest([]) needs no annotation"
        (checkProgram (withPrelude (shapesDecls.take 6 ++
          [.fn "main" [] [] none (ap "print" [ap "show" [ap "largest" [lst []]]])])) |>.toOption.isSome)
        "largest([]) failed"
    ]

/-! ## Checking: `examples/counter.cat` — interfaces, machines, lenses, method syntax -/

def counterDecls : List Decl := [
  ifaceCounter, machineClicker, ifaceScreen, lensToScreen, ifaceFrame, machineResults,
  dfn "truncate" [] [("n", tnum)] (tn "Lens" [tn "Frame" [], tn "Frame" []])
    (ctor "Lens"
      [lam ["p"] (mtch (ev "p")
         [(pc "Slots" [pb "items"], ctor "Slots" [meth (ev "items") "take" [ev "n"]])]),
       lam ["_p", "d"] (ev "d")]),
  .fn "main" [] [] none
    (letE "screen" (ap "Clicker.through" [ev "toScreen"])
      (letE "visual" (ap "Results.through" [ap "truncate" [en 4]])
        (letE "spoken" (ap "Results.through" [ap "truncate" [en 2]])
          (letE "both" (ap "Results.through"
              [ap "Lens.compose" [ap "truncate" [en 4], ap "truncate" [en 2]]])
            (seqE [
              ap "print" [ap "show" [meth (ev "screen") "run"
                [lst [ctor "Tap" [es "plus"], ctor "Tap" [es "minus"], ctor "Tap" [es "home"]]]]],
              ap "print" [ap "show" [ap "Clicker.run" [lst [ctor "Increment", ctor "Reset"]]]],
              ap "print" [ap "show" [meth (ev "visual") "run" [lst [ctor "Focus" [en 2]]]]],
              ap "print" [ap "show" [bop .eq (meth (ev "both") "readout" [])
                                             (meth (ev "spoken") "readout" [])]],
              ap "print" [ap "show" [bop .eq
                (meth (apx (ev "Results.through") [ap "Lens.id" []]) "readout" [])
                (ap "Results.readout" [])]]])))))
]

def counterProgram : Except String Program :=
  desugarProgram ⟨preludeDecls ++ counterDecls⟩

def counterCases : List Case :=
  match counterProgram with
  | .error e => [bad "check/counter.cat desugars" e]
  | .ok p =>
    match checkProgram p with
    | .error e => [bad "check/counter.cat" e]
    | .ok tp => [
        ok "check/counter.cat",
        expectTrue "check/Clicker is a Machine over the interface's data"
          (match tp.vals.find? (·.name == "Clicker") with
           | some v => v.ty == .con "Machine" [Ty.number, .con "CounterPos" [], .con "CounterDir" []]
           | none => false) "Clicker's type is wrong",
        expectTrue "check/toScreen is a four-parameter Lens"
          (match tp.vals.find? (·.name == "toScreen") with
           | some v => v.ty == .con "Lens" [.con "CounterPos" [], .con "CounterDir" [],
                                            .con "ScreenPos" [], .con "ScreenDir" []]
           | none => false) "toScreen's type is wrong",
        expectTrue "check/Lens<Frame, Frame> expands through the interface sugar"
          (match tp.fns.find? (·.name == "truncate") with
           | some f => f.ret == .con "Lens" [.con "FramePos" [], .con "FrameDir" [],
                                             .con "FramePos" [], .con "FrameDir" []]
           | none => false) "the interface sugar did not expand"
      ]

/-! ## Checking: `examples/types.cat` essentials

{<`Json.parse` and `Json.stringify` come from `std/json`, which does not exist
in the repository yet, so this test uses `Value.render` where the example uses
`Json.stringify` and builds the `Value` directly where the example parses JSON.
Everything the types workstream owns — the derived `parse`, `decode`, `spec`
and `toValue`, field access through the erasure, and method syntax on a
derived field — is exercised. ^method ^deviation ^std-json-missing>} -/

def typesDecls : List Decl := [
  .type "Person" [] personBody,
  .type "Team" [] teamBody,
  dfn' "report" [("v", tvalue)]
    (mtch (ap "Person.parse" [ev "v"])
      [(pc "Ok" [pb "p"],
        seqE [
          ap "print" [cat (cat (dot (ev "p") "name") (es " is ")) (ap "show" [dot (ev "p") "age"])],
          ap "print" [ap "show" [dot (ev "p") "email"]],
          ap "print" [ap "show" [meth (dot (ev "p") "tags") "length" []]],
          ap "print" [ap "Value.render" [ap "Person.toValue" [ev "p"]]]]),
       (pc "Err" [pb "e"], ap "print" [ap "TypeError.render" [ev "e"]])]),
  .fn "main" [] [] none
    (seqE [
      ap "report" [ctor "Obj" [lst [tup [es "name", ctor "Str" [es "Ada"]],
                                    tup [es "age", ctor "Num" [en 36]]]]],
      mtch (ap "Team.parse" [ctor "Null"])
        [(pc "Ok" [pb "t"], ap "print" [dot (dot (ev "t") "lead") "name"]),
         (pc "Err" [pb "e"], ap "print" [ap "TypeError.render" [ev "e"]])],
      ap "print" [ap "show" [ev "Person.spec"]]])
]

def typesProgram : Except String Program :=
  desugarProgram ⟨preludeDecls ++ typesDecls⟩

def typesCases : List Case :=
  match typesProgram with
  | .error e => [bad "check/types.cat desugars" e]
  | .ok p =>
    match checkProgram p with
    | .error e => [bad "check/types.cat" e]
    | .ok tp => [
        ok "check/types.cat",
        expectTrue "check/Person.parse returns Result<Person, TypeError>"
          (match tp.fns.find? (·.name == "Person.parse") with
           | some f => match f.ret with
             | .con "Result" [.record fs, .con "TypeError" []] =>
               fs.map (·.1) == ["age", "email", "name", "role", "tags"]
             | _ => false
           | none => false) "Person.parse's return type is wrong",
        expectTrue "check/the TRecord for Person carries its spec"
          (match tp.records.find? (·.name == "Person") with
           | some r => r.spec == some wantedPersonSpec && r.fields.length == 5
           | none => false) "the TRecord is wrong",
        expectTrue "check/the TRecord for Team carries the inlined spec"
          (match tp.records.find? (·.name == "Team"), teamSpec with
           | some r, .ok t => r.spec == some t
           | _, _ => false) "the Team TRecord is wrong",
        expectTrue "check/Person.spec is a val of type TypeSpec"
          (match tp.vals.find? (·.name == "Person.spec") with
           | some v => v.ty == .con "TypeSpec" []
           | none => false) "Person.spec's type is wrong"
      ]

/-! ## Method syntax in both directions (language.rn §3) -/

def methodDecls : List Decl := [
  -- a record field of function type is called
  dfn "callField" [] [("r", .record [("f", tfun [tnum] tnum)])] tnum
    (meth (ev "r") "f" [en 1]),
  -- a nominal head names the namespace
  dfn "viaNominal" [] [("xs", tlist tnum)] tnum (meth (ev "xs") "length" []),
  dfn "viaString" [] [("s", tstr)] tnum (meth (ev "s") "length" []),
  dfn "viaOption" [] [("o", topt tnum)] tnum (meth (ev "o") "unwrapOr" [en 0])
]

def methodCases : List Case := [
  expectOk "method/both directions resolve" (checkProgram (withPrelude methodDecls)),
  expectErrOn "method/a missing method names the global it looked for" "there is no global List.nope"
    (checkProgram (withPrelude [dfn "f" [] [("xs", tlist tnum)] tnum (meth (ev "xs") "nope" [])])),
  expectErrOn "method/a plain field needs a record" "has no field"
    (checkProgram (withPrelude [dfn "f" [] [("n", tnum)] tnum (dot (ev "n") "x")]))
]

/-! ## `quote` is lowered into the prelude's data Expr -/

def quoteDecls : List Decl := [
  dfn "q1" [] [] (tn "Expr") (.quote (bop .add (en 1) (bop .mul (en 2) (en 3)))),
  dfn "q2" [] [("e", tn "Expr")] (tn "Expr") (.quote (bop .add (.splice (ev "e")) (.splice (ev "e")))),
  dfn "q3" [] [] (tn "Expr")
    (.quote (mtch (ev "x") [(pc "Some" [pb "y"], ev "y"), (pw, en 0)]))
]

def quoteCases : List Case :=
  [ expectOk "quote/lowers to the prelude's Expr" (checkProgram (withPrelude quoteDecls)),
    expectErrOn "quote/a splice must be an Expr" "cannot unify"
      (checkProgram (withPrelude
        [dfn "q" [] [("n", tnum)] (tn "Expr") (.quote (.splice (ev "n")))])),
    expectErrOn "quote/a splice outside a quote is an error" "outside a quote"
      (checkProgram (withPrelude [dfn "q" [] [("e", tn "Expr")] (tn "Expr") (.splice (ev "e"))])),
    expectErrOn "quote/an unexpanded macro call is an error" "unexpanded macro call"
      (checkProgram (withPrelude [dfn "q" [] [] tnum (.macroCall "m" [])])),
    expectTrue "quote/the lowered tree is the syntax tree"
      (match checkProgram (withPrelude (quoteDecls.take 1)) with
       | .ok tp => match tp.fns.find? (·.name == "q1") with
         | some f => match f.body with
           | .ctor "Expr" "BinOp" [.lit (.str "+"), .ctor "Expr" "Const" _ _, .ctor "Expr" "BinOp" _ _] _ => true
           | _ => false
         | none => false
       | .error _ => false) "the quote did not lower to BinOp(\"+\", Const(…), BinOp(…))"
  ]

/-! ## Exhaustiveness (language.rn §4) -/

def exhaustCases : List Case := [
  expectErrOn "exhaustive/a missing constructor is named" "Rect(_, _) is not covered"
    (checkProgram (withPrelude [
      ddata "Shape" [] [("Circle", [("radius", tnum)]),
                        ("Rect", [("width", tnum), ("height", tnum)])],
      dfn "area" [] [("s", tn "Shape")] tnum
        (mtch (ev "s") [(pc "Circle" [pb "r"], ev "r")])])),
  expectErrOn "exhaustive/a missing cons is named" "[_, ..._] is not covered"
    (checkProgram (withPrelude [
      dfn "f" [] [("xs", tlist tnum)] tnum (mtch (ev "xs") [(pnil, en 0)])])),
  expectErrOn "exhaustive/a missing nil is named" "[] is not covered"
    (checkProgram (withPrelude [
      dfn "f" [] [("xs", tlist tnum)] tnum
        (mtch (ev "xs") [(pl [pb "x"] (some pw), ev "x")])])),
  expectErrOn "exhaustive/literals need a binder" "is not covered"
    (checkProgram (withPrelude [
      dfn "f" [] [("n", tnum)] tstr
        (mtch (ev "n") [(pln 0, es "zero"), (pln 1, es "one")])])),
  expectErrOn "exhaustive/a boolean needs both" "false is not covered"
    (checkProgram (withPrelude [
      dfn "f" [] [("b", tbool)] tnum (mtch (ev "b") [(.lit (.bool true), en 1)])])),
  expectErrOn "exhaustive/a tuple column is reported inside the tuple" "is not covered"
    (checkProgram (withPrelude [
      dfn "f" [] [("o", topt tnum), ("p", topt tnum)] tnum
        (mtch (tup [ev "o", ev "p"])
          [(pt [pc "None", pc "None"], en 0),
           (pt [pc "Some" [pb "x"], pw], ev "x")])])),
  expectOk "exhaustive/a wildcard closes any match"
    (checkProgram (withPrelude [
      dfn "f" [] [("n", tnum)] tstr
        (mtch (ev "n") [(pln 0, es "zero"), (pw, es "other")])])),
  expectOk "exhaustive/a machine's update over (state, direction) is total"
    (match desugarProgram ⟨preludeDecls ++ [ifaceCounter, machineClicker]⟩ with
     | .ok p => checkProgram p
     | .error e => .error e),
  expectErrOn "exhaustive/a machine that forgets a direction fails"
    "is not covered"
    (match desugarProgram ⟨preludeDecls ++ [ifaceCounter,
      .machine "Broken" "Counter" tnum (en 0)
        (lam ["s"] (ctor "Showing" [ev "s"]))
        (lam ["s", "d"] (mtch (tup [ev "s", ev "d"])
          [(pt [pb "n", pc "Increment"], bop .add (ev "n") (en 1)),
           (pt [pb "n", pc "Decrement"], bop .sub (ev "n") (en 1))]))]⟩ with
     | .ok p => checkProgram p
     | .error e => .error e)
]

/-! ## Ty.render -/

def renderCases : List Case := [
  expectTrue "render/number" (Ty.render Ty.number == "number") "",
  expectTrue "render/List<string>" (Ty.render (Ty.list Ty.string) == "List<string>") "",
  expectTrue "render/a function"
    (Ty.render (.fn [Ty.number, Ty.string] Ty.boolean) == "(number, string) => boolean") "",
  expectTrue "render/a record"
    (Ty.render (.record [("a", Ty.number), ("b", Ty.string)]) == "{ a: number, b: string }") "",
  expectTrue "render/a tuple"
    (Ty.render (.tuple [Ty.number, Ty.string]) == "(number, string)") "",
  expectTrue "render/a variable" (Ty.render (.var 1) == "T1") "",
  expectTrue "render/Result<T0, T1>"
    (Ty.render (.con "Result" [.var 0, .var 1]) == "Result<T0, T1>") ""
]

/-! ## Negative cases -/

def negativeCases : List Case := [
  expectErrOn "negative/a type mismatch names the declaration and both types" "fn f"
    (checkProgram (withPrelude [dfn "f" [] [("n", tnum)] tstr (ev "n")])),
  expectErrOn "negative/a type mismatch renders both types" "cannot unify number with string"
    (checkProgram (withPrelude [dfn "f" [] [("n", tnum)] tstr (ev "n")])),
  expectErrOn "negative/a top-level parameter must be annotated" "must be annotated"
    (checkProgram (withPrelude [.fn "f" [] [("n", none)] (some tnum) (ev "n")])),
  expectErrOn "negative/an unbound name" "unbound name: nope"
    (checkProgram (withPrelude [dfn "f" [] [] tnum (ev "nope")])),
  expectErrOn "negative/a non-exhaustive match" "not exhaustive"
    (checkProgram (withPrelude [
      dfn "f" [] [("o", topt tnum)] tnum (mtch (ev "o") [(pc "Some" [pb "x"], ev "x")])])),
  expectErrOn "negative/a union of records in a type" "literal unions"
    (desugarProgram ⟨[.type "U" [] (.union (.record [("a", .dsl "number")])
                                           (.record [("b", .dsl "number")]))]⟩),
  expectErrOn "negative/a type cycle" "may not refer to itself"
    (desugarProgram ⟨[.type "A" [] (.record [("b", .named "B" [])]),
                      .type "B" [] (.record [("a", .named "A" [])])]⟩),
  expectErrOn "negative/a type body may not name a data type" "may hold DSL strings"
    (desugarProgram ⟨[ddata "Shape" [] [("Circle", [("radius", tnum)])],
                      .type "T" [] (.record [("s", .named "Shape" [])])]⟩),
  expectErrOn "negative/a declared type parameter is rigid" "type parameter"
    (checkProgram (withPrelude [dfn "f" ["T"] [("x", tvar "T")] tnum (ev "x")])),
  expectErrOn "negative/an arity mismatch names the callee" "takes 2 arguments but is given 1"
    (checkProgram (withPrelude [
      dfn "f" [] [("xs", tlist tnum)] (tlist tnum) (ap "List.map" [ev "xs"])])),
  expectErrOn "negative/a constructor arity mismatch" "takes 2 arguments but is given 1"
    (checkProgram (withPrelude [
      ddata "Shape" [] [("Rect", [("width", tnum), ("height", tnum)])],
      dfn "f" [] [] (tn "Shape") (ctor "Rect" [en 1])])),
  expectErrOn "negative/++ on a number" "++ joins two strings or two lists"
    (checkProgram (withPrelude [dfn "f" [] [("n", tnum)] tnum (cat (ev "n") (ev "n"))])),
  expectErrOn "negative/a duplicate constructor" "declared twice"
    (checkProgram ⟨preludeDecls ++ [
      ddata "A" [] [("Dup", [])], ddata "B" [] [("Dup", [])]]⟩),
  expectErrOn "negative/a val may not use a later val" "unbound name: later"
    (checkProgram (withPrelude [.val "early" none (ev "later"), .val "later" none (en 1)])),
  expectErrOn "negative/undesugared sugar is refused" "was not desugared"
    (checkProgram ⟨preludeDecls ++ [ifaceCounter]⟩),
  expectErrOn "negative/a record type is closed" "different fields"
    (checkProgram (withPrelude [
      dfn "f" [] [("r", .record [("a", tnum), ("b", tnum)])] (.record [("a", tnum)]) (ev "r")]))
]

/-! ## Integration robustness

{<The parser is another workstream. Two shapes of its output are unsettled by
Syntax.lean alone — a dotted global with a capitalized head (`Person.parse`)
may arrive as `Expr.var` or as `Expr.ctor`, and a bare constructor reference
(`Some`) arrives as `Expr.ctor "Some" []` — so the checker accepts both and
these tests hold it to that. ^method ^integration ^both-shapes>} -/

def robustCases : List Case := [
  expectOk "integration/a dotted global arriving as Expr.var"
    (checkProgram (withPrelude
      [dfn "f" [] [("xs", tlist tnum)] tnum (.app (.var "List.length") [ev "xs"])])),
  expectOk "integration/the same global arriving as Expr.ctor"
    (checkProgram (withPrelude
      [dfn "f" [] [("xs", tlist tnum)] tnum (.ctor "List.length" [ev "xs"])])),
  expectOk "integration/a dotted method on a val arriving as Expr.var"
    (match desugarProgram ⟨preludeDecls ++ [ifaceCounter, machineClicker,
        dfn "f" [] [] (tlist (tn "CounterPos" [])) (.app (.var "Clicker.run") [lst []])]⟩ with
     | .ok p => checkProgram p
     | .error e => .error e),
  expectOk "integration/a bare constructor as a value eta-expands (Expr.var)"
    (checkProgram (withPrelude
      [dfn "f" [] [("xs", tlist tnum)] (tlist (topt tnum)) (ap "List.map" [ev "xs", ev "Some"])])),
  expectOk "integration/a bare constructor as a value eta-expands (Expr.ctor)"
    (checkProgram (withPrelude
      [dfn "f" [] [("xs", tlist tnum)] (tlist (topt tnum))
        (ap "List.map" [ev "xs", .ctor "Some" []])])),
  expectOk "integration/an annotation is checked by unification"
    (checkProgram (withPrelude [dfn "f" [] [] tnum (.annot (en 1) tnum)])),
  expectErrOn "integration/a wrong annotation is rejected" "cannot unify"
    (checkProgram (withPrelude [dfn "f" [] [] tnum (.annot (en 1) tstr)])),
  expectErrOn "integration/the prelude must be in front" "the prelude must be in front"
    (checkProgram ⟨[dfn "f" [] [] tnum (en 1)]⟩),
  expectOk "integration/desugarAndCheck runs both passes"
    (desugarAndCheck ⟨preludeDecls ++ [ifaceCounter, machineClicker]⟩),
  expectOk "integration/Machine<S, I> expands through the interface sugar"
    (desugarAndCheck ⟨preludeDecls ++ [ifaceCounter,
      dfn "firstPos" [] [("m", tn "Machine" [tnum, tn "Counter" []])] (tn "CounterPos" [])
        (meth (ev "m") "readout" [])]⟩),
  expectErrOn "integration/Lens<P, Q> over a non-interface is refused" "interface name"
    (desugarAndCheck ⟨preludeDecls ++ [ifaceCounter,
      dfn "f" [] [("l", tn "Lens" [tnum, tnum])] tnum (en 1)]⟩)
]

/-- The contract asks that an error name the declaration, the expression and
both types. This holds the message to all three. -/
def messageCases : List Case :=
  match checkProgram (withPrelude [dfn "f" [] [("n", tnum)] tstr (ev "n")]) with
  | .ok _ => [bad "message/names declaration, expression and both types" "it type-checked"]
  | .error e => [
      expectTrue "message/names the declaration" ((e.splitOn "fn f").length > 1) e,
      expectTrue "message/names the expression" ((e.splitOn "in ").length > 1) e,
      expectTrue "message/names both types" ((e.splitOn "cannot unify number with string").length > 1) e
    ]

/-! ## Run -/

def allCases : List Case :=
  dslCases ++ specCases ++ teamCases ++ desugarCases ++ typeDesugarCases ++ preludeCases
    ++ shapesCases ++ counterCases ++ typesCases ++ methodCases ++ quoteCases
    ++ exhaustCases ++ renderCases ++ negativeCases ++ robustCases ++ messageCases

def runTests : IO Unit := do
  let mut failed := 0
  for c in allCases do
    if c.2.1 then
      IO.println s!"  ok    {c.1}"
    else
      IO.println s!"  FAIL  {c.1}"
      IO.println s!"        {c.2.2}"
      failed := failed + 1
  IO.println s!"\n{allCases.length - failed}/{allCases.length} passed"
  if failed > 0 then throw (IO.userError s!"{failed} test(s) failed")

-- kernel-checked facts, no interpreter involved
#guard Ty.mkRecord [("b", Ty.number), ("a", Ty.string)]
        == Ty.record [("a", Ty.string), ("b", Ty.number)]
#guard sortByName [("b", 1), ("a", 2), ("c", 0)] == [("a", 2), ("b", 1), ("c", 0)]
#guard Cmp.flip .le == Cmp.ge
#guard Lit.toExpr (.str "x") == Expr.ctor "LStr" [.lit (.str "x")]

#eval runTests
