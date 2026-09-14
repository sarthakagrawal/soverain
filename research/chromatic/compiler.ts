import { createRequire } from "node:module";
import { realpathSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import { resolveCanonicalSoverain2Root } from "./repository-root.ts";

// {<Chromatic is an in-tree research program, so an unset SOVERAIN2_ROOT resolves to the repository containing this module. An explicitly set root remains the canonical dependency authority. ^constraint ^canonical-authority ^in-tree-research>}
const root = resolveCanonicalSoverain2Root(import.meta.dir, process.env.SOVERAIN2_ROOT);
const entry = createRequire(resolve(root, "package.json")).resolve("@soverain/renown-core");
if (!realpathSync(entry).startsWith(root + sep)) throw new Error("Canonical package escapes SOVERAIN2_ROOT");
const core = await import(entry);

export const escape = (s: unknown) => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
export const digest = (s: string) => createHash("sha256").update(s).digest("hex");
export const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "section";
export const label = (s: string) => s.replace(/-/g, " ").replace(/^./, c => c.toUpperCase());

export function safeHref(value: string, docId: string, known: Set<string>) {
  const href = value.trim();
  if (/^https?:\/\//i.test(href)) { try { const u = new URL(href); return u.username || u.password ? null : u.href; } catch { return null; } }
  if (href.startsWith("#")) return `#section-${href.slice(1)}`;
  if (/^[a-z][a-z\d+.-]*:|^\/\/|[\\\x00-\x1f]/i.test(href)) return null;
  const [p, anchor] = href.split("#");
  const target = relative("/corpus", resolve("/corpus", docId, "..", p));
  if (!known.has(target)) return null;
  return `${encodeURIComponent(target)}.html${anchor ? `#section-${encodeURIComponent(anchor)}` : ""}`;
}

export function markdown(text: string, docId: string, known: Set<string>, headings: {id: string; title: string; level: number}[] = []) {
  return Bun.markdown.render(text, {
    text: escape,
    html: escape,
    paragraph: s => `<p>${s}</p>`,
    heading: (s, m) => { const title = s.replace(/<[^>]+>/g, ""); const base = `section-${slug(title)}`; let id = base; let suffix = 2; while(headings.some(h=>h.id===id)) id = `${base}-${suffix++}`; headings.push({id, title, level:m.level}); return `<h${m.level} id="${id}">${s}</h${m.level}>`; },
    strong: s => `<strong>${s}</strong>`, emphasis: s => `<em>${s}</em>`,
    codespan: s => `<code>${s}</code>`, code: s => `<pre><code>${s}</code></pre>`,
    blockquote: s => `<blockquote>${s}</blockquote>`,
    list: (s, m) => m.ordered ? `<ol start="${m.start ?? 1}">${s}</ol>` : `<ul>${s}</ul>`,
    listItem: s => `<li>${s}</li>`, hr: () => `<hr>`,
    table: s => `<div class="table-scroll" tabindex="0" role="region" aria-label="Scrollable table"><table>${s}</table></div>`,
    thead: s => `<thead>${s}</thead>`, tbody: s => `<tbody>${s}</tbody>`, tr: s => `<tr>${s}</tr>`,
    th: s => `<th scope="col">${s}</th>`, td: s => `<td>${s}</td>`,
    strikethrough: s => `<del>${s}</del>`,
    link: (s, m) => { const h = safeHref(m.href, docId, known); return h ? `<a href="${escape(h)}"${/^https?:/.test(h) ? ' rel="noreferrer"' : ""}>${s}</a>` : `<span class="unresolved-link">${s} <small>(link unavailable)</small></span>`; },
    image: (s, m) => { const h = safeHref(m.src, docId, known); return `<span class="image-description">Image: ${s}${h ? ` — <a href="${escape(h)}" rel="noreferrer">open image</a>` : ""}</span>`; }
  }, {tables:true, noHtmlBlocks:true, noHtmlSpans:true, autolinks:true});
}

export function compile(source: string, id: string, known: Set<string>, config: any) {
  const parsed = core.parseDocument(source, {documentId:id, profile:core.markdownProfile});
  if (!parsed.ok) throw new Error(`${id}: ${JSON.stringify(parsed.diagnostics)}`);
  const graph = parsed.graph;
  const records = [...graph.sequences.values()].filter((r: any) => r.span && !graph.ragIds.has(r.id) && !r.virtualKind) as any[];
  const raw = Buffer.from(source);
  const byParent = new Map<string, any[]>();
  for (const r of records) { const siblings = byParent.get(r.sequence[0]) ?? []; siblings.push(r); byParent.set(r.sequence[0], siblings); }
  for (const a of byParent.values()) a.sort((x,y) => x.span.startByte-y.span.startByte);
  const passages: any[] = [];
  const headings: any[] = [];
  const revision = digest(source);
  const htmlId = (r: any) => `passage-${r.span.startByte}-${r.span.endByte}`;
  const clean = (s: string) => {
    const out = core.stripDocument(s.startsWith("#!renown/") ? s : `#!renown/1.1\n${s}`, {documentId:id, profile:core.markdownProfile});
    if (!out.ok) throw new Error(`${id}: cannot strip a source span`);
    return out.output;
  };
  const renderRange = (start: number, end: number, children: any[], inside: boolean): string => {
    let cursor = start;
    let input = "";
    const slots: string[] = [];
    for (const child of children) {
      input += raw.subarray(cursor, child.span.startByte).toString();
      const marker = `CHROMATICSLOT${digest(id + child.id).slice(0,20)}END`;
      if (source.includes(marker)) throw new Error("Reserved projection marker in source");
      input += `\n\n${marker}\n\n`;
      slots.push(marker);
      cursor = child.span.endByte;
    }
    input += raw.subarray(cursor,end).toString();
    let stripped = clean(input);
    let result = "";
    for (let i=0;i<slots.length;i++) {
      const at = stripped.indexOf(slots[i]);
      result += markdown(stripped.slice(0,at),id,known,headings);
      result += renderSequence(children[i]);
      stripped = stripped.slice(at+slots[i].length);
    }
    return result + markdown(stripped,id,known,headings);
  };
  const renderSequence = (r: any): string => {
    const written = core.writtenTags(graph,r.id);
    const tags = written.map((t: any) => ({...t, tree:core.metaTree(graph,t.occurrence)}));
    const names = tags.map((t: any) => t.name);
    const role = config.roles.find((x: any) => x.tags.some((n: string) => names.includes(n))) ?? config.fallback;
    const children = byParent.get(r.id) ?? [];
    const pid = htmlId(r);
    const ancestor = records.find(a => a.id === r.sequence[0]);
    const record = {id:pid, sequenceId:r.id, parent:ancestor ? htmlId(ancestor) : null, text:r.sequence[1], tags, role:role.id, roleLabel:role.label, startLine:r.span.startLine,endLine:r.span.endLine, startByte:r.span.startByte,endByte:r.span.endByte,source:raw.subarray(r.span.startByte,r.span.endByte).toString(),scope:core.fullTags(graph,r.id),children:children.map(htmlId)};
    passages.push(record);
    const body = renderRange(r.span.startByte,r.span.endByte,children,true);
    const critical = config.preserve.some((t: string) => names.includes(t));
    const section = `<section id="${pid}" class="passage" data-role="${escape(role.id)}" data-rags="${escape(names.join(" "))}" data-critical="${critical}" data-passage="${pid}" tabindex="-1"><div class="passage-meta"><span class="role-label"><span class="role-mark" aria-hidden="true">${escape(role.mark)}</span>${escape(role.label)}</span><button type="button" class="inspect-button" data-inspect="${pid}" aria-label="Inspect ${escape(role.label.toLowerCase())}, line ${r.span.startLine}">Source <span aria-hidden="true">↗</span></button></div><div class="passage-body">${body}</div></section>`;
    return names.includes("owner") && !critical && !names.includes("recommendation") ? `<details class="provenance"><summary>About this document · authorship and source</summary>${section}</details>` : section;
  };
  const html = renderRange(0,raw.length,byParent.get(parsed.documentRootId) ?? [],false);
  passages.sort((a,b)=>a.startByte-b.startByte);
  const title = source.match(/^# (.+)$/m)?.[1] ?? label(id.replace(/\.rn$/,""));
  const links: any[] = [];
  Bun.markdown.render(clean(source), {link:(s,m) => { const href=safeHref(m.href,id,known); links.push({label:s, target:m.href, href, kind:"authored-link"}); return s; }},{noHtmlBlocks:true,noHtmlSpans:true,autolinks:true});
  const roots=passages.filter(x=>!x.parent);
  return {id,title,revision,html,passages,headings,links,words:clean(source).split(/\s+/).filter(Boolean).length,roots:roots.map(p=>p.id),source};
}

export function readCanonical(path: string) {
  const file = realpathSync(path);
  if (file !== root && !file.startsWith(root + sep)) throw new Error("Source is outside canonical repository");
  return readFileSync(file,"utf8");
}
