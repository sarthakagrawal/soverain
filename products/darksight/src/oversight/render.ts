// One renderer, every declaration. Emits a self-contained page: the data is
// inlined, so it opens from the filesystem with no server, and the same bytes
// come out of the same inputs every time.
import { computeMetrics, axisOf, type MetricValue, type OversightDeclaration, type Record_ } from "./declaration.js";
import type { Fold, Segment } from "./fold.js";
import { MAX_DESCENTS, MAX_WORDS, type Exemption } from "./lint.js";

// Ordinal steps of one hue, light -> dark. Both bands are drawn from the
// documented blue ramp and held to its ordinal rule: on light, never lighter
// than step 250; on dark, never darker than step 600. Validated, not guessed.
const RAMP_LIGHT = ["#86b6ef","#6da7ec","#5598e7","#3987e5","#2a78d6","#256abf","#1c5cab","#184f95","#104281","#0d366b"] as const;
const RAMP_DARK  = ["#b7d3f6","#9ec5f4","#86b6ef","#6da7ec","#5598e7","#3987e5","#2a78d6","#256abf","#1c5cab","#184f95"] as const;

export function pickRamp(n: number, mode: "light" | "dark"): readonly string[] {
  const src = mode === "light" ? RAMP_LIGHT : RAMP_DARK;
  if (n <= 1) return [src[Math.floor(src.length / 2)] as string];
  return Array.from({ length: n }, (_, i) => src[Math.round((i * (src.length - 1)) / (n - 1))] as string);
}

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

const SURFACE = {
  light: { surface: "#fcfcfb", panel: "#ffffff", ink: "#0b0b0b", ink2: "#52514e", ink3: "#87857e", rule: "#e6e5e0", accent: "#184f95" },
  dark:  { surface: "#1a1a19", panel: "#232322", ink: "#ffffff", ink2: "#c3c2b7", ink3: "#8d8b82", rule: "#383835", accent: "#9ec5f4" },
};

function tokens(mode: "light" | "dark", stateCount: number): string {
  const s = SURFACE[mode];
  const ramp = pickRamp(stateCount, mode);
  return [
    `  --surface:${s.surface};`, `  --panel:${s.panel};`, `  --ink:${s.ink};`, `  --ink-2:${s.ink2};`,
    `  --ink-3:${s.ink3};`, `  --rule:${s.rule};`, `  --accent:${s.accent};`,
    ...ramp.map((hex, i) => `  --s-${i}:${hex};`),
  ].join("\n");
}

function bar(segments: readonly Segment[], total: number, height = 22): string {
  const on = segments.filter((s) => s.count > 0);
  if (on.length === 0) return "";
  return `<div class="bar" style="--h:${height}px" role="img" aria-label="${esc(on.map((s) => `${s.count} ${s.label.toLowerCase()}`).join(", "))}">`
    + on.map((s) => `<span class="seg" style="flex:${s.count};background:var(--s-${s.rank})" data-t="${esc(`${s.label}: ${s.count} of ${total}`)}"></span>`).join("")
    + `</div>`;
}

function metricRow(metrics: readonly MetricValue[]): string {
  return `<div class="hero">` + metrics.map((m) => m.measured
    ? `<div class="stat"><div class="n">${m.value}<span class="of">/${m.total}</span></div><div class="l">${esc(m.label)}</div></div>`
    : `<div class="stat unmeasured" data-t="${esc(m.reason ?? "")}"><div class="n">&mdash;<span class="of">/${m.total}</span></div><div class="l">${esc(m.label)}</div></div>`
  ).join("") + `</div>`;
}

function unmeasuredNote(metrics: readonly MetricValue[]): string {
  const un = metrics.filter((m) => !m.measured);
  if (un.length === 0) return "";
  return `<div class="warn"><b>Not measured, and shown as such.</b> ${un.map((m) =>
    `<span class="um"><b>${esc(m.label)}</b> — ${esc(m.reason)}</span>`).join("")}
    These render as &mdash; rather than 0, because no field backs them. The schema refuses a number nothing supports.</div>`;
}

function foldCard(declaration: OversightDeclaration, f: Fold, open: boolean): string {
  return `<section class="fold${f.leaf ? " leaf" : ""}" id="${esc(f.id)}" data-open="${open}">
  <button class="fold-h" aria-expanded="${open}"><span class="chev" aria-hidden="true">&#9656;</span><h3>${esc(f.title)}</h3>${f.leaf ? "" : `<span class="count">${f.items.length}</span>`}</button>
  <div class="fold-b">
    <p class="bluf">${esc(f.sentence)}</p>
    ${f.leaf ? "" : bar(f.segments, f.items.length)}
    <p class="changed">${esc(f.changed)}</p>
    <p class="call"><b>Yours:</b> ${esc(f.call)}</p>
    ${f.record ? `<dl class="rec">` + declaration.axes.map((a) =>
      `<dt>${esc(a.label)}</dt><dd>${esc(f.record?.[a.labelField ?? a.field])}</dd>`).join("") + `</dl>` : ""}
    ${f.descents.length ? `<div class="descents">` + f.descents.map((d) =>
      `<button class="descent" data-goto="${esc(d.to)}"><b>${esc(d.label)}</b><span>${esc(d.preview)}</span></button>`).join("") + `</div>` : ""}
  </div>
</section>`;
}

export function render(
  declaration: OversightDeclaration,
  records: readonly Record_[],
  folds: readonly Fold[],
  exempt: readonly Exemption[] = [],
): string {
  const stateAxis = axisOf(declaration, declaration.state);
  const states = stateAxis.states ?? [];
  const metrics = computeMetrics(declaration, records);
  const root = folds.find((f) => f.id === "root") as Fold;
  const spineFolds = folds.filter((f) => f.group === "spine");
  const leaves = folds.filter((f) => f.leaf);
  const maxSpine = Math.max(...spineFolds.map((f) => f.items.length), 1);

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(declaration.title)} — oversight</title>
<style>
:root{color-scheme:light;
${tokens("light", states.length)}
}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){color-scheme:dark;
${tokens("dark", states.length)}
}}
:root[data-theme="dark"]{color-scheme:dark;
${tokens("dark", states.length)}
}
*{box-sizing:border-box}
body{margin:0;background:var(--surface);color:var(--ink);font:15px/1.55 ui-sans-serif,system-ui,-apple-system,"Helvetica Neue",sans-serif;-webkit-font-smoothing:antialiased}
.wrap{max-width:940px;margin:0 auto;padding:32px 20px 96px}
h1{font-size:26px;letter-spacing:-.02em;margin:0 0 2px}
h2{font-size:13px;text-transform:uppercase;letter-spacing:.09em;color:var(--ink-3);margin:36px 0 10px;font-weight:600}
h3{font-size:16px;margin:0;font-weight:600;letter-spacing:-.01em}
p{margin:0 0 8px}
.sub{color:var(--ink-2);margin:0 0 22px}
.start{border:1px solid var(--accent);border-left-width:3px;border-radius:8px;padding:14px 16px;margin:0 0 26px;background:var(--panel)}
.start>b:first-child{display:block;margin-bottom:4px}
.start p{margin:5px 0 0;color:var(--ink-2)}
.start ul{margin:8px 0 0;padding-left:18px;color:var(--ink-2)}.start li{margin:3px 0}
.hero{display:flex;gap:28px;flex-wrap:wrap;align-items:flex-end;margin:0 0 14px}
.stat .n{font-size:40px;line-height:1;font-weight:650;letter-spacing:-.03em;font-variant-numeric:tabular-nums}
.stat .of{color:var(--ink-3);font-size:22px}
.stat .l{font-size:12px;color:var(--ink-3);text-transform:uppercase;letter-spacing:.07em;margin-top:5px}
.stat.unmeasured .n{color:var(--ink-3)}
.bar{display:flex;gap:2px;height:var(--h,22px);margin:10px 0}
.seg{border-radius:2px}.seg:first-child{border-radius:4px 2px 2px 4px}.seg:last-child{border-radius:2px 4px 4px 2px}.seg:only-child{border-radius:4px}
.legend{display:flex;gap:16px;flex-wrap:wrap;color:var(--ink-2);font-size:13px;margin:6px 0 0}
.lg{display:flex;align-items:center;gap:6px}.lg i{width:11px;height:11px;border-radius:3px}
.lg b{color:var(--ink);font-variant-numeric:tabular-nums}
.days{display:grid;gap:5px;margin:14px 0 4px}
.dayrow{display:grid;grid-template-columns:minmax(26px,auto) 1fr 30px;gap:9px;align-items:center}
.dlab{font-size:11px;color:var(--ink-3);letter-spacing:.04em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:120px}
.dn{font-size:11px;color:var(--ink-3);text-align:right;font-variant-numeric:tabular-nums;font-weight:500}
.cells{display:flex;gap:3px;flex-wrap:wrap}
.cell{width:24px;height:24px;flex:none;border:0;border-radius:3px;padding:0;cursor:pointer;outline:2px solid transparent;outline-offset:1px;transition:outline-color .1s}
.cell:hover,.cell:focus-visible{outline-color:var(--ink)}
.strip{display:grid;gap:8px;margin:12px 0}
.strip .row{display:grid;grid-template-columns:130px 1fr 44px;gap:12px;align-items:center;font-size:13px}
.strip .row>span:first-child{color:var(--ink-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.strip .row>b{text-align:right;font-variant-numeric:tabular-nums;color:var(--ink-2);font-weight:500}
.scale{width:var(--w)}.scale .bar{margin:0}
.fold{border:1px solid var(--rule);border-radius:8px;margin:8px 0;background:var(--panel);overflow:hidden}
.fold-h{display:flex;align-items:center;gap:10px;width:100%;padding:13px 15px;background:none;border:0;cursor:pointer;text-align:left;color:inherit;font:inherit}
.chev{color:var(--ink-3);transition:transform .12s;display:inline-block}
.fold[data-open="true"] .chev{transform:rotate(90deg)}
.count{margin-left:auto;font-size:12px;color:var(--ink-3);font-variant-numeric:tabular-nums;border:1px solid var(--rule);border-radius:99px;padding:2px 9px}
.fold-b{display:none;padding:0 15px 15px;border-top:1px solid var(--rule)}
.fold[data-open="true"] .fold-b{display:block}
.bluf{font-size:15.5px;margin:13px 0 4px}
.changed{color:var(--ink-2);font-size:13.5px}
.call{font-size:13.5px}.call b{color:var(--accent)}
.descents{display:grid;gap:7px;margin-top:12px}
.descent{display:block;text-align:left;width:100%;border:1px solid var(--rule);border-radius:6px;padding:9px 12px;background:none;color:inherit;font:inherit;cursor:pointer}
.descent:hover{border-color:var(--accent)}
.descent b{display:block;font-size:13.5px}
.descent span{display:block;color:var(--ink-2);font-size:12.5px;margin-top:2px}
.rec{display:grid;grid-template-columns:110px 1fr;gap:5px 12px;margin:12px 0 0;font-size:13px}
.rec dt{color:var(--ink-3)}.rec dd{margin:0;color:var(--ink-2)}
.warn{border-left:3px solid var(--accent);padding-left:13px;margin:14px 0;color:var(--ink-2);font-size:13.5px}
.um{display:block;margin:4px 0}.um b{color:var(--ink)}
table{border-collapse:collapse;width:100%;font-size:13px;margin-top:10px}
th,td{text-align:left;padding:6px 9px;border-bottom:1px solid var(--rule)}
th{color:var(--ink-3);font-weight:600;font-size:11.5px;text-transform:uppercase;letter-spacing:.06em}
td{color:var(--ink-2)}td:first-child{color:var(--ink)}
.toolbar{display:flex;gap:8px;justify-content:flex-end;margin-bottom:8px}
.tb{border:1px solid var(--rule);background:var(--panel);color:var(--ink-2);border-radius:6px;padding:5px 11px;font:inherit;font-size:12.5px;cursor:pointer}
.tb:hover{border-color:var(--accent);color:var(--ink)}
#tip{position:fixed;pointer-events:none;opacity:0;transition:opacity .09s;background:var(--ink);color:var(--surface);font-size:12px;padding:5px 9px;border-radius:5px;max-width:300px;z-index:9}
.foot{color:var(--ink-3);font-size:12px;margin-top:44px;border-top:1px solid var(--rule);padding-top:14px}
@media(max-width:640px){.cell{width:19px;height:19px}.strip .row{grid-template-columns:96px 1fr 38px}}
</style></head><body><div class="wrap">
<div class="toolbar"><button class="tb" id="theme">Theme</button><button class="tb" id="expand">Expand all</button></div>
<h1>${esc(declaration.title)}</h1>
<p class="sub">${records.length} records · folds descend on ${esc(axisOf(declaration, declaration.spine).label.toLowerCase())}, coloured by ${esc(stateAxis.label.toLowerCase())}</p>
<div class="start"><b>Start here.</b>
<p>${esc(root.sentence)}</p>
<ul><li><b>Yours:</b> ${esc(root.call)}</li>
${declaration.note ? `<li>${esc(declaration.note)}</li>` : ""}
<li>Everything below is collapsed. Open only what you need.</li></ul></div>
${metricRow(metrics)}
${bar(root.segments, records.length, 26)}
<div class="legend">${states.map((s, i) =>
  `<span class="lg"><i style="background:var(--s-${i})"></i>${esc(s.label)} <b>${records.filter((r) => String(r[stateAxis.field] ?? "") === s.key).length}</b></span>`).join("")}</div>
<div class="days">${spineFolds.map((f) => `<div class="dayrow"><span class="dlab">${esc(f.title)}</span><div class="cells">`
  + f.items.map((r) => {
      const rank = states.findIndex((s) => s.key === String(r[stateAxis.field] ?? ""));
      return `<button class="cell" style="background:var(--s-${rank < 0 ? 0 : rank})" data-goto="leaf-${esc(r[declaration.identity.id])}" data-t="${esc(`${r[declaration.identity.title] ?? "(untitled)"} — ${f.title}, ${(states[rank]?.label ?? "no state").toLowerCase()}`)}" aria-label="${esc(r[declaration.identity.title] ?? "untitled")}"></button>`;
    }).join("")
  + `</div><b class="dn">${f.items.length}</b></div>`).join("")}</div>
<p class="changed" style="margin-top:8px">One cell per record, grouped by ${esc(axisOf(declaration, declaration.spine).label.toLowerCase())}. Colour is ${esc(stateAxis.label.toLowerCase())}; position is the ${esc(axisOf(declaration, declaration.spine).label.toLowerCase())}. Click any cell.</p>
${unmeasuredNote(metrics)}
<h2>The project</h2>
${foldCard(declaration, root, true)}
<h2>By ${esc(axisOf(declaration, declaration.spine).label.toLowerCase())}</h2>
<div class="strip">${spineFolds.map((f) => `<div class="row"><span>${esc(f.title)}</span><div class="scale" style="--w:${((100 * f.items.length) / maxSpine).toFixed(2)}%">${bar(f.segments, f.items.length, 15)}</div><b>${f.items.length}</b></div>`).join("")}</div>
${spineFolds.map((f) => foldCard(declaration, f, false)).join("")}
<h2>Every record</h2>
${leaves.map((f) => foldCard(declaration, f, false)).join("")}
<h2>Table</h2>
<table><thead><tr><th>${esc(declaration.identity.title)}</th>${declaration.axes.map((a) => `<th>${esc(a.label)}</th>`).join("")}</tr></thead><tbody>
${records.map((r) => `<tr><td>${esc(r[declaration.identity.title] ?? "(untitled)")}</td>${declaration.axes.map((a) => `<td>${esc(r[a.labelField ?? a.field])}</td>`).join("")}</tr>`).join("")}
</tbody></table>
<p class="foot">Rendered from <code>${esc(declaration.project)}</code>'s <code>soverain/oversight@1</code> declaration over <code>${esc(declaration.source.path)}</code>. Deterministic — re-run to refresh.
All ${folds.length} folds passed the fold contract (&le;${MAX_WORDS}-word sentence, one bar summing to its item count, a what's-changed line, a call, &le;${MAX_DESCENTS} descents with previews), and every metric either names a field or declares why it cannot be measured.
${exempt.length ? `Declared exception${exempt.length > 1 ? "s" : ""}: ${exempt.map((e) => `${esc(e.id)} (${esc(e.reason)})`).join("; ")}.` : "No exceptions declared."}</p>
</div><div id="tip"></div>
<script>
const $=(s,r)=>(r||document).querySelector(s),$$=(s,r)=>[...(r||document).querySelectorAll(s)];
$$(".fold-h").forEach(h=>h.addEventListener("click",()=>{const f=h.parentElement,o=f.dataset.open!=="true";f.dataset.open=o;h.setAttribute("aria-expanded",o);}));
document.addEventListener("click",e=>{const b=e.target.closest("[data-goto]");if(!b)return;const f=document.getElementById(b.dataset.goto);if(!f)return;
 if(f.classList.contains("fold")){f.dataset.open="true";$(".fold-h",f).setAttribute("aria-expanded","true");}f.scrollIntoView({behavior:"smooth",block:"center"});});
$("#expand").addEventListener("click",e=>{const open=e.target.textContent.startsWith("Expand");
 $$(".fold").forEach(f=>{f.dataset.open=open;$(".fold-h",f).setAttribute("aria-expanded",open);});e.target.textContent=open?"Collapse all":"Expand all";});
$("#theme").addEventListener("click",()=>{const r=document.documentElement;
 const dark=r.getAttribute("data-theme")==="dark"||(!r.getAttribute("data-theme")&&matchMedia("(prefers-color-scheme:dark)").matches);r.setAttribute("data-theme",dark?"light":"dark");});
const tip=$("#tip");
document.addEventListener("pointerover",e=>{const t=e.target.closest("[data-t]");if(!t||!t.dataset.t)return;tip.textContent=t.dataset.t;tip.style.opacity="1";});
document.addEventListener("pointermove",e=>{if(tip.style.opacity!=="1")return;const p=12;let x=e.clientX+p,y=e.clientY+p;
 if(x+tip.offsetWidth>innerWidth-8)x=e.clientX-tip.offsetWidth-p;if(y+tip.offsetHeight>innerHeight-8)y=e.clientY-tip.offsetHeight-p;
 tip.style.left=x+"px";tip.style.top=y+"px";});
document.addEventListener("pointerout",e=>{if(e.target.closest("[data-t]"))tip.style.opacity="0";});
</script></body></html>`;
}
