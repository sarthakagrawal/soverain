/-!
# Prim — the primitive operations, in one place, for every backend

{<Every operation here is a decision about what a CatScript program means, made
once and written down: how a remainder carries its sign, what a negative index
does, which decimals `toNumber` accepts, how a string is quoted inside `show`.
The Rust prelude must reproduce each of them, so each is stated as a law with
an example beside it rather than left to the host language. `partial` here is
always a loop over a finite string or a shrinking float, never an appeal to
non-termination. ^invariant ^one-semantics ^three-implementations>}

{<Indices and counts are IEEE doubles at the surface, so every one of them is
truncated toward zero before use, a negative count is zero, and an index out of
range is absence — never a crash. `index?` and `count` are the two funnels
through which every number that indexes anything must pass. ^invariant ^total
^no-crash>}
-/

namespace CatScript.Prim

/-! ## Numbers -/

/-- The sign bit, so that `-0.0` is negative and `fmod` can carry it. -/
def isNegative (x : Float) : Bool := (x.toBits >>> 63) != 0

/-- IEEE truncation toward zero. -/
def trunc (x : Float) : Float := if x < 0.0 then x.ceil else x.floor

/-- Not a number, without naming a host constant. -/
def nan : Float := 0.0 / 0.0

private partial def fmodScale (r d : Float) : Float :=
  let d2 := d * 2.0
  if d2 ≤ r then fmodScale r d2 else d

private partial def fmodLoop (r ay : Float) : Float :=
  if r < ay then r else fmodLoop (r - fmodScale r ay) ay

/-- `x % y`: the remainder of the division truncated toward zero, carrying the
sign of the DIVIDEND — JavaScript's `%`, Rust's `%` on `f64`, C's `fmod`.

{<Computed by repeated subtraction of a power-of-two multiple of `|y|`, so every
subtraction is exact and the result is the exactly-representable remainder, not
`x - y * trunc (x / y)` — which loses digits once `x / y` exceeds 2^53.
^invariant ^exact>} -/
def fmod (x y : Float) : Float :=
  if x.isNaN || y.isNaN || x.isInf || y == 0.0 then nan
  else if y.isInf then x
  else
    let r := fmodLoop x.abs y.abs
    if isNegative x then -r else r

/-- `round`: half away from zero, in BOTH backends. Lean's `Float.round` and
Rust's `f64::round` agree on this; JavaScript's `Math.round` does not (it takes
half toward `+∞`, so `Math.round(-0.5)` is `-0`). CatScript takes the Rust rule
and says so. -/
def roundHalfAway (x : Float) : Float := x.round

/-- A count: truncated toward zero, never negative, never absurd. -/
def count (x : Float) : Nat :=
  if x.isNaN then 0
  else
    let t := trunc x
    if t ≤ 0.0 then 0
    else if t ≥ 9007199254740992.0 then 9007199254740992
    else t.toUInt64.toNat

/-- An index: truncated toward zero; a negative or unrepresentable index is out
of range, which every caller turns into `""` or `None`. -/
def index? (x : Float) : Option Nat :=
  if x.isNaN then none
  else
    let t := trunc x
    if t < 0.0 then none
    else if t ≥ 9007199254740992.0 then none
    else some t.toUInt64.toNat

/-- `isInteger`: finite and integral, as `Number.isInteger` is. -/
def isIntegral (x : Float) : Bool :=
  !x.isNaN && !x.isInf && x.floor == x

/-- `min`/`max` with JavaScript's rule: a NaN operand propagates. -/
def fmin (a b : Float) : Float := if a.isNaN || b.isNaN then a + b else if b < a then b else a
def fmax (a b : Float) : Float := if a.isNaN || b.isNaN then a + b else if b > a then b else a

/-! ## Strings

{<A CatScript string is a sequence of Unicode scalar values; every operation
below counts and indexes scalar values, not bytes and not UTF-16 units, which is
what makes `String.length("héllo")` five in every backend. ^invariant
^scalar-values>} -/

/-- Code-point order, which is what `<` on strings means. -/
def strCompare (a b : String) : Ordering :=
  let rec go : List Char → List Char → Ordering
    | [], [] => .eq
    | [], _ :: _ => .lt
    | _ :: _, [] => .gt
    | x :: xs, y :: ys =>
      if x.toNat < y.toNat then .lt else if x.toNat > y.toNat then .gt else go xs ys
  go a.toList b.toList

def strLt (a b : String) : Bool := strCompare a b == .lt
def strLe (a b : String) : Bool := strCompare a b != .gt

/-- The text of a string inside a structure: JSON escaping of the five
characters that must not appear raw, and nothing else. The prelude's
`Value.quote` escapes exactly these, and `show` agrees with it. -/
def jsonQuote (s : String) : String :=
  let body := s.toList.foldl (init := "") fun acc c =>
    acc ++ (if c == '"' then "\\\""
            else if c == '\\' then "\\\\"
            else if c == '\n' then "\\n"
            else if c == '\t' then "\\t"
            else if c == '\r' then "\\r"
            else String.singleton c)
  "\"" ++ body ++ "\""

def chars (s : String) : List String := s.toList.map String.singleton

def length (s : String) : Nat := s.toList.length

def charAt (s : String) (i : Float) : String :=
  match index? i with
  | none => ""
  | some n => match s.toList.drop n with
              | [] => ""
              | c :: _ => String.singleton c

/-- `slice(s, start, end)`: both bounds truncated toward zero and clamped into
`[0, length]`, and an end before the start is the start — so the result is
always a real substring and never an error. -/
def slice (s : String) (a b : Float) : String :=
  let cs := s.toList
  let n := cs.length
  let lo := min (count a) n
  let hi := min (count b) n
  if hi ≤ lo then "" else String.ofList ((cs.drop lo).take (hi - lo))

/-- The Unicode scalar value at `i`, or `-1` when there is no character there.
{<`-1` is not a scalar value, so the absence is unmistakable, and unlike `NaN`
it does not silently poison the arithmetic it flows into. ^decision
^out-of-range>} -/
def codeAt (s : String) (i : Float) : Float :=
  match index? i with
  | none => -1.0
  | some n => match s.toList.drop n with
              | [] => -1.0
              | c :: _ => Float.ofNat c.toNat

/-- The one-character string of a scalar value; the empty string when the number
is not one (a surrogate, out of range, negative, fractional beyond truncation). -/
def fromCode (x : Float) : String :=
  match index? x with
  | none => ""
  | some n => if n.isValidChar then String.singleton (Char.ofNat n) else ""

def trim (s : String) : String :=
  let cs := s.toList.dropWhile Char.isWhitespace
  String.ofList (cs.reverse.dropWhile Char.isWhitespace).reverse

def toUpper (s : String) : String := String.ofList (s.toList.map Char.toUpper)
def toLower (s : String) : String := String.ofList (s.toList.map Char.toLower)

private def isPrefix (needle hay : List Char) : Bool := needle.isPrefixOf hay

private partial def containsFrom (needle hay : List Char) : Bool :=
  if isPrefix needle hay then true
  else match hay with
       | [] => false
       | _ :: rest => containsFrom needle rest

def contains (s needle : String) : Bool :=
  let n := needle.toList
  if n.isEmpty then true else containsFrom n s.toList

def startsWith (s pre : String) : Bool := isPrefix pre.toList s.toList

private partial def splitLoop (sep : List Char) (cur : List Char) (acc : List String) :
    List Char → List String
  | [] => (String.ofList cur.reverse :: acc).reverse
  | cs@(c :: rest) =>
    if isPrefix sep cs then
      splitLoop sep [] (String.ofList cur.reverse :: acc) (cs.drop sep.length)
    else splitLoop sep (c :: cur) acc rest

/-- `String.split` with JavaScript's semantics: an empty separator splits into
characters, an empty subject with a non-empty separator is one empty piece, and
adjacent separators leave empty pieces between them. -/
def split (s sep : String) : List String :=
  if sep.isEmpty then chars s
  else splitLoop sep.toList [] [] s.toList

private partial def replaceLoop (from_ to : List Char) (cur : List Char) :
    List Char → List Char
  | [] => cur.reverse
  | cs@(c :: rest) =>
    if isPrefix from_ cs then replaceLoop from_ to (to.reverse ++ cur) (cs.drop from_.length)
    else replaceLoop from_ to (c :: cur) rest

/-- `String.replace` replaces EVERY occurrence. An empty `from` changes nothing,
which is the only reading under which the operation terminates. -/
def replace (s from_ to : String) : String :=
  if from_.isEmpty then s
  else String.ofList (replaceLoop from_.toList to.toList [] s.toList)

def repeatStr (s : String) (n : Float) : String :=
  String.ofList (List.replicate (count n) s.toList).flatten

/-! ## `toNumber`

{<The accepted text is `whitespace* sign? digits ('.' digits+)? ([eE] sign?
digits+)? whitespace*` and nothing else: no hexadecimal, no `Infinity`, no bare
`.5`, no empty string. Everything else is `None`, because a partial operation in
CatScript returns an Option rather than a number nobody asked for. ^rule
^decimal-only>} -/

private def digitsOf : List Char → Option (Nat × Nat) :=
  fun cs =>
    let ds := cs.takeWhile Char.isDigit
    if ds.isEmpty then none
    else some (ds.foldl (fun acc c => acc * 10 + (c.toNat - 48)) 0, ds.length)

/-- `digits · 10^k` as the nearest double, with the exponent range clamped so a
literal like `1e1000000000` cannot ask for a bignum of a billion digits. -/
def scaled (digits : Nat) (k : Int) : Float :=
  if digits == 0 then 0.0
  else
    let magnitude := k + ((toString digits).length : Int)
    if magnitude > 400 then (1.0 : Float) / 0.0
    else if magnitude < -400 then 0.0
    else if k ≥ 0 then Float.ofScientific (digits * 10 ^ k.toNat) false 0
    else Float.ofScientific digits true (-k).toNat

def parseNumber (s : String) : Option Float := Id.run do
  let cs0 := s.toList.dropWhile Char.isWhitespace
  let cs0 := (cs0.reverse.dropWhile Char.isWhitespace).reverse
  let (neg, cs1) := match cs0 with
    | '-' :: rest => (true, rest)
    | '+' :: rest => (false, rest)
    | rest => (false, rest)
  match digitsOf cs1 with
  | none => none
  | some (intPart, nInt) =>
    let cs2 := cs1.drop nInt
    let (mantissa, scale, cs3) :=
      match cs2 with
      | '.' :: rest =>
        match digitsOf rest with
        | none => (intPart, (0 : Int), ['.'])   -- a trailing point: rejected below
        | some (fracPart, nFrac) =>
          (intPart * 10 ^ nFrac + fracPart, -(nFrac : Int), rest.drop nFrac)
      | rest => (intPart, (0 : Int), rest)
    if cs3 == ['.'] then none
    else
      let (expo, cs4) :=
        match cs3 with
        | e :: rest =>
          if e == 'e' || e == 'E' then
            let (eneg, rest') := match rest with
              | '-' :: r => (true, r)
              | '+' :: r => (false, r)
              | r => (false, r)
            match digitsOf rest' with
            | none => ((0 : Int), cs3)          -- not an exponent: leave it to fail
            | some (ev, nE) => (if eneg then -(ev : Int) else (ev : Int), rest'.drop nE)
          else ((0 : Int), cs3)
        | [] => ((0 : Int), cs3)
      if !cs4.isEmpty then none
      else
        let v := scaled mantissa (scale + expo)
        some (if neg then -v else v)

/-! ## The laws, as examples -/

#guard fmod 7.5 2.0 == 1.5
#guard fmod (-7.5) 2.0 == -1.5
#guard fmod 7.5 (-2.0) == 1.5
#guard (fmod 5.0 0.0).isNaN
#guard fmod 5.0 (1.0 / 0.0) == 5.0
#guard fmod 1.0e300 3.0 == 0.0
#guard fmod 1.0e300 7.0 == 1.0
#guard roundHalfAway 2.5 == 3.0
#guard roundHalfAway (-2.5) == -3.0
#guard roundHalfAway (-0.5) == -1.0
#guard trunc (-2.7) == -2.0
#guard count (-3.0) == 0
#guard count 3.9 == 3
#guard index? (-1.0) == none
#guard index? 2.9 == some 2
#guard isIntegral 40.0 && !isIntegral 40.5 && !isIntegral (1.0 / 0.0)
#guard strLt "apple" "banana" && !strLt "b" "a" && strLt "ab" "abc"
#guard jsonQuote "a\"b\\c\nd" == "\"a\\\"b\\\\c\\nd\""
#guard length "héllo" == 5
#guard charAt "héllo" 1.0 == "é"
#guard charAt "héllo" 9.0 == ""
#guard charAt "héllo" (-1.0) == ""
#guard slice "héllo" 1.0 3.0 == "él"
#guard slice "héllo" 3.0 1.0 == ""
#guard slice "héllo" 0.0 99.0 == "héllo"
#guard codeAt "A" 0.0 == 65.0
#guard codeAt "A" 5.0 == -1.0
#guard fromCode 233.0 == "é"
#guard fromCode 55296.0 == ""
#guard trim "  x y  " == "x y"
#guard split "a,b,,c" "," == ["a", "b", "", "c"]
#guard split "" "," == [""]
#guard split "abc" "" == ["a", "b", "c"]
#guard split "a" "," == ["a"]
#guard replace "a-b-c" "-" "+" == "a+b+c"
#guard replace "aaa" "aa" "b" == "ba"
#guard replace "abc" "" "x" == "abc"
#guard repeatStr "ab" 3.0 == "ababab"
#guard repeatStr "ab" (-1.0) == ""
#guard contains "hello" "ell" && !contains "hello" "x"
#guard startsWith "hello" "he" && !startsWith "he" "hello"
#guard parseNumber "42" == some 42.0
#guard parseNumber "  -3.5  " == some (-3.5)
#guard parseNumber "1e3" == some 1000.0
#guard parseNumber "2.5e-3" == some 0.0025
#guard parseNumber "forty-two" == none
#guard parseNumber "" == none
#guard parseNumber "3." == none
#guard parseNumber ".5" == none
#guard parseNumber "1 2" == none
#guard parseNumber "0.1" == some 0.1

end CatScript.Prim
