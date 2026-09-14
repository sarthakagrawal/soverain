import { ancestors, appendMoment, changeSet, clone, evaluate, issuesFor, KINDS, newSession, OPERATORS, ports, readGraph, restoreSession, runAction, topological, type Graph, type Kind, type Moment, type Node, type Port, type Result, type Session } from "./engine";

// {<The spatial editor owns one structured program per historical moment.
// Values, explanations, animations, and Renown projections refer to that moment.
// Imported evidence is recomputed; no status is accepted from a file. ^invariant>}
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const e = (value: unknown) => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const initial = JSON.parse($("studio-data").textContent!) as { scenes: { id: string; title: string; summary: string; graph: Graph }[] };
const storagePrefix = "trellis-a6-studio-v1/";
const kindLabels: Record<Kind, string> = { number: "Number", flag: "On / off", compare: "Compare", all: "All required", any: "Any path", not: "Opposite", action: "Action" };
const symbols: Record<Kind, string> = { number: "#", flag: "◉", compare: "◇", all: "∧", any: "∨", not: "¬", action: "▶" };
const portLabels: Record<Port, string> = { left: "first", right: "second", input: "needs", guard: "requires", resource: "uses", amount: "amount" };
const color = (result: Result | undefined) => !result || result.status === "unknown" ? "#a294b6" : result.value === false ? "#c28b54" : typeof result.value === "number" ? "#72a48b" : "#7c9a58";
let importedScenes: {id: string; title: string}[] = [];
try {
  const stored = JSON.parse(localStorage.getItem(`${storagePrefix}imports`) || "[]");
  if (Array.isArray(stored)) importedScenes = stored.filter(item => item && typeof item.id === "string" && /^import-\d+$/.test(item.id) && typeof item.title === "string").map(item => ({id: item.id, title: item.title.slice(0, 100)}));
  if (localStorage.getItem(`${storagePrefix}custom`)) importedScenes.push({id: "custom", title: "My earlier imported graph"});
} catch {}
let sceneId = initial.scenes[0].id;
try { sceneId = localStorage.getItem(`${storagePrefix}current`) || sceneId; } catch {}
let session: Session;
try {
  const stored = localStorage.getItem(`${storagePrefix}${sceneId}`);
  session = stored ? restoreSession(JSON.parse(stored)) : newSession(initial.scenes.find(scene => scene.id === sceneId)?.graph ?? initial.scenes[0].graph);
} catch { session = newSession(initial.scenes[0].graph); sceneId = initial.scenes[0].id; }
let selected: string | null = null;
let focusPath = false, comparing = false;
let connecting: string | null = null;
let camera = { x: 20, y: 20, scale: 1 };
let traceIndex = -1;
let timer: ReturnType<typeof setTimeout> | null = null;
let motion = !matchMedia("(prefers-reduced-motion: reduce)").matches;
try { const savedMotion = localStorage.getItem(`${storagePrefix}motion`); if (savedMotion !== null) motion = savedMotion === "true"; } catch {}
let sourceBase: { moment: string; scene: string } | null = null;
const current = () => session.moments.find(moment => moment.id === session.cursor)!;
const last = () => session.moments.at(-1)!;
const displayingTrace = () => Boolean(current().run && traceIndex >= 0 && traceIndex < current().run!.trace.length);
const graphNow = () => displayingTrace() ? current().run!.before : current().graph;
const evaluationNow = () => displayingTrace() ? current().run!.evaluation : current().evaluation;
const activeResult = () => displayingTrace() ? current().run!.trace[traceIndex] : null;
const actionId = () => graphNow().nodes.find(node => node.id === selected && node.kind === "action")?.id ?? graphNow().nodes.find(node => node.kind === "action")?.id ?? null;

function notice(message: string, error = false) {
  $("notice").textContent = message; $("notice").hidden = !message; $("notice").classList.toggle("error", error);
}
function portable(value: Session) {
  return { format: value.format, cursor: value.cursor, moments: value.moments.map(({ id, tick, parent, kind, label, graph, run }) => ({ id, tick, parent, kind, label, graph, run: run ? { action: run.action } : null })) };
}
function save() {
  try {
    localStorage.setItem(`${storagePrefix}${sceneId}`, JSON.stringify(portable(session)));
    localStorage.setItem(`${storagePrefix}current`, sceneId);
    localStorage.setItem(`${storagePrefix}imports`, JSON.stringify(importedScenes.filter(item => item.id !== "custom")));
    $("save-status").textContent = "Saved on this browser";
  } catch {
    $("save-status").textContent = "Export to keep this notebook";
    notice("Browser storage is unavailable or full. Your changes remain in this tab; use Export to keep them.");
  }
}
function stopTrace(finish = true) { if (timer) clearTimeout(timer); timer = null; if (finish) traceIndex = -1; }
function commit(graph: Graph, kind: Moment["kind"], label: string) {
  try {
    stopTrace(); connecting = null;
    const checked = readGraph(graph);
    if (!topological(checked)) throw new Error("That would create a loop. Keep this requirement path acyclic.");
    session = appendMoment(session, session.cursor, checked, kind, label);
    notice(""); save(); render();
  } catch (error) { notice((error as Error).message, true); render(); }
}
function editNode(id: string, patch: Partial<Node>, kind: "edit" | "input" = "edit", label?: string) {
  if (displayingTrace()) { notice("Finish the trace or choose a timeline moment before editing."); return; }
  const graph = clone(current().graph);
  const node = graph.nodes.find(node => node.id === id);
  if (!node) return;
  Object.assign(node, patch);
  commit(graph, kind, label ?? `Changed ${node.label}`);
}
function select(id: string | null) { selected = id; render(); }
function gotoMoment(id: string) {
  stopTrace(); connecting = null;
  session = { ...session, cursor: id };
  if (!current().graph.nodes.some(node => node.id === selected)) selected = null;
  save(); render();
}
function doRun(id: string | null = actionId()) {
  if (!id) { notice("Add an action and connect its requirement first."); return; }
  if (displayingTrace()) { stopTrace(); render(); return; }
  try {
    const result = runAction(current().graph, id);
    selected = id;
    session = appendMoment(session, session.cursor, result.after, "run", result.admitted ? "Action completed" : "Action waiting", result);
    save(); notice(""); traceIndex = 0; render();
    if (motion) schedule();
  } catch (error) { notice((error as Error).message, true); }
}
function schedule() {
  if (!current().run || !motion) return;
  timer = setTimeout(() => {
    timer = null;
    traceIndex++;
    if (traceIndex >= current().run!.trace.length) { traceIndex = -1; render(); return; }
    render(); schedule();
  }, Number($<HTMLSelectElement>("speed-picker").value));
  $("play-button").textContent = "Ⅱ";
  $("play-button").setAttribute("aria-label", "Pause trace playback");
}
function toggleReplay() {
  if (!current().run) return;
  if (timer) { stopTrace(false); render(); return; }
  if (traceIndex < 0) traceIndex = 0;
  else if (!motion) { traceIndex++; if (traceIndex >= current().run!.trace.length) traceIndex = -1; }
  render(); if (motion && traceIndex >= 0) schedule();
}

function bounds(graph = graphNow()) {
  return { left: Math.min(...graph.nodes.map(node => node.x)) - 25, top: Math.min(...graph.nodes.map(node => node.y)) - 45, right: Math.max(...graph.nodes.map(node => node.x + 222)) + 40, bottom: Math.max(...graph.nodes.map(node => node.y + 164)) + 35 };
}
function updateCamera() {
  $("world").style.transform = `translate(${camera.x}px,${camera.y}px) scale(${camera.scale})`;
  $("zoom-label").textContent = `${Math.round(camera.scale * 100)}%`;
}
function fit(overview = false) {
  const box = $("canvas").getBoundingClientRect(), b = bounds();
  camera.scale = Math.min(1.15, (box.width - 45) / (b.right - b.left), (box.height - 38) / (b.bottom - b.top));
  camera.scale = Math.max(box.width < 600 && !overview ? .7 : .18, camera.scale);
  camera.x = box.width < 600 && !overview ? 25 - b.left * camera.scale : (box.width - (b.right - b.left) * camera.scale) / 2 - b.left * camera.scale;
  camera.y = (box.height - (b.bottom - b.top) * camera.scale) / 2 - b.top * camera.scale;
  updateCamera();
}
function zoom(factor: number) {
  const rect = $("canvas").getBoundingClientRect();
  const previous = camera.scale, next = Math.min(1.7, Math.max(.18, previous * factor));
  camera.x = rect.width / 2 - (rect.width / 2 - camera.x) * next / previous;
  camera.y = rect.height / 2 - (rect.height / 2 - camera.y) * next / previous;
  camera.scale = next; updateCamera();
}
function portY(node: Node, port: Port) { const ps = ports(node); return ps.length === 1 ? 86 : 66 + ps.indexOf(port) * 33; }
function wirePath(from: Node, to: Node, port: Port) {
  const x1 = from.x + 222, y1 = from.y + 87, x2 = to.x, y2 = to.y + portY(to, port) + 7;
  if (["resource", "amount"].includes(port) && x2 - x1 > 400) {
    const route = port === "resource" ? Math.min(from.y, to.y) - 30 : Math.max(from.y + 176, to.y + 185);
    return `M${x1},${y1} C${x1 + 75},${y1} ${x1 + 15},${route} ${x1 + 85},${route} L${x2 - 85},${route} C${x2 - 20},${route} ${x2 - 70},${y2} ${x2},${y2}`;
  }
  const bend = Math.max(55, Math.abs(x2 - x1) * .5);
  return `M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`;
}
function renderWires(graph = graphNow()) {
  const ev = evaluationNow(), active = activeResult();
  const needed = selected && focusPath ? ancestors(graph, selected) : null;
  const parent = session.moments.find(moment => moment.id === current().parent);
  const changes = comparing && parent ? changeSet(parent.graph, graph).wires : [];
  const map = new Map(graph.nodes.map(node => [node.id, node]));
  $("connections").innerHTML = `<defs><marker id="arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0 L7 3.5 L0 7 Z" class="arrow"/></marker></defs>` + graph.wires.map(wire => {
    const from = map.get(wire.from)!, to = map.get(wire.to)!, result = ev.values[from.id];
    const activeWire = active?.wires.includes(wire.id);
    const dim = needed && !(needed.has(wire.from) && needed.has(wire.to));
    const d = wirePath(from, to, wire.port);
    const classes = ["wire-path", ["resource", "amount"].includes(wire.port) ? "secondary-wire" : "", result?.status === "unknown" ? "is-unknown" : result?.value === false ? "is-false" : "", activeWire ? "is-active" : "", needed && !dim ? "in-focus" : "", changes.includes(wire.id) ? "is-changed" : ""].join(" ");
    return `<g class="wire-group ${dim ? "is-dim" : ""}"><path class="${classes}" d="${d}" marker-end="url(#arrow)"/><path class="wire-hit" d="${d}" data-wire="${wire.id}" role="button" tabindex="0" aria-label="Inspect connection: ${e(from.label)} to ${e(to.label)}, ${wire.port}"/></g>`;
  }).join("");
}
function renderNodes() {
  const graph = graphNow(), ev = evaluationNow(), active = activeResult();
  const needed = selected && focusPath ? ancestors(graph, selected) : null;
  const parent = session.moments.find(moment => moment.id === current().parent);
  const changed = comparing && parent ? changeSet(parent.graph, graph).nodes : [];
  $("nodes").innerHTML = graph.nodes.map(node => {
    const result = ev.values[node.id];
    const state = result.status === "unknown" ? "unknown" : result.value === false ? "false" : "true";
    let main = "", foot = "";
    if (node.kind === "number") {
      main = `<input class="node-number" data-number="${node.id}" type="number" min="-1000000" max="1000000" step="1" aria-label="${e(node.label)} value" value="${node.value}" ${displayingTrace() ? "disabled" : ""}><span class="node-unit">${e(node.unit || "")}</span>`;
      foot = "Edit this value";
    } else if (node.kind === "flag") {
      main = `<button class="flag-toggle" data-toggle="${node.id}" aria-label="Toggle ${e(node.label)}" aria-pressed="${node.value}" ${displayingTrace() ? "disabled" : ""}><span class="switch-track" aria-hidden="true"></span><span>${node.value ? "On" : "Off"}</span></button>`;
      foot = "You choose this condition";
    } else if (node.kind === "action") {
      main = `<button class="node-run" data-run="${node.id}" aria-label="Run ${e(node.label)}" ${displayingTrace() ? "disabled" : ""}>▶ <span>${state === "true" ? "Run action" : "Try & see why"}</span></button>`;
      foot = state === "true" ? "✓ Ready in this model" : state === "unknown" ? "? Needs a connection" : "Ⅱ Waiting on a requirement";
    } else {
      const title = state === "unknown" ? "Unresolved" : state === "true" ? "Yes" : "Not yet";
      main = `<span class="node-value" data-value="${state}"><span class="value-symbol">${state === "unknown" ? "?" : state === "true" ? "✓" : "Ⅱ"}</span>${title}</span>`;
      foot = result.reason;
    }
    const inbound = ports(node).map(port => `<button class="port input ${connecting ? "can-connect" : ""}" style="top:${portY(node, port)}px" data-input="${node.id}" data-port="${port}" aria-label="Connect to ${e(node.label)} ${port}"><span class="port-name">${portLabels[port]}</span></button>`).join("");
    const output = node.kind !== "action" ? `<button class="port output" data-output="${node.id}" aria-label="Connect from ${e(node.label)}"></button>` : "";
    return `<div class="graph-node ${node.id === selected ? "is-selected" : ""} ${active?.node === node.id ? "is-active" : ""} ${needed && !needed.has(node.id) ? "is-dim" : ""} ${changed.includes(node.id) ? "is-changed" : ""}" data-node="${node.id}" data-kind="${node.kind}" data-rags="${e(node.rags.join(" "))}" data-state="${state}" style="left:${node.x}px;top:${node.y}px" role="group" aria-label="${e(node.label)}: ${state === "unknown" ? "unresolved" : String(result.value)}"><div class="node-header" data-drag="${node.id}" tabindex="0" role="button" aria-label="Select or move ${e(node.label)}"><span class="node-shape" aria-hidden="true">${symbols[node.kind]}</span><span class="node-type">${kindLabels[node.kind]}</span><span class="node-grip" aria-hidden="true">⠿</span></div><div class="node-label">${e(node.label)}</div><div class="node-main">${main}</div><div class="node-foot">${e(foot)}</div>${inbound}${output}</div>`;
  }).join("");
}
function valueLabel(result: Result | undefined) { return !result || result.status === "unknown" ? "?" : typeof result.value === "boolean" ? result.value ? "✓" : "Ⅱ" : String(result.value); }
function renderInspector() {
  const graph = graphNow(), ev = evaluationNow();
  const node = graph.nodes.find(node => node.id === selected);
  if (!node) {
    $("inspector-body").innerHTML = `<div class="empty-inspector"><div class="welcome-symbol"><span>◉</span><span>→</span><span>◇</span><span>→</span><span>✳</span></div><h2>Your ideas have a place.</h2><p>Every connection says what an action depends on.</p><div class="welcome-list"><div><b>1</b>Change a number or a condition.</div><div><b>2</b>Run it. Watch the path.</div><div><b>3</b>Return to a moment. Try another way.</div></div><div class="inspector-rule"><h3>START WITH A QUESTION</h3><p>What should happen only when these requirements hold?</p><button class="secondary" data-select-action>Find the action ↗</button></div><div class="inspector-rule"><h3>YOUR VISUAL WORKSPACE</h3><p>Nodes stay where you place them. Motion has a pause button. Nothing depends on sound.</p></div></div>`;
    return;
  }
  const result = ev.values[node.id];
  const incoming = graph.wires.filter(wire => wire.to === node.id);
  const historical = current().id !== last().id;
  const locked = displayingTrace();
  const scalar = node.kind === "number" ? `<div class="inline-field"><div><label for="edit-value">Value</label><input id="edit-value" type="number" value="${node.value}" min="-1000000" max="1000000" step="1"></div><div><label for="edit-unit">Unit</label><input id="edit-unit" type="text" value="${e(node.unit ?? "")}" maxlength="24"></div></div>` : node.kind === "flag" ? `<label for="edit-flag">Condition</label><select id="edit-flag"><option value="true" ${node.value ? "selected" : ""}>On</option><option value="false" ${node.value ? "" : "selected"}>Off</option></select>` : node.kind === "compare" ? `<label for="edit-operator">Comparison</label><select id="edit-operator">${Object.entries(OPERATORS).map(([key, symbol]) => `<option value="${key}" ${node.operator === key ? "selected" : ""}>${symbol} ${key === "lte" ? "at most" : key === "lt" ? "less than" : key === "gte" ? "at least" : key === "gt" ? "greater than" : "equal to"}</option>`).join("")}</select>` : node.kind === "all" || node.kind === "any" ? `<label for="edit-rule">Required paths</label><select id="edit-rule"><option value="all" ${node.kind === "all" ? "selected" : ""}>All must hold ∧</option><option value="any" ${node.kind === "any" ? "selected" : ""}>At least one ∨</option></select>` : "";
  const causes = result.parents.map(id => {
    const parent = graph.nodes.find(item => item.id === id)!;
    return `<button class="cause-chip" data-select="${id}"><span>${e(parent.label)}</span><span class="cause-state">${valueLabel(ev.values[id])}</span></button>`;
  }).join("");
  $("inspector-body").innerHTML = `${historical ? `<div class="historical-note">Viewing T${current().tick}. Editing here keeps the later history and creates a new path.</div>` : ""}<div class="eyebrow">${symbols[node.kind]} ${kindLabels[node.kind]}</div><h2>${e(node.label)}</h2><div class="status-box ${result.status === "unknown" ? "unknown" : result.value === false ? "false" : ""}">${e(result.reason)}</div>${locked ? `<p class="trace-note">Showing the recorded inputs for this run.</p><button class="secondary" data-finish-trace>Return to the resulting state</button>` : `<label for="edit-label">Name this idea</label><input id="edit-label" type="text" value="${e(node.label)}" maxlength="80">${scalar}<label for="edit-note">A short note</label><textarea id="edit-note" maxlength="1500">${e(node.note)}</textarea><button class="primary" data-apply-node="${node.id}">Keep this change</button>`}<div class="inspector-rule"><h3>${causes ? "WHAT THIS DEPENDS ON" : "WHERE THIS BEGINS"}</h3>${causes || `<p>${ports(node).length ? "This requirement still needs an input connection." : "This is a direct input. It can change in a later moment."}</p>`}<div class="rag-pills">${node.rags.map(rag => `<span>^${e(rag)}</span>`).join("")}</div></div>${!locked ? `<details><summary>Connections & placement</summary>${incoming.map(wire => `<div class="edge-row"><span>${e(graph.nodes.find(item => item.id === wire.from)!.label)} → ${portLabels[wire.port]}</span><button data-remove-wire="${wire.id}" aria-label="Remove connection from ${e(wire.from)} to ${e(wire.to)} ${wire.port}">×</button></div>`).join("") || "<p>Use an output dot to start a connection.</p>"}<div class="nudge-grid"><button data-nudge="-20,0" aria-label="Move node left">←</button><button data-nudge="0,-20" aria-label="Move node up">↑</button><button data-nudge="0,20" aria-label="Move node down">↓</button><button data-nudge="20,0" aria-label="Move node right">→</button></div><label for="edit-rags">Presentation rags</label><input id="edit-rags" type="text" value="${e(node.rags.join(" "))}"><button class="secondary" data-apply-rags="${node.id}">Keep rags</button><button class="danger-button" data-remove-node="${node.id}">Remove this node</button></details>` : ""}`;
}
function mini(graph: Graph, values: Record<string, Result>) {
  const b = bounds(graph), width = b.right - b.left, height = b.bottom - b.top;
  const sx = (node: Node) => (node.x - b.left + 111) / width * 46 + 1;
  const sy = (node: Node) => (node.y - b.top + 79) / height * 37 + 2;
  const byId = new Map(graph.nodes.map(node => [node.id, node]));
  return `<svg class="moment-mini" viewBox="0 0 48 41" aria-hidden="true">${graph.wires.map(wire => `<line x1="${sx(byId.get(wire.from)!)}" y1="${sy(byId.get(wire.from)!)}" x2="${sx(byId.get(wire.to)!)}" y2="${sy(byId.get(wire.to)!)}" stroke="#b8c6a9" stroke-width=".8"/>`).join("")}${graph.nodes.map(node => `<${node.kind === "number" || node.kind === "flag" ? "circle" : "rect"} ${node.kind === "number" || node.kind === "flag" ? `cx="${sx(node)}" cy="${sy(node)}" r="2.4"` : `x="${sx(node) - 2.5}" y="${sy(node) - 2.5}" width="5" height="5" rx="1"`} fill="${color(values[node.id])}"/>`).join("")}</svg>`;
}
function renderTimeline() {
  const scroll = $("timeline").scrollLeft;
  $("timeline").innerHTML = session.moments.map(moment => `<button class="moment-card ${moment.run && !moment.run.admitted ? "blocked" : ""}" data-moment="${moment.id}" aria-current="${moment.id === session.cursor}" aria-label="Moment ${moment.tick}: ${e(moment.label)}">${mini(moment.graph, moment.evaluation.values)}<span><span class="moment-tick">T${String(moment.tick).padStart(2, "0")}</span><span class="moment-name">${e(moment.label)}</span>${moment.parent && moment.parent !== `m${moment.tick - 1}` ? `<span class="moment-parent">⑂ from ${moment.parent.replace("m", "T")}</span>` : ""}</span></button>`).join("");
  $("timeline").scrollLeft = scroll;
  const range = $<HTMLInputElement>("history-scrubber");
  range.max = String(session.moments.length - 1); range.value = String(current().tick);
  $("moment-label").textContent = `T${String(current().tick).padStart(2, "0")} / T${String(last().tick).padStart(2, "0")}`;
  const moment = current();
  $("history-context").textContent = moment.parent && moment.parent !== `m${moment.tick - 1}` ? `This path began at ${moment.parent.replace("m", "T")}.` : "Every moment keeps its own graph.";
  $<HTMLButtonElement>("previous-button").disabled = current().tick === 0;
  $<HTMLButtonElement>("next-button").disabled = current().tick === last().tick;
  $<HTMLButtonElement>("play-button").disabled = !current().run;
  $("play-button").textContent = timer ? "Ⅱ" : !motion && traceIndex >= 0 ? "▹│" : "▷";
  $("play-button").setAttribute("aria-label", timer ? "Pause trace playback" : !motion && traceIndex >= 0 ? "Next recorded check" : "Replay selected run");
}
function explain() {
  const moment = current(), result = activeResult();
  const graph = graphNow();
  $("view-caption").textContent = displayingTrace() ? `Recorded path · check ${traceIndex + 1} of ${moment.run!.trace.length}` : moment.id === last().id ? `Live scene · T${moment.tick}` : `Earlier scene · T${moment.tick}`;
  if (result) {
    $("explanation-eyebrow").textContent = `TRACE PLAYBACK / ${traceIndex + 1} OF ${moment.run!.trace.length}`;
    $("explanation-title").textContent = graph.nodes.find(node => node.id === result.node)!.label;
    $("explanation-detail").textContent = result.reason;
    $("explanation-icon").textContent = result.status === "unknown" ? "?" : result.value === false ? "Ⅱ" : "✓";
  } else if (moment.run) {
    $("explanation-eyebrow").textContent = moment.run.admitted ? "ACTION COMPLETED / LOCAL STATE CHANGED" : "ACTION WAITING / STATE PRESERVED";
    $("explanation-title").textContent = moment.run.reason;
    $("explanation-detail").textContent = moment.run.admitted ? "Replay the path to inspect the checks that admitted this moment." : "Follow the highlighted requirements, change an input, then try again.";
    $("explanation-icon").textContent = moment.run.admitted ? "✓" : "Ⅱ";
  } else if (comparing && moment.parent) {
    const before = session.moments.find(item => item.id === moment.parent)!;
    const changes = changeSet(before.graph, graph);
    const outcomes = graph.nodes.filter(node => JSON.stringify(before.evaluation.values[node.id]?.value) !== JSON.stringify(moment.evaluation.values[node.id]?.value));
    $("explanation-eyebrow").textContent = `COMPARE / ${moment.parent.replace("m", "T")} → T${moment.tick}`;
    $("explanation-title").textContent = `${changes.nodes.length} nodes changed · ${outcomes.length} values changed`;
    $("explanation-detail").textContent = outcomes.map(node => `${node.label}: ${valueLabel(before.evaluation.values[node.id])} → ${valueLabel(moment.evaluation.values[node.id])}`).join(" · ") || "The graph structure, layout, or description changed; the computed values stayed the same.";
    $("explanation-icon").textContent = "⑂";
  } else {
    const issues = moment.evaluation.issues;
    $("explanation-eyebrow").textContent = issues.length ? "ROOM TO COMPLETE THE IDEA" : "FOLLOW THE RELATIONSHIPS";
    $("explanation-title").textContent = issues.length ? `${issues.length} ${issues.length === 1 ? "connection needs" : "connections need"} attention.` : "A requirement graph that runs.";
    $("explanation-detail").textContent = issues[0]?.message ?? "Change a value, follow an arrow, or run the scene.";
    $("explanation-icon").textContent = issues.length ? "?" : "✳";
  }
}
function render() {
  $("scene-title").textContent = current().graph.title;
  $("focus-button").setAttribute("aria-pressed", String(focusPath));
  $("compare-button").setAttribute("aria-pressed", String(comparing));
  document.body.classList.toggle("no-motion", !motion);
  $<HTMLInputElement>("motion-toggle").checked = motion;
  $("connect-hint").hidden = !connecting;
  if (connecting) $("connect-hint").textContent = `Connect ${graphNow().nodes.find(node => node.id === connecting)?.label} to an input dot. Esc cancels.`;
  $("run-button").innerHTML = displayingTrace() ? "■ Finish trace" : "<span aria-hidden=\"true\">▶</span> Run & trace";
  renderWires(); renderNodes(); renderInspector(); renderTimeline(); explain(); updateCamera();
}

function connect(to: string, port: Port) {
  if (!connecting || displayingTrace()) return;
  const graph = clone(current().graph);
  const from = graph.nodes.find(node => node.id === connecting)!, target = graph.nodes.find(node => node.id === to)!;
  const multiple = ["all", "any"].includes(target.kind) && port === "input";
  if (!multiple) graph.wires = graph.wires.filter(wire => wire.to !== to || wire.port !== port);
  const id = `w-${session.moments.length}-${graph.wires.length}`;
  graph.wires.push({ id, from: from.id, to, port });
  try {
    const checked = readGraph(graph);
    const problems = issuesFor(checked).filter(issue => issue.node === null || issue.node === to && !issue.message.startsWith("Connect "));
    if (problems.length) throw new Error(problems[0].message);
    commit(checked, "edit", "Connected two ideas"); selected = to; render();
  } catch (error) { notice((error as Error).message, true); }
}
function add(kind: Kind) {
  const graph = clone(current().graph);
  let n = graph.nodes.length + 1;
  while (graph.nodes.some(node => node.id === `idea-${n}`)) n++;
  const node: Node = { id: `idea-${n}`, label: kindLabels[kind], kind, note: "", rags: kind === "compare" ? ["constraint"] : [], x: 440, y: 400 };
  if (kind === "number") { node.value = 1; node.unit = ""; }
  if (kind === "flag") node.value = true;
  if (kind === "compare") node.operator = "lte";
  if (kind === "action") node.effect = "signal";
  graph.nodes.push(node); selected = node.id;
  commit(graph, "edit", `Added ${kindLabels[kind]}`);
  $<HTMLDialogElement>("add-dialog").close(); fit();
}
function applyNode(id: string) {
  const node = current().graph.nodes.find(node => node.id === id)!;
  const patch: Partial<Node> = { label: $<HTMLInputElement>("edit-label").value, note: $<HTMLTextAreaElement>("edit-note").value.replace(/\r\n?/g, "\n").trim() };
  if (node.kind === "number") { patch.value = $<HTMLInputElement>("edit-value").valueAsNumber; patch.unit = $<HTMLInputElement>("edit-unit").value; }
  if (node.kind === "flag") patch.value = $<HTMLSelectElement>("edit-flag").value === "true";
  if (node.kind === "compare") patch.operator = $<HTMLSelectElement>("edit-operator").value as Node["operator"];
  if (node.kind === "all" || node.kind === "any") patch.kind = $<HTMLSelectElement>("edit-rule").value as Kind;
  editNode(id, patch);
}
function nudge(dx: number, dy: number) {
  const node = current().graph.nodes.find(node => node.id === selected);
  if (node) editNode(node.id, { x: Math.max(0, Math.min(3000, node.x + dx)), y: Math.max(0, Math.min(2400, node.y + dy)) }, "edit", "Moved an idea");
}

$("nodes").addEventListener("change", event => {
  const input = event.target as HTMLInputElement;
  if (input.dataset.number) editNode(input.dataset.number, { value: input.valueAsNumber }, "input", `Changed ${current().graph.nodes.find(node => node.id === input.dataset.number)!.label}`);
});
document.addEventListener("click", event => {
  const target = event.target as HTMLElement;
  const close = target.closest<HTMLElement>("[data-close]"); if (close) { $<HTMLDialogElement>(close.dataset.close!).close(); return; }
  const run = target.closest<HTMLElement>("[data-run]"); if (run) { doRun(run.dataset.run); return; }
  const flag = target.closest<HTMLElement>("[data-toggle]"); if (flag) { const node = current().graph.nodes.find(node => node.id === flag.dataset.toggle)!; editNode(node.id, { value: !node.value }, "input", `${node.label} ${node.value ? "off" : "on"}`); return; }
  const output = target.closest<HTMLElement>("[data-output]"); if (output) { if (!displayingTrace()) { connecting = output.dataset.output!; render(); } return; }
  const input = target.closest<HTMLElement>("[data-input]"); if (input) { connect(input.dataset.input!, input.dataset.port as Port); return; }
  const moment = target.closest<HTMLElement>("[data-moment]"); if (moment) { gotoMoment(moment.dataset.moment!); return; }
  const addNode = target.closest<HTMLElement>("[data-add-kind]"); if (addNode) { add(addNode.dataset.addKind as Kind); return; }
  const selectNode = target.closest<HTMLElement>("[data-select]"); if (selectNode) { select(selectNode.dataset.select!); return; }
  if (target.closest("[data-select-action]")) { select(actionId()); return; }
  if (target.closest("[data-finish-trace]")) { stopTrace(); render(); return; }
  const apply = target.closest<HTMLElement>("[data-apply-node]"); if (apply) { applyNode(apply.dataset.applyNode!); return; }
  const rags = target.closest<HTMLElement>("[data-apply-rags]"); if (rags) { editNode(rags.dataset.applyRags!, { rags: $<HTMLInputElement>("edit-rags").value.trim().split(/\s+/).filter(Boolean).map(value => value.replace(/^\^/, "")) }); return; }
  const removeWire = target.closest<HTMLElement>("[data-remove-wire]"); if (removeWire) { const graph = clone(current().graph); graph.wires = graph.wires.filter(wire => wire.id !== removeWire.dataset.removeWire); commit(graph, "edit", "Removed a connection"); return; }
  const removeNode = target.closest<HTMLElement>("[data-remove-node]"); if (removeNode) { const graph = clone(current().graph); const id = removeNode.dataset.removeNode; graph.nodes = graph.nodes.filter(node => node.id !== id); graph.wires = graph.wires.filter(wire => wire.from !== id && wire.to !== id); selected = null; commit(graph, "edit", "Removed an idea"); return; }
  const move = target.closest<HTMLElement>("[data-nudge]"); if (move) { const [x, y] = move.dataset.nudge!.split(",").map(Number); nudge(x, y); return; }
  const wire = target.closest<HTMLElement>("[data-wire]"); if (wire) { select(graphNow().wires.find(item => item.id === wire.dataset.wire)!.to); return; }
  const node = target.closest<HTMLElement>("[data-node]"); if (node && !target.closest("input,button,select")) select(node.dataset.node!);
});

let drag: { id: string | null; startX: number; startY: number; x: number; y: number; moved: boolean; capture: HTMLElement } | null = null;
let suppressClick = false;
$("canvas").addEventListener("pointerdown", event => {
  if (event.button !== 0 || (event.target as HTMLElement).closest("input,button,.port,.wire-hit")) return;
  const header = (event.target as HTMLElement).closest<HTMLElement>("[data-drag]");
  const id = header?.dataset.drag ?? null;
  if (id && displayingTrace()) return;
  const node = id ? current().graph.nodes.find(item => item.id === id)! : null;
  const capture = $("canvas");
  drag = { id, startX: event.clientX, startY: event.clientY, x: node?.x ?? camera.x, y: node?.y ?? camera.y, moved: false, capture };
  capture.setPointerCapture(event.pointerId);
});
$("canvas").addEventListener("pointermove", event => {
  if (!drag) return;
  const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY;
  if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true;
  if (!drag.moved) return;
  if (drag.id) {
    const graph = clone(current().graph), node = graph.nodes.find(item => item.id === drag!.id)!;
    node.x = Math.max(0, Math.min(3000, Math.round(drag.x + dx / camera.scale)));
    node.y = Math.max(0, Math.min(2400, Math.round(drag.y + dy / camera.scale)));
    const element = document.querySelector<HTMLElement>(`[data-node="${node.id}"]`)!;
    element.style.left = `${node.x}px`; element.style.top = `${node.y}px`; renderWires(graph);
  } else { camera.x = drag.x + dx; camera.y = drag.y + dy; updateCamera(); }
});
$("canvas").addEventListener("pointerup", event => {
  if (!drag) return;
  const previous = drag; drag = null;
  if (previous.capture.hasPointerCapture(event.pointerId)) previous.capture.releasePointerCapture(event.pointerId);
  suppressClick = previous.moved;
  if (previous.id && previous.moved) {
    selected = previous.id;
    editNode(previous.id, { x: Math.max(0, Math.min(3000, Math.round(previous.x + (event.clientX - previous.startX) / camera.scale))), y: Math.max(0, Math.min(2400, Math.round(previous.y + (event.clientY - previous.startY) / camera.scale))) }, "edit", "Moved an idea");
  } else if (previous.id) select(previous.id);
});
$("canvas").addEventListener("pointercancel", () => { drag = null; render(); });
$("canvas").addEventListener("click", event => { if (suppressClick) { event.stopPropagation(); suppressClick = false; } }, true);
$("canvas").addEventListener("wheel", event => {
  if (!event.ctrlKey && !event.metaKey) return;
  event.preventDefault(); zoom(event.deltaY < 0 ? 1.08 : 1 / 1.08);
}, { passive: false });
document.addEventListener("keydown", event => {
  const target = event.target as HTMLElement;
  if (target.closest("input,textarea,select,dialog")) return;
  if (event.key === "Escape") { connecting = null; stopTrace(); render(); }
  const header = target.closest<HTMLElement>("[data-drag]");
  if (header) {
    selected = header.dataset.drag!;
    if (event.key === "Enter") { event.preventDefault(); render(); return; }
    const move: Record<string, [number, number]> = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] };
    if (move[event.key]) { event.preventDefault(); nudge(...move[event.key]); document.querySelector<HTMLElement>(`[data-drag="${selected}"]`)?.focus(); }
  } else if (target.closest(".wire-hit") && event.key === "Enter") target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
});

$("run-button").addEventListener("click", () => doRun());
$("play-button").addEventListener("click", toggleReplay);
$("previous-button").addEventListener("click", () => gotoMoment(session.moments[Math.max(0, current().tick - 1)].id));
$("next-button").addEventListener("click", () => gotoMoment(session.moments[Math.min(last().tick, current().tick + 1)].id));
$("history-scrubber").addEventListener("input", () => gotoMoment(session.moments[Number($<HTMLInputElement>("history-scrubber").value)].id));
$("branch-button").addEventListener("click", () => commit(current().graph, "branch", `New path from T${current().tick}`));
$("compare-button").addEventListener("click", () => { comparing = !comparing; render(); });
$("focus-button").addEventListener("click", () => { if (!selected) selected = actionId(); focusPath = !focusPath; render(); });
$("fit-button").addEventListener("click", () => fit(true));
for (const [id, dx, dy] of [["pan-left", 180, 0], ["pan-right", -180, 0], ["pan-up", 0, 140], ["pan-down", 0, -140]] as const) { $(id).addEventListener("click", () => { camera.x += dx; camera.y += dy; updateCamera(); }); }
$("zoom-in").addEventListener("click", () => zoom(1.18));
$("zoom-out").addEventListener("click", () => zoom(1 / 1.18));
$("deselect-button").addEventListener("click", () => select(null));
$("motion-toggle").addEventListener("change", () => { motion = $<HTMLInputElement>("motion-toggle").checked; if (!motion) stopTrace(false); try { localStorage.setItem(`${storagePrefix}motion`, String(motion)); } catch {} render(); });
$("speed-picker").addEventListener("change", () => { if (timer) { stopTrace(false); schedule(); } });
$("explain-button").addEventListener("click", () => { selected = actionId(); focusPath = true; render(); });
$("add-button").addEventListener("click", () => { stopTrace(); render(); $<HTMLDialogElement>("add-dialog").showModal(); });
$("help-button").addEventListener("click", () => $<HTMLDialogElement>("help-dialog").showModal());
$("help-done").addEventListener("click", () => $<HTMLDialogElement>("help-dialog").close());
$("node-library").innerHTML = KINDS.map(kind => `<button class="library-item" data-add-kind="${kind}"><span class="library-symbol">${symbols[kind]}</span><span><strong>${kindLabels[kind]}</strong><small>${{ number: "A visible quantity", flag: "A condition you choose", compare: "Compare two quantities", all: "Every connected condition", any: "One or more connected paths", not: "Reverse a condition", action: "A visible local signal" }[kind]}</small></span></button>`).join("");

function fillScenes() {
  $<HTMLSelectElement>("scene-picker").innerHTML = initial.scenes.map(scene => `<option value="${scene.id}">${e(scene.title)}</option>`).join("") + importedScenes.map(scene => `<option value="${e(scene.id)}">${e(scene.title)} · ${e(scene.id.replace("import-", "import "))}</option>`).join("");
  $<HTMLSelectElement>("scene-picker").value = sceneId;
}
$("scene-picker").addEventListener("change", () => {
  save(); stopTrace(); selected = null; connecting = null;
  sceneId = $<HTMLSelectElement>("scene-picker").value;
  const seed = initial.scenes.find(scene => scene.id === sceneId)?.graph ?? initial.scenes[0].graph;
  try { const stored = localStorage.getItem(`${storagePrefix}${sceneId}`); session = stored ? restoreSession(JSON.parse(stored)) : newSession(seed); }
  catch { session = newSession(seed); notice("The saved scene could not be loaded; its original example is open.", true); }
  save(); render(); fit();
});
function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a"); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
$("export-button").addEventListener("click", () => download("trellis-notebook.json", JSON.stringify(portable(session), null, 2), "application/json"));
async function api(path: string, body: unknown) {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "X-Trellis-Editor": "1" }, body: JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "The canonical Renown adapter could not complete this operation.");
  return result;
}
$("source-button").addEventListener("click", async () => {
  stopTrace(); render();
  sourceBase = { moment: session.cursor, scene: sceneId };
  const base = sourceBase;
  $<HTMLDialogElement>("source-dialog").showModal();
  $("source-status").textContent = "Preparing the canonical projection…";
  $<HTMLTextAreaElement>("source-text").value = "";
  $<HTMLButtonElement>("apply-source").disabled = true;
  try {
    const result = await api("/api/project", { graph: current().graph });
    if (sourceBase !== base) return;
    $<HTMLTextAreaElement>("source-text").value = result.source;
    $("source-status").textContent = `${result.grammar} · canonical parse checked · source ${result.sha256.slice(0, 12)} · T${current().tick}`;
    $<HTMLButtonElement>("apply-source").disabled = false;
  } catch (error) { $("source-status").textContent = `Renown source needs the local studio server. ${(error as Error).message}`; }
});
$("apply-source").addEventListener("click", async () => {
  const base = sourceBase;
  $<HTMLButtonElement>("apply-source").disabled = true;
  try {
    const result = await api("/api/parse", { source: $<HTMLTextAreaElement>("source-text").value });
    if (!base || base.scene !== sceneId || base.moment !== session.cursor) throw new Error("The scene changed while this source was open. Reopen Renown for the current moment.");
    if (!topological(result.graph)) throw new Error("This source creates a loop. The pilot accepts acyclic requirement graphs.");
    commit(result.graph, "edit", "Applied Renown changes");
    $<HTMLDialogElement>("source-dialog").close(); fit();
  } catch (error) { $("source-status").textContent = (error as Error).message; }
  finally { $<HTMLButtonElement>("apply-source").disabled = false; }
});
$("download-renown").addEventListener("click", () => { const source = $<HTMLTextAreaElement>("source-text").value; if (source) download("trellis-program.rn", source, "text/plain;charset=utf-8"); });
$("import-button").addEventListener("click", () => $<HTMLInputElement>("file-input").click());
$("file-input").addEventListener("change", async () => {
  const input = $<HTMLInputElement>("file-input"), file = input.files?.[0];
  if (!file) return;
  try {
    if (file.size > 24_000_000) throw new Error("Import a notebook smaller than 24 MB.");
    const source = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    const imported = file.name.toLowerCase().endsWith(".rn") ? newSession(readGraph((await api("/api/parse", { source })).graph)) : restoreSession(JSON.parse(source));
    if (!topological(imported.moments.find(moment => moment.id === imported.cursor)!.graph)) throw new Error("The selected graph has a loop.");
    save(); stopTrace(); session = imported;
    let serial = 1; while (importedScenes.some(scene => scene.id === `import-${serial}`)) serial++;
    sceneId = `import-${serial}`; importedScenes.push({id: sceneId, title: current().graph.title});
    selected = null; connecting = null;
    fillScenes(); save(); notice("Opened as a new notebook. Your earlier notebooks are still saved."); render(); fit();
  } catch (error) { notice((error as Error).message, true); }
  finally { input.value = ""; }
});
fillScenes(); render(); fit(); save();
let width = $("canvas").clientWidth;
new ResizeObserver(() => { const next = $("canvas").clientWidth; if (Math.abs(next - width) > 30) { width = next; fit(); } }).observe($("canvas"));
