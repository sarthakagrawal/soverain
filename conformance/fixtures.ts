/**
 * Named fixture index for @soverain/conformance.
 *
 * Dispatched subtask test_content imports these constants instead of
 * guessing relative paths across worktrees.
 */

/** Fixture #1: real Renown v0.9 document (18 sequences) … */
export const RAG_AS_RULE_RN = new URL("./fixtures/renown/rag-as-rule.rn", import.meta.url);
/** … and its byte-identical-minus-annotations Markdown twin. */
export const RAG_AS_RULE_MD = new URL("./fixtures/renown/rag-as-rule.md", import.meta.url);

/** renown-spec-1.0 §13.2 minimal pairs with their expected classification. */
export const RENOWN_CONTRASTIVE = new URL("./fixtures/renown/contrastive.json", import.meta.url);
/** D1: a digraph inside indented code with no open sequence → RN001. */
export const RENOWN_INDENTED_DIGRAPH = new URL(
  "./fixtures/renown/indented-code-digraph.md",
  import.meta.url,
);
/** D2: an open sequence whose span reaches indented code → RN008 at line 3. */
export const RENOWN_SEQ_OVER_INDENTED = new URL(
  "./fixtures/renown/sequence-over-indented-code.md",
  import.meta.url,
);

/** m1-interfaces §5.1: the five frozen IR golden vectors (TypeScript↔Rust anchor). */
export const IR_GOLDEN_DEFINITIONS = new URL(
  "./fixtures/ir/golden-definitions.json",
  import.meta.url,
);
/** m1-interfaces §5.2: cross-implementation canonical-decimal vectors. */
export const IR_DECIMALS = new URL("./fixtures/ir/decimals.json", import.meta.url);
