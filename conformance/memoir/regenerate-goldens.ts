#!/usr/bin/env bun
/**
 * Regenerates every golden in `conformance/memoir/goldens/` from the records.
 *
 * {<Run it after a deliberate change to a record or to the deriver, never to
 * make a red test green: the goldens exist so that a change to the shipped
 * parser shows up as a diff a human reads. `bun run
 * conformance/memoir/regenerate-goldens.ts`. ^tool ^t1-2>}
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { RECORDS_DIR, GOLDENS_DIR, parseRecord } from "./harness.ts";
import { deriveGolden, goldenBytes } from "./golden.ts";

let written = 0;
for (const name of readdirSync(RECORDS_DIR).filter((entry) => entry.endsWith(".rn")).sort()) {
  const documentId = `records/${name}`;
  const graph = parseRecord(readFileSync(join(RECORDS_DIR, name), "utf8"), documentId);
  writeFileSync(join(GOLDENS_DIR, `${name.replace(/\.rn$/, "")}.json`), goldenBytes(deriveGolden(graph, documentId)));
  written += 1;
}
process.stdout.write(`${String(written)} goldens written\n`);
