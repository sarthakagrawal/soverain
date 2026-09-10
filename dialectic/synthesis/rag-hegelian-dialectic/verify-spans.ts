#!/usr/bin/env bun
/**
 * `bun run dialectic/synthesis/rag-hegelian-dialectic/verify-spans.ts [--dir rags] [--cache <dir>] [--json]`
 *
 * Every span this corpus shows a reader in quotation marks, checked against the
 * bytes of the page its own record cites.
 *
 * The span is read from the PROJECTION of a prose sequence — what the strip
 * shows — so the check measures what the reader is shown and not what the record
 * stores. Its page is the `source-url` of the record quotation in the same file
 * whose `text` contains the span; a span no record carries is reported as
 * unbacked, which is a defect of a different kind and is not silently skipped.
 *
 * Comparison is exact after one normalisation: curly quotes to straight, dashes
 * to hyphen, NFKC, whitespace runs to one space. Nothing is stemmed and nothing
 * is fuzzy — a summarising fetch cannot attest a comma, and neither can a
 * similarity score. Pages are cached under --cache by a digest of their URL, so
 * a second run needs no network and a reading is reproducible.
 *
 * One weaker verdict is reported separately and never merged into the strong
 * one: `exact-modulo-tag-gaps`. Stripping an inline tag leaves a space where the
 * tag was, so an archive that wraps half a sentence in a link prints, after any
 * strip, "real ; And" where the page shows "real; And". Collapsing a space that
 * stands immediately before punctuation removes that artifact and no word. A
 * span that needs this is exact in its words and is not exact in the bytes this
 * script can see, and the difference is the strip's and not the corpus's.
 *
 * Exit 1 if any shown span is absent from its cited page.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { loadCorpus, reachableFrom } from "../../../packages/dialectic-core/src/chain.js";

const argv = process.argv.slice(2);
const value = (name: string, fallback: string): string => {
  const at = argv.indexOf(name);
  return at === -1 ? fallback : argv[at + 1]!;
};
const dir = value("--dir", "rags");
const root = value("--root", "hegelian-dialectic");
const cache = value("--cache", ".verify-cache");
const json = argv.includes("--json");

const normalize = (text: string): string =>
  text.normalize("NFKC")
    .replace(/[‘’]/gu, "'")
    .replace(/[“”]/gu, '"')
    .replace(/[–—−]/gu, "-")
    .replace(/ /gu, " ")
    .replace(/\s+/gu, " ")
    .trim();

const strip = (html: string): string => {
  const withoutBlocks = html.replace(/<(script|style)[\s\S]*?<\/\1>/giu, " ");
  const withoutTags = withoutBlocks.replace(/<[^>]+>/gu, " ");
  const entities: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&nbsp;": " ", "&#8220;": "“", "&#8221;": "”", "&#8216;": "‘", "&#8217;": "’", "&#8212;": "—", "&#8211;": "–", "&#167;": "§" };
  return withoutTags.replace(/&(?:amp|lt|gt|quot|apos|nbsp|#8220|#8221|#8216|#8217|#8212|#8211|#167);/gu, (found) => entities[found] ?? found);
};

async function page(url: string): Promise<string> {
  mkdirSync(cache, { recursive: true });
  const file = join(cache, `${createHash("sha256").update(url).digest("hex").slice(0, 16)}.txt`);
  if (existsSync(file)) return readFileSync(file, "utf8");
  const response = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" } });
  if (!response.ok) throw new Error(`${url} -> HTTP ${String(response.status)}`);
  const text = normalize(strip(await response.text()));
  writeFileSync(file, text, "utf8");
  return text;
}

const recordFields = (raw: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/u)) {
    const trimmed = line.trim();
    const colon = trimmed.indexOf(":");
    if (colon > 0) out[trimmed.slice(0, colon).trim()] = trimmed.slice(colon + 1).trim();
  }
  return out;
};

const corpus = loadCorpus(dir);
const reachable = reachableFrom(corpus, root);
const SPAN = /["“]([^"”]{8,})["”]/gu;
const tighten = (text: string): string => text.replace(/\s+([,;.:!?])/gu, "$1");
interface Row { readonly file: string; readonly line: number; readonly span: string; readonly url: string | null; readonly verdict: "exact" | "exact-modulo-tag-gaps" | "absent" | "unbacked" | "unfetchable"; }
const rows: Row[] = [];

for (const file of [...corpus.files.values()].filter((entry) => reachable.has(entry.name)).sort((a, b) => a.path.localeCompare(b.path))) {
  const quotations = file.counts
    .filter((count) => count.isRecord)
    .map((count) => recordFields(count.value))
    .filter((fields) => fields["record"] === "quotation")
    .map((fields) => ({ text: normalize(fields["text"] ?? ""), url: fields["source-url"] ?? "" }));
  for (const count of file.counts) {
    if (count.isRecord || count.depth !== 0) continue;
    for (const match of count.value.matchAll(SPAN)) {
      const span = match[1]!;
      const needle = normalize(span);
      const backing = quotations.find((quotation) => quotation.text.includes(needle));
      if (backing === undefined) { rows.push({ file: file.path, line: count.startLine, span, url: null, verdict: "unbacked" }); continue; }
      let body: string;
      try { body = await page(backing.url); } catch { rows.push({ file: file.path, line: count.startLine, span, url: backing.url, verdict: "unfetchable" }); continue; }
      const verdict: Row["verdict"] = body.includes(needle) ? "exact" : tighten(body).includes(tighten(needle)) ? "exact-modulo-tag-gaps" : "absent";
      rows.push({ file: file.path, line: count.startLine, span, url: backing.url, verdict });
    }
  }
}

const bad = rows.filter((row) => row.verdict !== "exact" && row.verdict !== "exact-modulo-tag-gaps");
if (json) process.stdout.write(`${JSON.stringify({ dir, root, rows }, null, 2)}\n`);
else {
  for (const row of rows) process.stdout.write(`${row.verdict.toUpperCase().padEnd(11)} ${row.file}:${row.line}  "${row.span.slice(0, 78)}"\n`);
  process.stdout.write(`\n${String(rows.length)} shown spans: ${String(rows.filter((row) => row.verdict === "exact").length)} exact at the page bytes, ${String(rows.filter((row) => row.verdict === "exact-modulo-tag-gaps").length)} exact once the archive's own inline markup is collapsed, ${String(bad.length)} not found\n`);
}
process.exit(bad.length === 0 ? 0 : 1);
