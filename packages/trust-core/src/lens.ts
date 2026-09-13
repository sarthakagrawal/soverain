import { markdownProfile, parseDocument, writtenTags, type DocumentId, type RagId } from "@soverain/renown-core";
import { freeze, text, identifier, object, uniqueStrings, TrustError } from "./validation.js";
import { contentDigest, type DocumentProjection } from "./projection.js";

export interface LensDefinition {
  readonly schema: "trust-lens@1";
  readonly id: string;
  readonly name: string;
  readonly include: readonly string[];
  readonly exclude: readonly string[];
  readonly order: "relevance" | "will";
  readonly evaluatorHouse: string | null;
  readonly hue: string;
  readonly revision: string;
}

export function parseLens(source: string): LensDefinition {
  const parsed = parseDocument(source, { documentId: "lens.rn" as DocumentId, profile: markdownProfile });
  if (!parsed.ok) throw new TrustError("TRUST_LENS_RENOWN_INVALID");
  const records = [...parsed.graph.sequences.values()].filter(row => !row.virtualKind && !parsed.graph.ragIds.has(row.id as RagId) && row.sequence[0] === parsed.documentRootId && writtenTags(parsed.graph, row.id).some(tag => tag.name === "lens"));
  if (records.length !== 1) throw new TrustError("TRUST_LENS_RECORD_REQUIRED");
  const body = records[0]!.sequence[1];
  const fields: Record<string, string> = {};
  for (const line of body.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const match = /^([a-z][a-z-]*):\s*(.*)$/.exec(line.trim());
    if (!match || Object.hasOwn(fields, match[1]!)) throw new TrustError("TRUST_LENS_FIELDS_INVALID");
    fields[match[1]!] = match[2]!;
  }
  object(fields, ["schema", "id", "name", "include", "exclude", "order", "evaluator-house", "hue"]);
  if (fields.schema !== "trust-lens@1" || !["relevance", "will"].includes(fields.order!)) throw new TrustError("TRUST_LENS_INVALID");
  const tags = (value: string) => uniqueStrings(value === "none" ? [] : value.split(/\s*,\s*/), item => {
    if (typeof item !== "string" || !/^[A-Za-z][A-Za-z0-9-]*$/.test(item)) throw new TrustError("TRUST_LENS_TAG_INVALID");
    return item;
  });
  /** {<A Will evaluator is the exact canonical ledger principal, which need not be a mesh signing identity. Quoted values preserve reserved words and whitespace; legacy unquoted houses remain readable. ^contract ^will-principal>} */
  const evaluatorField = fields["evaluator-house"]!;
  const evaluatorHouse = evaluatorField === "none" ? null : text(evaluatorField.startsWith('"') ? JSON.parse(evaluatorField) : evaluatorField, 512);
  if (evaluatorHouse !== null && !evaluatorHouse.trim()) throw new TrustError("TRUST_WILL_HOUSE_REQUIRED");
  if (fields.order === "will" && !evaluatorHouse) throw new TrustError("TRUST_WILL_HOUSE_REQUIRED");
  if (!fields.name!.trim() || fields.name!.length > 200) throw new TrustError("TRUST_LENS_NAME_INVALID");
  return freeze({ schema: "trust-lens@1", id: identifier(fields.id), name: fields.name!, include: tags(fields.include!), exclude: tags(fields.exclude!), order: fields.order as "relevance" | "will", evaluatorHouse, hue: identifier(fields.hue), revision: contentDigest(source) });
}

export function lensIncludes(projection: DocumentProjection, lens: LensDefinition): boolean {
  const tags = new Set(projection.passages.flatMap(passage => passage.written.map(tag => tag.name as string)));
  return !lens.exclude.some(tag => tags.has(tag)) && (!lens.include.length || lens.include.some(tag => tags.has(tag)));
}

export function authorLens(input: Omit<LensDefinition, "schema" | "revision">): string {
  const evaluator = input.evaluatorHouse === null ? "none" : JSON.stringify(text(input.evaluatorHouse, 512)).replace(/[<>{}^]/g, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
  const source = `#!renown/1.1\n{<schema: trust-lens@1\nid: ${input.id}\nname: ${input.name}\ninclude: ${input.include.join(", ") || "none"}\nexclude: ${input.exclude.join(", ") || "none"}\norder: ${input.order}\nevaluator-house: ${evaluator}\nhue: ${input.hue}\n^lens>}\n`;
  const parsed = parseLens(source);
  if (parsed.name !== input.name || parsed.evaluatorHouse !== input.evaluatorHouse) throw new TrustError("TRUST_LENS_TEXT_INVALID");
  return source;
}
