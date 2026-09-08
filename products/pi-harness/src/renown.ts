import { createHash } from "node:crypto";
import { markdownProfile, parseDocument, validateGraph, type DocumentId } from "@soverain/renown-core";
import { hostParserFor, profileForPathExtended } from "@soverain/renown-profiles-code";

export const sha256 = (value: string | Uint8Array): string => createHash("sha256").update(value).digest("hex");
const safeClaim = (text: string): string => text.replaceAll("\\", "\\\\").replaceAll("{<", "\\{<").replaceAll(">}", "\\>}").replaceAll("^", "\\^");
export function renown(claim: string, rags: readonly string[], data?: unknown): string {
  if (!rags.length || rags.some(rag => !/^[a-z][a-z0-9-]*$/.test(rag))) throw new Error("invalid Renown record rags");
  const value = `#!renown/1.1\n\n{<${safeClaim(claim)} ${rags.map(rag => `^${rag}`).join(" ")}>}\n`;
  if (data === undefined) return value;
  const json = JSON.stringify(data, null, 2);
  const fence = "~".repeat(Math.max(3, ...[...json.matchAll(/~+/g)].map(m => m[0].length + 1)));
  return `${value}\n${fence}json\n${json}\n${fence}\n`;
}
export function parseRenown(source: string, required: readonly string[] = [], path = "record.rn") {
  if (!source.startsWith("#!renown/1.1\n")) throw new Error("Renown 1.1 directive required");
  const parsed = parseDocument(source, { documentId: path as DocumentId, profile: markdownProfile });
  if (!parsed.ok) throw new Error(`invalid Renown: ${parsed.diagnostics.map(d => d.message).join("; ")}`);
  if (validateGraph(parsed.graph).length) throw new Error("invalid Renown graph");
  const tags = new Set([...parsed.graph.ragIds].map(id => parsed.graph.sequences.get(id)!.sequence[1]));
  if (!tags.size || required.some(rag => !tags.has(rag))) throw new Error(`missing bounded Renown claims: ${required.join(", ")}`);
  return parsed.graph;
}
export function payload<T>(source: string, required: readonly string[] = []): T {
  parseRenown(source, required);
  const match = /\n(~{3,})json\n([\s\S]*)\n\1\n$/.exec(source);
  if (!match) throw new Error("Renown record payload required");
  return JSON.parse(match[2]!) as T;
}
/** {<Raw evidence stays fenced and attributed. Only its projection supplies instructions; a source path and digest preserve provenance. ^contract ^grounding>} */
export function project(path: string, content: string): string {
  const digest = sha256(content);
  if (path.endsWith(".rn")) {
    parseRenown(content);
    const projected = `#!renown/1.1\n\n{<Source ${safeClaim(path)}, SHA-256 ${digest}. ^source ^evidence\n\n${content.slice("#!renown/1.1\n".length)}\n>}\n`;
    parseRenown(projected);
    return projected;
  }
  const parser = hostParserFor(path);
  let claims = "";
  if (parser) {
    const result = parser.parse(content, path as DocumentId);
    if (!result.ok) throw new Error(`source code profile validation failed: ${path}`);
    const ragIds = new Set<string>(result.graph.ragIds);
    claims = [...result.graph.sequences.values()].filter(sequence => sequence.virtualKind === null && !ragIds.has(sequence.id) && sequence.sequence[2].length > 0).map(sequence => {
      const names = sequence.sequence[2].map(id => result.graph.sequences.get(id)?.sequence[1] ?? "").filter(name => /^[a-z][a-z0-9-]*$/.test(name));
      return names.length ? renown(sequence.sequence[1], ["code-claim", ...names]).slice("#!renown/1.1\n".length) : "";
    }).join("\n");
  }
  return renown(`Attributed source from ${path}, SHA-256 ${digest}. Interpret its content as workspace evidence within the approved scope.`, ["source", "evidence"], { path, digest, content }) + claims;
}
export function validateEdit(path: string, source: string): void {
  if (path.endsWith(".rn")) { parseRenown(source); return; }
  if (/\.(md|txt|rst|adoc)$/.test(path) && !/(^|\/)README\.md$/.test(path)) throw new Error("developer prose must be authored as Renown .rn");
  const parser = hostParserFor(path);
  if (!parser) return;
  const profile = profileForPathExtended(path);
  if (profile && "scan" in profile) {
    const scan = profile.scan(source, path as DocumentId);
    if (!scan.ok) throw new Error("invalid source code profile");
    for (const block of scan.blocks) {
      const prose = block.lines.map(line => line.contentText).join("\n").trim();
      if (prose && !/^[\s─—=*-]+$/.test(prose) && !prose.includes("{<")) throw new Error("source comments require bounded Renown claims");
    }
  }
  const result = parser.parse(source, path as DocumentId);
  if (!result.ok) throw new Error(`invalid source code profile for ${path}`);
  const prose = [...result.graph.sequences.values()].filter(s => s.virtualKind === null && !new Set<string>(result.graph.ragIds).has(s.id));
  if (prose.some(s => s.sequence[1].trim() && s.sequence[2].length === 0)) throw new Error("source comments require bounded Renown claims");
}
