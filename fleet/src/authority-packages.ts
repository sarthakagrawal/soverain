import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

export interface AuthorityPackageSet {
  readonly bytes: string;
  readonly digest: string;
  readonly count: number;
}

function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

export function authorityPackageSet(root: string): AuthorityPackageSet {
  const packageRoot = join(resolve(root), "packages");
  if (!existsSync(packageRoot) || !lstatSync(packageRoot).isDirectory()) throw new Error("Canonical package root is missing.");
  const rows: string[] = [];
  const names = new Set<string>();
  for (const entry of readdirSync(packageRoot, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
    if (!entry.isDirectory()) continue;
    const path = join(packageRoot, entry.name, "package.json");
    if (!existsSync(path) || !lstatSync(path).isFile()) continue;
    const bytes = readFileSync(path);
    const value = JSON.parse(bytes.toString("utf8")) as { readonly name?: unknown };
    if (typeof value.name !== "string" || !value.name.startsWith("@soverain/")) continue;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(entry.name) || value.name !== `@soverain/${entry.name}` || names.has(value.name)) throw new Error("Canonical package identity is invalid or duplicated.");
    names.add(value.name);
    rows.push(`${value.name}\tpackages/${entry.name}\t${sha256(bytes)}`);
  }
  if (rows.length === 0) throw new Error("Canonical package set is empty.");
  const bytes = `${rows.join("\n")}\n`;
  return { bytes, digest: sha256(bytes), count: rows.length };
}

// {<The executable view emits the exact canonical package map. ^contract ^authority>}
if (import.meta.main) {
  const root = Bun.argv[2];
  if (!root) throw new Error("authority-packages requires SOVERAIN2_ROOT.");
  process.stdout.write(authorityPackageSet(root).bytes);
}
