/** Append-only contestation, proposition succession, and claims-only review packs. */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { commitPaths } from "@soverain/writ-core";
import { canonicalJson, digestRecord, sha256 } from "./canonical.js";
import type { Evidence, PropositionVersion, Reading, Resolution, ReviewPack, ShoreStatement } from "./contracts.js";
import { validateRecord } from "./contracts.js";
import { resolveEvidenceExcerpt } from "./evidence.js";
import { verifyReading } from "./reading.js";
import { ShoreStore } from "./store.js";

export interface ResolveInput {
  readonly reading: Reading;
  readonly statementId: string;
  readonly resolverId: string;
  readonly resolverRole: Resolution["resolverRole"];
  readonly verdict: Resolution["verdict"];
  readonly correctedText?: string;
  readonly editKind?: PropositionVersion["editKind"];
  readonly relation?: "supersedes" | "splits" | "merges";
  readonly note?: string;
  readonly resolvedAt: string;
  readonly evidenceChallenge?: { readonly evidenceId: string; readonly reason: string };
}

export function statementDigest(statement: ShoreStatement): string {
  return sha256(canonicalJson(statement));
}

function successor(original: PropositionVersion, text: string, editKind: PropositionVersion["editKind"]): PropositionVersion {
  const body = {
    handle: original.handle,
    version: original.version + 1,
    text,
    predecessorDigest: original.digest,
    editKind,
  };
  return Object.freeze({ ...body, digest: digestRecord(body) });
}

function driftFor(editKind: PropositionVersion["editKind"]): string {
  switch (editKind) {
    case "narrow":
      return ",drift(scope-narrowed[1](judge(shore-user)))";
    case "widen":
      return ",drift(scope-widened[1](judge(shore-user)))";
    case "split":
      return ",drift(referent-split[1](judge(shore-user)))";
    case "merge":
      return ",drift(referent-merged[1](judge(shore-user)))";
    case "initial":
    case "clarify":
      return "";
  }
}

function appendRenownVersion(store: ShoreStore, original: PropositionVersion, corrected: PropositionVersion): void {
  const relativePath = `renown/entities/${original.handle}.rn`;
  const path = join(store.root, relativePath);
  let source = readFileSync(path, "utf8");
  const active = `^def-v${original.version}(active)`;
  if (!source.includes(active)) throw new Error(`Renown proposition ${original.handle} no longer has ${active}`);
  const kind = corrected.editKind === "initial" ? "clarify" : corrected.editKind;
  source = source.replace(active, `^def-v${original.version}(superseded_by(def-v${corrected.version}),edit(${kind})${driftFor(kind)})`);
  source = `${source.trimEnd()}\n\nRevised definition:\n\n{<${corrected.text.replaceAll("^", "")} ^def-v${corrected.version}(active)>}\n`;
  writeFileSync(path, source, "utf8");
  const committed = commitPaths(store.library, [relativePath], {
    verb: "track",
    subject: "append proposition correction",
    meta: { handle: original.handle, version: String(corrected.version), edit: kind },
  });
  if (!committed.ok) throw new Error(committed.errors.map((error) => error.message).join("; "));
}

export function createResolution(store: ShoreStore, input: ResolveInput): Resolution {
  if (!verifyReading(input.reading)) throw new Error("cannot resolve a reading whose seal does not verify");
  const statement = input.reading.statements.find((candidate) => candidate.statementId === input.statementId);
  if (statement === undefined) throw new Error(`reading has no statement ${input.statementId}`);
  if (input.evidenceChallenge !== undefined && !statement.evidenceIds.includes(input.evidenceChallenge.evidenceId)) {
    throw new Error(`evidence challenge cites evidence outside statement ${input.statementId}`);
  }
  const digest = statementDigest(statement);
  const history = resolutionsFor(store, input.reading.seal)
    .filter((resolution) => resolution.statementDigest === digest && resolution.resolverId === input.resolverId);
  const requestedText = input.correctedText?.trim();
  const requestedEditKind = input.editKind ?? "clarify";
  const requestedRelation = input.relation ?? "supersedes";
  const exactReplay = history.find((resolution) =>
    resolution.resolverRole === input.resolverRole &&
    resolution.verdict === input.verdict &&
    resolution.note === (input.note ?? "") &&
    resolution.resolvedAt === input.resolvedAt &&
    canonicalJson(resolution.evidenceChallenge) === canonicalJson(input.evidenceChallenge ?? null) &&
    (requestedText === undefined
      ? resolution.correction === null
      : resolution.correction?.proposition.text === requestedText &&
        resolution.correction.proposition.editKind === requestedEditKind &&
        resolution.correction.relation === requestedRelation)
  );
  if (exactReplay !== undefined) return exactReplay;
  const prior = history.at(-1);
  if (input.correctedText !== undefined && input.correctedText.trim().length === 0) {
    throw new Error("a corrected proposition cannot be empty");
  }
  if (input.correctedText !== undefined && (input.editKind === "split" || input.editKind === "merge")) {
    throw new Error(`${input.editKind} requires explicit Renown source and target handles; Shore will not encode it as a one-successor correction`);
  }
  if (input.correctedText !== undefined && requestedEditKind === "initial") {
    throw new Error("a correction cannot be encoded as an initial proposition version");
  }
  const expectedRelation = requestedEditKind === "split" ? "splits" : requestedEditKind === "merge" ? "merges" : "supersedes";
  if (input.correctedText !== undefined && requestedRelation !== expectedRelation) {
    throw new Error(`correction edit ${requestedEditKind} requires relation ${expectedRelation}`);
  }
  const baseProposition = prior?.correction?.proposition ?? statement.proposition;
  const corrected = input.correctedText === undefined
    ? null
    : successor(baseProposition, input.correctedText.trim(), requestedEditKind);
  const body = {
    schema: "shore/resolution@1" as const,
    readingSeal: input.reading.seal,
    statementDigest: digest,
    resolverId: input.resolverId,
    resolverRole: input.resolverRole,
    verdict: input.verdict,
    correction: corrected === null ? null : { proposition: corrected, relation: requestedRelation },
    note: input.note ?? "",
    resolvedAt: input.resolvedAt,
    evidenceChallenge: input.evidenceChallenge ?? null,
  };
  const resolution = validateRecord("shore/resolution@1", { ...body, resolutionId: `resolution:${digestRecord(body)}` }) as Resolution;
  const existing = store.find<Resolution & Record<string, unknown>>(
    "shore/resolution@1",
    (candidate) => candidate.resolutionId === resolution.resolutionId,
  );
  if (existing !== null) return existing;
  if (corrected !== null && input.resolverRole === "self") appendRenownVersion(store, baseProposition, corrected);
  return resolution;
}

export function persistResolution(store: ShoreStore, resolution: Resolution): Resolution {
  return store.append("shore/resolution@1", resolution as unknown as Record<string, unknown>, "record reading resolution").value as unknown as Resolution;
}

export function resolutionsFor(store: ShoreStore, readingSeal: string): readonly Resolution[] {
  return Object.freeze(
    store
      .list<Resolution & Record<string, unknown>>("shore/resolution@1")
      .filter((resolution) => resolution.readingSeal === readingSeal)
      .sort((left, right) => left.resolvedAt.localeCompare(right.resolvedAt) || left.resolutionId.localeCompare(right.resolutionId)),
  );
}

export function latestResolutionByResolver(resolutions: readonly Resolution[]): ReadonlyMap<string, Resolution> {
  const result = new Map<string, Resolution>();
  for (const resolution of resolutions) result.set(`${resolution.statementDigest}\0${resolution.resolverId}`, resolution);
  return result;
}

export interface ReviewPackOptions {
  readonly reading: Reading;
  readonly evidence: readonly Evidence[];
  readonly selectedEvidenceIds?: readonly string[];
  readonly now: string;
}

export function createReviewPack(options: ReviewPackOptions): ReviewPack {
  if (!verifyReading(options.reading)) throw new Error("cannot pack an invalid reading");
  const selected = new Set(options.selectedEvidenceIds ?? []);
  const eligible = new Set(options.reading.statements.flatMap((statement) => [
    ...statement.evidenceIds,
    ...(statement.competing?.evidenceIds ?? []),
  ]));
  for (const id of selected) {
    if (!eligible.has(id)) throw new Error(`review pack evidence ${id} is outside the sealed reading`);
  }
  const evidenceById = new Map(options.evidence.map((record) => [record.evidenceId, record] as const));
  const selectedEvidence = [...selected].sort().map((id) => {
    const record = evidenceById.get(id);
    if (record === undefined) throw new Error(`review pack names unknown evidence ${id}`);
    return { evidenceId: record.evidenceId, excerpt: resolveEvidenceExcerpt(record) };
  });
  const body = {
    schema: "shore/review-pack@1" as const,
    readingSeal: options.reading.seal,
    subject: options.reading.subject,
    statements: options.reading.statements.map((statement) => ({
      statementDigest: statementDigest(statement),
      statementId: statement.statementId,
      proposition: statement.proposition,
      domain: statement.domain,
    })),
    selectedEvidence,
    createdAt: options.now,
  };
  return validateRecord("shore/review-pack@1", { ...body, digest: sha256(canonicalJson(body)) }) as ReviewPack;
}

export function verifyReviewPack(pack: ReviewPack): boolean {
  const { digest, ...body } = pack;
  return sha256(canonicalJson(body)) === digest;
}

export interface ReviewResponse {
  readonly statementDigest: string;
  readonly verdict: Resolution["verdict"];
  readonly correctedText?: string;
  readonly note: string;
  readonly resolvedAt: string;
}

export interface ResolutionBundle {
  readonly schema: "shore/resolution-bundle@1";
  readonly packDigest: string;
  readonly readingSeal: string;
  readonly resolverId: string;
  readonly resolverRole: "trusted-reader";
  readonly responses: readonly ReviewResponse[];
  readonly createdAt: string;
  readonly digest: string;
}

export function sealResolutionBundle(input: Omit<ResolutionBundle, "schema" | "digest">): ResolutionBundle {
  const body = { schema: "shore/resolution-bundle@1" as const, ...input };
  return Object.freeze({ ...body, digest: sha256(canonicalJson(body)) });
}

export function verifyResolutionBundle(bundle: ResolutionBundle, pack: ReviewPack): boolean {
  if (bundle === null || typeof bundle !== "object" || !Array.isArray(bundle.responses)) return false;
  if (!verifyReviewPack(pack) || bundle.schema !== "shore/resolution-bundle@1") return false;
  if (bundle.packDigest !== pack.digest || bundle.readingSeal !== pack.readingSeal || bundle.resolverRole !== "trusted-reader") return false;
  if (typeof bundle.resolverId !== "string" || bundle.resolverId.length === 0 || typeof bundle.createdAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(bundle.createdAt)) return false;
  const statementDigests = new Set(pack.statements.map((statement) => statement.statementDigest));
  const seen = new Set<string>();
  for (const response of bundle.responses) {
    if (response === null || typeof response !== "object" || typeof response.statementDigest !== "string") return false;
    if (!statementDigests.has(response.statementDigest) || seen.has(response.statementDigest)) return false;
    if (!["true", "false", "partly", "unclear"].includes(response.verdict)) return false;
    if (typeof response.resolvedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(response.resolvedAt) || typeof response.note !== "string") return false;
    if (response.correctedText !== undefined && (typeof response.correctedText !== "string" || response.correctedText.trim().length === 0)) return false;
    seen.add(response.statementDigest);
  }
  if (typeof bundle.digest !== "string") return false;
  const { digest, ...body } = bundle;
  return sha256(canonicalJson(body)) === digest;
}

export function importResolutionBundle(store: ShoreStore, reading: Reading, pack: ReviewPack, bundle: ResolutionBundle): readonly Resolution[] {
  if (!verifyResolutionBundle(bundle, pack)) throw new Error("review response bundle failed digest or scope verification");
  if (reading.seal !== bundle.readingSeal) throw new Error("review response bundle belongs to a different reading");
  const statementByDigest = new Map(pack.statements.map((statement) => [statement.statementDigest, statement.statementId]));
  return Object.freeze(bundle.responses.map((response) => {
    const statementId = statementByDigest.get(response.statementDigest);
    if (statementId === undefined) throw new Error("review response cites an unknown statement");
    const statement = reading.statements.find((candidate) => candidate.statementId === statementId);
    if (statement === undefined || statementDigest(statement) !== response.statementDigest) throw new Error("review response statement does not match the sealed reading");
    const correction = response.correctedText === undefined ? null : (() => {
      const propositionBody = {
        handle: statement.proposition.handle,
        version: statement.proposition.version + 1,
        text: response.correctedText.trim(),
        predecessorDigest: statement.proposition.digest,
        editKind: "clarify" as const,
      };
      return { proposition: { ...propositionBody, digest: digestRecord(propositionBody) }, relation: "supersedes" as const };
    })();
    const body = {
      schema: "shore/resolution@1" as const,
      readingSeal: reading.seal,
      statementDigest: response.statementDigest,
      resolverId: bundle.resolverId,
      resolverRole: "trusted-reader",
      verdict: response.verdict,
      note: response.note,
      resolvedAt: response.resolvedAt,
      correction,
      evidenceChallenge: null,
    };
    const resolution = validateRecord("shore/resolution@1", { ...body, resolutionId: `resolution:${digestRecord(body)}` }) as Resolution;
    return persistResolution(store, resolution);
  }));
}

function htmlJson(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c").replaceAll("&", "\\u0026");
}

/** A no-install, claims-first hearing. Evidence appears only when explicitly packed. */
export function renderReviewPackHtml(pack: ReviewPack): string {
  if (!verifyReviewPack(pack)) throw new Error("cannot render an invalid review pack");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Shore review · ${pack.subject.replaceAll("<", "&lt;")}</title>
<style>:root{--p:#eee9df;--i:#171714;--m:#6d685e;--a:#b84117}*{box-sizing:border-box}body{margin:0;background:var(--p);color:var(--i);font:16px/1.45 Helvetica,Arial,sans-serif}.w{width:min(900px,calc(100% - 32px));margin:auto;padding:36px 0 80px}h1{font:700 clamp(50px,10vw,92px)/.8 Georgia,serif;letter-spacing:-.06em;margin:0 0 22px}header{border-bottom:4px solid;padding-bottom:20px}.meta{font:11px ui-monospace,monospace;text-transform:uppercase;letter-spacing:.08em;color:var(--m)}article{display:grid;grid-template-columns:55px 1fr;gap:16px;border-bottom:1px solid;padding:22px 0}.claim{font:22px/1.3 Georgia,serif;margin:0 0 14px}.buttons{display:flex;flex-wrap:wrap}.buttons button,button.export{border:1px solid;border-radius:0;background:transparent;padding:8px 11px;text-transform:uppercase;font:700 11px ui-monospace,monospace}.buttons button+button{border-left:0}.buttons button[aria-pressed=true]{background:var(--i);color:var(--p)}label{display:grid;gap:5px;margin-top:11px;font-size:12px;font-weight:700}input,textarea{border:1px solid;background:#ffffff4d;padding:9px;font:inherit}button.export{margin-top:25px;background:var(--i);color:var(--p)}button:focus-visible,input:focus-visible,textarea:focus-visible{outline:3px solid var(--a);outline-offset:3px}.evidence{border-left:3px solid var(--a);padding-left:12px}@media(max-width:560px){article{grid-template-columns:1fr}}@media(forced-colors:active){.buttons button[aria-pressed=true],button.export{forced-color-adjust:none;background:CanvasText;color:Canvas}}</style></head>
<body><main class="w"><header><p class="meta">Shore · claims-first review</p><h1>A reading of ${pack.subject.replaceAll("<", "&lt;")}</h1><p>This is the same sealed claim set. Your answers do not alter the original, and neither resolver is treated as authoritative.</p><p class="meta">Reading ${pack.readingSeal} · pack ${pack.digest}</p></header>
<section id="shared-evidence" hidden><h2>Evidence the subject explicitly chose to share</h2><div id="shared-evidence-list"></div></section><label>Resolver name<input id="resolver" value="trusted-reader" required></label><section id="claims"></section><button class="export" id="export" type="button">Export response bundle</button><p id="status" role="status" aria-live="polite"></p></main>
<script>const PACK=${htmlJson(pack)};const answers=new Map();if(PACK.selectedEvidence.length){const section=document.getElementById('shared-evidence');section.hidden=false;const list=document.getElementById('shared-evidence-list');for(const evidence of PACK.selectedEvidence){const item=document.createElement('blockquote');item.className='evidence';item.textContent=evidence.excerpt;item.setAttribute('data-evidence-id',evidence.evidenceId);list.append(item)}}const root=document.getElementById('claims');for(const [i,s] of PACK.statements.entries()){const a=document.createElement('article');const n=document.createElement('div');n.className='meta';n.textContent=String(i+1).padStart(2,'0')+' · '+s.domain;const b=document.createElement('div');const p=document.createElement('p');p.className='claim';p.textContent=s.proposition.text;const buttons=document.createElement('div');buttons.className='buttons';let selected=null;const lc=document.createElement('label');lc.textContent='A more accurate claim';const c=document.createElement('textarea');c.rows=2;lc.append(c);const ln=document.createElement('label');ln.textContent='What it missed';const t=document.createElement('textarea');t.rows=2;ln.append(t);const update=()=>{if(selected===null)return;answers.set(s.statementDigest,{statementDigest:s.statementDigest,verdict:selected,correctedText:c.value.trim()||undefined,note:t.value.trim(),resolvedAt:new Date().toISOString().replace(/\\.\\d{3}Z$/,'Z')})};for(const verdict of ['true','partly','false','unclear']){const button=document.createElement('button');button.type='button';button.textContent=verdict;button.setAttribute('aria-pressed','false');button.onclick=()=>{selected=verdict;update();for(const x of buttons.children)x.setAttribute('aria-pressed',String(x===button))};buttons.append(button)}c.oninput=update;t.oninput=update;b.append(p,buttons,lc,ln);a.append(n,b);root.append(a)}
const canonical=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');document.getElementById('export').onclick=async()=>{const resolverId=document.getElementById('resolver').value.trim();if(!resolverId){document.getElementById('status').textContent='Name this resolver first.';return}const createdAt=new Date().toISOString().replace(/\\.\\d{3}Z$/,'Z');const body={schema:'shore/resolution-bundle@1',packDigest:PACK.digest,readingSeal:PACK.readingSeal,resolverId,resolverRole:'trusted-reader',responses:[...answers.values()],createdAt};const digest=hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(body))));const out={...body,digest};const url=URL.createObjectURL(new Blob([JSON.stringify(out,null,2)+'\\n'],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='shore-response-'+PACK.digest.slice(0,12)+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);document.getElementById('status').textContent='Digested response bundle exported.'};</script></body></html>`;
}
