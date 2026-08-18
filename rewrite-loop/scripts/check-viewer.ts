import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { repoRoot } from "./lib.ts";

const root = repoRoot();
const html = readFileSync(resolve(root, "rewrite-loop/viewer/index.html"), "utf8");
const css = readFileSync(resolve(root, "rewrite-loop/viewer/styles.css"), "utf8");
const js = readFileSync(resolve(root, "rewrite-loop/viewer/app.js"), "utf8");
const dataSource = readFileSync(resolve(root, "rewrite-loop/viewer/data.js"), "utf8");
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
if (!html.includes("Keep the products separate")) failures.push("viewer does not lead with the product-boundary recommendation");
if (!html.includes("Keep them separate. Make evidence pay rent.")) failures.push("viewer hero does not mirror the canonical separation decision");
for (const boundary of ["Soverain2", "Vibe Shell", "bshown", "Learn Haven"]) {
  if (!js.includes(`[\"${boundary}\"`)) failures.push(`viewer verdicts omit ${boundary}`);
}
if (!css.includes(".table-scroll")) failures.push("deep decision tables lack a responsive overflow treatment");
if (!dataSource.startsWith("window.SOVERAIN_REWRITE_DATA = ")) failures.push("data.js does not expose the expected local payload");

if (failures.length > 0) {
  process.stderr.write(`${failures.map((failure) => `- ${failure}`).join("\n")}\n`);
  process.exit(1);
}
process.stdout.write(`${JSON.stringify({ ok: true, schema: "soverain/rewrite-viewer-check@1", bytes: { html: html.length, css: css.length, js: js.length, data: dataSource.length }, networkIndependent: true })}\n`);
