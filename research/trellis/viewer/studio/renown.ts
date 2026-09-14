import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { DocumentId, SequenceId } from "@soverain/renown-core";
import { KINDS, readGraph, type Graph, type Node, type Wire } from "./engine";
import { resolveCanonicalSoverain2Root } from "../../repository-root.ts";

// {<Only this server/build adapter imports the canonical public parser. This in-tree research module infers its containing Soverain2 repository only when SOVERAIN2_ROOT is unset; an explicit root remains authoritative. Experimental operator bindings are explicit level-zero rags, not new grammar. Browser bundles contain the task-local interpreter, never Soverain code. ^contract ^canonical-authority ^in-tree-research>}
const authority = resolveCanonicalSoverain2Root(import.meta.dir, process.env.SOVERAIN2_ROOT);
const require = createRequire(join(authority, "package.json"));
const core: typeof import("@soverain/renown-core") = await import(pathToFileURL(require.resolve("@soverain/renown-core")).href);
const MarkdownIt = require("markdown-it");
const markdown = new MarkdownIt({ html: false });
const reserved = new Set(["trellis-node", "trellis-wire", "trellis-program", ...KINDS]);
const escapeProse = (value: string) => value.replace(/(`+)([\s\S]*?)\1|\^|\{<|>}/g, (token, code) => code ? token : `\\${token}`);

export function toRenown(input: Graph): string {
  const graph = readGraph(input);
  const block = (prose: string, data: unknown, rags: string[]) => `{<${escapeProse(prose)}\n\n\`\`\`trellis\n${JSON.stringify(data, null, 2)}\n\`\`\`\n\n${rags.map(rag => `^${rag}`).join(" ")}>}\n`;
  const records = [block(graph.title, { format: graph.format }, ["trellis-program"])];
  for (const node of graph.nodes) {
    const { kind, rags, note, ...data } = node;
    if (rags.some(rag => reserved.has(rag))) throw new Error("Presentation rags cannot redefine the operator binding.");
    records.push(block(note, data, ["trellis-node", kind, ...rags]));
  }
  for (const wire of graph.wires) records.push(block(`${wire.from} supplies ${wire.port} to ${wire.to}.`, wire, ["trellis-wire"]));
  return `#!renown/1.1\n\n${records.join("\n")}`;
}

export function fromRenown(source: string) {
  if (Buffer.byteLength(source) > 512_000) throw new Error("This pilot accepts Renown programs up to 512 KB.");
  const parsed = core.parseDocument(source, { documentId: "program.rn" as DocumentId, profile: core.markdownProfile });
  if (parsed.ok === false) throw new Error(`Renown syntax: ${JSON.stringify(parsed.diagnostics)}`);
  const ragIds = new Set<SequenceId>(parsed.graph.ragIds);
  const records = [...parsed.graph.sequences.values()].filter(record => !record.virtualKind && !ragIds.has(record.id));
  // {<The pilot accepts a closed executable document. Unbound prose is rejected
  // rather than disappearing during a graph-to-source projection. ^invariant>}
  const bytes = Buffer.from(source);
  let offset = 0, outside = "";
  for (const record of [...records].sort((a, b) => a.span!.startByte - b.span!.startByte)) {
    outside += bytes.subarray(offset, record.span!.startByte).toString();
    offset = record.span!.endByte;
  }
  outside += bytes.subarray(offset).toString();
  if (outside.replace(/^#!renown\/1\.1\s*/, "").trim()) throw new Error("Keep notes inside their node's Renown sequence. This executable pilot cannot preserve unbound document prose.");
  const nodes: Node[] = [], wires: Wire[] = [], spans: { id: string; source: string; startByte: number; endByte: number; startLine: number; endLine: number }[] = [];
  let meta: { format: string; title: string } | null = null;
  for (const record of records) {
    const written = core.writtenTags(parsed.graph, record.id);
    if (written.some(rag => rag.modifier !== null)) throw new Error("Executable bindings use plain written rags without modifiers.");
    const names = written.map(rag => String(rag.name));
    const roles = names.filter(name => ["trellis-node", "trellis-wire", "trellis-program"].includes(name));
    if (!roles.length) throw new Error("Each sequence needs an executable role; put your note inside its node.");
    if (roles.length !== 1 || record.sequence[0] !== parsed.documentRootId) throw new Error("Each executable record must have one role and be a top-level Renown sequence.");
    const fences = markdown.parse(record.sequence[1], {}).filter((token: any) => token.type === "fence");
    if (fences.length !== 1 || fences[0].info.trim() !== "trellis") throw new Error("Each executable record needs one trellis data block; notes cannot contain code fences.");
    const lines = record.sequence[1].split("\n");
    const prose = [...lines.slice(0, fences[0].map[0]), ...lines.slice(fences[0].map[1])].join("\n").trim();
    const payload = JSON.parse(fences[0].content);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("Record data must be an object.");
    if (roles[0] === "trellis-program") {
      if (meta || Object.keys(payload).some(key => key !== "format") || names.length !== 1) throw new Error("Use one program record with a format; its prose is the title.");
      meta = { ...payload, title: prose };
    } else if (roles[0] === "trellis-node") {
      const kinds = names.filter(name => KINDS.includes(name as any));
      if (kinds.length !== 1 || "kind" in payload || "rags" in payload || "note" in payload) throw new Error("Exactly one operator rag defines each node. Write its note as Renown prose; kind, rags, and note do not belong in its data block.");
      nodes.push({ ...payload, note: prose, kind: kinds[0], rags: names.filter(name => !reserved.has(name)) });
      const span = record.span!;
      spans.push({ id: payload.id, source: Buffer.from(source).subarray(span.startByte, span.endByte).toString(), startByte: span.startByte, endByte: span.endByte, startLine: span.startLine, endLine: span.endLine });
    } else {
      if (names.length !== 1 || prose !== `${payload.from} supplies ${payload.port} to ${payload.to}.`) throw new Error("Connection prose must match its endpoints. Keep personal notes in a node sequence.");
      wires.push(payload);
    }
  }
  if (!meta) throw new Error("Missing trellis-program record.");
  const graph = readGraph({ ...meta, nodes, wires });
  return { graph, source, spans, grammar: parsed.grammarVersion, lints: parsed.lints };
}

export function projectGraph(graph: Graph) {
  const result = fromRenown(toRenown(graph));
  if (JSON.stringify(result.graph) !== JSON.stringify(readGraph(graph))) throw new Error("Renown projection changed the graph.");
  return result;
}
