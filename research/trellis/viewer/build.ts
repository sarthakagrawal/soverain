import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { DocumentId, RenownGraph, RenownGrammarVersion, SequenceId, SequenceRecord } from "@soverain/renown-core";
import { resolveCanonicalSoverain2Root } from "../repository-root.ts";

// {<Resolve the parser through the canonical public export. This in-tree research module infers its containing Soverain2 repository only when SOVERAIN2_ROOT is unset; an explicit root remains authoritative. Only projection data, never compiled Soverain implementation, enters the HTML artifact. ^constraint ^canonical-authority ^in-tree-research>}
const canonicalRoot = resolveCanonicalSoverain2Root(import.meta.dir, process.env.SOVERAIN2_ROOT);
const canonicalRequire = createRequire(join(canonicalRoot, "package.json"));
const core: typeof import("@soverain/renown-core") = await import(
  pathToFileURL(canonicalRequire.resolve("@soverain/renown-core")).href
);
const MarkdownIt = canonicalRequire("markdown-it");
const markdownVersion: string = canonicalRequire("markdown-it/package.json").version;
const coreVersion: string = JSON.parse(await readFile(join(canonicalRoot, "packages/renown-core/package.json"), "utf8")).version;
const here = dirname(fileURLToPath(import.meta.url));
const repository = await realpath(resolve(here, "../../.."));
const defaultCorpus = resolve(here, "..");

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
export const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const escape = (value: string) => value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const uniqueNames = (pairs: readonly { name: string }[]) => [...new Set(pairs.map(p => p.name))].sort(compare);
const order = ["start-here.rn", "a6/research.rn", "a6/design.rn", "a6/semantics.rn", "a6/roadmap.rn", "a6/validation.rn", "recommendations.rn", "architectures.rn", "foundations.rn", "experience.rn", "worked-example.rn", "experiments.rn", "integration-baseline.rn", "sources.rn", "experiments/admission-interleavings.rn", "validation.rn", "retrieval-debt.rn"];

export interface InputDocument { path: string; source: string }
export interface Claim {
  id: string;
  canonicalId: string;
  parent: string | null;
  path: string;
  heading: string;
  text: string;
  source: string;
  span: NonNullable<SequenceRecord["span"]>;
  written: ReturnType<typeof core.writtenTags>;
  full: ReturnType<typeof core.fullTags>;
  meta: ReturnType<typeof core.metaTree>[];
  writtenNames: string[];
  fullNames: string[];
  html: string;
}
export interface ProjectedDocument {
  path: string;
  title: string;
  source: string;
  sha256: string;
  grammar: string;
  html: string;
  claims: Claim[];
  documentRags: ReturnType<typeof core.writtenTags>;
  diagnostics: readonly unknown[];
}

function markdown() {
  const md = new MarkdownIt({ html: false, linkify: true, typographer: false });
  const link = md.renderer.rules.link_open ?? ((tokens: any[], i: number, options: any, _env: any, self: any) => self.renderToken(tokens, i, options));
  md.renderer.rules.link_open = (tokens: any[], i: number, options: any, env: any, self: any) => {
    tokens[i].attrSet("rel", "noopener noreferrer");
    return link(tokens, i, options, env, self);
  };
  // {<Documents cannot introduce executable HTML or remote image requests.
  // Literal image descriptions remain readable in the offline artifact. ^invariant>}
  md.renderer.rules.image = (tokens: any[], i: number) => `<span class="image-description">${escape(tokens[i].content || "Image")}</span>`;
  return md;
}

function strip(source: string, path: string, grammar: RenownGrammarVersion) {
  const result = core.stripDocument(source, { documentId: path as DocumentId, profile: core.markdownProfile, grammarVersion: grammar });
  if (result.ok === false) throw new Error(`Canonical projection failed for ${path}: ${JSON.stringify(result.diagnostics)}`);
  return result.output;
}

function textRecords(graph: RenownGraph) {
  const ragIdentities = new Set<SequenceId>(graph.ragIds);
  return [...graph.sequences.values()]
    .filter(record => !record.virtualKind && !ragIdentities.has(record.id) && record.span)
    .sort((a, b) => a.span!.startByte - b.span!.startByte || b.span!.endByte - a.span!.endByte);
}

export function projectDocument(input: InputDocument): ProjectedDocument {
  const { path, source } = input;
  const parsed = core.parseDocument(source, { documentId: path as DocumentId, profile: core.markdownProfile });
  if (parsed.ok === false) throw new Error(`Invalid Renown in ${path}: ${JSON.stringify(parsed.diagnostics)}`);
  const grammar = parsed.grammarVersion;
  const records = textRecords(parsed.graph);
  const bytes = Buffer.from(source, "utf8");
  const ids = new Map(records.map(record => [record.id, `claim-${digest(`${path}\0${record.span!.startByte}:${record.span!.endByte}`).slice(0, 20)}`]));
  const baseMd = markdown();
  const headingTokens = baseMd.parse(source, {});
  const headings: { line: number; level: number; title: string }[] = [];
  for (let i = 0; i < headingTokens.length; i++) {
    const token = headingTokens[i];
    if (token.type === "heading_open") headings.push({ line: token.map[0] + 1, level: Number(token.tag.slice(1)), title: headingTokens[i + 1].content });
  }
  const title = headings.find(h => h.level === 1)?.title ?? path;
  const claims: Claim[] = records.map(record => {
    const span = record.span!;
    const written = core.writtenTags(parsed.graph, record.id);
    const full = core.fullTags(parsed.graph, record.id);
    return {
      id: ids.get(record.id)!, canonicalId: record.id,
      parent: ids.get(record.sequence[0]!) ?? null, path,
      heading: headings.filter(h => h.line <= span.startLine).at(-1)?.title ?? title,
      text: record.sequence[1], source: bytes.subarray(span.startByte, span.endByte).toString("utf8"), span,
      written, full, meta: written.map(rag => core.metaTree(parsed.graph, rag.occurrence)),
      writtenNames: uniqueNames(written), fullNames: uniqueNames(full), html: "",
    };
  });
  const byCanonical = new Map(claims.map(claim => [claim.canonicalId, claim]));
  const byId = new Map(claims.map(claim => [claim.id, claim]));
  // {<The parser supplies every boundary. Unique placeholders only join host
  // Markdown rendering to that tree; they never recognize Renown syntax. ^why>}
  let prefix = "\uE000TRELLIS";
  while (source.includes(prefix)) prefix += "X";
  const suffix = "\uE001";
  const placeholders = new Map(records.map((record, index) => [record.id, `${prefix}${index}${suffix}`]));
  const markerClaims = new Map(records.map(record => [placeholders.get(record.id)!, byCanonical.get(record.id)!]));
  const directChildren = (parent: SequenceId) => records.filter(record => record.sequence[0] === parent);

  function replaceChildren(start: number, end: number, children: SequenceRecord[]) {
    let cursor = start;
    let result = "";
    for (const child of children) {
      const span = child.span!;
      result += bytes.subarray(cursor, span.startByte).toString("utf8") + placeholders.get(child.id)!;
      cursor = span.endByte;
    }
    return result + bytes.subarray(cursor, end).toString("utf8");
  }

  const md = markdown();
  function markerAt(text: string, pos: number) {
    if (!text.startsWith(prefix, pos)) return null;
    const end = text.indexOf(suffix, pos + prefix.length);
    if (end === -1) return null;
    const marker = text.slice(pos, end + suffix.length);
    const claim = markerClaims.get(marker);
    return claim ? { claim, length: marker.length } : null;
  }
  md.block.ruler.before("paragraph", "renown_sequence", (state: any, start: number, _end: number, silent: boolean) => {
    const line = state.src.slice(state.bMarks[start] + state.tShift[start], state.eMarks[start]);
    const found = markerAt(line, 0);
    if (!found || line.slice(found.length).trim()) return false;
    if (silent) return true;
    const token = state.push("renown_sequence", "section", 0);
    token.meta = found.claim.id;
    token.block = true;
    token.map = [start, start + 1];
    state.line = start + 1;
    return true;
  }, { alt: ["paragraph", "reference", "blockquote", "list"] });
  md.inline.ruler.before("text", "renown_inline", (state: any, silent: boolean) => {
    const found = markerAt(state.src, state.pos);
    if (!found) return false;
    if (!silent) {
      const token = state.push("renown_inline", "span", 0);
      token.meta = found.claim.id;
    }
    state.pos += found.length;
    return true;
  });
  // {<markdown-it's text scanner must stop at our internal marker, including
  // a marker after ordinary inline prose. No source characters are dropped. ^invariant>}
  const originalText = md.inline.ruler.getRules("").find((fn: any) => fn.name === "text");
  md.inline.ruler.at("text", (state: any, silent: boolean) => {
    const markerPos = state.src.indexOf(prefix, state.pos);
    if (markerPos === state.pos) return false;
    if (markerPos < 0) return originalText(state, silent);
    const max = state.posMax;
    state.posMax = Math.min(max, markerPos);
    const result = originalText(state, silent);
    state.posMax = max;
    return result;
  });

  const renderCache = new Map<string, string>();
  function renderClaim(claim: Claim, inline: boolean): string {
    const cacheKey = `${claim.id}:${inline}`;
    if (renderCache.has(cacheKey)) return renderCache.get(cacheKey)!;
    const bodySource = replaceChildren(claim.span.startByte, claim.span.endByte, directChildren(claim.canonicalId as SequenceId));
    const body = strip(bodySource, path, grammar).trim();
    const tag = inline ? "span" : "section";
    const content = inline ? md.renderInline(body) : md.render(body);
    const badges = claim.writtenNames.map(name => `<span class="rag-badge">^${escape(name)}</span>`).join("");
    const html = `<${tag} class="rn-sequence${inline ? " rn-inline" : ""}" data-claim-id="${claim.id}" data-rags="${escape(claim.writtenNames.join(" "))}" data-written-rags="${escape(claim.writtenNames.join(" "))}" data-full-rags="${escape(claim.fullNames.join(" "))}"><span class="claim-toolbar"><span class="claim-kind" aria-hidden="true"></span><button class="inspect-claim" type="button" data-inspect="${claim.id}" aria-label="Inspect rags for ${escape(claim.heading)}">Rags <span aria-hidden="true">↗</span></button></span><${inline ? "span" : "div"} class="claim-body">${content}</${inline ? "span" : "div"}><span class="claim-rags">${badges}</span></${tag}>`;
    renderCache.set(cacheKey, html);
    return html;
  }
  md.renderer.rules.renown_sequence = (tokens: any[], i: number) => renderClaim(byId.get(tokens[i].meta)!, false) + "\n";
  md.renderer.rules.renown_inline = (tokens: any[], i: number) => renderClaim(byId.get(tokens[i].meta)!, true);
  for (const claim of claims) claim.html = renderClaim(claim, false);
  const replaced = replaceChildren(0, bytes.length, directChildren(parsed.documentRootId));
  const html = md.render(strip(replaced, path, grammar));
  if (html.includes(prefix)) throw new Error(`Unrendered sequence placeholder in ${path}`);
  return { path, title, source, sha256: digest(bytes), grammar, html, claims, documentRags: core.writtenTags(parsed.graph, parsed.documentRootId), diagnostics: parsed.lints };
}

async function insideRepository(path: string) {
  const actual = await realpath(path);
  const rel = relative(repository, actual);
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error(`Path escapes the research worktree: ${path}`);
  return actual;
}

export async function collectDocuments(root: string): Promise<InputDocument[]> {
  const actualRoot = await insideRepository(root);
  const files: InputDocument[] = [];
  async function visit(directory: string) {
    const entries = (await readdir(directory, { withFileTypes: true })).sort((a, b) => compare(a.name, b.name));
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "viewer" || entry.name === "node_modules") continue;
      const path = join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Symlinks are not corpus inputs: ${path}`);
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile() && entry.name.endsWith(".rn")) {
        // {<The root README measures this project; embedding that measurement would create a commit-reference cycle. ^why>}
        if (directory === actualRoot && entry.name === "README.rn") continue;
        const bytes = await readFile(path);
        const source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
        files.push({ path: relative(actualRoot, path).split(sep).join("/"), source });
      }
    }
  }
  await visit(actualRoot);
  if (!files.length) throw new Error("No Renown documents found.");
  return files;
}

export async function buildHTML(inputs: InputDocument[]): Promise<string> {
  const seen = new Set<string>();
  for (const input of inputs) {
    if (!input.path.endsWith(".rn") || input.path.startsWith("/") || input.path.split("/").includes("..") || seen.has(input.path)) throw new Error(`Invalid or duplicate corpus path: ${input.path}`);
    seen.add(input.path);
  }
  const docs = [...inputs].sort((a, b) => {
    const ai = order.indexOf(a.path), bi = order.indexOf(b.path);
    return (ai < 0 ? order.length : ai) - (bi < 0 ? order.length : bi) || compare(a.path, b.path);
  }).map(projectDocument);
  const assetNames = ["shell.html", "layout.css", "rags.css", "runtime.js", "build.ts"];
  const assets = await Promise.all(assetNames.map(name => readFile(join(here, name), "utf8")));
  const [shell, layout, rags, runtime] = assets;
  const corpusDigest = digest(JSON.stringify(docs.map(doc => ({ path: doc.path, sha256: doc.sha256 }))));
  const payload = {
    version: 1,
    manifest: { corpusDigest, projectionDigest: digest(JSON.stringify(docs)), documents: docs.length, claims: docs.reduce((count, doc) => count + doc.claims.length, 0), parser: `@soverain/renown-core@${coreVersion}`, host: `markdown-it@${markdownVersion}`, assets: Object.fromEntries(assetNames.map((name, i) => [name, digest(assets[i])])) },
    documents: docs,
  };
  const json = JSON.stringify(payload).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  const replacements: Record<string, string> = { "%%LAYOUT%%": layout, "%%RAGS%%": rags, "%%DATA%%": json, "%%RUNTIME%%": runtime };
  return shell.replace(/%%(?:LAYOUT|RAGS|DATA|RUNTIME)%%/g, token => replacements[token]);
}

export async function writeViewer(root = defaultCorpus, output = join(defaultCorpus, "viewer.html")) {
  // {<Validate the entire corpus and finish rendering before replacing a prior
  // viewer. Invalid input cannot leave a partial or stale-looking new artifact. ^invariant>}
  if (!output.endsWith(".html")) throw new Error("The viewer output must have an .html extension.");
  const html = await buildHTML(await collectDocuments(root));
  const parent = await insideRepository(dirname(output));
  const destination = join(parent, resolve(output).split(sep).at(-1)!);
  try { await insideRepository(destination); } catch (error: any) { if (error.code !== "ENOENT") throw error; }
  const temporary = `${destination}.pending-${process.pid}`;
  await writeFile(temporary, html, { flag: "wx" });
  await rename(temporary, destination);
  return { output: destination, bytes: Buffer.byteLength(html), sha256: digest(html) };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length > 2) throw new Error("Usage: bun build.ts [corpus-directory] [output.html]");
  const result = await writeViewer(args[0] ? resolve(args[0]) : defaultCorpus, args[1] ? resolve(args[1]) : undefined);
  process.stdout.write(JSON.stringify(result) + "\n");
}
