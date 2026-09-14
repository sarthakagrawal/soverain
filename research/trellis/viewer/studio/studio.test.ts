import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { appendMoment, clone, evaluate, issuesFor, newSession, readGraph, restoreSession, runAction, topological } from "./engine";
import { fromRenown, projectGraph, toRenown } from "./renown";
import { scenes } from "./scenes";
import { handle } from "./server";
import { buildStudio } from "./build";
const focus = () => clone(scenes[0].graph);
const number = (graph: ReturnType<typeof focus>, id: string, value: number) => { graph.nodes.find(node => node.id === id)!.value = value; return graph; };
const request = (path: string, body: unknown, headers: Record<string, string> = {}) => new Request(`http://127.0.0.1:8874${path}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Trellis-Editor": "1", ...headers }, body: JSON.stringify(body) });

describe("executed requirements and local resource transitions", () => {
  test("all examples elaborate without holes and round trip through canonical Renown", () => {
    for (const scene of scenes) {
      expect(issuesFor(scene.graph)).toEqual([]);
      expect(projectGraph(scene.graph).graph).toEqual(scene.graph);
    }
  });
  test("exact boundary: two uses succeed and a third waits without spending", () => {
    const a = runAction(focus(), "begin"), b = runAction(a.after, "begin"), c = runAction(b.after, "begin");
    expect([a.admitted, b.admitted, c.admitted]).toEqual([true, true, false]);
    expect([a, b, c].map(run => run.after.nodes.find(node => node.id === "available")!.value)).toEqual([45, 0, 0]);
    expect(c.after).toEqual(c.before);
    expect(c.trace.at(-1)!.blockers).toContain("fits");
  });
  test("bounded exploration: accepted consumes preserve nonnegative resource for every tested input", () => {
    let checked = 0;
    for (let available = 0; available <= 40; available++) for (let amount = -2; amount <= 42; amount++) for (const quiet of [true, false]) {
      const graph = number(number(focus(), "available", available), "duration", amount);
      graph.nodes.find(node => node.id === "quiet")!.value = quiet;
      const result = runAction(graph, "begin");
      expect(result.admitted).toBe(quiet && amount > 0 && amount <= available);
      expect(result.after.nodes.find(node => node.id === "available")!.value).toBe(result.admitted ? available - amount : available);
      checked++;
    }
    expect(checked).toBe(3690);
  });
  test("changing ALL to ANY alters behavior while the action still checks capacity", () => {
    const graph = focus(); graph.nodes.find(node => node.id === "quiet")!.value = false;
    expect(runAction(graph, "begin").admitted).toBe(false);
    graph.nodes.find(node => node.id === "ready")!.kind = "any";
    expect(runAction(graph, "begin").admitted).toBe(true);
    number(graph, "available", 0); graph.nodes.find(node => node.id === "quiet")!.value = true;
    expect(evaluate(graph).values.ready.value).toBe(true);
    expect(runAction(graph, "begin").admitted).toBe(false);
  });
  test("a stale readiness display cannot authorize a changed graph", () => {
    const graph = focus(); expect(evaluate(graph).values.begin.value).toBe(true);
    number(graph, "available", 10); expect(runAction(graph, "begin").admitted).toBe(false);
  });
  test("missing inputs, mixed units, and ill-typed connections cannot admit an action", () => {
    for (const defect of ["hole", "unit", "type"] as const) {
      const graph = focus();
      if (defect === "hole") graph.wires = graph.wires.filter(wire => wire.to !== "ready");
      if (defect === "unit") graph.nodes.find(node => node.id === "duration")!.unit = "seats";
      if (defect === "type") graph.wires.find(wire => wire.to === "ready")!.from = "available";
      expect(evaluate(graph).values.begin.status).toBe("unknown");
      expect(runAction(graph, "begin").admitted).toBe(false);
    }
  });
  test("cycles are diagnosed, and unknown inputs stay unknown under negation", () => {
    const graph = focus();
    graph.nodes.push({id:"opposite",label:"Opposite",note:"",kind:"not",x:20,y:20,rags:[]});
    expect(evaluate(graph).values.opposite.status).toBe("unknown");
    graph.wires.push({id:"cycle",from:"ready",to:"ready",port:"input"});
    expect(topological(graph)).toBeNull();
    expect(runAction(graph, "begin").admitted).toBe(false);
  });
  test("trace order is deterministic, scoped to the action, and contains real before-values", () => {
    const graph = focus();
    graph.nodes.push({id:"unrelated",label:"Elsewhere",note:"",kind:"flag",value:false,x:20,y:20,rags:[]});
    const a = runAction(graph, "begin"); graph.nodes.reverse(); graph.wires.reverse();
    const b = runAction(graph, "begin");
    expect(a.trace).toEqual(b.trace);
    expect(a.trace.some(result => result.node === "unrelated")).toBe(false);
    expect(a.trace.find(result => result.node === "available")!.value).toBe(90);
    expect(a.after.nodes.find(node => node.id === "available")!.value).toBe(45);
  });
  test("presentation rags cannot forge an operator or authorize an action", () => {
    const graph = focus(); graph.nodes[0].rags.push("action"); expect(() => readGraph(graph)).toThrow("Presentation rags");
    const styled = number(focus(), "available", 0); styled.nodes.find(node => node.id === "begin")!.rags = ["proved"];
    expect(runAction(styled, "begin").admitted).toBe(false);
  });
});

describe("immutable moments and recomputed imports", () => {
  test("branching preserves the original future and replay does not spend again", () => {
    const a = newSession(focus()), run = runAction(a.moments[0].graph, "begin");
    const b = appendMoment(a, "m0", run.after, "run", "Action completed", run);
    const c = appendMoment(b, "m0", number(focus(), "duration", 30), "edit", "Try thirty");
    expect(c.moments[1]).toEqual(b.moments[1]);
    expect(c.moments[2].parent).toBe("m0");
    const restored = restoreSession(c);
    expect(restored.moments[1].run!.after.nodes[0].value).toBe(45);
    expect(c.moments[0].graph.nodes[0].value).toBe(90);
  });
  test("forged results are ignored and forged post-states are rejected", () => {
    const a = newSession(number(focus(), "available", 0)), run = runAction(a.moments[0].graph, "begin");
    const b = appendMoment(a, "m0", run.after, "run", "False success", run);
    b.moments[1].run!.admitted = true; b.moments[1].evaluation.values.begin.value = true;
    const restored = restoreSession(b);
    expect(restored.moments[1].run!.admitted).toBe(false);
    expect(restored.moments[1].label).toBe("Action waiting");
    b.moments[1].graph.nodes[0].value = 99;
    expect(() => restoreSession(b)).toThrow("does not reproduce");
  });
  test("out-of-order history and first-event run claims are rejected", () => {
    const a = newSession(focus()); (a.moments[0] as any).kind = "run";
    expect(() => restoreSession(a)).toThrow();
    const b = newSession(focus()); b.moments[0].parent = "m9";
    expect(() => restoreSession(b)).toThrow();
  });
});

describe("source, public parser, and local editor boundary", () => {
  test("Renown prose is the note authority, including escaped delimiters and Unicode", () => {
    for (const note of ["A visual note 🤟.", "Use ^assumption literally, with {<brackets>}.", "One line\nA second line.", "A `value`, and a \\ path.", ""]) {
      const graph = focus(); graph.nodes[0].note = note;
      expect(projectGraph(graph).graph.nodes[0].note).toBe(note);
    }
    const source = toRenown(focus()).replace("Keep the remaining time visible.", "Keep my time visible.");
    expect(fromRenown(source).graph.nodes[0].note).toBe("Keep my time visible.");
  });
  test("changing an operator rag changes the executable requirement", () => {
    const result = fromRenown(toRenown(focus()).replace("^trellis-node ^all", "^trellis-node ^any"));
    expect(result.graph.nodes.find(node => node.id === "ready")!.kind).toBe("any");
    const graph = result.graph; graph.nodes.find(node => node.id === "quiet")!.value = false;
    expect(runAction(graph, "begin").admitted).toBe(true);
  });
  test("unbound prose, extra roles, unknown fields, and ambiguous source fail closed", () => {
    const source = toRenown(focus());
    expect(() => fromRenown(source + "\nA note that would disappear.\n")).toThrow("unbound");
    expect(() => fromRenown(source + "\n{<An unrepresented decision. ^decision>}\n")).toThrow("role");
    expect(() => fromRenown(source.replace("^trellis-node ^all", "^trellis-node ^all ^any"))).toThrow("Exactly one");
    expect(() => fromRenown(source.replace('"value": 90', '"value": 90, "secret": true'))).toThrow("Unsupported field");
  });
  test("editor API projects and parses through canonical source with real spans", async () => {
    const projected = await handle(request("/api/project", { graph: focus() })); expect(projected.status).toBe(200);
    const body = await projected.json(); expect(body.grammar).toBe("renown/1.1"); expect(body.sha256).toMatch(/^[a-f0-9]{64}$/);
    const parsed = await handle(request("/api/parse", { source: body.source.replace('"value": 90', '"value": 75') }));
    const result = await parsed.json(); expect(parsed.status).toBe(200); expect(result.graph.nodes[0].value).toBe(75);
    expect(result.spans[0].source).toContain('"value": 75');
  });
  test("cross-origin calls, malformed requests, and arbitrary static paths are rejected", async () => {
    expect((await handle(request("/api/project", {graph:focus()}, {Origin:"https://example.com"}))).status).toBe(403);
    expect((await handle(request("/api/project", {graph:focus()}, {"X-Trellis-Editor":""}))).status).toBe(403);
    expect((await handle(request("/api/parse", {source:"broken"}))).status).toBe(400);
    expect((await handle(new Request("http://127.0.0.1:8874/private.txt"))).status).toBe(404);
    expect((await handle(new Request("http://example.com/studio.html"))).status).toBe(403);
    expect((await handle(request("/api/parse", {source:"x".repeat(512001)}))).status).toBe(400);
  });
  test("standalone browser build is byte-deterministic and excludes canonical implementation", async () => {
    const a = await buildStudio(), b = await buildStudio();
    expect(a.sha256).toBe(b.sha256);
    const html = await readFile(a.path, "utf8");
    expect(html).not.toContain("parseDocument"); expect(html).not.toContain("SOVERAIN2_ROOT"); expect(html).not.toContain("%%APP%%");
    expect(html).toContain("trellis-a6/1");
  });
});
