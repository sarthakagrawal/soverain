#!/usr/bin/env bun
/**
 * `bun run conformance/memoir/check-record.ts <file.rn>...` — the RN2xx
 * invariants of one or more memoir records, on the command line.
 *
 * {<This exists because the plan asks for the invariants to surface "through
 * `renown check`" and they cannot: `check` is pinned by m1-interfaces §1.7 to
 * partition + parse + `validateGraph`, it loads no registry, and its `--json`
 * shape is byte-cross-checked by the m2 suite. Widening it is a protected-surface
 * change with a receipt, not a task-scoped edit. So the runnable command lives
 * here, over the exported `checkRecord`, and the gap is carried. ^constraint
 * ^gap ^flagged>}
 *
 * {<Exit 0 when every named record is clean, 1 when any raises a diagnostic, 2
 * on usage. The document id is the path as given, so a diagnostic's span points
 * at what the caller typed. ^contract ^exit-codes>}
 */
import { readFileSync } from "node:fs";

import { parseDocument, markdownProfile, type DocumentId } from "../../packages/renown-core/src/index.ts";
import { checkRecord } from "../../packages/renown-algebra/src/index.ts";

const files = process.argv.slice(2);
if (files.length === 0) {
  process.stderr.write("usage: bun run conformance/memoir/check-record.ts <file.rn>...\n");
  process.exit(2);
}

let failed = false;
for (const file of files) {
  let source: string;
  try {
    source = readFileSync(file, "utf8");
  } catch (error) {
    process.stderr.write(`check-record: cannot read '${file}': ${error instanceof Error ? error.message : "unknown"}\n`);
    process.exit(2);
  }

  const outcome = parseDocument(source, { documentId: file as DocumentId, profile: markdownProfile });
  if (!outcome.ok) {
    for (const diagnostic of outcome.diagnostics) {
      process.stderr.write(`${file}: error ${diagnostic.code}: ${diagnostic.message}\n`);
    }
    failed = true;
    continue;
  }

  for (const diagnostic of checkRecord(outcome.graph)) {
    const line = diagnostic.span === null ? "" : `:${String(diagnostic.span.startLine)}`;
    process.stderr.write(`${file}${line}: error ${diagnostic.code}: ${diagnostic.message}\n`);
    failed = true;
  }
}

process.exit(failed ? 1 : 0);
