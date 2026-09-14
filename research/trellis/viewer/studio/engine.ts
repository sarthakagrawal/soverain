// {<A6 pilot: a finite typed requirement graph with explicit, local model effects.
// This code is a research interpreter, not the canonical Renown or Athena engine.
// Its traces report executed checks; none are Lean proof receipts. ^scope>}

export type Kind = "number" | "flag" | "compare" | "all" | "any" | "not" | "action";
export type Port = "left" | "right" | "input" | "guard" | "resource" | "amount";
export type Operator = "lte" | "lt" | "gte" | "gt" | "eq";
export interface Node {
  id: string; label: string; note: string; kind: Kind; x: number; y: number; rags: string[];
  value?: number | boolean; unit?: string; operator?: Operator; effect?: "consume" | "signal";
}
export interface Wire { id: string; from: string; to: string; port: Port }
export interface Graph { format: "trellis-a6/1"; title: string; nodes: Node[]; wires: Wire[] }
export interface Issue { node: string | null; message: string }
export interface Result {
  node: string; value: number | boolean | null; status: "known" | "unknown";
  reason: string; parents: string[]; wires: string[]; blockers: string[];
}
export interface Evaluation { values: Record<string, Result>; order: string[]; issues: Issue[] }
export interface Run {
  action: string; admitted: boolean; before: Graph; after: Graph;
  evaluation: Evaluation; trace: Result[]; changed: string[]; reason: string;
}
export const KINDS: Kind[] = ["number", "flag", "compare", "all", "any", "not", "action"];
export const PORTS: Port[] = ["left", "right", "input", "guard", "resource", "amount"];
export const OPERATORS: Record<Operator, string> = { lte: "≤", lt: "<", gte: "≥", gt: ">", eq: "=" };
const cmp = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const idPattern = /^[a-z][a-z0-9-]{0,63}$/;
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
function keys(value: Record<string, unknown>, allowed: string[]) {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new Error(`Unsupported field: ${key}`);
}
function text(value: unknown, label: string, length: number, empty = false): string {
  if (typeof value !== "string" || value.length > length || (!empty && !value.trim())) throw new Error(`Invalid ${label}.`);
  return value;
}
const finiteInteger = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && Math.abs(value) <= 1_000_000;

export function readGraph(input: unknown): Graph {
  if (!object(input)) throw new Error("A graph must be an object.");
  keys(input, ["format", "title", "nodes", "wires"]);
  if (input.format !== "trellis-a6/1") throw new Error("Unsupported graph format.");
  const title = text(input.title, "graph title", 100);
  if (!Array.isArray(input.nodes) || input.nodes.length < 1 || input.nodes.length > 64) throw new Error("Use between 1 and 64 nodes.");
  if (!Array.isArray(input.wires) || input.wires.length > 192) throw new Error("Use at most 192 connections.");
  const seen = new Set<string>();
  const nodes: Node[] = input.nodes.map(value => {
    if (!object(value)) throw new Error("Invalid node.");
    keys(value, ["id", "label", "note", "kind", "x", "y", "rags", "value", "unit", "operator", "effect"]);
    const id = text(value.id, "node identity", 64);
    if (!idPattern.test(id) || seen.has(id)) throw new Error(`Invalid or duplicate node: ${id}`);
    seen.add(id);
    if (!KINDS.includes(value.kind as Kind)) throw new Error(`Unknown node kind: ${value.kind}`);
    if (!Array.isArray(value.rags) || value.rags.length > 12 || value.rags.some(rag => typeof rag !== "string" || !/^[A-Za-z]+(?:[-_][A-Za-z0-9]+)*$/.test(rag) || rag.length > 64)) throw new Error(`Invalid rags on ${id}.`);
    if (value.rags.some(rag => [...KINDS, "trellis-node", "trellis-wire", "trellis-program"].includes(rag))) throw new Error("Presentation rags cannot redefine the operator binding.");
    if (!finiteInteger(value.x) || !finiteInteger(value.y) || value.x < 0 || value.y < 0 || value.x > 3000 || value.y > 2400) throw new Error(`Position is outside the canvas: ${id}`);
    const node: Node = { id, label: text(value.label, "node label", 80), note: text(value.note ?? "", "node note", 1500, true), kind: value.kind as Kind, x: value.x, y: value.y, rags: [...new Set(value.rags as string[])].sort(cmp) };
    if (node.note !== node.note.trim() || node.note.includes("\r") || /^\s*(?:`{3}|~{3})/m.test(node.note)) throw new Error("Use a plain note without code fences or surrounding blank space.");
    if (node.kind === "number") {
      if (!finiteInteger(value.value)) throw new Error(`Use a whole number from -1000000 to 1000000 for ${id}.`);
      node.value = value.value; node.unit = text(value.unit ?? "", "unit", 24, true);
    } else if (node.kind === "flag") {
      if (typeof value.value !== "boolean") throw new Error(`Use an on/off value for ${id}.`);
      node.value = value.value;
    } else if (node.kind === "compare") {
      if (!Object.hasOwn(OPERATORS, value.operator as string)) throw new Error(`Choose a comparison for ${id}.`);
      node.operator = value.operator as Operator;
    } else if (node.kind === "action") {
      if (value.effect !== "consume" && value.effect !== "signal") throw new Error(`Choose a local action for ${id}.`);
      node.effect = value.effect;
    }
    for (const key of ["value", "unit", "operator", "effect"] as const) {
      if (key in value && !(key in node)) throw new Error(`${key} does not apply to ${node.kind}.`);
    }
    return node;
  });
  const wireIds = new Set<string>();
  const triples = new Set<string>();
  const wires: Wire[] = input.wires.map(value => {
    if (!object(value)) throw new Error("Invalid connection.");
    keys(value, ["id", "from", "to", "port"]);
    const id = text(value.id, "connection identity", 64);
    if (!idPattern.test(id) || wireIds.has(id)) throw new Error("Connection identities must be unique.");
    wireIds.add(id);
    if (!seen.has(value.from as string) || !seen.has(value.to as string) || !PORTS.includes(value.port as Port)) throw new Error(`Connection ${id} has an unknown endpoint or port.`);
    const triple = `${value.from}:${value.to}:${value.port}`;
    if (triples.has(triple)) throw new Error("This connection already exists.");
    triples.add(triple);
    return { id, from: value.from as string, to: value.to as string, port: value.port as Port };
  });
  return { format: "trellis-a6/1", title, nodes, wires };
}

export function ports(node: Node): Port[] {
  if (node.kind === "compare") return ["left", "right"];
  if (["all", "any", "not"].includes(node.kind)) return ["input"];
  if (node.kind === "action") return node.effect === "consume" ? ["guard", "resource", "amount"] : ["guard"];
  return [];
}
export function topological(graph: Graph): string[] | null {
  const remaining = new Set(graph.nodes.map(node => node.id));
  const order: string[] = [];
  while (remaining.size) {
    const ready = [...remaining].filter(id => !graph.wires.some(wire => wire.to === id && remaining.has(wire.from))).sort(cmp);
    if (!ready.length) return null;
    ready.forEach(id => { remaining.delete(id); order.push(id); });
  }
  return order;
}
export function issuesFor(graph: Graph): Issue[] {
  const issues: Issue[] = [];
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  if (!topological(graph)) issues.push({ node: null, message: "This connection creates a loop. Use the timeline for state changes; the pilot accepts acyclic requirement graphs." });
  for (const node of graph.nodes) {
    const incoming = graph.wires.filter(wire => wire.to === node.id);
    const allowed = ports(node);
    for (const port of allowed) {
      const count = incoming.filter(wire => wire.port === port).length;
      if (!count) issues.push({ node: node.id, message: `Connect ${port} to ${node.label}.` });
      if (count > 1 && !(["all", "any"].includes(node.kind) && port === "input")) issues.push({ node: node.id, message: `${node.label} needs exactly one ${port} connection.` });
    }
    for (const wire of incoming) {
      if (!allowed.includes(wire.port)) issues.push({ node: node.id, message: `${node.label} has no ${wire.port} port.` });
      const from = nodes.get(wire.from)!;
      const numeric = ["left", "right", "resource", "amount"].includes(wire.port);
      if (numeric ? from.kind !== "number" : !["flag", "compare", "all", "any", "not"].includes(from.kind)) issues.push({ node: node.id, message: `${wire.port} needs ${numeric ? "a number" : "a condition"}, not ${from.label}.` });
    }
    const numericInputs = incoming.filter(wire => ["left", "right", "resource", "amount"].includes(wire.port)).map(wire => nodes.get(wire.from)!);
    if (numericInputs.length === 2 && (numericInputs[0].unit ?? "") !== (numericInputs[1].unit ?? "")) issues.push({ node: node.id, message: `Use the same units on both inputs to ${node.label}.` });
  }
  return issues;
}

export function evaluate(graph: Graph): Evaluation {
  const issues = issuesFor(graph);
  const order = topological(graph) ?? graph.nodes.map(node => node.id).sort(cmp);
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const values: Record<string, Result> = {};
  for (const id of order) {
    const node = nodes.get(id)!;
    const incoming = graph.wires.filter(wire => wire.to === id).sort((a, b) => cmp(a.port, b.port) || cmp(a.from, b.from));
    const parents = incoming.map(wire => wire.from);
    const ownIssues = issues.filter(issue => issue.node === id || issue.node === null);
    const result: Result = { node: id, status: "known", value: null, reason: "", parents, wires: incoming.map(wire => wire.id), blockers: [] };
    values[id] = result;
    if (ownIssues.length) { result.status = "unknown"; result.reason = ownIssues[0].message; result.blockers = [id]; continue; }
    const dependencies = parents.map(parent => values[parent]);
    if (dependencies.some(value => !value || value.status === "unknown")) {
      result.status = "unknown"; result.reason = "An input still needs a connection or a valid value.";
      result.blockers = [...new Set(dependencies.flatMap(value => value?.blockers ?? []))]; continue;
    }
    const at = (port: Port) => values[incoming.find(wire => wire.port === port)!.from].value;
    if (node.kind === "number" || node.kind === "flag") {
      result.value = node.value!;
      result.reason = `${node.label}: ${typeof node.value === "boolean" ? node.value ? "on" : "off" : `${node.value}${node.unit ? ` ${node.unit}` : ""}`}.`;
    } else if (node.kind === "compare") {
      const left = at("left") as number, right = at("right") as number;
      const op = node.operator!;
      result.value = op === "lte" ? left <= right : op === "lt" ? left < right : op === "gte" ? left >= right : op === "gt" ? left > right : left === right;
      result.reason = `${left} ${OPERATORS[op]} ${right} → ${result.value ? "yes" : "no"}.`;
    } else if (node.kind === "all" || node.kind === "any") {
      const passed = dependencies.filter(value => value.value === true).length;
      result.value = node.kind === "all" ? passed === dependencies.length : passed > 0;
      result.reason = node.kind === "all" ? `${passed} of ${dependencies.length} requirements hold.` : `${passed} of ${dependencies.length} alternatives hold.`;
    } else if (node.kind === "not") {
      result.value = at("input") === false; result.reason = `The input is ${at("input") ? "on" : "off"}; its opposite is ${result.value ? "on" : "off"}.`;
    } else {
      result.value = at("guard") === true;
      result.reason = result.value ? "Its requirement holds. Ready for a local run." : "Its requirement does not hold. This action will wait.";
      if (node.effect === "consume" && result.value) {
        const resource = at("resource") as number, amount = at("amount") as number;
        if (amount <= 0 || resource < amount) { result.value = false; result.reason = amount <= 0 ? "The amount must be greater than zero." : `Needs ${amount}; only ${resource} available.`; }
      }
    }
    if (result.value === false) {
      result.blockers = node.kind === "all" || node.kind === "any" || node.kind === "action" ? [...new Set(dependencies.filter(value => value.value === false).flatMap(value => value.blockers.length ? value.blockers : [value.node]))] : [id];
      if (!result.blockers.length) result.blockers = [id];
    }
  }
  return { values, order, issues };
}

export function ancestors(graph: Graph, id: string): Set<string> {
  const result = new Set<string>();
  function visit(node: string) { if (result.has(node)) return; result.add(node); graph.wires.filter(wire => wire.to === node).forEach(wire => visit(wire.from)); }
  visit(id); return result;
}
export function descendants(graph: Graph, id: string): Set<string> {
  const result = new Set<string>();
  function visit(node: string) { if (result.has(node)) return; result.add(node); graph.wires.filter(wire => wire.from === node).forEach(wire => visit(wire.to)); }
  visit(id); return result;
}

export function runAction(input: Graph, actionId: string): Run {
  const graph = readGraph(input);
  const action = graph.nodes.find(node => node.id === actionId && node.kind === "action");
  if (!action) throw new Error("Choose an action node to run.");
  // {<Evaluation and the modeled mutation occur in one synchronous transition.
  // Earlier displayed readiness is never accepted as authority. ^invariant>}
  const evaluation = evaluate(graph);
  const result = evaluation.values[actionId];
  const admitted = result.status === "known" && result.value === true;
  const after = clone(graph);
  const changed: string[] = [];
  let reason = result.reason;
  if (admitted && action.effect === "consume") {
    const resource = graph.wires.find(wire => wire.to === action.id && wire.port === "resource")!.from;
    const amount = graph.wires.find(wire => wire.to === action.id && wire.port === "amount")!.from;
    const target = after.nodes.find(node => node.id === resource)!;
    const old = target.value as number;
    target.value = old - (evaluation.values[amount].value as number);
    changed.push(resource);
    reason = `${action.label}: ${old} → ${target.value}${target.unit ? ` ${target.unit}` : ""}.`;
  } else if (admitted) reason = `${action.label} produced a local signal. No external system was called.`;
  const needed = ancestors(graph, actionId);
  return { action: actionId, admitted, before: graph, after, evaluation, trace: evaluation.order.filter(id => needed.has(id)).map(id => evaluation.values[id]), changed, reason };
}

export interface Moment {
  id: string; tick: number; parent: string | null; kind: "start" | "edit" | "input" | "run" | "branch";
  label: string; graph: Graph; evaluation: Evaluation; run: Run | null;
}
export interface Session { format: "trellis-session/1"; moments: Moment[]; cursor: string }
export function newSession(graph: Graph): Session {
  const checked = readGraph(graph);
  return { format: "trellis-session/1", cursor: "m0", moments: [{ id: "m0", tick: 0, parent: null, kind: "start", label: "Starting scene", graph: checked, evaluation: evaluate(checked), run: null }] };
}
export function appendMoment(session: Session, parent: string, graph: Graph, kind: Moment["kind"], label: string, run: Run | null = null): Session {
  if (!session.moments.some(moment => moment.id === parent)) throw new Error("Unknown history point.");
  if (session.moments.length >= 240) throw new Error("This notebook has 240 moments. Export it, then start a new scene.");
  const checked = readGraph(graph);
  const tick = session.moments.length;
  const moment: Moment = { id: `m${tick}`, tick, parent, kind, label: label.slice(0, 160), graph: checked, evaluation: evaluate(checked), run: run ? clone(run) : null };
  return { format: "trellis-session/1", moments: [...session.moments, moment], cursor: moment.id };
}
export function changeSet(before: Graph, after: Graph): { nodes: string[]; wires: string[] } {
  const byId = new Map(before.nodes.map(node => [node.id, node]));
  const next = new Map(after.nodes.map(node => [node.id, node]));
  const nodes = [...new Set([...byId.keys(), ...next.keys()])].filter(id => JSON.stringify(byId.get(id)) !== JSON.stringify(next.get(id)));
  const oldWires = new Map(before.wires.map(wire => [wire.id, wire]));
  const nextWires = new Map(after.wires.map(wire => [wire.id, wire]));
  const wires = [...new Set([...oldWires.keys(), ...nextWires.keys()])].filter(id => JSON.stringify(oldWires.get(id)) !== JSON.stringify(nextWires.get(id)));
  return { nodes, wires };
}

export function restoreSession(value: unknown): Session {
  if (!object(value) || value.format !== "trellis-session/1" || !Array.isArray(value.moments) || !value.moments.length || value.moments.length > 240) throw new Error("Invalid notebook.");
  const seen = new Set<string>();
  const moments: Moment[] = value.moments.map((entry, tick) => {
    if (!object(entry) || entry.id !== `m${tick}` || entry.tick !== tick || (tick === 0 ? entry.parent !== null : !seen.has(entry.parent as string))) throw new Error("The notebook history is not ordered correctly.");
    if (!["start", "edit", "input", "run", "branch"].includes(entry.kind as string) || (tick === 0 ? entry.kind !== "start" : entry.kind === "start")) throw new Error("Unknown history event.");
    const graph = readGraph(entry.graph);
    // {<Imported check results are recomputed. A file's claimed success does not
    // become evidence, and imported run traces must reproduce their mutation. ^invariant>}
    let run: Run | null = null;
    if (entry.kind === "run") {
      if (!object(entry.run) || typeof entry.run.action !== "string") throw new Error("Missing action provenance.");
      const parent = value.moments as Record<string, unknown>[];
      const previous = parent.find(item => item.id === entry.parent)!;
      run = runAction(readGraph(previous.graph), entry.run.action);
      if (JSON.stringify(run.after) !== JSON.stringify(graph)) throw new Error("The recorded action does not reproduce its state.");
    }
    seen.add(entry.id as string);
    return { id: entry.id as string, tick, parent: entry.parent as string | null, kind: entry.kind as Moment["kind"], label: run ? run.admitted ? "Action completed" : "Action waiting" : text(entry.label, "event label", 160), graph, evaluation: evaluate(graph), run };
  });
  if (!seen.has(value.cursor as string)) throw new Error("The selected moment is missing.");
  return { format: "trellis-session/1", moments, cursor: value.cursor as string };
}
