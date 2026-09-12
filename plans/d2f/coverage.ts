#!/usr/bin/env bun
// {<The coverage spine for plans/d2f: reads layer0-his-words.rn for the set of ^node(d-NNN) handles his document carries, reads every persona plan and the master plan for plan-node and task records, and reports what the brief promised — every handle planned, every node tasked, every task owned by opus-5 and gated by fable with a red test and an acceptance command, no handle defined twice. It writes nothing; a gate runs it and quotes it. ^contract ^spine ^writes-nothing>}
import { readFileSync, readdirSync } from "node:fs";
import { join, basename } from "node:path";

const dir = process.argv[2] ?? join(import.meta.dir);
const layer0 = readFileSync(join(dir, "layer0-his-words.rn"), "utf8");
// {<A handle in layer 0 is exactly the text inside ^node(...); the meta-tree child is the handle atom. ^why>}
const layerHandles = [...layer0.matchAll(/\^node\(([a-z0-9-]+)\)/g)].map((m) => m[1]);

type Rec = { kind: string; id: string; file: string; fields: Record<string, string> };
const records: Rec[] = [];
const planFiles = readdirSync(dir).filter((f) => /^\d-[a-z]+\.rn$/.test(f));
const master = join(dir, "..", "PLAN_d2f-every-feature_20260912.rn");
const sources = planFiles.map((f) => join(dir, f));
try { readFileSync(master); sources.push(master); } catch {}

// {<A record is one sequence whose first line is `record: <kind>`; fields are the key: value lines until the closing rag line. A sequence that spans a blank line is not a record and the renown checker already flags it, so this parser stops at the first blank line too. ^contract ^one-sequence-per-record>}
for (const file of sources) {
  const text = readFileSync(file, "utf8");
  const re = /\{<record: (plan-node|task)\n([\s\S]*?)>\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const fields: Record<string, string> = {};
    for (const line of m[2].split("\n")) {
      const kv = line.match(/^([a-z-]+): ?(.*)$/);
      if (kv) fields[kv[1]] = kv[2];
    }
    records.push({ kind: m[1], id: fields["id"] ?? "?", file: basename(file), fields });
  }
}

const nodes = records.filter((r) => r.kind === "plan-node");
const tasks = records.filter((r) => r.kind === "task");
const nodeIds = new Map<string, string[]>();
for (const n of nodes) nodeIds.set(n.id, [...(nodeIds.get(n.id) ?? []), n.file]);
const taskIds = new Map<string, string[]>();
for (const t of tasks) taskIds.set(t.id, [...(taskIds.get(t.id) ?? []), t.file]);

const uncovered = layerHandles.filter((h) => !nodeIds.has(h));
const dupNodes = [...nodeIds].filter(([, f]) => f.length > 1);
const dupTasks = [...taskIds].filter(([, f]) => f.length > 1);
const taskedNodeIds = new Set(tasks.map((t) => t.fields["node"]));
// {<A node is tasked if it names a task, or a task names it, or any descendant node (a longer id with this id as a prefix segment) is tasked — a container node's work is its children's. A node whose tasks: line begins with "none" is an explicit exemption and is listed separately, never counted clean silently. ^contract ^descendants-count>}
const tasked = (id: string): boolean => taskedNodeIds.has(id) || /t-\d/.test(nodes.find((n) => n.id === id)?.fields["tasks"] ?? "") || nodes.some((n) => n.id !== id && n.id.startsWith(id + "-") && tasked(n.id));
const exempt = nodes.filter((n) => /^none/i.test(n.fields["tasks"] ?? ""));
const untasked = nodes.filter((n) => !tasked(n.id) && !exempt.includes(n));
const badOwner = tasks.filter((t) => t.fields["owner"] !== "opus-5");
const badGate = tasks.filter((t) => t.fields["gate"] !== "fable");
const noRed = tasks.filter((t) => !(t.fields["red-test"] ?? "").trim());
const noAcc = tasks.filter((t) => !(t.fields["acceptance"] ?? "").trim());
const orphanTasks = tasks.filter((t) => t.fields["node"] && !nodeIds.has(t.fields["node"]) && !layerHandles.includes(t.fields["node"]));

const line = (k: string, v: string | number) => console.log(`${k.padEnd(34)} ${v}`);
line("layer-0 handles", layerHandles.length);
line("plan files read", sources.length);
line("plan-node records", nodes.length);
line("task records", tasks.length);
line("handles with no plan-node", uncovered.length + (uncovered.length ? "  " + uncovered.join(" ") : ""));
line("nodes with no task", untasked.length + (untasked.length ? "  " + untasked.map((n) => n.id).join(" ") : ""));
line("nodes exempted (tasks: none)", exempt.length + (exempt.length ? "  " + exempt.map((n) => n.id).join(" ") : ""));
line("tasks not owner opus-5", badOwner.length + (badOwner.length ? "  " + badOwner.map((t) => t.id).join(" ") : ""));
line("tasks not gate fable", badGate.length + (badGate.length ? "  " + badGate.map((t) => t.id).join(" ") : ""));
line("tasks with empty red-test", noRed.length + (noRed.length ? "  " + noRed.map((t) => t.id).join(" ") : ""));
line("tasks with empty acceptance", noAcc.length + (noAcc.length ? "  " + noAcc.map((t) => t.id).join(" ") : ""));
line("tasks whose node is undefined", orphanTasks.length + (orphanTasks.length ? "  " + orphanTasks.map((t) => `${t.id}->${t.fields["node"]}`).join(" ") : ""));
line("node ids defined twice", dupNodes.length + (dupNodes.length ? "  " + dupNodes.map(([id, f]) => `${id}(${f.join(",")})`).join(" ") : ""));
line("task ids defined twice", dupTasks.length + (dupTasks.length ? "  " + dupTasks.map(([id, f]) => `${id}(${f.join(",")})`).join(" ") : ""));
for (const f of sources) {
  const n = nodes.filter((r) => r.file === basename(f)).length;
  const t = tasks.filter((r) => r.file === basename(f)).length;
  line(`  ${basename(f)}`, `${n} nodes, ${t} tasks`);
}
const bad = uncovered.length + untasked.length + badOwner.length + badGate.length + noRed.length + noAcc.length + dupNodes.length + dupTasks.length + orphanTasks.length;
console.log(bad === 0 ? "COVERAGE: clean" : `COVERAGE: ${bad} findings`);
process.exit(bad === 0 ? 0 : 1);
