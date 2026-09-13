import { createHash, randomUUID } from "node:crypto";

export class WinnowError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}
export function fail(code: string, message: string, status = 400): never { throw new WinnowError(code, message, status); }
export function text(value: unknown, name: string, max = 10000): string {
  if (typeof value !== "string" || !value.trim() || value.length > max || value.includes("\0"))
    return fail("VALIDATION", name + " must be nonempty text of at most " + max + " characters.");
  return value;
}
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("VALIDATION", "Expected an object.");
  return value as Record<string, unknown>;
}
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  const o = value as Record<string, unknown>;
  return "{" + Object.keys(o).sort().filter(k => o[k] !== undefined).map(k => JSON.stringify(k) + ":" + canonical(o[k])).join(",") + "}";
}
export const hash = (value: string | Uint8Array): string => createHash("sha256").update(value).digest("hex");
export const uid = (): string => randomUUID();
export const utf8 = (value: string): Uint8Array => new TextEncoder().encode(value);
export function sliceBytes(value: string, start: number, end: number): string {
  const bytes = utf8(value);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start || end > bytes.length)
    return fail("ANCHOR_RANGE", "The passage range is outside this source version.");
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes.slice(start, end)); }
  catch { return fail("ANCHOR_RANGE", "The passage range splits a Unicode character."); }
}
export type Format = "rn" | "txt" | "md" | "html" | "xml" | "pdf" | "metadata";
export type Relation = "supports" | "contradicts" | "context" | "quotation" | "derivation";
export const RELATIONS: Relation[] = ["supports", "contradicts", "context", "quotation", "derivation"];
export interface Metadata {
  title: string; authors: string[]; publisher: string; date: string; url: string; doi: string;
  type: string; container: string; volume: string; issue: string; pages: string;
}
export function metadata(value: unknown, titleDefault = "Untitled source"): Metadata {
  const o = value === undefined ? {} : object(value);
  const get = (key: string, fallback = "") => {
    if (o[key] === undefined) return fallback;
    if (typeof o[key] !== "string" || (o[key] as string).length > 4000 || (o[key] as string).includes("\0")) return fail("VALIDATION", "Invalid metadata field: " + key);
    return (o[key] as string).trim();
  };
  const authors = o.authors ?? [];
  if (!Array.isArray(authors) || authors.length > 200 || authors.some(a => typeof a !== "string" || a.length > 300 || a.includes("\0")))
    return fail("VALIDATION", "Authors must be a list of names.");
  return { title: get("title", titleDefault) || titleDefault, authors, publisher: get("publisher"),
    date: get("date"), url: get("url"), doi: get("doi"), type: get("type", "document"),
    container: get("container"), volume: get("volume"), issue: get("issue"), pages: get("pages") };
}
export interface Investigation { title: string; description: string; demo: boolean; }
export interface Source { caseId: string; key: string; }
export interface Version {
  sourceId: string; number: number; parentId: string | null;
  rawHash: string; textHash: string; format: Format; metadata: Metadata;
  capturedAt: string; extractor: string; gaps: string[]; authority: string; currentThrough: string;
  metadataOrigin: "manual" | "embedded" | "crossref"; references: string[];
}
export interface Claim { caseId: string; statement: string; originVersionId: string | null; originStart: number | null; originEnd: number | null; }
export interface Evidence {
  caseId: string; claimId: string; versionId: string; start: number; end: number; quotation: string;
  relation: Relation; reviewer: string; rationale: string; supersedes: string | null;
}
export interface Analysis { caseId: string; sourceVersionId: string; targetVersionId: string; mode: string; result: unknown; }
export interface Payloads { investigation: Investigation; source: Source; version: Version; claim: Claim; evidence: Evidence; analysis: Analysis; }
export type Kind = keyof Payloads;
export type RecordOf<K extends Kind> = {
  schema: "winnow-record/1"; id: string; kind: K; writtenAt: string; payload: Payloads[K]; digest: string;
};
export type AnyRecord = { [K in Kind]: RecordOf<K> }[Kind];
export function makeRecord<K extends Kind>(kind: K, payload: Payloads[K], id = uid()): RecordOf<K> {
  const body = { schema: "winnow-record/1" as const, id, kind, writtenAt: new Date().toISOString(), payload };
  return { ...body, digest: hash(canonical(body)) };
}
export function checkRecord(value: unknown): AnyRecord {
  const o = object(value);
  if(Object.keys(o).sort().join(",")!=="digest,id,kind,payload,schema,writtenAt") fail("INTEGRITY","Unknown record fields.");
  if (o.schema !== "winnow-record/1" || typeof o.id !== "string" || !/^[a-f0-9-]{36}$/.test(o.id) ||
      !["investigation", "source", "version", "claim", "evidence", "analysis"].includes(String(o.kind)))
    return fail("INTEGRITY", "Unknown or invalid record identity.");
  const { digest, ...body } = o;
  if (digest !== hash(canonical(body))) return fail("INTEGRITY", "Record digest does not match its contents.");
  object(o.payload);
  const p = o.payload as Record<string, unknown>;
  const fields:Record<string,string>={
    investigation:"demo,description,title",source:"caseId,key",
    version:"authority,capturedAt,currentThrough,extractor,format,gaps,metadata,metadataOrigin,number,parentId,rawHash,references,sourceId,textHash",
    claim:"caseId,originEnd,originStart,originVersionId,statement",
    evidence:"caseId,claimId,end,quotation,rationale,relation,reviewer,start,supersedes,versionId",
    analysis:"caseId,mode,result,sourceVersionId,targetVersionId"
  };
  if(Object.keys(p).sort().join(",")!==fields[String(o.kind)]) fail("INTEGRITY","Unknown or missing payload fields.");
  const id = (v:unknown, nullable=false) => {
    if (nullable && v === null) return;
    if (typeof v !== "string" || !/^[a-f0-9-]{36}$/.test(v)) fail("INTEGRITY","Invalid record reference.");
  };
  const string = (v:unknown,max=10000) => { if(typeof v!=="string" || v.length>max || v.includes("\0")) fail("INTEGRITY","Invalid record text."); };
  const number = (v:unknown,min=0) => { if(!Number.isSafeInteger(v) || (v as number)<min) fail("INTEGRITY","Invalid record number."); };
  if (!Number.isFinite(Date.parse(String(o.writtenAt)))) fail("INTEGRITY","Invalid record time.");
  if (o.kind === "investigation") {
    string(p.title,300); string(p.description); if(typeof p.demo!=="boolean") fail("INTEGRITY","Invalid investigation.");
  } else if (o.kind === "source") { id(p.caseId); string(p.key,4000); }
  else if (o.kind === "version") {
    id(p.sourceId); id(p.parentId,true);number(p.number,1);
    if (![p.rawHash,p.textHash].every(h=>typeof h==="string"&&/^[a-f0-9]{64}$/.test(h))) fail("INTEGRITY","Invalid source digest.");
    if (!["rn","txt","md","html","xml","pdf","metadata"].includes(String(p.format))) fail("INTEGRITY","Invalid source format.");
    if (canonical(metadata(p.metadata))!==canonical(p.metadata)) fail("INTEGRITY","Invalid bibliography metadata.");
    if (!Number.isFinite(Date.parse(String(p.capturedAt)))) fail("INTEGRITY","Invalid capture time.");
    string(p.extractor,300); string(p.authority,100); string(p.currentThrough,1000);
    if(!["official_code","official_bill","house_compilation","unavailable"].includes(String(p.authority))) fail("INTEGRITY","Invalid authority annotation.");
    if(!["manual","embedded","crossref"].includes(String(p.metadataOrigin))) fail("INTEGRITY","Invalid metadata origin.");
    for(const key of ["gaps","references"]) {
      if(!Array.isArray(p[key]) || (p[key] as unknown[]).length>1000) fail("INTEGRITY","Invalid source annotations.");
      (p[key] as unknown[]).forEach(v=>string(v,10000));
    }
  } else if (o.kind === "claim") {
    id(p.caseId);string(p.statement);id(p.originVersionId,true);
    if(p.originVersionId!==null) {number(p.originStart);number(p.originEnd,1);}
    else if(p.originStart!==null||p.originEnd!==null) fail("INTEGRITY","Detached claim has an origin range.");
  } else if (o.kind === "evidence") {
    id(p.caseId);id(p.claimId);id(p.versionId);id(p.supersedes,true);
    number(p.start);number(p.end,1);string(p.quotation,2*1024*1024);string(p.reviewer,300);string(p.rationale);
    if(!RELATIONS.includes(p.relation as Relation)) fail("INTEGRITY","Invalid evidence relationship.");
  } else if (o.kind === "analysis") {id(p.caseId);id(p.sourceVersionId);id(p.targetVersionId);string(p.mode,100);object(p.result);}
  return o as unknown as AnyRecord;
}
