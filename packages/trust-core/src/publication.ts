import { randomUUID } from "node:crypto";
import { LocalMeshBroker } from "./broker.js";
import { resourceKey, resourceAddress } from "./address.js";
import { contentDigest, projectDocument, OWNER_DISCLOSURE, type DocumentProjection } from "./projection.js";
import { lensIncludes, parseLens, authorLens } from "./lens.js";
import { canonicalJson, identifier, instant, object, text, TrustError } from "./validation.js";
import { DisclosedRenownIndex, passageRelevance } from "./disclosed-index.js";
import { parseHue, chromaticView } from "@soverain/chromatic";
import { parseMeshWillEvaluation, type MeshWillEvaluation } from "./will-view.js";
import { orderPublishedMeshWill } from "../../../fleet/src/will/mesh.js";

export interface PublicArtifact { readonly schema: "trust-publication@1"; readonly id: string; readonly releasedAt: string; readonly title: string; readonly projection: DocumentProjection; readonly lenses: readonly string[]; readonly hues: readonly string[]; readonly will: readonly MeshWillEvaluation[]; }
export interface PublicArtifactStore { load(): Promise<readonly PublicArtifact[]>; replace(artifacts: readonly PublicArtifact[]): Promise<void>; }
export interface PublicationOptions { readonly willOrder?: (resources: readonly string[], house: string, views: readonly MeshWillEvaluation[]) => readonly string[]; }
const escape = (text: string) => text.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const HEADERS = { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" };
const page = (title: string, body: string, theme: string, toggle: string) => `<!doctype html><html lang="en" style="color-scheme:${theme}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title><style>body{font:1.1rem/1.7 ${theme === "light" ? "Georgia,serif" : "system-ui"};max-width:74ch;margin:4rem auto;padding:0 1.5rem;background:light-dark(#f7f5ef,#141d20);color:light-dark(#253c35,#e0eae7)}a{color:light-dark(#295a68,#86d4e5)}pre{white-space:pre-wrap;overflow-wrap:anywhere}nav{display:flex;gap:1rem;flex-wrap:wrap}input,button,select{font:inherit;padding:.5rem}small{display:block;overflow-wrap:anywhere}article{margin:2rem 0}details{border-top:1px solid #8886;padding:1rem 0}.emphasis{border-left:3px solid;padding-left:1rem}:focus-visible{outline:3px solid;outline-offset:3px}</style><nav><a href="/">Trust</a><a href="/search">Explore public knowledge</a><a href="${escape(toggle)}">Use ${theme === "dark" ? "light" : "dark"} appearance</a></nav><main>${body}</main></html>`;

/** {<A public gateway is constructed exclusively from released artifacts. Its independent index has no private catalog, graph, grants, keys or upstream query adapter. Withdrawal removes future reads and index results; already downloaded plaintext cannot be recalled. ^invariant ^public-disclosure>} */
export class PublicationGateway {
  #artifacts = new Map<string, PublicArtifact>();
  #index = new DisclosedRenownIndex("trust-public://releases");
  #tail: Promise<unknown> = Promise.resolve();
  constructor(private readonly store: PublicArtifactStore, private readonly options: PublicationOptions = {}) {}
  list(): readonly PublicArtifact[] { return structuredClone([...this.#artifacts.values()]); }
  async restore(): Promise<void> { await this.#replace(await this.store.load(), false); }
  #validate(artifact: PublicArtifact): PublicArtifact {
    object(artifact, ["schema", "id", "releasedAt", "title", "projection", "lenses", "hues", "will"]);
    if (artifact.schema !== "trust-publication@1") throw new TrustError("TRUST_PUBLICATION_INVALID");
    text(artifact.title, 500); instant(artifact.releasedAt); identifier(artifact.id);
    const projection = projectDocument(artifact.projection.source, artifact.projection.resource, [OWNER_DISCLOSURE]);
    if (canonicalJson(projection) !== canonicalJson(artifact.projection)) throw new TrustError("TRUST_PUBLICATION_PROJECTION_INVALID");
    if (![artifact.lenses, artifact.hues, artifact.will].every(value => Array.isArray(value) && value.length <= 64)) throw new TrustError("TRUST_PUBLICATION_INVALID");
    const lenses = artifact.lenses.map(parseLens); if (new Set(lenses.map(lens => lens.id)).size !== lenses.length) throw new TrustError("TRUST_LENS_DUPLICATE");
    if (artifact.lenses.some((source, index) => source !== authorLens(lenses[index]!))) throw new TrustError("TRUST_PUBLICATION_LENS_PROJECTION_REQUIRED");
    for (const hue of artifact.hues) parseHue(hue);
    for (const input of artifact.will) {
      const view = parseMeshWillEvaluation(input);
      if (view.resource !== resourceKey(projection.resource) || view.principleDigest !== projection.edition) throw new TrustError("TRUST_PUBLICATION_WILL_INVALID");
    }
    orderPublishedMeshWill([], artifact.will[0]?.evaluatorHouse ?? "validation", artifact.will);
    return structuredClone(artifact);
  }
  async #replace(artifacts: readonly PublicArtifact[], persist: boolean): Promise<void> {
    const next = new Map<string, PublicArtifact>(), index = new DisclosedRenownIndex("trust-public://releases");
    try {
      for (const input of artifacts) { const artifact = this.#validate(input); if (next.has(artifact.id)) throw new TrustError("TRUST_PUBLICATION_ALREADY_EXISTS"); next.set(artifact.id, artifact); }
      index.replace([...next.values()].map(artifact => artifact.projection));
      if (persist) await this.store.replace([...next.values()]);
    } catch (error) { index.close(); throw error; }
    this.#index.close(); this.#index = index; this.#artifacts = next;
  }
  async release(artifact: PublicArtifact, groundedPublisher: LocalMeshBroker): Promise<void> {
    const result = this.#tail.then(async () => {
      const validated = this.#validate(artifact);
      if (this.#artifacts.has(validated.id)) throw new TrustError("TRUST_PUBLICATION_ALREADY_EXISTS");
      const released = groundedPublisher.authorizeAndRelease(resourceKey(artifact.projection.resource), "mesh.publish", validated);
      if (contentDigest(released) !== contentDigest(canonicalJson(validated))) throw new TrustError("TRUST_PUBLICATION_RELEASE_INVALID");
      await this.#replace([...this.#artifacts.values(), validated], true);
    }); this.#tail = result.catch(() => {}); return result;
  }
  async withdraw(id: string, groundedPublisher: LocalMeshBroker): Promise<void> {
    const result = this.#tail.then(async () => {
      const current = this.#artifacts.get(identifier(id)); if (!current) throw new TrustError("TRUST_PUBLICATION_UNKNOWN");
      groundedPublisher.authorizeAndRelease(resourceKey(current.projection.resource), "mesh.revoke", { withdraw: id });
      await this.#replace([...this.#artifacts.values()].filter(artifact => artifact.id !== id), true);
    }); this.#tail = result.catch(() => {}); return result;
  }
  handle(request: Request): Response {
    const url = new URL(request.url), headers: Record<string, string> = { ...HEADERS };
    const chosen = url.searchParams.get("theme"), theme = chosen === "dark" || chosen === "light" ? chosen : /(?:^|;\s*)trust-theme=dark(?:;|$)/.test(request.headers.get("cookie") ?? "") ? "dark" : "light";
    if (chosen === "light" || chosen === "dark") headers["Set-Cookie"] = `trust-theme=${theme}; Path=/; Max-Age=31536000; SameSite=Lax; Secure; HttpOnly`;
    const toggle = new URL(url); toggle.searchParams.set("theme", theme === "dark" ? "light" : "dark");
    const respond = (body: string, type: string, status = 200) => new Response(request.method === "HEAD" ? null : body, { status, headers: { ...headers, "Content-Type": type } });
    const html = (title: string, body: string, status = 200) => respond(page(title, body, theme, toggle.pathname + toggle.search), "text/html; charset=utf-8", status);
    if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, HEAD" } });
    try {
      if (url.pathname === "/" || url.pathname === "/search" || url.pathname === "/index.json") {
        const query = (url.searchParams.get("q") ?? "").slice(0, 2000), offset = Number(url.searchParams.get("offset") ?? 0);
        if (!Number.isSafeInteger(offset) || offset < 0) throw new TrustError("TRUST_PAGE_INVALID");
        const matches = query.startsWith("^") ? this.#index.matchCounts(query) : null;
        let results = [...this.#artifacts.values()].filter(artifact => matches ? matches.has(resourceAddress({ ...artifact.projection.resource, revision: artifact.projection.edition })) : `${artifact.title}\n${artifact.projection.text}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
        const relevance = new Map(results.map(artifact => [artifact.id, matches?.get(resourceAddress({ ...artifact.projection.resource, revision: artifact.projection.edition })) ?? passageRelevance(artifact.projection, query)]));
        results.sort((a, b) => relevance.get(b.id)! - relevance.get(a.id)!);
        const lensId = url.searchParams.get("lens");
        if (lensId) {
          const lenses = [...this.#artifacts.values()].flatMap(artifact => artifact.lenses.map(parseLens)).filter(lens => lens.id === lensId);
          if (!lenses.length || new Set(lenses.map(canonicalJson)).size !== 1) return html("Unavailable", "<h1>Select an unambiguous published lens.</h1>", 404);
          const lens = lenses[0]!; results = results.filter(artifact => lensIncludes(artifact.projection, lens));
          if (lens.order === "will") {
            if (!lens.evaluatorHouse) return html("Unavailable", "<h1>Select an evaluator house.</h1>", 503);
            const edition = (artifact: PublicArtifact) => resourceAddress({ ...artifact.projection.resource, revision: artifact.projection.edition });
            const order = (this.options.willOrder ?? orderPublishedMeshWill)(results.map(edition), lens.evaluatorHouse, results.flatMap(artifact => artifact.will));
            const positions = new Map(order.map((resource, index) => [resource, index]));
            results.sort((a, b) => positions.get(edition(a))! - positions.get(edition(b))!);
          }
        }
        const availableLenses = new Map<string, ReturnType<typeof parseLens>>(), ambiguousLenses = new Set<string>();
        for (const artifact of this.#artifacts.values()) for (const source of artifact.lenses) {
          const lens = parseLens(source), prior = availableLenses.get(lens.id);
          if (prior && canonicalJson(prior) !== canonicalJson(lens)) ambiguousLenses.add(lens.id);
          availableLenses.set(lens.id, lens);
        }
        const lensOptions = [...availableLenses.values()].filter(lens => !ambiguousLenses.has(lens.id)).map(lens => `<option value="${escape(lens.id)}"${lens.id === lensId ? " selected" : ""}>${escape(lens.name)}</option>`).join("");
        const visible = results.slice(offset, offset + 100);
        if (url.pathname === "/index.json") return respond(canonicalJson({ total: results.length, offset, items: visible.map(artifact => ({ id: artifact.id, title: artifact.title, kind: artifact.projection.resource.kind, edition: artifact.projection.edition, tags: [...new Set(artifact.projection.passages.flatMap(passage => passage.written.map(tag => tag.name)))] })) }), "application/json");
        const next = new URL(url); next.pathname = "/search"; next.searchParams.set("offset", String(offset + 100));
        return html("Public knowledge", `<h1>Knowledge, openly entrusted.</h1><p>Explore the editions their owners chose to make public.</p><form action="/search"><label>Search <input name="q" value="${escape(query)}"></label><label>Lens <select name="lens"><option value="">Everything</option>${lensOptions}</select></label><button>Find</button></form><p>${results.length} public editions</p>${visible.map(artifact => `<article><a href="/p/${artifact.id}">${escape(artifact.title)}</a><small>${escape(artifact.projection.resource.kind)} · Released ${escape(artifact.releasedAt)}</small></article>`).join("")}${offset + 100 < results.length ? `<a href="${escape(next.pathname + next.search)}">More editions</a>` : ""}`);
      }
      const match = /^\/p\/([A-Za-z0-9._~-]+)(?:\/(source\.rn|provenance\.json|lens-[0-9]+\.rn|hue-[0-9]+\.hue))?$/.exec(url.pathname), artifact = match ? this.#artifacts.get(match[1]!) : null;
      if (!artifact || !match) return html("Unavailable", "<h1>This edition is unavailable.</h1>", 404);
      if (match[2] === "source.rn") { headers["Content-Disposition"] = `attachment; filename="${artifact.id}.rn"`; return respond(artifact.projection.source, "text/plain; charset=utf-8"); }
      if (match[2] === "provenance.json") return respond(canonicalJson({ resource: artifact.projection.resource, edition: artifact.projection.edition, releasedAt: artifact.releasedAt, passages: artifact.projection.passages, will: artifact.will }), "application/json");
      if (match[2]) { const [kind, id] = match[2].split(/[-.]/), source = (kind === "lens" ? artifact.lenses : artifact.hues)[Number(id)]; return source === undefined ? html("Unavailable", "<h1>This resource is unavailable.</h1>", 404) : respond(source, "text/plain; charset=utf-8"); }
      const lenses = artifact.lenses.map(parseLens), lensId = url.searchParams.get("lens"), lens = lenses.find(lens => lens.id === lensId);
      if (lensId && !lens) return html("Unavailable", "<h1>This lens is unavailable.</h1>", 404);
      const allowed = !lens || lensIncludes(artifact.projection, lens), hueIndex = Number(url.searchParams.get("chromatic") ?? 0), hueSource = artifact.hues[hueIndex];
      if (!Number.isSafeInteger(hueIndex) || hueIndex < 0 || (url.searchParams.has("chromatic") && !hueSource)) throw new TrustError("TRUST_HUE_UNKNOWN");
      const presentation = hueSource ? chromaticView(artifact.projection.passages, parseHue(hueSource), url.searchParams.get("hue") ?? lens?.hue ?? "read") : null;
      const link = (key: string, value: string) => { const next = new URL(url); next.searchParams.set(key, value); return escape(next.pathname + next.search); };
      return html(artifact.title, `<h1>${escape(artifact.title)}</h1><nav><a href="?">Read</a>${lenses.map((lens, index) => `<a href="${link("lens", lens.id)}">${escape(lens.name)}</a><a href="/p/${artifact.id}/lens-${index}.rn">Lens source</a>`).join("")}${hueSource ? parseHue(hueSource).hues.map(hue => `<a href="${link("hue", hue.id)}">${escape(hue.label)}</a>`).join("") : ""}${artifact.hues.map((_source, index) => `<a href="${link("chromatic", String(index))}">Chromatic ${index + 1}</a><a href="/p/${artifact.id}/hue-${index}.hue">Chromatic source</a>`).join("")}<a href="/p/${artifact.id}/source.rn">Renown source</a><a href="/p/${artifact.id}/provenance.json">Provenance</a></nav><small>Edition ${artifact.projection.edition}</small>${allowed ? `<article><pre>${escape(artifact.projection.text)}</pre></article>${(presentation?.passages ?? artifact.projection.passages).map(passage => `<details id="${escape(passage.id)}" class="${"emphasized" in passage && passage.emphasized ? "emphasis" : ""}"><summary>${escape(passage.written.map(tag => `^${tag.name}`).join(" ") || "Passage")} · source</summary><pre>${escape(passage.source)}</pre></details>`).join("")}` : "<p>This edition is outside the selected lens.</p>"}<h2>Will</h2><p>Evaluations explicitly released with this edition. They describe principles through an evaluator house and grant no access.</p>${artifact.will.length ? artifact.will.map(view => `<p>${escape(view.exactValue)} · ${escape(view.evaluatorHouse)} · ${escape(view.asOf)} · ${escape(view.status)}</p>`).join("") : "<p>Unmeasured in this publication.</p>"}`);
    } catch { return html("Invalid view", "<h1>This view could not be opened.</h1><p>Check the search, lens or reading selection.</p>", 400); }
  }
  close(): void { this.#index.close(); }
}
/** {<A published lens contains only its validated definition. Unrelated source paragraphs and annotations are not part of the lens attachment and never accompany it implicitly. ^invariant ^published-lens>} */
export function preparePublication(title: string, projection: DocumentProjection, lenses: readonly string[], now: string, options: { readonly hues?: readonly string[]; readonly will?: readonly MeshWillEvaluation[] } = {}): PublicArtifact { return { schema: "trust-publication@1", id: randomUUID(), title, projection, lenses: lenses.map(source => authorLens(parseLens(source))), hues: [...options.hues ?? []], will: [...options.will ?? []], releasedAt: instant(now) }; }
