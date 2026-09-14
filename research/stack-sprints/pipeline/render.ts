#!/usr/bin/env bun
/**
 * `bun run research/stack-sprints/pipeline/render.ts --role researcher|builder --brief <slug>
 *    --worktree <path> --branch <name> --base <sha> [--research <path>] [--model "<name>"]
 *    [--stamp YYYY-MM-DD-HHMM] [--agent <id>] [--out <path>] [--root <repo>]`
 *
 * {<Renders the exact prompt one agent of the research-then-build pipeline
 * receives and writes it to research/stack-sprints/pipeline/rendered/<role>-<slug>.md,
 * so that what every agent was told is a versioned byte string and not the
 * orchestrator's memory. The standing preamble is read from the fenced block of
 * agent-instructions-standing-preamble.rn at render time, never copied by hand.
 * ^decision ^why ^versioned-bytes>}
 *
 * {<The builder's prompt is refused unless a research record exists and its
 * header says `status: complete`; the record's sha256 is embedded so the build
 * record can cite the bytes it built from and the gate can diff them. A
 * template variable with no value is an error, never a literal left in the
 * prompt. ^decision ^freeze-receipt ^no-unfilled-variable>}
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export const PIPELINE_DIR = "research/stack-sprints/pipeline";
export const RESEARCH_DIR = "research/stack-sprints/research";
export const PREAMBLE_FILE = "agent-instructions-standing-preamble.rn";
export const ROLES = ["researcher", "builder"] as const;
export type Role = (typeof ROLES)[number];

export type RenderCode = "RP001" | "RP002" | "RP003" | "RP004" | "RP005";

export class RenderError extends Error {
  constructor(
    readonly code: RenderCode,
    message: string,
  ) {
    super(message);
    this.name = "RenderError";
  }
}

/** The one fenced block in the standing-preamble file, without the fence lines. */
export function extractPreamble(text: string): string {
  const lines = text.split("\n");
  const start = lines.indexOf("```");
  if (start === -1) throw new RenderError("RP001", `${PREAMBLE_FILE}: no fenced block`);
  const end = lines.indexOf("```", start + 1);
  if (end === -1) throw new RenderError("RP001", `${PREAMBLE_FILE}: the fenced block never closes`);
  const block = lines
    .slice(start + 1, end)
    .join("\n")
    .trim();
  if (!block.startsWith("STANDING PREAMBLE")) throw new RenderError("RP001", `${PREAMBLE_FILE}: the fenced block is not the preamble`);
  return block;
}

export function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** The `status:` line of a research record's header, or null when it has none. */
export function researchStatus(text: string): string | null {
  const m = /^status:\s*(\S+)/m.exec(text);
  return m ? m[1]! : null;
}

export interface RenderOptions {
  readonly root: string;
  readonly role: Role;
  readonly brief: string;
  readonly worktree: string;
  readonly branch: string;
  readonly base: string;
  readonly research?: string;
  readonly model?: string;
  readonly stamp?: string;
  readonly agent?: string;
}

export interface Rendered {
  readonly text: string;
  readonly vars: Readonly<Record<string, string>>;
}

interface RoleSpec {
  readonly template: string;
  readonly writeSet: (slug: string) => string;
  readonly writeSetDir: string;
  readonly record: (slug: string) => string;
}

const ROLE_SPEC: Record<Role, RoleSpec> = {
  researcher: {
    template: "scopes/stack-sprints/researcher.ts",
    writeSet: (slug) => `${RESEARCH_DIR}/ (your record ${slug}.rn and, only if it must be split, sibling files named ${slug}-<part>.rn)`,
    writeSetDir: RESEARCH_DIR,
    record: (slug) => `${RESEARCH_DIR}/${slug}.rn`,
  },
  builder: {
    template: "scopes/stack-sprints/builder.ts",
    writeSet: () =>
      "research/stack-sprints/ (harness, spines, tissues, registry, tests, program.rn, commissions, results, pipeline/records, and the readings and requests a cycle appends — never the research record, which is frozen), approvals/ (one card and its payload), packages/sprint-core/ (only where the research record's build spec names the change)",
    writeSetDir: `${PIPELINE_DIR}/records`,
    record: (slug) => `${PIPELINE_DIR}/records/build-${slug}.rn`,
  },
};

export function defaultStamp(now: Date = new Date()): string {
  return now.toISOString().slice(0, 16).replace("T", "-").replace(":", "");
}

export function renderPrompt(opts: RenderOptions): Rendered {
  if (!(ROLES as readonly string[]).includes(opts.role)) throw new RenderError("RP002", `unknown role ${opts.role}`);
  const briefPath = join(opts.root, PIPELINE_DIR, "briefs", `${opts.brief}.md`);
  if (!existsSync(briefPath)) throw new RenderError("RP003", `no brief at ${briefPath}`);
  const preamble = extractPreamble(readFileSync(join(opts.root, PREAMBLE_FILE), "utf8"));
  const common = readFileSync(join(opts.root, PIPELINE_DIR, "role-common.md"), "utf8");
  const task = readFileSync(join(opts.root, PIPELINE_DIR, `role-${opts.role}.md`), "utf8");
  const brief = readFileSync(briefPath, "utf8");
  const model = opts.model ?? "Claude Opus 5";
  const stamp = opts.stamp ?? defaultStamp();
  const agent = opts.agent ?? `${opts.role}-${opts.brief}`;

  let researchPath = "none";
  let researchDigest = "none";
  if (opts.role === "builder") {
    if (opts.research === undefined) throw new RenderError("RP004", "the builder's prompt needs --research <path to the research record>");
    const p = resolve(opts.root, opts.research);
    if (!existsSync(p)) throw new RenderError("RP004", `no research record at ${p}`);
    const text = readFileSync(p, "utf8");
    const status = researchStatus(text);
    if (status !== "complete") throw new RenderError("RP005", `research record status is ${status ?? "missing"}, not complete`);
    researchPath = opts.research;
    researchDigest = sha256(text);
  }

  const spec = ROLE_SPEC[opts.role];
  const record = spec.record(opts.brief);
  const vars: Record<string, string> = {
    AGENT_ID: agent,
    ROLE: opts.role,
    SLUG: opts.brief,
    MODEL: model,
    MODEL_SLUG: model
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, ""),
    WORKTREE: opts.worktree,
    BRANCH: opts.branch,
    BASE: opts.base,
    STAMP: stamp,
    TEMPLATE: spec.template,
    WRITE_SET: spec.writeSet(opts.brief),
    WRITE_SET_DIR: spec.writeSetDir,
    RECORD_PATH: record,
    RECORD_BASENAME: record.split("/").pop()!,
    RESEARCH_PATH: researchPath,
    RESEARCH_DIGEST: researchDigest,
    PROGRAM: "research/stack-sprints",
  };
  const fill = (text: string): string =>
    text.replace(/\{\{([A-Z_]+)\}\}/g, (_match, key: string) => {
      const value = vars[key];
      if (value === undefined) throw new RenderError("RP002", `unfilled variable {{${key}}}`);
      return value;
    });
  const body = `${fill(common).trim()}\n\n${fill(task).trim()}`;
  if (/\{\{[A-Z_]+\}\}/.test(body)) throw new RenderError("RP002", "unfilled variable in rendered prompt");
  const text = `${preamble}\n\n---\n\n${body}\n\n=== THE BRIEF (${PIPELINE_DIR}/briefs/${opts.brief}.md, verbatim) ===\n\n${brief.trim()}\n`;
  return Object.freeze({ text, vars: Object.freeze(vars) });
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const flag = (name: string): string | undefined => {
    const i = argv.indexOf(name);
    return i === -1 || argv[i + 1] === undefined ? undefined : argv[i + 1];
  };
  const need = (name: string): string => {
    const v = flag(name);
    if (v === undefined) {
      process.stderr.write(`render: ${name} is required\n`);
      process.exit(2);
    }
    return v;
  };
  const root = resolve(flag("--root") ?? resolve(import.meta.dir, "..", "..", ".."));
  try {
    const role = need("--role") as Role;
    const brief = need("--brief");
    const research = flag("--research");
    const model = flag("--model");
    const stamp = flag("--stamp");
    const agent = flag("--agent");
    const rendered = renderPrompt({
      root,
      role,
      brief,
      worktree: need("--worktree"),
      branch: need("--branch"),
      base: need("--base"),
      ...(research === undefined ? {} : { research }),
      ...(model === undefined ? {} : { model }),
      ...(stamp === undefined ? {} : { stamp }),
      ...(agent === undefined ? {} : { agent }),
    });
    const out = resolve(root, flag("--out") ?? join(PIPELINE_DIR, "rendered", `${role}-${brief}.md`));
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, rendered.text, "utf8");
    process.stdout.write(`${out}\t${Buffer.byteLength(rendered.text)}\t${sha256(rendered.text)}\n`);
  } catch (error) {
    if (error instanceof RenderError) {
      process.stderr.write(`render: ${error.code} ${error.message}\n`);
      process.exit(error.code === "RP002" && error.message.startsWith("unknown role") ? 2 : 1);
    }
    throw error;
  }
}
