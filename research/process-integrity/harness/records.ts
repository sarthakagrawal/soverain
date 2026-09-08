import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export interface RenownRecord {
  kind: string;
  fields: Record<string, string>;
  tags: string[];
  file: string;
  line: number;
}

const OPEN = "{<";
const CLOSE = ">}";

/** Every `{<record: kind ... ^tags>}` sequence in a renown 1.1 source, in order. */
export function parseRecords(source: string, file = "<memory>"): RenownRecord[] {
  const out: RenownRecord[] = [];
  let cursor = 0;
  while (true) {
    const start = source.indexOf(OPEN, cursor);
    if (start < 0) break;
    const end = source.indexOf(CLOSE, start);
    if (end < 0) break;
    cursor = end + CLOSE.length;
    const body = source.slice(start + OPEN.length, end);
    if (!body.startsWith("record:")) continue;
    const line = source.slice(0, start).split("\n").length;
    const fields: Record<string, string> = {};
    const tags: string[] = [];
    let kind = "";
    for (const raw of body.split("\n")) {
      const text = raw.trim();
      if (text.length === 0) continue;
      if (text.startsWith("^")) {
        for (const tag of text.split(/\s+/)) if (tag.startsWith("^")) tags.push(tag.slice(1));
        continue;
      }
      const colon = text.indexOf(":");
      if (colon < 0) continue;
      const key = text.slice(0, colon).trim();
      const value = text.slice(colon + 1).trim();
      if (key === "record") kind = value;
      else fields[key] = value;
    }
    out.push({ kind, fields, tags, file, line });
  }
  return out;
}

export function recordsInFile(path: string): RenownRecord[] {
  return parseRecords(readFileSync(path, "utf8"), path);
}

/** All .rn files under a directory, recursively, sorted for determinism. */
export function rnFilesUnder(dir: string): string[] {
  const found: string[] = [];
  const walk = (d: string) => {
    let entries: string[];
    try {
      entries = readdirSync(d);
    } catch {
      return;
    }
    for (const name of entries.sort()) {
      const p = join(d, name);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue; // dangling symlink
      }
      if (st.isDirectory()) walk(p);
      else if (name.endsWith(".rn")) found.push(p);
    }
  };
  walk(dir);
  return found;
}
