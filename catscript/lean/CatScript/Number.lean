/-!
# Number — one text for every number, in every backend

{<`show` prints a number as the shortest decimal that parses back to the same
double, never in exponent notation, with no point after an integral value —
the text Rust's `Display` for `f64` produces, which is the reference. The Lean
side cannot call Rust, so it recovers the exact binary value from the bits,
expands it as an exact decimal with big-natural arithmetic, and takes the
nearest decimal of each length from one to seventeen digits until one parses
back exactly. `NaN`, `inf`, `-inf`; negative zero prints as `0`. ^invariant
^one-format ^shortest-round-trip>}
-/

namespace CatScript.Number

/-- Sign, integral mantissa and binary exponent of a finite double: `x = ±m · 2^e`. -/
def decompose (x : Float) : Bool × Nat × Int :=
  let bits := x.toBits
  let sign := (bits >>> 63) != 0
  let expBits := ((bits >>> 52) &&& 0x7FF).toNat
  let frac := (bits &&& 0xFFFFFFFFFFFFF).toNat
  if expBits == 0 then (sign, frac, -1074)
  else (sign, frac + (1 <<< 52), (expBits : Int) - 1075)

/-- The exact decimal of `m · 2^e`: a pair `(d, k)` with value `d · 10^k`, `k ≤ 0`. -/
def exactDecimal (m : Nat) (e : Int) : Nat × Int :=
  if e ≥ 0 then (m * 2 ^ e.toNat, 0)
  else
    let k := (-e).toNat
    (m * 5 ^ k, -(k : Int))

/-- Round `d` to `p` significant digits, half to even; returns the digits and the
power of ten they carry relative to `d`'s units. -/
def roundTo (d : Nat) (p : Nat) : Nat × Nat :=
  let nd := (toString d).length
  if nd ≤ p then (d, 0)
  else
    let drop := nd - p
    let base := 10 ^ drop
    let q := d / base
    let r := d % base
    let half := base / 2
    let q' := if r > half then q + 1 else if r < half then q else (if q % 2 == 0 then q else q + 1)
    (q', drop)

/-- `digits · 10^k` parsed back as a double, exactly. -/
def parseDecimal (digits : Nat) (k : Int) : Float :=
  if k ≥ 0 then Float.ofScientific (digits * 10 ^ k.toNat) false 0
  else Float.ofScientific digits true (-k).toNat

/-- Lay out `digits · 10^k` as plain decimal text. -/
def layout (digits : Nat) (k : Int) : String :=
  let s := (toString digits).toList
  if k ≥ 0 then String.ofList (s ++ List.replicate k.toNat (Char.ofNat 48))
  else
    let frac := (-k).toNat
    let s := if s.length ≤ frac then List.replicate (frac + 1 - s.length) (Char.ofNat 48) ++ s else s
    let intPart := s.take (s.length - frac)
    let fracPart := ((s.drop (s.length - frac)).reverse.dropWhile (fun c => c == Char.ofNat 48)).reverse
    if fracPart.isEmpty then String.ofList intPart else String.ofList intPart ++ "." ++ String.ofList fracPart

/-- The shortest round-tripping decimal text of a double. -/
def format (x : Float) : String :=
  if x.isNaN then "NaN"
  else if x.isInf then (if x < 0 then "-inf" else "inf")
  else if x == 0 then "0"
  else
    let (neg, m, e) := decompose x
    let (d, k) := exactDecimal m e
    let sign := if neg then "-" else ""
    let rec search (p : Nat) (fuel : Nat) : String :=
      match fuel with
      | 0 => sign ++ layout d k
      | fuel + 1 =>
        let (q, drop) := roundTo d p
        let k' := k + drop
        let candidate := parseDecimal q k'
        if candidate == x.abs then sign ++ layout q k' else search (p + 1) fuel
    search 1 18

#guard format 3.5 == "3.5"
#guard format 3 == "3"
#guard format 0.1 == "0.1"
#guard format (0.1 + 0.2) == "0.30000000000000004"
#guard format (1 / 3) == "0.3333333333333333"
#guard format 1e21 == "1000000000000000000000"
#guard format (-3) == "-3"
#guard format 123456789.125 == "123456789.125"
#guard format 1e-7 == "0.0000001"
#guard format 100 == "100"
#guard format 2.5e-3 == "0.0025"
#guard format (-0.0) == "0"
#guard format (1.0 / 0.0) == "inf"

end CatScript.Number
