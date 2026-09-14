import CatScript.Syntax
/-!
# Builtins — the functions the compiler implements natively

{<Everything that can be written in CatScript is written in the prelude; this
table is what cannot be, or what must be O(n): I/O, number and string
primitives, the list primitives whose recursive definition would clone a tail
per step, and the two compile-time helpers macros need. Each row is one name,
one signature, and one Rust prelude function the emitter calls. Eval.lean
implements every row; Rust.lean's prelude implements every row; Infer.lean
types every row from its signature. Three implementations of one table, and
the table is the contract. ^constraint ^contract ^three-implementations>}
-/

namespace CatScript

namespace Sig
def num : TypeExpr := .named "number" []
def str : TypeExpr := .named "string" []
def bool : TypeExpr := .named "boolean" []
def unit : TypeExpr := .named "unit" []
def expr : TypeExpr := .named "Expr" []
def tv (n : String) : TypeExpr := .named n []
def list (t : TypeExpr) : TypeExpr := .named "List" [t]
def option (t : TypeExpr) : TypeExpr := .named "Option" [t]
def fn (ps : List TypeExpr) (r : TypeExpr) : TypeExpr := .fn ps r
end Sig

structure Builtin where
  name : String
  tparams : List String
  params : List (String × TypeExpr)
  ret : TypeExpr
  rust : String       -- the Rust prelude function name
deriving Repr, Inhabited

open Sig in
def builtins : List Builtin := [
  -- I/O and failure
  ⟨"print",    [],    [("s", str)],                         unit,        "cat_print"⟩,
  ⟨"show",     ["T"], [("x", tv "T")],                      str,         "cat_show"⟩,
  ⟨"fail",     ["T"], [("message", str)],                   tv "T",      "cat_fail"⟩,
  -- numbers
  ⟨"toNumber", [],    [("s", str)],                         option num,  "cat_to_number"⟩,
  ⟨"floor",    [],    [("n", num)],                         num,         "cat_floor"⟩,
  ⟨"ceil",     [],    [("n", num)],                         num,         "cat_ceil"⟩,
  ⟨"round",    [],    [("n", num)],                         num,         "cat_round"⟩,
  ⟨"sqrt",     [],    [("n", num)],                         num,         "cat_sqrt"⟩,
  ⟨"abs",      [],    [("n", num)],                         num,         "cat_abs"⟩,
  ⟨"min",      [],    [("a", num), ("b", num)],             num,         "cat_min"⟩,
  ⟨"max",      [],    [("a", num), ("b", num)],             num,         "cat_max"⟩,
  ⟨"isInteger", [],   [("n", num)],                         bool,        "cat_is_integer"⟩,
  -- strings: indices count Unicode scalar values; out of range is empty, never a crash
  ⟨"String.length",     [], [("s", str)],                                   num,       "cat_string_length"⟩,
  ⟨"String.charAt",     [], [("s", str), ("i", num)],                       str,       "cat_string_char_at"⟩,
  ⟨"String.slice",      [], [("s", str), ("start", num), ("end", num)],     str,       "cat_string_slice"⟩,
  ⟨"String.codeAt",     [], [("s", str), ("i", num)],                       num,       "cat_string_code_at"⟩,
  ⟨"String.fromCode",   [], [("code", num)],                                str,       "cat_string_from_code"⟩,
  ⟨"String.trim",       [], [("s", str)],                                   str,       "cat_string_trim"⟩,
  ⟨"String.toUpper",    [], [("s", str)],                                   str,       "cat_string_to_upper"⟩,
  ⟨"String.toLower",    [], [("s", str)],                                   str,       "cat_string_to_lower"⟩,
  ⟨"String.split",      [], [("s", str), ("sep", str)],                     list str,  "cat_string_split"⟩,
  ⟨"String.contains",   [], [("s", str), ("needle", str)],                  bool,      "cat_string_contains"⟩,
  ⟨"String.startsWith", [], [("s", str), ("prefix", str)],                  bool,      "cat_string_starts_with"⟩,
  ⟨"String.replace",    [], [("s", str), ("from", str), ("to", str)],       str,       "cat_string_replace"⟩,
  ⟨"String.chars",      [], [("s", str)],                                   list str,  "cat_string_chars"⟩,
  ⟨"String.repeat",     [], [("s", str), ("n", num)],                       str,       "cat_string_repeat"⟩,
  -- lists: the O(n) primitives; the rest of List.* is CatScript in the prelude
  ⟨"List.length",  ["T"],      [("xs", list (tv "T"))],                                          num,            "cat_list_length"⟩,
  ⟨"List.get",     ["T"],      [("xs", list (tv "T")), ("i", num)],                              option (tv "T"), "cat_list_get"⟩,
  ⟨"List.map",     ["T", "U"], [("xs", list (tv "T")), ("f", fn [tv "T"] (tv "U"))],             list (tv "U"),  "cat_list_map"⟩,
  ⟨"List.filter",  ["T"],      [("xs", list (tv "T")), ("p", fn [tv "T"] bool)],                 list (tv "T"),  "cat_list_filter"⟩,
  ⟨"List.foldl",   ["T", "A"], [("xs", list (tv "T")), ("init", tv "A"), ("f", fn [tv "A", tv "T"] (tv "A"))], tv "A", "cat_list_foldl"⟩,
  ⟨"List.reverse", ["T"],      [("xs", list (tv "T"))],                                          list (tv "T"),  "cat_list_reverse"⟩,
  ⟨"List.take",    ["T"],      [("xs", list (tv "T")), ("n", num)],                              list (tv "T"),  "cat_list_take"⟩,
  ⟨"List.drop",    ["T"],      [("xs", list (tv "T")), ("n", num)],                              list (tv "T"),  "cat_list_drop"⟩,
  ⟨"List.range",   [],         [("start", num), ("end", num)],                                   list num,       "cat_list_range"⟩,
  -- compile time (also available at run time; a macro is an ordinary function)
  ⟨"gensym",       [], [("prefix", str)],                    str,  "cat_gensym"⟩,
  ⟨"Expr.render",  [], [("e", expr)],                        str,  "cat_expr_render"⟩
]

def Builtin.lookup (name : String) : Option Builtin :=
  builtins.find? (·.name == name)

end CatScript
