/**
 * `fleet cascade` — checkpoint obligations between desks, transitively.
 *
 * {<A cascade rule is a `soverain/cascade-rule@1` renown record (plan Track
 * I): `from`, a pipe-separated `to` list, and an optional verbatim `reason`.
 * Rules are read the same way `design-questions/*.rn` records are read
 * elsewhere in this program — a sequence is a record iff it carries the
 * record's own rag (`^cascade-rule`), and its fields are `key: value` lines
 * inside the sequence's already-rag-stripped prose value — rather than
 * inventing a second, bespoke record reader. ^decision ^record-reading>}
 *
 * {<A checkpoint on `from` obliges every `to`, and every desk THOSE obligate,
 * transitively — a plain BFS over the `from -> to[]` adjacency, seeded with
 * the checkpoint desk itself marked visited so re-reachable desks are never
 * re-queued. That single `visited` set is what makes the walk cycle-safe: a
 * rule set with a genuine cycle (A obliges B obliges A) terminates instead of
 * looping, because A is already in `visited` by the time B's obligations are
 * expanded. ^invariant ^cycle-safe>}
 *
 * {<`cyclesDetected` reports only the narrower case of an obligation chain
 * that leads back to the ORIGINAL checkpoint desk — not every shared-desk
 * diamond (B and C both obliging D is normal DAG structure, not a cycle, and
 * is handled by the same `visited` set without comment). A full
 * every-cycle report would need path-relative visited sets per branch; this
 * verb does not need one to be correct, only to be safe, so it does not build
 * one. ^decision ^scope>}
 *
 * {<`--emit`'s `writ keep <desk>` lines are literal text, not a shelled-out
 * command: `keep` is the writ redesign's proposed name for "commit a desk
 * checkpoint" (writ-redesign-gate-review.rn), not yet a verb `writ-core`'s
 * dev CLI implements (`init`/`desk`/`commit` are the ones that exist today).
 * Printing the line is this verb's entire contract; running it is the
 * obliged desk's own agent's job. ^decision ^emit>}
 *
 * {<No git, no clock, no filesystem beyond reading the one `--rules` file:
 * cascade's output is a pure function of that file's bytes plus
 * `--checkpoint`, so per the plan's provenance rule (§1) it is
 * byte-identical on replay, unlike `galley list`'s live snapshot.
 * ^contract ^byte-identical>}
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  markdownProfile,
  parseDocument,
  parseRagLexeme,
  type DocumentId,
  type RagId,
  type RenownGraph,
} from "../../packages/renown-core/src/index.ts";
import { stableJson } from "./util.ts";

const USAGE =
  "fleet cascade --rules <file.rn> --checkpoint <desk> [--emit] [--json]\n" +
  "  --rules <file.rn>   a file of soverain/cascade-rule@1 records\n" +
  "  --checkpoint <desk> the desk that was just checkpointed\n" +
  "  --emit              also print `writ keep <desk>` for every obliged desk\n" +
  "  --json              machine-readable output\n";

export interface CascadeRule {
  readonly from: string;
  readonly to: readonly string[];
  readonly reason: string;
}

/** The rag's own name, read by looking its id up as a sequence record in the same graph. */
function ragNameOf(graph: RenownGraph, id: RagId): string | null {
  const record = graph.sequences.get(id);
  if (record === undefined) return null;
  const parsed = parseRagLexeme(record.sequence[1]);
  return parsed === null ? null : parsed.name;
}

/** `key: value` lines inside a sequence's (already rag-stripped) prose value. */
function fieldsFromValue(value: string): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  for (const rawLine of value.split("\n")) {
    const line = rawLine.trim();
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim();
    if (key.length === 0 || !/^[a-zA-Z][a-zA-Z0-9]*$/.test(key)) continue;
    fields.set(key, line.slice(colon + 1).trim());
  }
  return fields;
}

export interface CascadeParseOutcome {
  readonly rules: readonly CascadeRule[];
  readonly errors: readonly string[];
}

export function parseCascadeRules(source: string, path: string): CascadeParseOutcome {
  const outcome = parseDocument(source, { documentId: path as DocumentId, profile: markdownProfile });
  if (!outcome.ok) {
    return {
      rules: [],
      errors: outcome.diagnostics.map((diagnostic) => `${path}: ${diagnostic.code} ${diagnostic.message}`),
    };
  }
  const { graph } = outcome;
  const rules: CascadeRule[] = [];
  const errors: string[] = [];
  for (const record of graph.sequences.values()) {
    if (record.span === null) continue; // the virtual corpus/document roots
    const [, value, ragIds] = record.sequence;
    if (!ragIds.some((id) => ragNameOf(graph, id) === "cascade-rule")) continue;
    const fields = fieldsFromValue(value);
    const from = fields.get("from");
    const toField = fields.get("to");
    const line = record.span.startLine;
    if (from === undefined || from.length === 0) {
      errors.push(`${path}:${String(line)}: cascade-rule has no "from:" field`);
      continue;
    }
    if (toField === undefined || toField.length === 0) {
      errors.push(`${path}:${String(line)}: cascade-rule has no "to:" field`);
      continue;
    }
    const to = toField.split("|").map((entry) => entry.trim()).filter((entry) => entry.length > 0);
    if (to.length === 0) {
      errors.push(`${path}:${String(line)}: cascade-rule "to:" names no desk`);
      continue;
    }
    rules.push(Object.freeze({ from, to: Object.freeze(to), reason: fields.get("reason") ?? "" }));
  }
  return { rules: Object.freeze(rules), errors: Object.freeze(errors) };
}

export interface CascadeResult {
  readonly checkpoint: string;
  readonly obligations: readonly string[];
  readonly cyclesDetected: boolean;
  readonly rulesConsidered: number;
}

/** BFS closure over `from -> to[]`, cycle-safe by construction (see header). */
export function obligationsFor(rules: readonly CascadeRule[], checkpoint: string): CascadeResult {
  const byFrom = new Map<string, string[]>();
  for (const rule of rules) {
    const existing = byFrom.get(rule.from);
    if (existing === undefined) byFrom.set(rule.from, [...rule.to]);
    else existing.push(...rule.to);
  }

  const visited = new Set<string>([checkpoint]);
  const obligations: string[] = [];
  let cyclesDetected = false;
  const queue: string[] = [...(byFrom.get(checkpoint) ?? [])];

  while (queue.length > 0) {
    const next = queue.shift() as string;
    if (next === checkpoint) {
      cyclesDetected = true;
      continue;
    }
    if (visited.has(next)) continue;
    visited.add(next);
    obligations.push(next);
    queue.push(...(byFrom.get(next) ?? []));
  }

  return Object.freeze({ checkpoint, obligations: Object.freeze(obligations), cyclesDetected, rulesConsidered: rules.length });
}

export async function run(argv: readonly string[]): Promise<number> {
  const parsed = parseArgs({
    args: [...argv],
    allowPositionals: true,
    strict: true,
    options: {
      rules: { type: "string" },
      checkpoint: { type: "string" },
      emit: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (parsed.values.help) {
    process.stdout.write(USAGE);
    return 0;
  }

  const rulesPath = parsed.values.rules;
  const checkpoint = parsed.values.checkpoint;
  if (rulesPath === undefined || checkpoint === undefined) {
    process.stderr.write(`fleet cascade requires --rules <file.rn> and --checkpoint <desk>.\n${USAGE}`);
    return 2;
  }

  let source: string;
  try {
    source = readFileSync(resolve(rulesPath), "utf8");
  } catch (thrown) {
    process.stderr.write(`fleet cascade: cannot read ${rulesPath}: ${thrown instanceof Error ? thrown.message : String(thrown)}\n`);
    return 2;
  }

  const { rules, errors } = parseCascadeRules(source, rulesPath);
  if (errors.length > 0) {
    process.stderr.write(`fleet cascade: ${String(errors.length)} malformed cascade-rule record(s) in ${rulesPath}:\n${errors.join("\n")}\n`);
    return 1;
  }

  const result = obligationsFor(rules, checkpoint);
  const emitted = parsed.values.emit === true ? result.obligations.map((desk) => `writ keep ${desk}`) : null;

  if (parsed.values.json === true) {
    process.stdout.write(stableJson({ ...result, emitted }));
    return 0;
  }

  process.stdout.write(`checkpoint: ${result.checkpoint}\n`);
  process.stdout.write(`rules considered: ${String(result.rulesConsidered)}\n`);
  process.stdout.write(
    result.obligations.length === 0
      ? "obliges: (none)\n"
      : `obliges (${String(result.obligations.length)}): ${result.obligations.join(", ")}\n`,
  );
  if (result.cyclesDetected) process.stdout.write("note: a cascade cycle leads back to the checkpoint desk.\n");
  if (emitted !== null) {
    for (const line of emitted) process.stdout.write(`${line}\n`);
  }
  return 0;
}
