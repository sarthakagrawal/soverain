export const CANDIDATE_SCHEMA = "soverain/dialectic-candidate@1" as const;
export const FULL_COMMIT_SHA = /^[0-9a-f]{40}$/u;

export interface CandidateRecord {
  readonly schema: typeof CANDIDATE_SCHEMA;
  readonly run: string;
  readonly branch: string;
  readonly base: string;
  readonly sha: string;
}

function firstRecord(source: string): RegExpMatchArray | null {
  const normalized = source.replace(/\r\n?/gu, "\n");
  const body = normalized.replace(/^\uFEFF?#!renown\/1\.1\n?/u, "").trimStart();
  if (!body.startsWith("{<record: candidate\n")) return null;
  return body.match(/^\{<record: candidate\n([\s\S]*?)\n\^candidate>\}/u);
}

function field(body: string, name: string): string | null {
  const match = body.match(new RegExp(`^${name}:\\s*(.*?)$`, "mu"));
  const value = match?.[1]?.trim();
  return value === undefined || value === "" ? null : value;
}

export function parseCandidate(source: string): CandidateRecord | null {
  const record = firstRecord(source);
  if (record === null) return null;
  const body = record[1]!;
  const schema = field(body, "schema");
  const run = field(body, "run");
  const branch = field(body, "branch");
  const base = field(body, "base");
  const sha = field(body, "sha");
  if (schema !== CANDIDATE_SCHEMA || run === null || branch === null || base === null || sha === null || !FULL_COMMIT_SHA.test(sha)) return null;
  return { schema: CANDIDATE_SCHEMA, run, branch, base, sha };
}

export function candidateProse(source: string): string {
  const record = firstRecord(source);
  if (record === null) return source.replace(/\r\n?/gu, "\n").trim();
  const normalized = source.replace(/\r\n?/gu, "\n");
  const offset = normalized.indexOf(record[0]!);
  return offset === -1 ? "" : normalized.slice(offset + record[0]!.length).trim();
}

export function renderCandidate(record: CandidateRecord, prose = ""): string {
  if (!FULL_COMMIT_SHA.test(record.sha)) throw new Error(`candidate sha is not a full commit: ${record.sha}`);
  const body = [
    "#!renown/1.1",
    "",
    "{<record: candidate",
    `schema: ${record.schema}`,
    `run: ${record.run}`,
    `branch: ${record.branch}`,
    `base: ${record.base}`,
    `sha: ${record.sha}`,
    "^candidate>}",
  ].join("\n");
  const tail = prose.replace(/\r\n?/gu, "\n").trim();
  return `${body}${tail === "" ? "\n" : `\n\n${tail}\n`}`;
}
