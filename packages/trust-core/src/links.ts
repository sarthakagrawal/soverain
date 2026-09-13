import { dirname, resolve } from "node:path";
import { parseMeshAddress, formatMeshAddress } from "./address.js";
import type { CatalogSnapshot } from "./catalog.js";

export interface AuthoredLink { readonly label: string; readonly target: string; }
export interface ReadingLink extends AuthoredLink { readonly address: string | null; }

/** {<Extract explicit inline Markdown links and URI autolinks from disclosed source, excluding fenced and inline code. These authored edges are separate from shared-rag relationships. Relative file targets resolve only through an authorized local inventory; never by opening the supplied path. ^contract ^authored-links>} */
export function authoredLinks(source: string): readonly AuthoredLink[] {
  const links: AuthoredLink[] = []; let fence: string | null = null;
  for (const line of source.split(/\r?\n/)) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark) { if (!fence) fence = mark; else if (mark[0] === fence[0] && mark.length >= fence.length) fence = null; continue; }
    if (fence || /^ {4}|^\t/.test(line)) continue;
    const text = line.replace(/(`+)([^`]|(?!\1)`)*?\1/g, "");
    for (const match of text.matchAll(/(?<!!)\[([^\]\n]{1,500})\]\(\s*(?:<([^<>\n]+)>|([^\s()]+))\s*(?:"[^"\n]*"\s*)?\)|<(trust:\/\/[^<>\s]+|https?:\/\/[^<>\s]+)>/g)) {
      const target = match[2] ?? match[3] ?? match[4]!;
      if (target.length <= 8192) links.push({ label: match[1] ?? target, target });
      if (links.length >= 2000) return links;
    }
  }
  return links;
}
export function readingLinks(source: string, localPath: string | null, catalog: CatalogSnapshot | null, localAuthority = localPath !== null): readonly ReadingLink[] {
  return authoredLinks(source).map(link => {
    let address: string | null = null;
    try {
      if (link.target.startsWith("trust://")) { const parsed = parseMeshAddress(link.target); if (localAuthority || parsed.authorityKind !== "local") address = formatMeshAddress(parsed); }
      else if (/^https?:\/\//.test(link.target)) { const url = new URL(link.target); if (!url.username && !url.password) address = url.href; }
      else if (localPath && !/^[a-z][a-z0-9+.-]*:/i.test(link.target) && !link.target.startsWith("//")) {
        const path = resolve(dirname(localPath), decodeURIComponent(link.target.split(/[?#]/, 1)[0]!));
        const target = catalog?.documents.find(document => document.path === path);
        if (target) address = `trust://local/documents/${target.id}?rev=${target.projection.edition}`;
      }
    } catch {}
    return { ...link, address };
  });
}
