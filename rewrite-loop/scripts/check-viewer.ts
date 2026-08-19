import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { repoRoot } from "./lib.ts";

const root = repoRoot();
const viewerDirectoryRelative = process.argv.find((value) => value.startsWith("--viewer-dir="))?.slice("--viewer-dir=".length) ?? "rewrite-loop/viewer";
const viewerDirectory = resolve(root, viewerDirectoryRelative);
const html = readFileSync(resolve(viewerDirectory, "index.html"), "utf8");
const css = readFileSync(resolve(viewerDirectory, "styles.css"), "utf8");
const js = readFileSync(resolve(viewerDirectory, "app.js"), "utf8");
const dataSource = readFileSync(resolve(viewerDirectory, "data.js"), "utf8");
const failures: string[] = [];

for (const id of ["main", "bluf-heading", "manifest-panel", "final-document", "iterations", "oracle-document", "sober-document", "root-analysis-document"]) {
  if (!html.includes(`id="${id}"`)) failures.push(`missing required element #${id}`);
}
for (const local of ["styles.css", "data.js", "app.js"]) {
  if (!html.includes(local)) failures.push(`viewer does not reference ${local}`);
}
if (/https?:\/\//i.test(html + css + js)) failures.push("viewer must not depend on remote assets");
if (/\bfetch\s*\(/.test(js) || /XMLHttpRequest/.test(js)) failures.push("viewer must work from local files without network reads");
if (!html.includes("Skip to recommendation")) failures.push("missing keyboard skip link");
if (!html.includes("aria-controls=\"manifest-panel\"")) failures.push("receipts drawer lacks accessible control relationship");
if (!html.includes("THE GEORGE CARLIN TEST")) failures.push("missing requested George Carlin anti-sanctimony lens");
for (const id of ["hero-eyebrow", "hero-boundary", "carlin-heading", "carlin-copy"]) {
  if (!html.includes(`id="${id}"`)) failures.push(`missing configurable presentation element #${id}`);
}
if (!js.includes("data.presentation")) failures.push("viewer does not consume run-specific presentation data");
if (!css.includes(".table-scroll")) failures.push("deep decision tables lack a responsive overflow treatment");
if (!dataSource.startsWith("window.SOVERAIN_REWRITE_DATA = ")) failures.push("data.js does not expose the expected local payload");

if (failures.length > 0) {
  process.stderr.write(`${failures.map((failure) => `- ${failure}`).join("\n")}\n`);
  process.exit(1);
}
process.stdout.write(`${JSON.stringify({ ok: true, schema: "soverain/rewrite-viewer-check@1", viewerDirectory: viewerDirectoryRelative, bytes: { html: html.length, css: css.length, js: js.length, data: dataSource.length }, networkIndependent: true })}\n`);
