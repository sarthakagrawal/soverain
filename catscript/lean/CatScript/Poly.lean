/-!
# Poly — the mathematics CatScript is built on, checked by Lean

{<One object, three readings. A polynomial functor is a set of positions and,
over each position, a set of directions. Read as a data type it is a container:
a strictly positive `data` declaration denotes one, and its fixpoint is the
type (`listToW_toList`, `toList_listToW`); `map_id` and `map_comp` are the
functor laws of the polynomial's extension in its HOLE — the base functor
`X ↦ 1 + α × X` for lists — and not Haskell's `Functor` in the element type,
which is not stated here and which the language does not derive. Read as an
interface it is what a system can present (positions) and what a consumer can
do from each presentation (directions). Read as a morphism a lens goes forward
on positions and backward on directions: presentation out, intent back. The
proof sketch in `catscript/mathematical_proof_sketch.md` wanted an adjunction
`F_u ⊣ G_u`; the structure it was reaching for is this lens. ^thesis ^poly
^three-readings ^functor-of-the-hole>}

{<Nothing here imports Mathlib. The theorems are elementary because the
definitions are right; most are `rfl`. That is the claim "extremely easy and
simple to build when the math is understood", made precise. ^rationale
^no-dependencies ^rfl>}
-/

namespace CatScript.Poly

/-- A polynomial functor, presented as a container. -/
structure Poly where
  Pos : Type
  Dir : Pos → Type

/-- The functor a polynomial denotes: `p(X) = Σ i : Pos, (Dir i → X)`. -/
def Poly.obj (p : Poly) (X : Type) : Type := Σ i : p.Pos, (p.Dir i → X)

def Poly.map (p : Poly) {X Y : Type} (f : X → Y) : p.obj X → p.obj Y :=
  fun ⟨i, k⟩ => ⟨i, fun d => f (k d)⟩

/-- Functor law 1: every container maps the identity to the identity. -/
theorem Poly.map_id (p : Poly) {X : Type} : p.map (id : X → X) = id := by
  funext ⟨i, k⟩; rfl

/-- Functor law 2: every container preserves composition. -/
theorem Poly.map_comp (p : Poly) {X Y Z : Type} (f : X → Y) (g : Y → Z) :
    p.map (g ∘ f) = p.map g ∘ p.map f := by
  funext ⟨i, k⟩; rfl

/-! ## Lenses: the morphisms of Poly -/

/-- A lens `p → q`: forward on positions, backward on directions. -/
structure Lens (p q : Poly) where
  onPos : p.Pos → q.Pos
  onDir : (i : p.Pos) → q.Dir (onPos i) → p.Dir i

def Lens.id (p : Poly) : Lens p p := ⟨fun i => i, fun _ d => d⟩

def Lens.comp {p q r : Poly} (f : Lens p q) (g : Lens q r) : Lens p r :=
  ⟨fun i => g.onPos (f.onPos i), fun i d => f.onDir i (g.onDir (f.onPos i) d)⟩

/-- Poly is a category: composition is associative … -/
theorem Lens.comp_assoc {p q r s : Poly} (f : Lens p q) (g : Lens q r) (h : Lens r s) :
    (f.comp g).comp h = f.comp (g.comp h) := rfl

/-- … and identities are units. -/
theorem Lens.id_comp {p q : Poly} (f : Lens p q) : (Lens.id p).comp f = f := rfl
theorem Lens.comp_id {p q : Poly} (f : Lens p q) : f.comp (Lens.id q) = f := rfl

/-! ## Machines: a system is a lens out of its own state -/

/-- The interface a state space presents to itself: `S y^S`. -/
def selfInterface (S : Type) : Poly := ⟨S, fun _ => S⟩

/-- A machine with state `S` and interface `p` is a lens `S y^S → p`:
`readout : S → p.Pos` and `update : (s : S) → p.Dir (readout s) → S`. -/
def Machine (S : Type) (p : Poly) := Lens (selfInterface S) p

def Machine.readout {S : Type} {p : Poly} (m : Machine S p) : S → p.Pos := m.onPos
def Machine.update {S : Type} {p : Poly} (m : Machine S p) :
    (s : S) → p.Dir (m.onPos s) → S := m.onDir

/-- {<Consumption is composition. The producer builds `m : S y^S → p`; the
consumer brings `l : p → q`, their own interface, and the system as they
experience it is `m.through l`. The producer's term `m` does not mention `q`:
that is the sovereignty of the consumer, stated as the absence of a variable.
^theorem ^consumption-is-composition ^creative-sovereignty>} -/
def Machine.through {S : Type} {p q : Poly} (m : Machine S p) (l : Lens p q) : Machine S q :=
  Lens.comp m l

theorem Machine.through_through {S : Type} {p q r : Poly}
    (m : Machine S p) (l : Lens p q) (k : Lens q r) :
    (m.through l).through k = m.through (l.comp k) := rfl

theorem Machine.through_id {S : Type} {p : Poly} (m : Machine S p) :
    m.through (Lens.id p) = m := rfl

/-- What the consumer sees is their lens applied to what the producer presents. -/
theorem Machine.readout_through {S : Type} {p q : Poly} (m : Machine S p) (l : Lens p q) :
    (m.through l).readout = fun s => l.onPos (m.readout s) := rfl

/-- What the consumer does reaches the substrate only through their lens's backward map. -/
theorem Machine.update_through {S : Type} {p q : Poly} (m : Machine S p) (l : Lens p q) :
    (m.through l).update = fun s d => m.update s (l.onDir (m.readout s) d) := rfl

/-! ## The monomial fragment: what CatScript v0 compiles

{<CatScript's `interface` declares a constant direction set — the polynomial
`Pos × y^Dir`, a monomial. Its `Lens<PP, PD, QP, QD>` and
`Machine<S, PP, PD>` are exactly `MonoLens` and `MonoMachine` below, and the
prelude's `Lens.compose`, `Machine.through`, `Machine.step` and `Machine.run`
are these definitions written in CatScript. Haskell's concrete lens
`(s → a, s → b → t)` is the same fragment. The dependent case above is what
the language grows into; it is not what v0 emits. ^decision ^monomial-fragment
^honest-scope>} -/

def mono (P D : Type) : Poly := ⟨P, fun _ => D⟩

structure MonoLens (P D Q E : Type) where
  onPos : P → Q
  onDir : P → E → D

def MonoLens.toLens {P D Q E : Type} (l : MonoLens P D Q E) : Lens (mono P D) (mono Q E) :=
  ⟨l.onPos, fun i d => l.onDir i d⟩

def MonoLens.id (P D : Type) : MonoLens P D P D := ⟨fun p => p, fun _ d => d⟩

def MonoLens.comp {P D Q E R F : Type}
    (f : MonoLens P D Q E) (g : MonoLens Q E R F) : MonoLens P D R F :=
  ⟨fun p => g.onPos (f.onPos p), fun p r => f.onDir p (g.onDir (f.onPos p) r)⟩

/-- The embedding of the monomial fragment into Poly is a functor. -/
theorem MonoLens.toLens_comp {P D Q E R F : Type}
    (f : MonoLens P D Q E) (g : MonoLens Q E R F) :
    (f.comp g).toLens = f.toLens.comp g.toLens := rfl

theorem MonoLens.toLens_id (P D : Type) :
    (MonoLens.id P D).toLens = Lens.id (mono P D) := rfl

theorem MonoLens.comp_assoc {P D Q E R F T G : Type}
    (f : MonoLens P D Q E) (g : MonoLens Q E R F) (h : MonoLens R F T G) :
    (f.comp g).comp h = f.comp (g.comp h) := rfl

theorem MonoLens.id_comp {P D Q E : Type} (f : MonoLens P D Q E) :
    (MonoLens.id P D).comp f = f := rfl

theorem MonoLens.comp_id {P D Q E : Type} (f : MonoLens P D Q E) :
    f.comp (MonoLens.id Q E) = f := rfl

/-- A machine in the monomial fragment: `data Machine<S, PP, PD> = Machine(state, readout, update)`. -/
structure MonoMachine (S P D : Type) where
  state : S
  readout : S → P
  update : S → D → S

def MonoMachine.through {S P D Q E : Type}
    (m : MonoMachine S P D) (l : MonoLens P D Q E) : MonoMachine S Q E :=
  ⟨m.state, fun s => l.onPos (m.readout s), fun s e => m.update s (l.onDir (m.readout s) e)⟩

def MonoMachine.step {S P D : Type} (m : MonoMachine S P D) (d : D) : MonoMachine S P D :=
  { m with state := m.update m.state d }

/-- What the machine presents now: the prelude's `Machine.readout(m)`. -/
def MonoMachine.current {S P D : Type} (m : MonoMachine S P D) : P := m.readout m.state

/-- The trajectory: the presentation before each consumer action and after the last. -/
def MonoMachine.run {S P D : Type} (m : MonoMachine S P D) : List D → List P
  | [] => [m.readout m.state]
  | d :: ds => m.readout m.state :: (m.step d).run ds

theorem MonoMachine.through_through {S P D Q E R F : Type}
    (m : MonoMachine S P D) (l : MonoLens P D Q E) (k : MonoLens Q E R F) :
    (m.through l).through k = m.through (l.comp k) := rfl

theorem MonoMachine.through_id {S P D : Type} (m : MonoMachine S P D) :
    m.through (MonoLens.id P D) = m := rfl

/-- Stepping the consumer's machine is stepping the producer's with the translated direction. -/
theorem MonoMachine.step_through {S P D Q E : Type}
    (m : MonoMachine S P D) (l : MonoLens P D Q E) (e : E) :
    (m.through l).step e = (m.step (l.onDir (m.readout m.state) e)).through l := rfl

/-- The consumer's directions, translated backward into the substrate's, along the trajectory. -/
def MonoMachine.translate {S P D Q E : Type}
    (m : MonoMachine S P D) (l : MonoLens P D Q E) : List E → List D
  | [] => []
  | e :: es =>
    let d := l.onDir (m.readout m.state) e
    d :: (m.step d).translate l es

/-- {<The sovereignty theorem, in the fragment the language emits: what a
consumer sees along any sequence of their own actions is their lens applied,
pointwise, to the producer's trajectory under the backward-translated actions.
The producer's machine `m` is the same term on both sides. ^theorem
^run-through ^what-the-consumer-sees>} -/
theorem MonoMachine.run_through {S P D Q E : Type}
    (m : MonoMachine S P D) (l : MonoLens P D Q E) (es : List E) :
    (m.through l).run es = (m.run (m.translate l es)).map l.onPos := by
  induction es generalizing m with
  | nil => rfl
  | cons e es ih =>
    show _ :: ((m.through l).step e).run es = _
    rw [MonoMachine.step_through, ih]
    rfl

/-! ## Slot budgets: the proof sketch's Step 3, said correctly

{<The sketch claimed a natural ISOMORPHISM between a 500-slot visual lens and a
6-slot audio lens, and that pairwise distances are preserved by both. Neither
can hold: the objects have different cardinalities, and no map from 500 points
onto 6 preserves all distances. What is true, and provable, is weaker and more
useful: when both lenses take the top of one salience order, the smaller
budget is a prefix of the larger — the audio consumer's frame IS the visual
consumer's frame, truncated. Order is the invariant; distance is not. ^theorem
^corrected-claim ^prefix-not-iso>} -/

/-- A consumer's frame interface: at most a budget of slots presented, and a
consumer may focus one slot by index. -/
inductive Focus where
  | slot (index : Nat)

/-- The truncation lens between budgets: keep the first `n` slots; a focus on
one of them is a focus on the same slot upstream. -/
def truncate (α : Type) (n : Nat) : MonoLens (List α) Focus (List α) Focus :=
  ⟨fun xs => xs.take n, fun _ f => f⟩

/-- Truncating twice is truncating to the smaller budget. -/
theorem truncate_comp (α : Type) (n m : Nat) :
    (truncate α m).comp (truncate α n) = truncate α (min n m) := by
  unfold truncate MonoLens.comp
  congr 1
  funext xs
  exact List.take_take

/-- A salience-ordered projection with budget `n`: sort by a key, keep the top `n`. -/
def topBy {α : Type} (key : α → Nat) (n : Nat) : MonoLens (List α) Focus (List α) Focus :=
  ⟨fun xs => (xs.mergeSort (fun a b => decide (key b ≤ key a))).take n, fun _ f => f⟩

-- the TOP: descending by key, stable on ties — pinned, since `topBy_truncate`
-- would hold for any fixed order
#guard (topBy id 2).onPos [3, 9, 1, 7] == [9, 7]
#guard (topBy (fun (p : Nat × Nat) => p.1) 3).onPos [(2, 0), (5, 1), (2, 2), (5, 3)] == [(5, 1), (5, 3), (2, 0)]

/-- {<The corrected naturality: the budget-`n` lens is the budget-`m` lens
followed by truncation, whenever `n ≤ m`. The sketch's square commutes — with a
truncation on one side where it wrote an isomorphism. ^theorem ^naturality
^budget-prefix>} -/
theorem topBy_truncate {α : Type} (key : α → Nat) {n m : Nat} (h : n ≤ m) :
    (topBy key m).comp (truncate α n) = topBy key n := by
  unfold topBy truncate MonoLens.comp
  congr 1
  funext xs
  simp only [List.take_take]
  rw [Nat.min_eq_left h]

/-! ## Data types are polynomials: `List` as a W-type

{<`data List<T> = Nil | Cons(head: T, tail: List<T>)` is the polynomial with
positions `Option T` (which constructor, and its non-recursive payload) and one
direction at every `Cons` (the recursive hole). Its fixpoint — the W-type — is
`List T` up to isomorphism. This is the sense in which a strictly positive
CatScript `data` denotes a container. It is NOT a proof that `List` is a
functor in `T`: `Poly.map` on `listShape α` maps the tail-hole, and the
functoriality of the element type is a statement about the family
`α ↦ listShape α` that is not made here. The correspondence between a `data`
declaration and its polynomial is drawn by hand for `List`, not by the
checker. ^theorem ^data-as-container ^w-type ^functor-of-the-hole
^not-element-functoriality>} -/

def listShape (α : Type) : Poly :=
  ⟨Option α, fun | none => Empty | some _ => Unit⟩

/-- The fixpoint of a polynomial: its W-type. -/
inductive W (p : Poly) : Type where
  | sup (i : p.Pos) (k : p.Dir i → W p)

def W.toList {α : Type} : W (listShape α) → List α
  | .sup none _ => []
  | .sup (some a) k => a :: (k ()).toList

def listToW {α : Type} : List α → W (listShape α)
  | [] => .sup none (fun e => nomatch e)
  | a :: as => .sup (some a) (fun _ => listToW as)

theorem toList_listToW {α : Type} (xs : List α) : (listToW xs).toList = xs := by
  induction xs with
  | nil => rfl
  | cons a as ih => simp [listToW, W.toList, ih]

theorem listToW_toList {α : Type} (w : W (listShape α)) : listToW w.toList = w := by
  induction w with
  | sup i k ih =>
    cases i with
    | none =>
      simp only [W.toList, listToW]
      congr
      funext e
      exact nomatch e
    | some a =>
      simp only [W.toList, listToW]
      congr
      funext u
      cases u
      exact ih ()

end CatScript.Poly
