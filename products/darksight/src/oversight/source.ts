// Resolving a declaration's records. Two shapes, no dependencies:
//   *.json          -> an array, or `collection` naming an array property
//   a directory     -> every .md/.mdx under it, read as flat frontmatter
// The directory form is what makes an MDX content tree overseeable, and it is
// the same read path the markdown CorpusDocumentKind uses.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";
import type { OversightDeclaration, Record_ } from "./declaration.ts";

const MARKDOWN = new Set([".md", ".mdx"]);

/** Flat YAML scalars and simple `- item` lists. Enough for frontmatter. */
export function parseFrontmatter(text: string): Record_ {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return {};
  const out: { [k: string]: unknown } = {};
  let listKey: string | null = null;
  for (const raw of (m[1] as string).split(/\r?\n/)) {
    const item = /^\s+-\s+(.*)$/.exec(raw);
    if (item && listKey) {
      (out[listKey] as unknown[]).push(unquote(item[1] as string));
      continue;
    }
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(raw);
    if (!kv) continue;
    const [, key, value] = kv as unknown as [string, string, string];
    if (value.trim().length === 0) { listKey = key; out[key] = []; continue; }
    listKey = null;
    out[key] = unquote(value);
  }
  return out;
}

function unquote(v: string): string | number | boolean {
  const t = v.trim().replace(/^["']|["']$/g, "");
  if (t === "true") return true;
  if (t === "false") return false;
  if (t !== "" && !Number.isNaN(Number(t)) && /^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  return t;
}

function walk(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile() && MARKDOWN.has(extname(entry.name))) out.push(full);
  }
}

export function loadRecords(declaration: OversightDeclaration, base: string): readonly Record_[] {
  const target = join(base, declaration.source.path);
  const stat = statSync(target);
  if (stat.isDirectory()) {
    const files: string[] = [];
    walk(target, files);
    return files.map((file) => ({
      ...parseFrontmatter(readFileSync(file, "utf8")),
      _path: relative(target, file).split("\\").join("/"),
    }));
  }
  const parsed: unknown = JSON.parse(readFileSync(target, "utf8"));
  const rows = declaration.source.collection
    ? (parsed as { [k: string]: unknown })[declaration.source.collection]
    : parsed;
  if (!Array.isArray(rows)) throw new Error(`${declaration.source.path} did not resolve to an array of records`);
  return rows as readonly Record_[];
}
