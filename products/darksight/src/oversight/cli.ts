#!/usr/bin/env node
// node --experimental-strip-types cli.ts <declaration.json> [--out page.html]
//
// Refuses and writes nothing if the declaration or any fold breaks the contract.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { applyDerived, type OversightDeclaration } from "./declaration.ts";
import { buildFolds } from "./fold.ts";
import { formatViolations, lint, type Exemption } from "./lint.ts";
import { loadRecords } from "./source.ts";
import { render } from "./render.ts";

const args = process.argv.slice(2);
const declPath = resolve(args[0] ?? "");
if (!args[0]) { console.error("usage: cli.ts <declaration.json> [--out page.html]"); process.exit(2); }
const outIndex = args.indexOf("--out");
const out = outIndex >= 0 ? resolve(args[outIndex + 1] as string) : declPath.replace(/\.json$/, ".html");

const declaration = JSON.parse(readFileSync(declPath, "utf8")) as OversightDeclaration & { readonly exempt?: readonly Exemption[] };
const base = dirname(declPath);
const records = applyDerived(declaration, loadRecords(declaration, base));
const folds = buildFolds(declaration, records);
const exempt = declaration.exempt ?? [];
const violations = lint(declaration, records, folds, exempt);

if (violations.length > 0) {
  console.error(`oversight: ${violations.length} violation(s) in "${declaration.project}". Nothing written.\n`);
  console.error(formatViolations(violations));
  process.exit(1);
}

writeFileSync(out, render(declaration, records, folds, exempt));
console.log(`${declaration.project}: ${records.length} records, ${folds.length} folds, 0 violations -> ${out}`);
