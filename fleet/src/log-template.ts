/**
 * {<`fleet log-template` renders the two standing records from one timestamp
 * and writes neither unless `--write` is explicit. Existing records are never
 * replaced. ^contract ^invariant ^why>}
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "./util.ts";

interface RunOptions {
  readonly root?: string;
  readonly now?: Date;
  readonly write?: (text: string) => void;
}

interface Template {
  readonly path: string;
  readonly content: string;
}

const USAGE = "usage: fleet log-template <model> <slug> [--write] [--help]\n";
const SAFE_PART = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function localStamp(now: Date): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

function observationContent(model: string, slug: string, created: string): string {
  return `#!renown/1.1
# Observation — ${slug}

{<record: observation
schema: soverain/portrait-observation@1
agent: ${model}
task: TODO
portrait-read: TODO
sources: TODO
created: ${created}
^observation ^portrait>}

## Engagements

{<Replace this template sequence with Sarthak's exact bytes and their source. ^template ^fact-slot>}

{<Replace this template sequence with the agent's reading, confidence, movement, and confirm, revise, or new relation. ^template ^judgment-slot>}

## Close

{<Replace this template sequence with what the engagement confirmed, revised, or added, naming the judgment by its opening words. ^template ^close-slot>}
`;
}

function logContent(model: string, slug: string, created: string, observationPath: string, logPath: string): string {
  return `#!renown/1.1
# Agent log — ${slug}

{<record: agent-log
schema: soverain/renown-agent-log@1
session: ${slug}, generated ${created}
model: ${model}
task: TODO
inputs: TODO
outputs: ${observationPath} | ${logPath}
tools: TODO
measured: TODO
^agent-log ^experience>}

## In order

{<Replace this template sequence with the ordered account of work with Renown. ^template ^in-order-slot>}

## What Renown made easier

{<Replace this template sequence with a fact or confidence-bearing judgment. ^template ^easier-slot>}

## What Renown made harder

{<Replace this template sequence with a fact or confidence-bearing judgment. ^template ^harder-slot>}

## What I would do differently

{<Replace this template sequence with the next working method. ^template ^different-slot>}

## Steelman outcomes

{<When the task evaluates a claim with a steelman outcome, name the clause being judged and attach \`^held(<member>)\` for every member the analysis retains; when no steelman outcome is in scope, state that explicitly. ^template ^steelman-slot>}

## The system

{<Replace this template sequence with measured repository, tool, prompt, sandbox, and lane experience. ^template ^system-slot>}

## Ideas

{<Replace this template sequence with every idea at or above salience 0.01 and its required scalars, change class, drift, and alternatives. ^template ^idea-slot>}
`;
}

export function buildTemplates(model: string, slug: string, now = new Date()): readonly [Template, Template] {
  if (!SAFE_PART.test(model)) throw new Error("model must be a lowercase hyphenated atom");
  if (!SAFE_PART.test(slug)) throw new Error("slug must be a lowercase hyphenated atom");
  if (Number.isNaN(now.getTime())) throw new Error("timestamp must be a valid date");

  const filename = `${localStamp(now)}-${model}-${slug}.rn`;
  const observationPath = `portraits/observations/${filename}`;
  const logPath = `renown-agent-logs/${filename}`;
  const created = now.toISOString();
  return [
    { path: observationPath, content: observationContent(model, slug, created) },
    { path: logPath, content: logContent(model, slug, created, observationPath, logPath) },
  ];
}

export async function run(argv: readonly string[], options: RunOptions = {}): Promise<number> {
  const output = options.write ?? ((text: string) => { process.stdout.write(text); });
  if (argv.includes("--help") || argv.includes("-h")) {
    output(USAGE);
    return 0;
  }
  const unknown = argv.find((arg) => arg.startsWith("-") && arg !== "--write");
  const positionals = argv.filter((arg) => arg !== "--write");
  if (unknown !== undefined || positionals.length !== 2) {
    output(USAGE);
    return 2;
  }

  const [model, slug] = positionals as [string, string];
  const templates = buildTemplates(model, slug, options.now);
  output(templates.map((template) => template.path).join("\n") + "\n");

  if (!argv.includes("--write")) {
    output(templates.map((template) => `\n${template.content}`).join(""));
    return 0;
  }

  const root = options.root ?? REPO_ROOT;
  for (const template of templates) {
    const target = join(root, template.path);
    if (existsSync(target)) throw new Error(`refusing to replace existing record: ${template.path}`);
  }
  for (const template of templates) {
    const target = join(root, template.path);
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, template.content, { encoding: "utf8", flag: "wx" });
  }
  return 0;
}
