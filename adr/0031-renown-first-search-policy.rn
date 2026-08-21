# ADR-0031: Renown-first search, and the ratchet that retires the fallbacks

## Status

Accepted (user directive 2026-08-20). {<The AGENTS.md clause implementing it is drafted here but NOT self-authored: `AGENTS.md` is a governance control outside every agent route, so the exact block is handed to Sarthak to paste. ^constraint ^blocked-by>}

## Context

The user directed that every search and query over the soverain2 repository go
through renown first; that a fallback be used only when renown is genuinely
insufficient; and that each such fallback produce two artifacts — the new rags
that would have made it unnecessary, and the deterministic sprints that run
renown-based queries so the need for anything else keeps shrinking. As the
first build under this policy, they asked for a replacement for embedding RAG
that uses rags as the search primitives.

## Decision

**1 — Search order.** {<Renown first, always: `renown query --written` / `--scope` / `--inspect`, and (once it lands) `renown recall` over the scoped corpus. Only when that returns nothing usable may an agent reach for its best-in-class alternative — ripgrep, a code-profile scan, an embedding adapter, or reading files directly. ^decision ^search-order>}

**2 — A fallback is a debt, and it is recorded.** {<Every fallback records, in the same working pass: what was asked, why structure could not answer it, the rags that would have answered it, and the spans that should carry them. An unrecorded fallback is an incomplete result — the same standard the design-principle policy already applies to influence declarations. ^decision ^debt>}

**3 — The ratchet.** {<Gap records accumulate into recall sprints (pinned evaluators, `specs/contracts/recall-interfaces.rn` §6) that re-run a fixed query set on a cadence and report ONE number: the fraction of queries answered by structure alone. The sprint may propose rag adoptions; it may never annotate. The policy is met when that fraction is rising, not when it is high. ^decision ^ratchet>}

**4 — Rags are the retrieval primitive.** {<`renown recall` (contract: `specs/contracts/recall-interfaces.rn`) replaces embedding RAG for this corpus: term→rag resolution, posting-list and up-set retrieval, exact-rational deterministic ranking, and a mandatory explanation of why each hit matched. No model at query time; byte-identical results across runs and machines. ^decision ^recall>}

**5 — Honest scope.** {<This does not claim to beat embeddings at fuzzy similarity over unannotated prose. It claims that over a corpus whose authors annotate load-bearing claims, structural retrieval is more precise, reproducible, explainable, and self-improving. Where that premise fails, the fallback plus its gap record IS the honest answer. ^constraint ^honesty>}

## Consequences

- Increment 1 of `renown recall` is dispatched to Fable under policy v3;
  sprints (§3) and fallback adapters follow as separate increments.
- The gap report becomes a standing input to the program: it is where "what
  new rags can be added" stops being a question anyone has to ask and becomes
  a generated artifact.
- {<Reversal: user directive. The search order is a process rule; retiring it costs nothing but the ratchet's history. ^reversal>}
