import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { pythonPath, productRoot, rn } from "./stack";
import { fail, type Format, type Metadata } from "./model";

export interface Extraction { text: string; metadata: Partial<Metadata>; gaps: string[]; extractor: string; references: string[]; }
export function bridge(input: unknown): unknown {
  const run = spawnSync(pythonPath(), [join(productRoot, "legislation/bridge.py")], {
    input: JSON.stringify(input), encoding: "utf8", timeout: 45000, maxBuffer: 48 * 1024 * 1024,
    env: { PATH: process.env.PATH, PYTHONDONTWRITEBYTECODE: "1", PYTHONNOUSERSITE: "1" }
  });
  let out;
  try { out = JSON.parse(run.stdout || ""); } catch { return fail("EXTRACTOR", "The source adapter is unavailable. Run `bun products/winnow/scripts/setup.ts`.", 503); }
  if (!out.ok) return fail("UNSUPPORTED", out.error || "This source could not be extracted.");
  return out.result;
}
export function inferFormat(name: string, contentType = "", bytes?: Uint8Array): Format {
  const path = name.split("?")[0]!.toLowerCase();
  if (bytes && Buffer.from(bytes.slice(0,5)).toString() === "%PDF-") return "pdf";
  if (/\.rn$/.test(path)) return "rn";
  if (/\.md$/.test(path)) return "md";
  if (/\.xml$/.test(path) || /xml/i.test(contentType)) return "xml";
  if (/\.pdf$/.test(path) || /pdf/i.test(contentType)) return "pdf";
  if (/\.html?$/.test(path) || /html/i.test(contentType)) return "html";
  return "txt";
}
export function extract(bytes: Uint8Array, format: Format, url = ""): Extraction {
  if (bytes.length > 16 * 1024 * 1024) return fail("TOO_LARGE", "Sources are limited to 16 MB.");
  if (format === "metadata") return { text: "", metadata: {}, gaps: ["Bibliographic metadata only; source content has not been captured."], extractor: "metadata/1", references: [] };
  if (["rn","md","txt"].includes(format)) {
    let source: string;
    try { source = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch { return fail("UNSUPPORTED", "Text sources must be UTF-8."); }
    const gaps: string[] = [];
    if (source.includes("\0")) return fail("UNSUPPORTED", "This appears to be binary data, not a text source.");
    if (format === "rn") {
      const parsed = rn.parseDocument(source, { documentId: "captured.rn" as import("@soverain/renown-core").DocumentId, profile: rn.markdownProfile });
      if (!parsed.ok) gaps.push(...parsed.diagnostics.map(d => "Renown: " + d.code + " " + d.message));
    }
    return { text: source, metadata: {}, gaps, extractor: format === "rn" ? "renown-core/public" : "utf8/1", references: [] };
  }
  return bridge({ action: "extract", data: Buffer.from(bytes).toString("base64"), format, url }) as Extraction;
}
