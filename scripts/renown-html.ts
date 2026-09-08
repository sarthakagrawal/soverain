#!/usr/bin/env bun
/**
 * renown-html - deterministic renown -> HTML for the desk.
 *
 * Implements desk/render-contract.rn. Two rules govern every line here:
 *
 *   1. NO SYNTAX ON SCREEN. No sequence delimiters and no caret ever reaches
 *      the DOM as text. Rags become visual properties (a bar, an indent, a
 *      chip, a margin mark), never printed strings.
 *   2. NO INFORMATION LOST. Every rag is reachable at some saturation stop,
 *      and the fallback (an unknown rag becomes a named chip at stop 2)
 *      guarantees an open vocabulary loses nothing.
 *
 * Parsing is never done here: it shells out to the shipped `renown ast --json`
 * so this can never disagree with the real compiler about what a document
 * means. A parent's prose has its children's prose subtracted, in span order,
 * so nesting renders as nesting rather than as duplicated text.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

interface Occ {
  id: string;
  name: string;
  modifier: { kind?: string; value?: string } | string | number | null;
  metaRags: string[];
}
interface Seq {
  id: string;
  parentId: string | null;
  virtualKind: string | null;
  span: { startByte: number; endByte: number; startLine: number; endLine: number } | null;
  value: string;
  rags: string[];
}
interface Ast {
  ok: boolean;
  sequences: Seq[];
  occurrences: Occ[];
}

/** desk/render-contract.rn section 3 - the saturation stop each rag first appears at. */
const STOP: Record<string, number> = {
  fact: 0, quote: 0, verbatim: 0, valued: 0, comment: 0, prompt: 0, run: 0, model: 0,
  claim: 1, because: 1, evidence: 1, confidence: 1, unresolved: 1, origin: 1, salience: 1,
  instead: 2, "alt-1": 2, "alt-2": 2, cost: 2, falsifier: 2, at: 2,
};
const DEFAULT_STOP = 2;

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Renown escapes exist so a document can quote its own syntax; undo for display. */
function unescapeRenown(s: string): string {
  return s
    .replace(/\\\{</g, "{<")
    .replace(/\\>\}/g, ">}")
    .replace(/\\\^/g, "^")
    .replace(/\\\\/g, "\\");
}

function modNumber(m: Occ["modifier"]): number | null {
  if (m == null) return null;
  if (typeof m === "number") return m;
  if (typeof m === "string") {
    const n = Number(m);
    return Number.isFinite(n) ? n : null;
  }
  const v = (m as { value?: string }).value;
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Deliberately tiny inline markdown: bold, italic, code. Nothing else. */
function inline(s: string): string {
  return esc(s)
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>");
}

export function compileToHtml(file: string): string {
  const cli = new URL("../packages/renown-index/src/cli.ts", import.meta.url).pathname;
  const proc = spawnSync("bun", ["run", cli, "ast", file, "--json"], {
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  });
  if (proc.status !== 0) {
    return `<div class="rn-error">This document does not parse.<pre>${esc(
      proc.stderr || proc.stdout,
    )}</pre></div>`;
  }
  const ast: Ast = JSON.parse(proc.stdout);
  const occ = new Map(ast.occurrences.map((o) => [o.id, o]));
  const kids = new Map<string, Seq[]>();
  for (const s of ast.sequences) {
    if (!s.parentId) continue;
    const a = kids.get(s.parentId) ?? [];
    a.push(s);
    kids.set(s.parentId, a);
  }
  for (const a of kids.values()) {
    a.sort((x, y) => (x.span?.startByte ?? 0) - (y.span?.startByte ?? 0));
  }

  function ownProse(s: Seq): string {
    let text = s.value;
    for (const c of kids.get(s.id) ?? []) {
      const ct = c.value.trim();
      if (!ct) continue;
      const at = text.indexOf(ct);
      if (at !== -1) text = text.slice(0, at) + " " + text.slice(at + ct.length);
    }
    return text.replace(/[ \t]+/g, " ").trim();
  }

  function render(s: Seq, depth: number): string {
    const rags = s.rags.map((r) => occ.get(r)).filter(Boolean) as Occ[];
    const names = rags.map((r) => r.name);
    const stop = names.length
      ? Math.min(...names.map((n) => STOP[n] ?? DEFAULT_STOP))
      : DEFAULT_STOP;

    const conf = rags.find((r) => r.name === "confidence");
    const confVal = conf ? modNumber(conf.modifier) : null;
    const costRag = rags.find((r) => r.name === "cost");
    const costSize = costRag?.metaRags?.length ? occ.get(costRag.metaRags[0])?.name ?? "" : "";
    const costDots = costSize === "l" ? 3 : costSize === "m" ? 2 : costSize === "s" ? 1 : 0;

    const quote = rags.find((r) => r.name === "quote");
    const quoteWho = quote?.metaRags?.length ? occ.get(quote.metaRags[0])?.name ?? "" : "";
    // A run's model is its byline: which model said this is the single most
    // load-bearing fact about a reply, so it renders as attribution rather
    // than as a chip in the corner.
    const modelRag = rags.find((r) => r.name === "model");
    const modelWho = modelRag?.metaRags?.length ? occ.get(modelRag.metaRags[0])?.name ?? "" : "";
    const attribution = quoteWho || modelWho;

    const isValued = names.includes("valued");
    const isComment = names.includes("comment");
    const isUnresolved = names.includes("unresolved");
    const isRecord = /^\s*record:/.test(s.value);

    const drawn = new Set([
      "confidence", "cost", "quote", "verbatim", "valued", "comment", "at", "model",
    ]);
    // A meta-rag child carries real information -- `unresolved(wire-adr-0045)`
    // says WHICH question is open. Dropping it silently would break the
    // contract's no-information-lost rule, so every child rides its parent's
    // chip. Verified by the reachability check in the desk's own test.
    const metaOf = (r: Occ): string =>
      (r.metaRags ?? [])
        .map((id) => occ.get(id)?.name)
        .filter(Boolean)
        .join(", ");

    const chips = rags
      .filter((r) => !drawn.has(r.name))
      .map((r) => {
        const m = modNumber(r.modifier);
        const kidsOf = metaOf(r);
        return `<span class="rn-chip" data-rag="${esc(r.name)}"${
          kidsOf ? ` data-meta="${esc(kidsOf)}"` : ""
        }>${esc(r.name)}${m != null ? `<i>${m}</i>` : ""}${
          kidsOf ? `<b>${esc(kidsOf)}</b>` : ""
        }</span>`;
      })
      .join("");

    const marks: string[] = [];
    if (confVal != null) {
      const v = Math.max(0, Math.min(1, confVal));
      marks.push(`<span class="rn-conf" title="confidence ${confVal}" style="--v:${v}"></span>`);
    }
    if (costDots) marks.push(`<span class="rn-cost" data-n="${costDots}"></span>`);
    if (isUnresolved) marks.push(`<span class="rn-open" title="unresolved"></span>`);

    const prose = ownProse(s);
    const body = isRecord
      ? `<div class="rn-record">${prose
          .split("\n")
          .map((l) => inline(unescapeRenown(l)))
          .join("<br>")}</div>`
      : prose
        ? `<p>${inline(unescapeRenown(prose))}</p>`
        : "";

    const inner = (kids.get(s.id) ?? []).map((c) => render(c, depth + 1)).join("");

    const cls = [
      "rn-seq",
      ...names.map((n) => `is-${n.replace(/[^a-z0-9-]/gi, "-")}`),
      isValued ? "is-valued" : "",
      quote ? "is-quote" : "",
      isComment ? "is-comment" : "",
      inner ? "has-children" : "",
    ]
      .filter(Boolean)
      .join(" ");

    return (
      `<section class="${cls}" data-id="${esc(s.id)}" data-stop="${stop}" data-depth="${depth}"` +
      ` data-rags="${esc(names.join(","))}"${confVal != null ? ` data-confidence="${confVal}"` : ""}>` +
      (attribution ? `<div class="rn-attrib" data-meta="${esc(attribution)}">${esc(attribution)}</div>` : "") +
      (marks.length ? `<div class="rn-marks">${marks.join("")}</div>` : "") +
      body +
      (inner ? `<div class="rn-children">${inner}</div>` : "") +
      (chips ? `<div class="rn-chips">${chips}</div>` : "") +
      `</section>`
    );
  }

  const root = ast.sequences.find((s) => s.virtualKind === "document");
  const top = root ? kids.get(root.id) ?? [] : [];

  // Headings live outside every sequence span; recover them from the source so
  // the document keeps its shape without renown owning block structure.
  const src = readFileSync(file, "utf8");
  const lines = src.split("\n");
  const covered = new Set<number>();
  for (const s of ast.sequences) {
    if (!s.span) continue;
    for (let i = s.span.startLine; i <= s.span.endLine; i++) covered.add(i);
  }
  const headings: { line: number; html: string }[] = [];
  lines.forEach((l, i) => {
    const ln = i + 1;
    if (covered.has(ln)) return;
    const m = /^(#{1,4})\s+(.*)$/.exec(l);
    if (m) headings.push({ line: ln, html: `<h${m[1].length} class="rn-h">${inline(m[2])}</h${m[1].length}>` });
  });

  const out: string[] = [];
  let cursor = 0;
  for (const s of top) {
    const start = s.span?.startLine ?? 0;
    for (const h of headings) if (h.line > cursor && h.line < start) out.push(h.html);
    out.push(render(s, 0));
    cursor = s.span?.endLine ?? cursor;
  }
  for (const h of headings) if (h.line > cursor) out.push(h.html);

  return `<div class="rn-doc">${out.join("\n")}</div>`;
}

if (import.meta.main) {
  const file = process.argv[2];
  if (!file) {
    console.error("usage: renown-html.ts <file.rn>");
    process.exit(2);
  }
  console.log(compileToHtml(file));
}
