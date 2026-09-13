import { createRequire } from "node:module";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { createHash } from "node:crypto";

export const ROOT = realpathSync(resolve(import.meta.dir, "../.."));
export const HERE = realpathSync(import.meta.dir);
if (process.env.SOVERAIN2_ROOT && realpathSync(process.env.SOVERAIN2_ROOT) !== ROOT) throw new Error("SOVERAIN2_ROOT must name this canonical checkout");
process.env.SOVERAIN2_ROOT = ROOT;
const entry = createRequire(resolve(ROOT, "package.json")).resolve("@soverain/renown-core");
if (!realpathSync(entry).startsWith(ROOT + sep)) throw new Error("Canonical export escapes this checkout");
export const core = await import(entry);
export const chromatic = await import("../chromatic/compiler.ts");
export const { parseHue } = await import("../chromatic/hue.ts");
export const config = parseHue(readFileSync(resolve(ROOT, "research/chromatic/reading.hue"), "utf8"));
export const digest = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const escape = chromatic.escape;

export function readInside(path: string): string {
  const real = realpathSync(resolve(ROOT, path));
  if (!real.startsWith(ROOT + sep)) throw new Error("Source escapes canonical checkout");
  return readFileSync(real, "utf8");
}

/** {<Only new task-owned paths may be written; resolve existing files and every existing parent before authoring bytes. ^invariant ^preservation>} */
export function writeOwned(name: string, value: string | Uint8Array) {
  const target = resolve(HERE, name);
  if (!target.startsWith(HERE + sep)) throw new Error("Output escapes task directory");
  let parent = existsSync(target) ? target : dirname(target);
  while (!existsSync(parent)) parent = dirname(parent);
  const real = realpathSync(parent);
  if (real !== HERE && !real.startsWith(HERE + sep)) throw new Error("Output parent is a symlink escape");
  writeFileSync(target, value);
}

export type RecordRow = Record<string, string> & { record: string; id: string; sourceDoc: string; source: string; line: string; endLine: string };
export function records(source: string, id: string): RecordRow[] {
  const doc = chromatic.compile(source, id, new Set([id]), config);
  const result: RecordRow[] = [];
  for (const p of doc.passages) {
    if (p.parent) continue;
    const body = p.source.slice(2, -2).trim();
    if (!body.startsWith("record:")) continue;
    const fields: Record<string, string> = {};
    for (const line of body.split(/\r?\n/)) {
      if (/^\s*\^/.test(line)) continue;
      const match = /^([a-z][a-zA-Z-]*):\s*(.*)$/.exec(line);
      if (!match) throw new Error(`${id}:${p.startLine}: invalid record field`);
      if (Object.hasOwn(fields, match[1]!)) throw new Error(`${id}: duplicate field ${match[1]}`);
      fields[match[1]!] = match[2]!;
    }
    if (!fields.record || !/^[a-z][a-z0-9-]*$/.test(fields.id ?? "")) throw new Error(`${id}: record needs a stable id`);
    result.push({ ...fields, sourceDoc: id, source: p.source, line: String(p.startLine), endLine: String(p.endLine) } as RecordRow);
  }
  return result;
}

export function rnRecord(kind: string, fields: Record<string, string | number>, tags: string[]) {
  const lines = Object.entries(fields).map(([key, value]) => {
    const text = String(value);
    if (/[\r\n]/.test(text) || text.includes("{<") || text.includes(">}")) throw new Error("Unsafe generated record value");
    return `${key}: ${text}`;
  });
  return `{<record: ${kind}\n${lines.join("\n")}\n${tags.map(t => "^" + t).join(" ")}>}\n`;
}

export function scriptJson(value: unknown) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}
