#!/usr/bin/env bun
/**
 * `fleet new` — the record-template scaffolder (design/corpus-citation-
 * compiler.rn §3, "(C) `fleet new` — the templates"). Reads one of the eight
 * `fleet/templates/*.rn` files, substitutes what it can know, and emits an
 * `<angle-bracket>` slot for everything it cannot.
 *
 * {<Templates are themselves real renown documents (`record: record-
 * template`, schema `soverain/record-template@1`) rather than a bespoke JSON
 * or YAML manifest, because the header they scaffold is renown too — a
 * format that cannot represent itself in its own language would be a strange
 * thing to hand to authors writing renown all day. The header-to-emit lives
 * inside a fenced ` ```renown-template ` code block for the same reason
 * `design-questions/FORMAT.rn` and `portraits/FORMAT.rn` already fence their
 * own literal `{<record: ...>}` examples: a markdown host profile never
 * parses fenced code as sequences, so a template can contain `{{TOKEN}}` and
 * `<slot>` placeholders — syntax that would otherwise look like malformed
 * renown — right next to a real `record:`/`schema:` line, and the template
 * FILE ITSELF still passes `renown check` (verified empirically against
 * `design-questions/FORMAT.rn` and `portraits/FORMAT.rn`, both of which do
 * exactly this today and both of which check clean). ^decision ^why>}
 *
 * {<Six substitution tokens, no more: `{{DATE}}` (local `YYYY-MM-DD`),
 * `{{TIME}}` (local `HHMM`), `{{DATETIME}}` (`{{DATE}} HH:MM`), `{{MODEL}}`
 * (from `--model`, defaulting to the documented placeholder
 * `MODEL_PLACEHOLDER` below — never a guessed model name), `{{SLUG}}` (from
 * `--slug`), and `{{ID}}` — computed AFTER the target filename is known, as
 * that filename's own basename with `.rn` stripped, because several schemas
 * require `id` to equal the filename (design-question, portrait, review,
 * design-note) and the tool must never let those two drift out of sync with
 * each other. `soverain/plan@1` is the deliberate exception: its `id:` line
 * composes `{{SLUG}}-{{DATE}}` directly rather than using `{{ID}}`, because
 * the real corpus's `id:` field for plans (worktrees/renown-corpus-tooling/
 * plans/*.rn) never equals the `PLAN_<slug>_<date>.rn` filename stem — see
 * `fleet/templates/plan.rn`'s own prose for the full argument. ^decision
 * ^tokens>}
 *
 * {<Everything a schema's real corpus needs but this tool cannot know —
 * `subject`, `verdict`, `kind`, free prose of any kind — is an explicit
 * `<angle-bracket>` slot in the template's fenced block, never a plausible-
 * looking default. The exceptions are values that are true structural
 * defaults for a BRAND NEW record rather than guesses about its content:
 * `status: open`/`DRAFT` (a record that did not exist a moment ago cannot
 * already be answered or corrected), `supersedes: none` (nothing preceded
 * it), and a `sources:` line left truly empty (the design note's own words:
 * "the `sources:` line as an empty scaffold"). None of these claims a fact
 * about the world the tool has no way to check; they claim a fact about the
 * record's own age, which the tool always knows. ^decision ^why>}
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { REPO_ROOT } from "./util.ts";

export const TEMPLATES_DIR = join(REPO_ROOT, "fleet/templates");

/** Never a guessed model name (^decision ^why above): a fixed, documented, obviously-not-real string. */
export const MODEL_PLACEHOLDER = "unspecified-model";

const USAGE = `fleet new <schema> [--slug <s>] [--model <m>] [--out <path>] [--stdout] [--force]
fleet new --list                 list every template: schema, directory, filename convention
fleet new                        (no schema) — same as --list

  <schema>   the full schema string (soverain/portrait@1) or its slug (portrait)
  --slug     the record's slug/topic; required when the schema's filename or
             body needs it (every schema except format)
  --model    the authoring model string; default: '${MODEL_PLACEHOLDER}'
  --out      write to this exact path instead of the schema's default location
  --stdout   print the rendered record instead of writing a file
  --force    overwrite an existing file at the target path
  --help     print this message
`;

// ─── loading fleet/templates/*.rn ───────────────────────────────────────────

interface TemplateSpec {
  readonly schema: string;
  readonly slug: string;
  /** May be a `<...>` slot, meaning the schema has no single fixed directory and --out is required. */
  readonly directory: string;
  readonly filenamePattern: string;
  readonly body: string;
  readonly sourceFile: string;
}

const RECORD_TEMPLATE_RE = /\{<record:\s*record-template([\s\S]*?)\^record-template[^>]*>\}/;
const FENCE_RE = /```renown-template\n([\s\S]*?)```/;

function parseHeaderFields(block: string): Map<string, string> {
  const fields = new Map<string, string>();
  for (const line of block.split("\n")) {
    const idx = line.indexOf(":");
    if (idx < 1) continue;
    const key = line.slice(0, idx).trim();
    if (key.length === 0 || fields.has(key)) continue;
    fields.set(key, line.slice(idx + 1).trim());
  }
  return fields;
}

function schemaSlug(schema: string): string {
  const afterSlash = schema.split("/")[1] ?? schema;
  return afterSlash.split("@")[0] ?? afterSlash;
}

function loadTemplate(sourceFile: string): TemplateSpec {
  const text = readFileSync(sourceFile, "utf8");
  const recordMatch = RECORD_TEMPLATE_RE.exec(text);
  if (recordMatch === null) {
    throw new Error(`${sourceFile}: no {<record: record-template ... ^record-template>} header found`);
  }
  const fields = parseHeaderFields(recordMatch[1] ?? "");
  const schema = fields.get("templates");
  const directory = fields.get("directory");
  const filenamePattern = fields.get("filename");
  if (schema === undefined || directory === undefined || filenamePattern === undefined) {
    throw new Error(`${sourceFile}: record-template header needs templates:, directory: and filename: fields`);
  }
  const fenceMatch = FENCE_RE.exec(text);
  if (fenceMatch === null) {
    throw new Error(`${sourceFile}: no \`\`\`renown-template fenced block found`);
  }
  return {
    schema,
    slug: schemaSlug(schema),
    directory,
    filenamePattern,
    body: fenceMatch[1] ?? "",
    sourceFile,
  };
}

function loadTemplates(): readonly TemplateSpec[] {
  const files = readdirSync(TEMPLATES_DIR)
    .filter((name) => name.endsWith(".rn"))
    .sort((a, b) => a.localeCompare(b))
    .map((name) => join(TEMPLATES_DIR, name));
  return files.map(loadTemplate);
}

function findTemplate(templates: readonly TemplateSpec[], schemaOrSlug: string): TemplateSpec | undefined {
  return templates.find((t) => t.schema === schemaOrSlug || t.slug === schemaOrSlug);
}

// ─── time and token substitution ────────────────────────────────────────────

function pad2(n: number): string {
  return n < 10 ? `0${String(n)}` : String(n);
}

interface Clock {
  readonly date: string; // YYYY-MM-DD
  readonly time: string; // HHMM
  readonly datetime: string; // YYYY-MM-DD HH:MM
}

function nowClock(now: Date = new Date()): Clock {
  const date = `${String(now.getFullYear())}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const hh = pad2(now.getHours());
  const mm = pad2(now.getMinutes());
  return { date, time: `${hh}${mm}`, datetime: `${date} ${hh}:${mm}` };
}

function substitute(text: string, tokens: Readonly<Record<string, string>>): string {
  let out = text;
  for (const [name, value] of Object.entries(tokens)) {
    out = out.split(`{{${name}}}`).join(value);
  }
  return out;
}

function needsSlug(template: TemplateSpec): boolean {
  return template.filenamePattern.includes("{{SLUG}}") || template.body.includes("{{SLUG}}");
}

function isSlot(value: string): boolean {
  return value.trim().startsWith("<");
}

// ─── listing ─────────────────────────────────────────────────────────────────

function renderList(templates: readonly TemplateSpec[]): string {
  const lines = ["fleet new: available templates", ""];
  for (const template of templates) {
    lines.push(`  ${template.slug}`);
    lines.push(`    schema:    ${template.schema}`);
    lines.push(`    directory: ${template.directory}`);
    lines.push(`    filename:  ${template.filenamePattern}`);
  }
  return `${lines.join("\n")}\n`;
}

// ─── CLI ─────────────────────────────────────────────────────────────────────

export async function run(argv: readonly string[]): Promise<number> {
  let values: { slug?: string; model?: string; out?: string; stdout?: boolean; force?: boolean; help?: boolean; list?: boolean };
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: argv as string[],
      options: {
        slug: { type: "string" },
        model: { type: "string" },
        out: { type: "string" },
        stdout: { type: "boolean", default: false },
        force: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
        list: { type: "boolean", default: false },
      },
      allowPositionals: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    process.stderr.write(`fleet new: ${error instanceof Error ? error.message : "could not parse arguments"}\n`);
    return 2;
  }

  if (values.help) {
    process.stdout.write(USAGE);
    return 0;
  }

  let templates: readonly TemplateSpec[];
  try {
    templates = loadTemplates();
  } catch (error) {
    process.stderr.write(`fleet new: ${error instanceof Error ? error.message : "could not load templates"}\n`);
    return 2;
  }

  const [schemaArg, ...extra] = positionals;
  if (values.list || schemaArg === undefined) {
    if (extra.length > 0) {
      process.stderr.write(`fleet new: unexpected operand '${extra[0]}'\n`);
      return 2;
    }
    process.stdout.write(renderList(templates));
    return 0;
  }
  if (extra.length > 0) {
    process.stderr.write(`fleet new: unexpected operand '${extra[0]}'\n`);
    return 2;
  }

  const template = findTemplate(templates, schemaArg);
  if (template === undefined) {
    const available = templates.map((t) => t.slug).join(", ");
    process.stderr.write(
      `fleet new: unknown schema '${schemaArg}' (available: ${available} — or the full schema string, e.g. ${templates[0]?.schema ?? "soverain/plan@1"})\n`,
    );
    return 2;
  }

  if (needsSlug(template) && values.slug === undefined) {
    process.stderr.write(`fleet new ${template.slug}: --slug is required (used in its ${template.filenamePattern.includes("{{SLUG}}") ? "filename" : "record body"})\n`);
    return 2;
  }

  const model = values.model ?? MODEL_PLACEHOLDER;
  const slug = values.slug ?? "";
  const clock = nowClock();
  const filenameTokens = { DATE: clock.date, TIME: clock.time, DATETIME: clock.datetime, MODEL: model, SLUG: slug };
  const renderedFilename = substitute(template.filenamePattern, filenameTokens);

  // `--stdout` never touches the filesystem, so it never needs a resolved
  // directory — only `{{ID}}` (derived from the rendered filename alone) —
  // even for a schema like `format` whose `directory:` is itself a slot.
  // Resolving (or refusing to resolve) a concrete target path is deferred
  // until a path is actually needed: printing, or writing to disk.
  let targetPath: string | null = null;
  if (values.out !== undefined) {
    targetPath = resolve(values.out);
  } else if (!values.stdout) {
    if (isSlot(template.directory)) {
      process.stderr.write(
        `fleet new ${template.slug}: this schema has no single fixed directory (${template.directory}) — pass --out <path>\n`,
      );
      return 2;
    }
    targetPath = join(REPO_ROOT, template.directory, renderedFilename);
  }

  const id = basename(targetPath ?? renderedFilename, ".rn");
  const bodyTokens = { ...filenameTokens, ID: id };
  const rendered = substitute(template.body, bodyTokens);

  const leftover = /\{\{[A-Z]+\}\}/.exec(rendered);
  if (leftover !== null) {
    process.stderr.write(`fleet new ${template.slug}: internal error — unsubstituted token ${leftover[0]} survived rendering (${template.sourceFile})\n`);
    return 2;
  }

  if (values.stdout) {
    process.stdout.write(rendered.endsWith("\n") ? rendered : `${rendered}\n`);
    return 0;
  }

  // Reached only when not --stdout, at which point targetPath was always set
  // above (either from --out, or resolved against the template's own
  // directory — the isSlot() branch above returns before here).
  if (targetPath === null) throw new Error("internal error: no target path resolved for a non-stdout write");

  if (existsSync(targetPath) && !values.force) {
    process.stderr.write(`fleet new ${template.slug}: refusing to overwrite existing file (use --force): ${targetPath}\n`);
    return 2;
  }

  mkdirSync(dirname(targetPath), { recursive: true });
  writeFileSync(targetPath, rendered.endsWith("\n") ? rendered : `${rendered}\n`, "utf8");
  process.stdout.write(`${targetPath}\n`);
  return 0;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
