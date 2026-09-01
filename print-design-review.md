# Print — a design proposal for outside review

**Status:** draft, not ratified. Circulated for critique.
**Audience:** reviewers with no prior knowledge of this system. Everything needed is defined here.
**Date:** 2026-09-01

> This document is written in plain Markdown rather than the system's own annotated format, deliberately — the format is one of the things under review, and a reviewer should not have to learn it in order to critique it.

---

## 0. What I am asking you to do

I maintain a small software stack, built and used by one person. Over about a year it accreted six primitives that were designed separately, at different times, for different problems.

I now think **they are all the same object**, and that recognising this collapses two of them into one and simplifies a third.

I want you to try to break that claim. Specifically:

1. **Is the shared structure real, or am I pattern-matching?** This is the crux. Section 3 states the pattern; Section 8 gives you my best attempts to falsify it.
2. **Does the merge in Section 5 actually work,** or does it lose something each primitive was doing separately?
3. **Is the naming change worth its cost?** Section 7 gives the honest bill.
4. **Section 9 explains a structural boundary the whole design leans on** — where uniqueness guarantees hold, where they stop, and why the line is drawn there. I want it checked that nothing downstream quietly crosses it.

You do not need to like the metaphor. It is load-bearing for naming and nothing else; if the structure is wrong, the metaphor cannot save it.

---

## 1. Background: what this system is

The stack is a personal information system. It stores documents, records what an automated agent did, verifies work, and controls what those agents are permitted to touch. Six primitives:

### 1.1 `renown` — annotated text

Markdown plus one construct. Wrap any span of text in `{<` and `>}`, and any `^word` inside becomes an annotation — called a **rag** — on that span.

```
{<the deadline moved to Thursday ^commitment ^urgency[0.7]>}
```

Rags carry typed values (integers, intervals, sets). Spans nest. Rags propagate *upward*: a rag on an inner span also applies to every span containing it. A second kind of annotation, written in parentheses, describes the *rag* rather than the text and does **not** propagate:

```
{<the deadline moved ^commitment(inferred, unconfirmed)>}
```

Two properties matter later:

- **Identity base case.** Any Markdown document containing no `{<` is already a valid document in this format and compiles to itself. Adoption costs nothing.
- **Each span has at most one parent.** The stored type is literally `[parent: SequenceId | null, value, rags: RagId[]]`. One optional parent; many rags.

The compiler emits different views of the same corpus depending on the query — the same rag can be read as a *row* (which documents mention this?) or a *tag* (what is this document's value for it?).

### 1.2 `writ` — versioned storage

Content-addressed version control underneath everything. Records are immutable and identified by hash. A "desk" is a container with a moving head pointing at some version. Nothing is ever edited in place; new versions are appended.

### 1.3 `harkness` — the boundary

Enforcement. Agents run inside walls; a broker mediates every action they attempt and either allows or denies it. The guarantee is that denial is *structural*, not advisory — an agent cannot route around it.

### 1.4 `memore` — agent memory

Two kinds of thing:

- A **memory** is a fact about the past: what an agent thought, what it decided, what result came back. It is written *for* the agent by the system, not by the agent. Append-only, timestamped.
- A **narrative** is *what was learned* from a memory — one lesson, written into the memory as a nested span.

A narrative can itself be treated as a memory and take a further narrative beneath it (a reflection on whether the lesson held). Depth is unbounded.

Separately, when an agent acts on a lesson it declares an **influence edge** naming which narratives shaped the act. When an outcome is confirmed, a value called *will* is minted at the outcome and flows *backward* along those edges. Will decays on a fixed schedule, and the whole computation runs in exact rational arithmetic so that replaying any past moment is byte-identical.

### 1.5 `sprint` — verification

Currently described in the system's own documentation as "an extension of programming linting tools." Structurally it is three things:

- a **spine** — a pinned, content-addressed, deterministic artifact (a sealed script, or a model frozen with its decoding parameters). Same spine, same input, same output, byte for byte, forever.
- a **tissue** — non-deterministic judgement criteria, resolved by a language model acting as judge.
- a **next** pointer — sprints chain into a linked list of passes.

One detail is important later: **a pinned artifact's powers depend on its position.** Enacted as a spine, it *acts* — it produces output. Composed as a constraint inside another structure, it may only *deny*.

### 1.6 `spectacle` — composable policy

A guarantee (hard, enforced) plus guidance (soft, advisory). Spectacles compose by **intersection**: composing two yields something at least as restrictive as both.

---

## 2. The problem

Six primitives, six documentation sections, six mental models. Each was designed for its own problem and each reads as unrelated to the others.

The documentation already contains a hint that this is wrong — it asserts that several of these are "one type seen from five coordinates" — but it states this as a *conclusion* without the principle that would generate it. So the observation has never been used. The pattern keeps being rediscovered in individual design documents and then forgotten.

---

## 3. The observation

**Every primitive is a reproducible half bound to a judged half, held in one record, kept permanently distinguishable.**

| Primitive | Substrate | Hard half — reproducible | Soft half — judged |
|---|---|---|---|
| renown | a text | the span (compiles to itself) | the rag |
| memore | a record of events | the memory (a fact) | the narrative (the lesson) |
| sprint | a unit of work | the spine (byte-identical) | the tissue (judged) |
| writ | history | the version (content-addressed) | which head a desk selects |
| harkness | capability | the wall (enforcement) | the policy it enforces |
| spectacle | policy | the guarantee | the guidance |

The hard half answers **what happened**. It is checkable by machine and carries no opinion. The soft half answers **what it means**. It carries opinion, cannot be checked — only attributed to whoever made it.

Binding them in one record is what makes the record useful. Keeping them distinguishable is what keeps it honest.

**Every failure mode this system has spent documents guarding against is the same failure: the soft half got into the hard half's slot.** A remembered guideline becoming an enforced permission merely by being retrieved. A machine's interpretation occupying the slot reserved for an author's words. A system-generated urgency being read as the sender's tone.

---

## 4. Naming the shape: `print`

I propose calling the general shape **print**, and renaming `sprint` to `print`.

The current description — "an extension of programming linting tools" — describes the primitive by its first consumer rather than by what it is. Its anatomy (pinned spine, judged tissue, pointer to the next pass) is the anatomy of **any act of putting work into a form and finding out whether it came out right**. Linting is the special case where the form is a verdict.

The name `sprint` also asserts speed, which is the one property the primitive does not have and does not want — the linked list of passes is deliberately serial. *Print* means an impression taken from a master: repeatable, attributable, made to leave the room.

### 4.1 Two coordinates, not two products

A darkroom makes two things from one negative and is never confused about which is which:

- a **test strip** is exposed to find out what is wrong. It is discarded.
- a **print** is exposed to be seen. It is signed.

Same equipment, same negative, same chemistry — different intent. So:

- **`print(work)`** — made to find out what is wrong. Output is a verdict and a stuck point. This is everything `sprint` does today.
- **`print(out)`** — made to be received. Output is the work rendered into some form a person can perceive: text, speech, Braille, audio, a haptic pattern, a signed video.

Same spine, same tissue, same chain. What differs is who the print is for.

*(Corroborating evidence, but secondhand — a separate publishing system I built months earlier, independently, uses a content model of `dream | exposure | develop | print`, where a "work print" is a stuck point and a "fix" is its resolution. That is the test-strip distinction, arrived at without reference to any of this. I could not re-read that codebase while writing this — treat it as suggestive, not as evidence.)*

---

## 5. The merge: `print` subsumes `spectacle`

This is the substantive structural claim, and the part most worth attacking.

`spectacle` is a guarantee plus guidance composing by intersection. `print` is a spine plus tissue. These are the same dyad — spectacle simply carries a composition law that print does not currently name.

**So spectacle is not a sibling primitive. It is print's composition operator.**

The mechanism already exists in the system and is documented: *a pinned artifact's powers depend on its position — enacted as a spine it acts; composed as a constraint it may only deny.* That positional rule is exactly what makes the merge work. Composing prints puts each one's spine into denial position, so composition can only ever narrow.

```
Print = { spine, tissue, next }

compose(a, b) = {
  spine:  a.spine ∧ b.spine    // both in denial position; conjunction
  tissue: a.tissue ∧ b.tissue  // both judgements apply
  next:   …
}
```

### 5.1 The requirement that makes this rigorous

Intersection-as-composition has a known defect, already flagged in this system's own internal review:

> If a scope denotes a set of allowed actions, intersecting it with a permissionless doctrine denoting the empty set removes every permission.

In plain terms: **a print that says nothing about some dimension must be treated as permitting everything on that dimension, not nothing.** Otherwise composing any two prints annihilates both.

Formally, composition needs an identity element: the print that denies nothing and judges nothing. With it, prints form a meet-semilattice under composition and the merge is sound. Without it, composition is not associative in any useful way and the merge fails.

**This requirement is currently unstated in the system.** If you attack one thing in this document, attack here.

### 5.2 What the merge buys

Three sections of documentation become one. More usefully, a rule that had to be asserted separately now falls out for free — see the next section.

---

## 6. Provenance, and why the merge derives it rather than assuming it

> **WITHDRAWN — this section's derivation is refuted.** A zero-temperature frozen
> language model translating English to American Sign Language is, by Section
> 1.5's own definition, a spine: byte-identical and reproducible. It is also
> unambiguously a translation. So `spine ⟹ transcode` is false. Reproducibility
> is a property of the artifact; semantic neutrality is a property of the
> input-to-output relation, and they are orthogonal — a deterministic process can
> make an interpretive claim, it simply makes the same one every time. Only
> `tissue ⟹ translate` survives. The replacement criterion is that a transcoding
> must be reproducible **from a specification**, not merely from an artifact: a
> second independent implementation built from a stated rule must agree. Braille
> passes; a frozen model fails, because its specification is its weights.
>
> This was the strongest evidence that the dyad was a real joint rather than an
> imposed pattern. Without it the proposal rests on the conceptual argument alone.
> Section 10 records this as the third over-reading of the session.


Every rendering of a record carries a provenance value:

- **`authored`** — a human made this and stands behind it.
- **`verified`** — machine-made, human-checked, human accountable.
- **`derived`** — machine-made, unverified. May be shown; never presented as the author's own.

Renderings also divide in two kinds:

- A **transcoding** is a rule-governed re-encoding of the same content — text to Braille. Lossless, no new meaning, nobody authored anything.
- A **translation** is interpretive and lossy — English to American Sign Language, or a message rendered as music. It is a *claim about what the content meant*, made by someone.

A separate design document had adopted this composition rule as an axiom:

> A transcoding preserves the provenance of its input. A translation demotes to the target's ceiling regardless of input.

**Under the merge, this stops being an axiom.** A spine is content-addressed and reproduces byte for byte, so it introduces no claim and there is nothing new for a human to stand behind — provenance passes through unchanged. A tissue is judge-resolved, so it introduces exactly one claim about meaning — provenance drops to what a machine may assert unaided.

```
spine : tissue :: transcode : translate
```

The lattice falls out of the anatomy. A rule adopted for one purpose turns out to be implied by another primitive's structure. That is the strongest evidence I have that the shape in Section 3 is real rather than imposed — but note that it is *internal* evidence, which is exactly the kind that pattern-matching also produces. Weigh accordingly.

---

## 7. What this costs

Honest bill, because the metaphor should not carry the decision:

- `sprint` is a **published package name and an import path**. This is not a cheap rename of an unreleased concept.
- Every import site changes.
- Two documentation sections merge and one is deleted.
- Any composition that names `spectacle` changes shape.
- A previously proposed name for the rendering layer (`enlarger`) is withdrawn — a stack shipping both a `print` primitive and an `enlarger` product would have exactly the naming drift this exercise is meant to remove.

Nothing above requires a new package or a new data structure. It is a re-description plus one rename plus one deletion.

---

## 8. Where I think this is weakest

I would rather you attack these than find them.

**1. The pattern may be too accommodating.** A "hard half and a soft half" is close to describing all computation. If the principle fits everything it explains nothing.

*My defence:* it makes a falsifiable prediction. There should exist primitives in the stack that are *not* dyads, and there is one: `scope` is a bare set of allowed actions — hard half only, no judged half at all. The principle survives by predicting it as a **degenerate** case with empty soft half, rather than by absorbing it. A post-hoc pattern absorbs; a real principle predicts degenerate cases. I find this convincing and I am aware I am the wrong person to judge that.

**2. I am asserting a shared shape, not an isomorphism.** This system has already made the stronger error once and caught itself: an internal review noted that *sharing a type and supporting an intersection operator demonstrates a common representation or interface, not a mathematical isomorphism*. I am claiming structural analogy only. If the merge in Section 5 requires more than analogy — and it might — that gap needs closing.

**3. All the corroborating evidence is internal.** Every "independent derivation" I cite comes from documents I wrote. Convergence between my own designs is weaker evidence than it feels like from the inside.

**4. The identity element in 5.1 is not implemented.** The merge is sound only with it.

**5. One system-wide claim is provably too broad.** Next section.

---

## 9. The boundary between the forest and the graph

Agent memory has two structures laid over the same records, and they have different mathematical properties. The design already treats them differently. This section explains why that separation is load-bearing, because a reviewer's most useful contribution would be finding somewhere downstream that crosses it.

### 9.1 Containment gives uniqueness, and this is a theorem

Spans nest and never partially overlap. A family of sets where any two are either nested or disjoint — never partially overlapping — is called **laminar**, and a laminar family ordered by containment is a **forest**. The stored type enforces this directly: each span records `parent: SequenceId | null`, so every node has **at most one parent**.

Rags propagate upward, so the set of spans in scope of a given rag is **upward-closed** — if a span is in scope, so is everything containing it.

The relevant fact: *in a forest, an upward-closed set has a unique set of maximal elements, and those elements are pairwise disjoint.*

The proof is short. Single parenthood means each node's ancestors form a **chain** — totally ordered. So each member of an upward-closed set has exactly one maximal ancestor inside it. Distinct maximal elements are incomparable, and incomparable members of a laminar family are disjoint by definition.

So "what content is in scope of this rag?" has exactly one answer: the maximal disjoint spans. No overlap, no double-counting. Memory inherits this because memory *is* this — a memory is a span, a narrative is a span nested inside it, a reflection is a span nested inside that.

### 9.2 Influence is a different relation, and it is not a forest

Influence edges are not containment edges. An influence edge points from a decision to a narrative that may live in a **different tree entirely**. One decision can declare several influences; one narrative can be declared by many decisions.

So under influence a node has **many parents**. That is a directed acyclic graph, and every step of the proof above fails:

- Ancestors are no longer a chain; they are a general partial order.
- An upward-closed set can have **many incomparable maximal elements** above a single member.
- Those maximal elements are **not disjoint** — they can share descendants.

The "unique maximal disjoint" answer therefore does not exist on the influence graph. What exists instead is a **deterministic** answer: exact rational arithmetic, a stable tie-break on version identifiers, and a pinned decay rate mean any past state replays byte-identically.

### 9.3 Determinism and canonicity are different properties

- **Canonicity** — the answer is forced by the structure itself, independent of which algorithm computes it.
- **Determinism** — the same input always yields the same output.

The forest answer is both. The influence answer is deterministic but **not** canonical: change the tie-break rule and you get a different, equally deterministic answer, with no theorem saying which is correct.

**The design already draws this line correctly, and I want to be explicit that it does, because an earlier revision of this document claimed otherwise.** The uniqueness claim appears in a sentence whose entire clause chain is about containment — *sequences nest but never partially overlap, so a record is a forest under containment, rags flow upward … and every recall query has one canonical answer*. The influence graph is introduced in a separate section which states plainly that *influence edges point backward in time only, so the graph is acyclic; relevance is one pass over a DAG*, and claims only determinism for it. Nothing conflates the two. See Section 10.

### 9.4 What is genuinely worth checking

Three things, none of which is a defect in the current design, all of which are places a defect could hide.

**Path multiplicity.** If value flows backward along edges and there are several paths from an outcome to a narrative, does accumulation happen per-path or per-node? In a tree there is exactly one path and the question never arises. In a DAG, per-path summation double-counts — badly, and in the worst case exponentially. The standard fix is per-node accumulation in topological order, which is what backpropagation does, and the documentation does describe the computation that way and calls it one pass. **A reviewer with access to the implementation should confirm that "one pass" means per-node.** The documentation is consistent with the correct answer; it does not prove it.

**A second result also assumes the forest.** A separate theorem in this system derives an index by Möbius inversion, relying on the fact that *on a forest every interval is a chain, so the Möbius function is 1 on the diagonal, −1 on parent-child pairs, and 0 elsewhere*. On a general partial order the Möbius function is recursive and can be non-zero on non-adjacent pairs. So two independent results — the uniqueness of scope answers and the derivability of the index — both live on the containment forest. Neither extends to influence. That is fine as long as nobody moves either one.

**Anything downstream that assumes uniqueness.** This is the real question for a reviewer. Ranking needs a total order, not a canonical one, so ranked recall is safe. But any consumer that treats a relevance-ordered result as *the* answer rather than *an* ordering has silently crossed from the forest to the graph. **If you find one, that is a genuine bug and the most valuable thing you could return from this review.**

## 10. A correction I have already had to make

Two, included because they are the failure mode this document is most at risk of, and because the second is worse than the first.

**First: I claimed the annotation compiler had to be widened.** I asserted twice that this proposal required extending the compiler from one output target to many, and that this was a significant change to a core primitive. It is not. The compiler already emits different views of one corpus depending on the query — the documentation says plainly that it *will collapse a rag to function as either a row or a tag depending on what you require*. That is already a choice of projection; a rendering target is another such choice. I had over-read my own proposal as more demanding than it was.

**Second, and worse: I invented a defect in the documentation.** An earlier revision of this document's Section 9 was titled "the known defect" and asserted that the system's own documentation *conflates determinism with canonicity* by claiming a unique recall answer that does not hold on the influence graph. It does not conflate them. The uniqueness claim is stated as a consequence of the containment forest, in a sentence whose entire clause chain is about containment. The influence graph is introduced in a different section, described correctly as a DAG, with only determinism claimed for it. The line was already drawn in the right place; I attributed a claim to the source that the source does not make, and then corrected it.

The first error over-read a proposal. The second over-read someone else's work and manufactured a flaw in it — a strictly more damaging move, because a plausible-sounding fabricated defect is expensive for a reviewer to disprove and can get "fixed," making real documentation worse.

The mathematics in Section 9 survived both revisions unchanged. Only the accusation was wrong. That is the specific hazard: correct technical reasoning attached to a false claim about what someone else said. **Assume there are more instances in this document and look for them — the reasoning being sound is not evidence that the attribution is.**

Both revisions are in version control. This document's history is the honest record of the two corrections, which is why they are described here rather than removed.

---

## 11. Glossary

| Term | Meaning |
|---|---|
| **rag** | An annotation on a span of text. Propagates upward to containing spans. |
| **span / sequence** | A delimited region of text. Has at most one parent; nests but never partially overlaps. |
| **spine** | A pinned, content-addressed, deterministic artifact. Byte-identical on re-run. |
| **tissue** | Judgement criteria resolved by a model. Non-deterministic; carries opinion. |
| **print** | Proposed: the act of committing work to a form, with a spine and a tissue. Replaces `sprint`. |
| **memory** | A fact about the past, recorded for an agent rather than by it. |
| **narrative** | One lesson learned from a memory, nested inside it. |
| **influence edge** | A declaration that a narrative shaped an act. Points backward in time. |
| **will** | Value minted at confirmed outcomes, flowing backward along influence edges. |
| **laminar family** | A family of sets where any two are nested or disjoint, never partially overlapping. |
| **up-set** | An upward-closed set: if an element is in it, everything above it is too. |
| **transcode** | A rule-governed re-encoding. Lossless; introduces no claim. |
| **translate** | An interpretive re-encoding. Lossy; is a claim about meaning. |

---

## 12. What would change my mind

- A stack primitive that is a genuine counterexample to Section 3 — neither a dyad nor a degenerate dyad.
- A demonstration that composing prints under intersection loses a capability spectacle has today, even with the identity element from 5.1.
- A case where a rendering must be *both* a transcode and a translate, which would break the lattice in Section 6.
- A consumer that treats a relevance-ordered result as *the* answer rather than *an* ordering — that would mean something downstream has crossed from the forest to the graph, and Section 9's boundary is being violated in practice rather than merely being worth stating.
- An argument that the naming change costs more than the conceptual merge is worth. This one is a judgement call and I would take an outside view on it seriously.
