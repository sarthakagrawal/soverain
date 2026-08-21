# ADR-0005: M1 public interfaces, Wave-A contract, and conformance fixture families

## Status

accepted (2026-07-27)

## Context

Wave A dispatches three parallel package streams (`@soverain/renown-core`,
`@soverain/soverain-kernel`, `@soverain/soverain-ir`) whose `/src/index.ts` entries and
`conformance/fixtures/` additions are ADR-guarded surfaces (ADR-0003 §4). Executors need
one frozen, citable interface contract so same-wave tasks can be authored against
signatures instead of guesses, and the guarded commits need an ADR number to reference.
The stream decomposition is `architecture.md`; the exact API surface is
`specs/contracts/m1-interfaces.md`.

## Decision

1. `specs/contracts/m1-interfaces.md` is the binding public-interface contract for M1.
   Commits touching `packages/{renown-core,soverain-kernel,soverain-ir}/src/index.ts`
   or adding M1 files under `conformance/fixtures/` cite `[ADR-0005]`. Changing a
   signature, error code, encoding rule, or fixture named there is a contract change:
   new ADR + conformance-vector update, per the protocol in `architecture.md` §5.
2. Adjudications made by that contract (design-level, recorded here for visibility):
   - **RN008** (`code-region-divergence`) is added to the stable diagnostic set to
     implement frozen-header adjudication D2 of `specs/normative/renown-spec-1.0.md`:
     an *open* sequence whose span reaches a published-divergence code region (indented
     code block, container-prefixed fence) is rejected; a digraph in such a region with
     no open sequence keeps failing through ordinary strictness (RN001-class, defect D1
     published behavior). H5-exempt regions (code spans, plain fences) remain legal
     inside sequences — fixture #1 depends on this.
   - **`soverain-ir` depends on `soverain-kernel`** (workspace dep): `Definition.intension`
     is a closed expression in the kernel Rule/FormExpr DSL
     (`definition-protocol-1.0.md` §1), and ir reuses the kernel's canonical DSL
     serializers rather than re-implementing them.
   - **Canonical decimal strings** (CONFLICTS #2) get one grammar, specified once in the
     contract, implemented twice (renown-core modifier payloads; ir validation) because
     renown-core is standalone by contract (`products-1.0.md`); a conformance
     cross-check suite over shared vectors keeps the two implementations identical.
   - **`revision`, `priority`, and byte offsets in IR records are canonical integer
     strings** (`/^(0|[1-9][0-9]*)$/`), satisfying the no-floats encoding rule without
     fractional needs in M1.
   - **Canonical JSON string escaping** is pinned to ECMAScript `JSON.stringify`
     semantics (shortest escapes; non-ASCII unescaped UTF-8) so TypeScript and the
     future Rust broker produce byte-identical encodings.
3. **Package export conditions:** every `@soverain/*` package.json ships
   `"exports": { ".": { "bun": "./src/index.ts", "default": "./dist/index.js" } }`.
   The pre-commit hook's diff-scoped `bun test` runs without a build step (bun condition
   hits TypeScript source); `conformance/node-smoke.mjs` and products consume `dist/`
   built by `tsc -b` at merge gates and demos (ADR-0003 §2 toolchain).

## Consequences

- M1 TaskRequests cite `specs/contracts/m1-interfaces.md` sections in
  `subagent_context`; executors implement signatures verbatim, no interpretation.
- The IR golden vectors (`conformance/fixtures/ir/golden-definitions.json`) have their
  inputs pinned by the contract; `canonical`/`sha256` outputs are computed once by the
  golden-vectors task, human-reviewed, then frozen — thereafter they are the
  TypeScript↔Rust cross-language anchors (M12), and breaking them requires a new ADR.
- The brand symbols of each package are package-local; no shared type-utils package
  exists or may be presupposed.
