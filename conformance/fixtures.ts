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
