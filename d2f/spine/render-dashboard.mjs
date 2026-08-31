#!/usr/bin/env node
// D2F dashboard — deterministic render. Zero dependencies.
//
// Reads launches.json (itself derived by derive.mjs) and writes dashboard.html
// with the data inlined, so the page opens from the filesystem with no server.
// Byte-identical across runs against the same input.
//
// The fold contract is enforced here as a BUILD-BREAKING LINT (the 15-second
// rule made mechanical). Every fold must carry:
//   1. one sentence of <= 28 words
//   2. one bar whose segments sum to the fold's item count   (leaves exempt)
//   3. one what's-changed line
//   4. one call that is Sarthak's
//   5. <= 3 descent cards, each with a preview
// ONE exception is DECLARED rather than evaded: the next-90-seconds panel,
// which is not a fold and is linted as `exempt: "next-90-seconds"`.
//
// Usage: node spine/render-dashboard.mjs [--out dashboard.html]

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";

const HERE = dirname(new URL(import.meta.url).pathname);
const D2F = resolve(HERE, "..");
const OUT = (() => { const i = process.argv.indexOf("--out"); return i >= 0 ? process.argv[i + 1] : "dashboard.html"; })();

const data = JSON.parse(readFileSync(join(D2F, "launches.json"), "utf8"));
const { config, launches } = data;

// ---------------------------------------------------------------- vocabulary
// `status` records whether a TITLE exists. It is NOT progress. Ordered ramp.
const NAMING = [
  { key: "unnamed",     label: "Unnamed",     rank: 0 },
  { key: "draft-title", label: "Draft title", rank: 1 },
  { key: "named",       label: "Named",       rank: 2 },
];
const rankOf = (s) => (NAMING.find((n) => n.key === s)?.rank ?? 0);
const words = (s) => s.trim().split(/\s+/).filter(Boolean).length;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const plural = (n, s, p) => `${n} ${n === 1 ? s : (p ?? s + "s")}`;

const tally = (items) => NAMING.map((n) => ({ ...n, count: items.filter((i) => i.status === n.key).length }));

// ------------------------------------------------------------------- folds
const folds = [];
const addFold = (f) => { folds.push(f); return f; };

const byDay = new Map(), byCat = new Map();
for (const l of launches) {
  if (!byDay.has(l.day)) byDay.set(l.day, []);
  if (!byCat.has(String(l.category))) byCat.set(String(l.category), []);
  byDay.get(l.day).push(l);
  byCat.get(String(l.category)).push(l);
}
const days = [...byDay.keys()].sort((a, b) => a - b);
const cats = [...byCat.keys()].sort((a, b) => (a === "capstone" ? 1 : b === "capstone" ? -1 : Number(a) - Number(b)));

const namedCount = launches.filter((l) => l.status === "named").length;
const needName = launches.length - namedCount;

// L0 — the installation
addFold({
  id: "root", level: 0, kind: "installation",
  title: "Days 2 Frontier",
  sentence: `Thirty-six works over six days. Every title is decided or pending; no work is written, and nothing here tracks sending yet.`,
  items: launches,
  changed: `${namedCount} of ${launches.length} carry a real title. ${plural(needName, "still needs", "still need")} one.`,
  call: needName > 0
    ? `Name the ${launches.filter((l) => l.status === "unnamed").length} unnamed and settle the ${launches.filter((l) => l.status === "draft-title").length} draft titles.`
    : `Every work is titled. Set launch_start and begin.`,
  descents: [
    { to: "days", label: "By day", preview: `${days.length} days, sized ${days.map((d) => byDay.get(d).length).join(" · ")} — triangular, then the capstone.` },
    { to: "cats", label: "By category", preview: `${cats.length} categories, sized ${cats.map((c) => byCat.get(c).length).join(" · ")}.` },
    { to: "launch-" + launches.find((l) => l.category === "capstone").id, label: "The capstone", preview: `circumpolar.is — its done-when is its own, not "35 sent".` },
  ],
});

// L1 — days
for (const d of days) {
  const items = byDay.get(d);
  const catsHere = [...new Set(items.map((i) => String(i.category)))];
  const isCap = d === config.capstone_day;
  addFold({
    id: `day-${d}`, level: 1, kind: "day", parent: "root", group: "days",
    title: isCap ? `Day ${d} — the capstone` : `Day ${d}`,
    sentence: isCap
      ? `One work stands alone on the last day, exempt from the Twelve-Days arithmetic by Sarthak's fiat.`
      : `Day ${d} carries ${plural(items.length, "work")}: every category k at or below ${d} contributes exactly k.`,
    items,
    changed: `${items.filter((i) => i.status === "named").length} of ${items.length} titled.`,
    call: items.some((i) => i.status !== "named") ? `Title the ${items.filter((i) => i.status !== "named").length} still open on this day.` : `This day is fully titled.`,
    descents: catsHere.slice(0, 3).map((c) => ({
      to: `cat-${c}`, label: items.find((i) => String(i.category) === c).category_name,
      preview: `${plural(items.filter((i) => String(i.category) === c).length, "work")} from this category lands today.`,
    })),
  });
}

// L1 — categories
for (const c of cats) {
  const items = byCat.get(c);
  const daysHere = [...new Set(items.map((i) => i.day))].sort((a, b) => a - b);
  addFold({
    id: `cat-${c}`, level: 1, kind: "category", parent: "root", group: "cats",
    title: items[0].category_name,
    sentence: c === "capstone"
      ? `The capstone is its own category of one, launched by a short video introducing Sarthak publicly.`
      : `Category ${c} holds ${plural(items.length, "work")}, spread across ${plural(daysHere.length, "day")} — ${c} of them landing each day it appears.`,
    items,
    changed: `${items.filter((i) => i.status === "named").length} of ${items.length} titled.`,
    call: items.some((i) => i.status !== "named") ? `Title the ${items.filter((i) => i.status !== "named").length} still open in this category.` : `This category is fully titled.`,
    descents: daysHere.slice(0, 3).map((d) => ({
      to: `day-${d}`, label: `Day ${d}`,
      preview: `${plural(items.filter((i) => i.day === d).length, "work")} from here lands on day ${d}.`,
    })),
  });
}

// L2 — launches (leaves)
for (const l of launches) {
  addFold({
    id: `launch-${l.id}`, level: 2, kind: "launch", parent: `day-${l.day}`, leaf: true,
    title: l.title || "(untitled)",
    sentence: l.tagline || (l.notes ? l.notes.split(/(?<=\.)\s/)[0] : `Work ${l.ordinal} of ${launches.length}, category ${l.category_name}, landing on day ${l.day}.`),
    items: [l],
    changed: `Title: ${NAMING.find((n) => n.key === l.status).label.toLowerCase()}. Nothing recorded about writing or sending.`,
    call: l.status === "named" ? `Write it. Only your call marks it sent.` : `Give it a title.`,
    descents: [],
    record: l,
  });
}

// ------------------------------------------------------- THE FOLD CONTRACT
// A build-breaking lint. The render refuses rather than shipping a fold that
// cannot be read in fifteen seconds.
const MAX_WORDS = 28, MAX_DESCENTS = 3;
const violations = [];
for (const f of folds) {
  const at = `${f.id}`;
  if (!f.sentence || words(f.sentence) > MAX_WORDS) violations.push(`${at}: sentence is ${f.sentence ? words(f.sentence) : 0} words (max ${MAX_WORDS}) — "${f.sentence ?? ""}"`);
  if (!f.leaf) {
    const sum = tally(f.items).reduce((a, s) => a + s.count, 0);
    if (sum !== f.items.length) violations.push(`${at}: bar segments sum to ${sum}, item count is ${f.items.length}`);
    if (f.items.length === 0) violations.push(`${at}: a non-leaf fold with no items`);
  }
  if (!f.changed) violations.push(`${at}: no what's-changed line`);
  if (!f.call) violations.push(`${at}: no call`);
  if ((f.descents?.length ?? 0) > MAX_DESCENTS) violations.push(`${at}: ${f.descents.length} descent cards (max ${MAX_DESCENTS})`);
  for (const d of f.descents ?? []) if (!d.preview) violations.push(`${at}: descent "${d.label}" has no preview`);
}
// The one declared exception. Named here so it is inspectable, not evaded.
const EXEMPT = [{ id: "next-90-seconds", reason: "declared exception to the fold contract: an action panel, not a fold" }];

if (violations.length) {
  console.error(`fold-contract lint FAILED — ${violations.length} violation(s). Nothing written.\n`);
  for (const v of violations) console.error(`  ✗ ${v}`);
  process.exit(1);
}

// ------------------------------------------------------------------ render
const P = {
  light: { surface: "#fcfcfb", panel: "#ffffff", ink: "#0b0b0b", ink2: "#52514e", ink3: "#87857e", rule: "#e6e5e0",
           ramp: ["#86b6ef", "#3987e5", "#184f95"], accent: "#184f95" },
  dark:  { surface: "#1a1a19", panel: "#232322", ink: "#ffffff", ink2: "#c3c2b7", ink3: "#8d8b82", rule: "#383835",
           ramp: ["#9ec5f4", "#5598e7", "#1c5cab"], accent: "#9ec5f4" },
};
const vars = (m) => Object.entries({
  "--surface": P[m].surface, "--panel": P[m].panel, "--ink": P[m].ink, "--ink-2": P[m].ink2,
  "--ink-3": P[m].ink3, "--rule": P[m].rule, "--accent": P[m].accent,
  "--s-unnamed": P[m].ramp[0], "--s-draft": P[m].ramp[1], "--s-named": P[m].ramp[2],
}).map(([k, v]) => `  ${k}: ${v};`).join("\n");

const segVar = { unnamed: "--s-unnamed", "draft-title": "--s-draft", named: "--s-named" };

// one bar: segments in ramp order, 2px surface gaps, rounded ends
function bar(items, { height = 22 } = {}) {
  const t = tally(items).filter((s) => s.count > 0);
  const total = items.length || 1;
  return `<div class="bar" style="--h:${height}px" role="img" aria-label="${esc(t.map((s) => `${s.count} ${s.label.toLowerCase()}`).join(", "))}">` +
    t.map((s) => `<span class="seg" style="flex:${s.count};background:var(${segVar[s.key]})" data-t="${esc(s.label)}: ${s.count} of ${total}"></span>`).join("") +
    `</div>`;
}

// the 36-cell grid, grouped by day: colour = title state, position = the schedule.
// One encoding each; the triangular ramp (1,3,6,10,15) is visible as row length.
function grid(byDayMap, dayList) {
  return `<div class="days">` + dayList.map((d) => {
    const items = byDayMap.get(d);
    return `<div class="dayrow"><span class="dlab">D${d}</span><div class="cells">` + items.map((l) =>
      `<button class="cell" style="background:var(${segVar[l.status]})" data-goto="launch-${esc(l.id)}"
         data-t="${esc(`${l.title || "(untitled)"} — day ${l.day}, ${l.category_name}, ${NAMING.find((n) => n.key === l.status).label.toLowerCase()}`)}"
         aria-label="${esc(l.title || "untitled")}"></button>`).join("") +
      `</div><b class="dn">${items.length}</b></div>`;
  }).join("") + `</div>`;
}

const legend = `<div class="legend">` + NAMING.map((n) =>
  `<span class="lg"><i style="background:var(${segVar[n.key]})"></i>${n.label} <b>${launches.filter((l) => l.status === n.key).length}</b></span>`).join("") + `</div>`;

const badge = (kind) => kind === "derived"
  ? `<span class="badge derived" title="computed by spine/derive.mjs from (category, index) — not authored">derived</span>`
  : `<span class="badge authored" title="Sarthak's own words, ingested as given">authored</span>`;

function foldCard(f, { open = false } = {}) {
  const d = f.descents ?? [];
  return `<section class="fold${f.leaf ? " leaf" : ""}" id="${esc(f.id)}" data-open="${open}">
  <button class="fold-h" aria-expanded="${open}"><span class="chev" aria-hidden="true">▸</span><h3>${esc(f.title)}</h3>
    ${f.leaf ? "" : `<span class="count">${f.items.length}</span>`}</button>
  <div class="fold-b">
    <p class="bluf">${esc(f.sentence)}</p>
    ${f.leaf ? "" : bar(f.items)}
    <p class="changed">${esc(f.changed)}</p>
    <p class="call"><b>Yours:</b> ${esc(f.call)}</p>
    ${f.record ? `<dl class="rec">
      <dt>day</dt><dd>${f.record.day} ${badge("derived")}</dd>
      <dt>ordinal</dt><dd>${f.record.ordinal} of ${launches.length} ${badge("derived")}</dd>
      <dt>category</dt><dd>${esc(f.record.category_name)} ${badge("authored")}</dd>
      ${f.record.genre ? `<dt>genre</dt><dd>${esc(f.record.genre)} ${badge("authored")}</dd>` : ""}
      ${f.record.trilogy ? `<dt>trilogy</dt><dd>${esc(f.record.trilogy)}${f.record.trilogy_slot ? ` · ${esc(f.record.trilogy_slot)}` : ""} ${badge("authored")}</dd>` : ""}
      ${f.record.notes ? `<dt>notes</dt><dd class="notes">${esc(f.record.notes)} ${badge("authored")}</dd>` : ""}
    </dl>` : ""}
    ${d.length ? `<div class="descents">` + d.map((x) =>
      `<button class="descent" data-goto="${esc(x.to)}"><b>${esc(x.label)}</b><span>${esc(x.preview)}</span></button>`).join("") + `</div>` : ""}
  </div>
</section>`;
}

const root = folds.find((f) => f.id === "root");
const unnamedList = launches.filter((l) => l.status !== "named");
const next90 = unnamedList.slice(0, 5);

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>D2F — Days 2 Frontier</title>
<style>
:root{color-scheme:light;
${vars("light")}
}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){color-scheme:dark;
${vars("dark")}
}}
:root[data-theme="dark"]{color-scheme:dark;
${vars("dark")}
}
*{box-sizing:border-box}
body{margin:0;background:var(--surface);color:var(--ink);
 font:15px/1.55 ui-sans-serif,system-ui,-apple-system,"Helvetica Neue",sans-serif;
 -webkit-font-smoothing:antialiased}
.wrap{max-width:940px;margin:0 auto;padding:32px 20px 96px}
h1{font-size:26px;letter-spacing:-.02em;margin:0 0 2px}
h2{font-size:13px;text-transform:uppercase;letter-spacing:.09em;color:var(--ink-3);margin:36px 0 10px;font-weight:600}
h3{font-size:16px;margin:0;font-weight:600;letter-spacing:-.01em}
p{margin:0 0 8px}
.sub{color:var(--ink-2);margin:0 0 22px}
.start{border:1px solid var(--accent);border-left-width:3px;border-radius:8px;padding:14px 16px;margin:0 0 26px;background:var(--panel)}
.start>b:first-child{display:block;margin-bottom:4px}
.start p{margin:5px 0 0;color:var(--ink-2)}
.start ul{margin:8px 0 0;padding-left:18px;color:var(--ink-2)}
.start li{margin:3px 0}
.hero{display:flex;gap:28px;flex-wrap:wrap;align-items:flex-end;margin:0 0 14px}
.stat .n{font-size:40px;line-height:1;font-weight:650;letter-spacing:-.03em;font-variant-numeric:tabular-nums}
.stat .l{font-size:12px;color:var(--ink-3);text-transform:uppercase;letter-spacing:.07em;margin-top:5px}
.bar{display:flex;gap:2px;height:var(--h,22px);margin:10px 0}
.seg{border-radius:2px}.seg:first-child{border-radius:4px 2px 2px 4px}.seg:last-child{border-radius:2px 4px 4px 2px}
.seg:only-child{border-radius:4px}
.legend{display:flex;gap:16px;flex-wrap:wrap;color:var(--ink-2);font-size:13px;margin:6px 0 0}
.lg{display:flex;align-items:center;gap:6px}.lg i{width:11px;height:11px;border-radius:3px;display:inline-block}
.lg b{color:var(--ink);font-variant-numeric:tabular-nums}
.days{display:grid;gap:5px;margin:14px 0 4px}
.dayrow{display:grid;grid-template-columns:26px 1fr 26px;gap:9px;align-items:center}
.dlab{font-size:11px;color:var(--ink-3);font-variant-numeric:tabular-nums;letter-spacing:.04em}
.dn{font-size:11px;color:var(--ink-3);text-align:right;font-variant-numeric:tabular-nums;font-weight:500}
.cells{display:flex;gap:3px;flex-wrap:wrap}
.cell{width:24px;height:24px;flex:none;border:0;border-radius:3px;padding:0;cursor:pointer;transition:outline-color .1s;
 outline:2px solid transparent;outline-offset:1px}
.cell:hover,.cell:focus-visible{outline-color:var(--ink)}
.strip{display:grid;gap:8px;margin:12px 0}
.strip .row{display:grid;grid-template-columns:112px 1fr 44px;gap:12px;align-items:center;font-size:13px}
.strip .row>span:first-child{color:var(--ink-2)}
.scale{width:var(--w)}
.scale .bar{margin:0}
.strip .row>b{text-align:right;font-variant-numeric:tabular-nums;color:var(--ink-2);font-weight:500}
.fold{border:1px solid var(--rule);border-radius:8px;margin:8px 0;background:var(--panel);overflow:hidden}
.fold-h{display:flex;align-items:center;gap:10px;width:100%;padding:13px 15px;background:none;border:0;
 cursor:pointer;text-align:left;color:inherit;font:inherit}
.chev{color:var(--ink-3);transition:transform .12s;display:inline-block}
.fold[data-open="true"] .chev{transform:rotate(90deg)}
.count{margin-left:auto;font-size:12px;color:var(--ink-3);font-variant-numeric:tabular-nums;
 border:1px solid var(--rule);border-radius:99px;padding:2px 9px}
.fold-b{display:none;padding:0 15px 15px;border-top:1px solid var(--rule)}
.fold[data-open="true"] .fold-b{display:block}
.bluf{font-size:15.5px;margin:13px 0 4px}
.changed{color:var(--ink-2);font-size:13.5px}
.call{font-size:13.5px;color:var(--ink)}
.call b{color:var(--accent)}
.descents{display:grid;gap:7px;margin-top:12px}
.descent{display:block;text-align:left;width:100%;border:1px solid var(--rule);border-radius:6px;
 padding:9px 12px;background:none;color:inherit;font:inherit;cursor:pointer}
.descent:hover{border-color:var(--accent)}
.descent b{display:block;font-size:13.5px}
.descent span{display:block;color:var(--ink-2);font-size:12.5px;margin-top:2px}
.rec{display:grid;grid-template-columns:88px 1fr;gap:5px 12px;margin:12px 0 0;font-size:13px}
.rec dt{color:var(--ink-3)}.rec dd{margin:0;color:var(--ink-2)}
.rec .notes{line-height:1.5}
.badge{font-size:10px;text-transform:uppercase;letter-spacing:.06em;border-radius:99px;padding:1px 6px;
 border:1px solid var(--rule);color:var(--ink-3);white-space:nowrap}
.badge.derived{border-color:var(--accent);color:var(--accent)}
.panel{border:1px solid var(--rule);border-radius:8px;padding:15px;background:var(--panel)}
.panel ol{margin:8px 0 0;padding-left:20px;color:var(--ink-2)}
.panel li{margin:3px 0}
.warn{border-left:3px solid var(--accent);padding-left:13px;margin:14px 0;color:var(--ink-2);font-size:13.5px}
label{font-size:13px;color:var(--ink-2);display:block;margin-bottom:6px}
input[type=date]{font:inherit;padding:7px 10px;border:1px solid var(--rule);border-radius:6px;
 background:var(--surface);color:var(--ink)}
table{border-collapse:collapse;width:100%;font-size:13px;margin-top:10px}
th,td{text-align:left;padding:6px 9px;border-bottom:1px solid var(--rule)}
th{color:var(--ink-3);font-weight:600;font-size:11.5px;text-transform:uppercase;letter-spacing:.06em}
td{color:var(--ink-2)}td:nth-child(2){color:var(--ink)}
.toolbar{display:flex;gap:8px;justify-content:flex-end;margin-bottom:8px}
.tb{border:1px solid var(--rule);background:var(--panel);color:var(--ink-2);border-radius:6px;
 padding:5px 11px;font:inherit;font-size:12.5px;cursor:pointer}
.tb:hover{border-color:var(--accent);color:var(--ink)}
#tip{position:fixed;pointer-events:none;opacity:0;transition:opacity .09s;background:var(--ink);
 color:var(--surface);font-size:12px;padding:5px 9px;border-radius:5px;max-width:280px;z-index:9}
.foot{color:var(--ink-3);font-size:12px;margin-top:44px;border-top:1px solid var(--rule);padding-top:14px}
@media(max-width:640px){.cell{width:19px;height:19px}.strip .row{grid-template-columns:88px 1fr 38px}}
</style></head><body>
<div class="wrap">
<div class="toolbar"><button class="tb" id="theme">Theme</button><button class="tb" id="expand">Expand all</button></div>

<h1>Days 2 Frontier</h1>
<p class="sub">36 works · 6 days · launch date <b>${config.launch_start === "UNSET" ? "unset, by design" : esc(config.launch_start)}</b></p>

<div class="start"><b>Start here.</b>
<p>Ten seconds: the list is complete and the structure is proven, but <b>no work has been written, and nothing here records sending.</b></p>
<ul>
  <li>The only number that can move today is titles &mdash; <b>${namedCount} of ${launches.length}</b>.</li>
  <li>Values are tagged <b>derived</b> (computed by the spine) or <b>authored</b> (Sarthak&rsquo;s own words). Nothing here is estimated.</li>
  <li>Everything below is collapsed. Open only what you need.</li>
</ul></div>

<div class="hero">
  <div class="stat"><div class="n">${namedCount}<span style="color:var(--ink-3);font-size:22px">/${launches.length}</span></div><div class="l">titled</div></div>
  <div class="stat"><div class="n">0<span style="color:var(--ink-3);font-size:22px">/${launches.length}</span></div><div class="l">written</div></div>
  <div class="stat"><div class="n">0<span style="color:var(--ink-3);font-size:22px">/${launches.length}</span></div><div class="l">sent</div></div>
</div>
${bar(launches, { height: 26 })}
${legend}
${grid(byDay, days)}
<p class="changed" style="margin-top:8px">One cell per work, in launch order. Colour is the title's state; position is the schedule. Click any cell.</p>

<div class="warn"><b>Read the two zeros honestly.</b> <code>launches.json</code> has no field for written or sent —
<code>status</code> records only whether a title exists. Those counters are hard zeros, not measurements,
until a <code>call</code> record exists to set them. A dashboard that inferred progress here would be lying.</div>

<h2>Next 90 seconds</h2>
<div class="panel" id="next-90-seconds">
${next90.length ? `<p style="margin:0">The shortest path to moving the only number that can move today:</p>
<ol>${next90.map((l) => `<li><b>${esc(l.title || "untitled")}</b> — ${esc(l.category_name)}, day ${l.day} <span class="badge">${esc(l.status)}</span></li>`).join("")}</ol>
${unnamedList.length > 5 ? `<p style="margin:9px 0 0;color:var(--ink-3);font-size:12.5px">${unnamedList.length - 5} more after these.</p>` : ""}`
: `<p style="margin:0">Every work is titled. The next number needs a <code>call</code> record to exist.</p>`}
</div>
<p class="changed" style="font-size:12.5px;margin-top:7px"><i>Declared exception to the fold contract — an action panel, not a fold.</i></p>

<h2>The installation</h2>
${foldCard(root, { open: true })}

<h2>By day</h2>
<div class="strip">${(() => { const mx = Math.max(...days.map((d) => byDay.get(d).length));
   return days.map((d) => { const it = byDay.get(d); return `<div class="row"><span>Day ${d}</span><div class="scale" style="--w:${(100 * it.length / mx).toFixed(2)}%">${bar(it, { height: 15 })}</div><b>${it.length}</b></div>`; }).join(""); })()}</div>
${folds.filter((f) => f.group === "days").map((f) => foldCard(f)).join("")}

<h2>By category</h2>
<div class="strip">${(() => { const mx = Math.max(...cats.map((c) => byCat.get(c).length));
   return cats.map((c) => { const it = byCat.get(c); return `<div class="row"><span>${esc(it[0].category_name.split(" — ")[0])}</span><div class="scale" style="--w:${(100 * it.length / mx).toFixed(2)}%">${bar(it, { height: 15 })}</div><b>${it.length}</b></div>`; }).join(""); })()}</div>
${folds.filter((f) => f.group === "cats").map((f) => foldCard(f)).join("")}

<h2>Every work</h2>
${folds.filter((f) => f.leaf).map((f) => foldCard(f)).join("")}

<h2>If the launch began on…</h2>
<div class="panel">
  <label for="dt">The launch date is deliberately unset. Pick one to see the six days resolve. Nothing is written back.</label>
  <input type="date" id="dt">
  <table id="proj"><thead><tr><th>Day</th><th>Date</th><th>Works</th><th>Cumulative</th></tr></thead><tbody></tbody></table>
</div>

<h2>Table</h2>
<table><thead><tr><th>#</th><th>Title</th><th>Category</th><th>Day</th><th>Title state</th></tr></thead><tbody>
${launches.map((l) => `<tr><td>${l.ordinal}</td><td>${esc(l.title || "(untitled)")}</td><td>${esc(l.category_name)}</td><td>${l.day}</td><td>${esc(NAMING.find((n) => n.key === l.status).label)}</td></tr>`).join("")}
</tbody></table>

<p class="foot">Rendered by <code>spine/render-dashboard.mjs</code> from <code>launches.json</code>. Deterministic — re-run to refresh.
Every fold passed the fold-contract lint (≤${MAX_WORDS}-word sentence, one bar summing to its item count, a what's-changed line, a call, ≤${MAX_DESCENTS} descents with previews).
One declared exception: ${EXEMPT.map((e) => e.id).join(", ")}.</p>
</div>
<div id="tip"></div>
<script>
const DAYS=${JSON.stringify(days.map((d) => ({ d, n: byDay.get(d).length })))};
const $=(s,r)=>(r||document).querySelector(s), $$=(s,r)=>[...(r||document).querySelectorAll(s)];
$$(".fold-h").forEach(h=>h.addEventListener("click",()=>{const f=h.parentElement,o=f.dataset.open!=="true";
 f.dataset.open=o;h.setAttribute("aria-expanded",o);}));
function goto(id){const f=document.getElementById(id);if(!f)return;
 if(f.classList.contains("fold")){f.dataset.open="true";$(".fold-h",f).setAttribute("aria-expanded","true");}
 f.scrollIntoView({behavior:"smooth",block:"center"});}
document.addEventListener("click",e=>{const b=e.target.closest("[data-goto]");if(b)goto(b.dataset.goto);});
$("#expand").addEventListener("click",e=>{const open=e.target.textContent.startsWith("Expand");
 $$(".fold").forEach(f=>{f.dataset.open=open;$(".fold-h",f).setAttribute("aria-expanded",open);});
 e.target.textContent=open?"Collapse all":"Expand all";});
$("#theme").addEventListener("click",()=>{const r=document.documentElement;
 const dark=r.getAttribute("data-theme")==="dark"||(!r.getAttribute("data-theme")&&matchMedia("(prefers-color-scheme:dark)").matches);
 r.setAttribute("data-theme",dark?"light":"dark");});
const tip=$("#tip");
document.addEventListener("pointerover",e=>{const t=e.target.closest("[data-t]");if(!t)return;
 tip.textContent=t.dataset.t;tip.style.opacity="1";});
document.addEventListener("pointermove",e=>{if(tip.style.opacity!=="1")return;
 const p=12;let x=e.clientX+p,y=e.clientY+p;
 if(x+tip.offsetWidth>innerWidth-8)x=e.clientX-tip.offsetWidth-p;
 if(y+tip.offsetHeight>innerHeight-8)y=e.clientY-tip.offsetHeight-p;
 tip.style.left=x+"px";tip.style.top=y+"px";});
document.addEventListener("pointerout",e=>{if(e.target.closest("[data-t]"))tip.style.opacity="0";});
const dt=$("#dt"),tb=$("#proj tbody");
function proj(){tb.innerHTML="";if(!dt.value){tb.innerHTML='<tr><td colspan="4" style="color:var(--ink-3)">No date chosen.</td></tr>';return;}
 const [Y,M,D]=dt.value.split("-").map(Number);let c=0;
 DAYS.forEach((r,i)=>{const d=new Date(Date.UTC(Y,M-1,D+i));c+=r.n;
  tb.insertAdjacentHTML("beforeend",'<tr><td>'+r.d+'</td><td>'+d.toISOString().slice(0,10)+' · '+
   d.toLocaleDateString("en-US",{weekday:"short",timeZone:"UTC"})+'</td><td>'+r.n+'</td><td>'+c+'</td></tr>');});}
dt.addEventListener("input",proj);proj();
</script></body></html>`;

writeFileSync(join(D2F, OUT), html);
console.log(`${OUT}  ${folds.length} folds, 0 violations, ${EXEMPT.length} declared exception`);
