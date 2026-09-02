#!/usr/bin/env node
import { existsSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FileShelf,
  adopt,
  adoptedDesk,
  back,
  betweenKept,
  configureTracking,
  defineDesk,
  exportAdoptedGit,
  exportNativeGit,
  history,
  historyForPath,
  keep,
  now,
  openLibrary,
  resolveNamedDesk,
  resolveTrackedDesk,
  systemGitRunner,
  trackPath,
  trackingRules,
  type Shelf,
  type TrackedDesk,
} from "@soverain/writ-core";
import { between as betweenVersions, type DeskId, type VersionId } from "@soverain/version-core";

interface Io {
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
}

export interface CliOptions {
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly io?: Io;
  readonly shelf?: Shelf;
  readonly now?: Date;
}

type Command =
  | { readonly verb: "track"; readonly path: string; readonly name?: string }
  | { readonly verb: "keep"; readonly message: string | null }
  | { readonly verb: "now"; readonly desk?: string }
  | { readonly verb: "was"; readonly desk?: string; readonly at?: Date }
  | { readonly verb: "between"; readonly from: VersionId; readonly to: VersionId }
  | { readonly verb: "back"; readonly id: VersionId; readonly path?: string }
  | { readonly verb: "desk"; readonly name: string; readonly rule: unknown }
  | { readonly verb: "adopt"; readonly repo: string; readonly name?: string }
  | { readonly verb: "init"; readonly desk: string; readonly target?: string }
  | { readonly verb: "config-track"; readonly pattern: string; readonly effect: "track" | "ignore" };

interface Parsed {
  readonly json: boolean;
  readonly command: Command;
}

class InvocationError extends Error {}

function option(args: string[], names: readonly string[]): string | undefined {
  let found: string | undefined;
  for (const name of names) {
    const index = args.indexOf(name);
    if (index === -1) continue;
    if (found !== undefined) throw new InvocationError(`option ${names.join("/")} was given more than once`);
    const value = args[index + 1];
    if (value === undefined || value.startsWith("-")) throw new InvocationError(`option ${name} requires a value`);
    found = value;
    args.splice(index, 2);
  }
  return found;
}

function flag(args: string[], name: string): boolean {
  const index = args.indexOf(name);
  if (index === -1) return false;
  args.splice(index, 1);
  if (args.includes(name)) throw new InvocationError(`flag ${name} was given more than once`);
  return true;
}

export function compileDate(value: string, reference = new Date()): Date {
  if (/^-?\d+(?:\.\d+)?$/.test(value)) {
    const parsed = new Date(Number(value) * 1_000);
    if (Number.isFinite(parsed.getTime())) return parsed;
  }
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (plain !== null) {
    const year = Number(plain[1]);
    const month = Number(plain[2]) - 1;
    const day = Number(plain[3]);
    const parsed = new Date(year, month, day, 0, 0, 0, 0);
    if (parsed.getFullYear() === year && parsed.getMonth() === month && parsed.getDate() === day) return parsed;
    throw new InvocationError(`invalid date ${JSON.stringify(value)}`);
  }
  const start = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate(), 0, 0, 0, 0);
  const phrase = value.trim().toLowerCase();
  if (phrase === "today") return start;
  if (phrase === "yesterday") return new Date(start.getTime() - 86_400_000);
  if (phrase === "tomorrow") return new Date(start.getTime() + 86_400_000);
  const relative = /^(\d+)\s+(second|minute|hour|day|week)s?\s+ago$/.exec(phrase);
  if (relative !== null) {
    const units = Number(relative[1]);
    const milliseconds = { second: 1_000, minute: 60_000, hour: 3_600_000, day: 86_400_000, week: 604_800_000 }[relative[2] as "second" | "minute" | "hour" | "day" | "week"];
    return new Date(reference.getTime() - units * milliseconds);
  }
  const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
  const last = /^last\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/.exec(phrase);
  if (last !== null) {
    const target = weekdays.indexOf(last[1] as (typeof weekdays)[number]);
    const distance = ((start.getDay() - target + 6) % 7) + 1;
    return new Date(start.getTime() - distance * 86_400_000);
  }
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) throw new InvocationError(`invalid date ${JSON.stringify(value)}`);
  return parsed;
}

function id(value: string): VersionId {
  if (!/^[0-9a-f]{64}$/.test(value)) throw new InvocationError(`invalid version id ${JSON.stringify(value)}`);
  return value as VersionId;
}

function positional(args: string[], count: number, usage: string): readonly string[] {
  if (args.length !== count || args.some((entry) => entry.startsWith("-"))) throw new InvocationError(usage);
  return args;
}

function parse(argv: readonly string[], reference: Date): Parsed {
  const args = [...argv];
  const json = flag(args, "--json");
  const verb = args.shift();
  if (verb === undefined) throw new InvocationError("usage: writ <track|keep|now|was|between|back|desk|adopt|init|config> …");

  if (verb === "track") {
    const name = option(args, ["--name"]);
    const [path = ""] = positional(args, 1, "usage: writ track <path> [--name <desk>]");
    return { json, command: { verb, path, ...(name === undefined ? {} : { name }) } };
  }
  if (verb === "keep") {
    const message = option(args, ["-m", "--message"]) ?? null;
    positional(args, 0, "usage: writ keep [-m <writing>]");
    return { json, command: { verb, message } };
  }
  if (verb === "now") {
    const values = positional(args, args.length, "usage: writ now [desk]");
    if (values.length > 1) throw new InvocationError("usage: writ now [desk]");
    return { json, command: { verb, ...(values[0] === undefined ? {} : { desk: values[0] }) } };
  }
  if (verb === "was") {
    const atValue = option(args, ["--at"]);
    const values = positional(args, args.length, "usage: writ was [desk|path] [--at <date>]");
    if (values.length > 1) throw new InvocationError("usage: writ was [desk|path] [--at <date>]");
    return { json, command: { verb, ...(values[0] === undefined ? {} : { desk: values[0] }), ...(atValue === undefined ? {} : { at: compileDate(atValue, reference) }) } };
  }
  if (verb === "between") {
    const [from = "", to = ""] = positional(args, 2, "usage: writ between <a> <b>");
    return { json, command: { verb, from: id(from), to: id(to) } };
  }
  if (verb === "back") {
    const values = positional(args, args.length, "usage: writ back <id> [path]");
    if (values.length < 1 || values.length > 2) throw new InvocationError("usage: writ back <id> [path]");
    return { json, command: { verb, id: id(values[0] ?? ""), ...(values[1] === undefined ? {} : { path: values[1] }) } };
  }
  if (verb === "desk") {
    const source = option(args, ["--rule"]);
    const [name = ""] = positional(args, 1, "usage: writ desk <name> [--rule <json|pattern>]");
    let rule: unknown = { pattern: "**" };
    if (source !== undefined) {
      try {
        rule = JSON.parse(source) as unknown;
      } catch {
        rule = { pattern: source };
      }
    }
    return { json, command: { verb, name, rule } };
  }
  if (verb === "adopt") {
    const name = option(args, ["--name"]);
    const [repo = ""] = positional(args, 1, "usage: writ adopt <repo> [--name <desk>]");
    return { json, command: { verb, repo, ...(name === undefined ? {} : { name }) } };
  }
  if (verb === "init") {
    const target = option(args, ["--to"]);
    const [desk = ""] = positional(args, 1, "usage: writ init <desk> [--to <path>]");
    return { json, command: { verb, desk, ...(target === undefined ? {} : { target }) } };
  }
  if (verb === "config") {
    const subverb = args.shift();
    if (subverb !== "track") throw new InvocationError("usage: writ config track <pattern> [--ignore|--track]");
    const ignored = flag(args, "--ignore");
    const tracked = flag(args, "--track");
    if (ignored && tracked) throw new InvocationError("--ignore and --track are mutually exclusive");
    const [pattern = ""] = positional(args, 1, "usage: writ config track <pattern> [--ignore|--track]");
    return { json, command: { verb: "config-track", pattern, effect: ignored ? "ignore" : "track" } };
  }
  throw new InvocationError(`unknown writ verb ${JSON.stringify(verb)}`);
}

function targetDesk(shelf: Shelf, cwd: string, requested?: string): TrackedDesk {
  const found = requested === undefined
    ? resolveTrackedDesk(shelf, cwd)
    : resolveNamedDesk(shelf, requested) ?? (existsSync(resolve(cwd, requested)) ? resolveTrackedDesk(shelf, resolve(cwd, requested)) : null);
  if (found === null) throw new Error(requested === undefined ? `no tracked desk contains ${cwd}` : `unknown desk ${requested}`);
  return found;
}

function emit(io: Io, json: boolean, value: unknown, human: string | readonly string[]): void {
  if (json) {
    io.out(`${JSON.stringify(value)}\n`);
    return;
  }
  const lines = typeof human === "string" ? [human] : human;
  if (lines.length > 0) io.out(`${lines.join("\n")}\n`);
}

function execute(parsed: Parsed, options: CliOptions): number {
  const cwd = resolve(options.cwd ?? process.cwd());
  const env = options.env ?? process.env;
  const shelf = options.shelf ?? new FileShelf({ env });
  const io = options.io ?? { out: (text: string) => process.stdout.write(text), err: (text: string) => process.stderr.write(text) };
  const command = parsed.command;

  if (command.verb === "track") {
    const result = trackPath(shelf, resolve(cwd, command.path), command.name);
    emit(io, parsed.json, result, `${result.name} ${result.ruleId}`);
    return 0;
  }
  if (command.verb === "keep") {
    const result = keep(shelf, targetDesk(shelf, cwd), command.message);
    emit(io, parsed.json, result, `${result.deskId}${result.changed ? "" : " unchanged"}`);
    return result.changed ? 0 : 1;
  }
  if (command.verb === "now") {
    const result = now(shelf, targetDesk(shelf, cwd, command.desk));
    emit(io, parsed.json, result, [
      `${result.desk.name} ${result.head ?? "unborn"}`,
      ...result.unkept.map((change) => `${change.kind}\t${change.path}`),
    ]);
    return 0;
  }
  if (command.verb === "was") {
    const named = command.desk === undefined ? null : resolveNamedDesk(shelf, command.desk);
    const requestedPath = command.desk === undefined || named !== null ? null : resolve(cwd, command.desk);
    const desk = named ?? (requestedPath === null ? targetDesk(shelf, cwd) : resolveTrackedDesk(shelf, requestedPath));
    if (desk === null) throw new Error(`unknown desk or path ${command.desk}`);
    const pathHistory = requestedPath !== null && requestedPath !== desk.root ? historyForPath(shelf, desk, requestedPath, command.at) : null;
    const result = pathHistory ?? history(shelf, desk, command.at);
    emit(io, parsed.json, result, pathHistory === null
      ? result.map((entry) => `${entry.deskId}\t${entry.keptAt}\t${entry.message ?? ""}`)
      : pathHistory.map((entry) => `${entry.versionId}\t${entry.keptAt}\t${entry.path}`));
    return 0;
  }
  if (command.verb === "between") {
    try {
      const result = betweenKept(shelf, command.from as DeskId, command.to as DeskId);
      emit(io, parsed.json, result, result.map((entry) => `${entry.kind}\t${entry.path}`));
      return result.length === 0 ? 1 : 0;
    } catch {
      const result = betweenVersions(shelf, command.from, command.to);
      emit(io, parsed.json, result, [
        `value\t${result.value}`,
        ...result.added.map((entry) => `added\t${entry}`),
        ...result.removed.map((entry) => `removed\t${entry}`),
      ]);
      return command.from === command.to ? 1 : 0;
    }
  }
  if (command.verb === "back") {
    const result = back(shelf, command.id, command.path === undefined ? undefined : resolve(cwd, command.path));
    emit(io, parsed.json, { restored: result }, result.map((path) => `restored\t${path}`));
    return 0;
  }
  if (command.verb === "desk") {
    const result = defineDesk(shelf, command.name, command.rule);
    const value = Object.freeze({ ...result, head: shelf.head(result.ruleId) });
    emit(io, parsed.json, value, `${result.name} ${result.ruleId} ${value.head ?? "unborn"}`);
    return 0;
  }
  if (command.verb === "adopt") {
    const opened = openLibrary(resolve(cwd, command.repo), systemGitRunner);
    if (!opened.ok) throw new Error(opened.errors.map((error) => error.message).join("; "));
    const result = adopt(opened.library, shelf, command.name);
    emit(io, parsed.json, result, `${result.deskName} ${result.ruleId} ${result.head ?? "unborn"}`);
    return 0;
  }
  if (command.verb === "init") {
    const adopted = adoptedDesk(shelf, command.desk);
    if (adopted !== null) {
      const target = resolve(cwd, command.target ?? adopted.deskName);
      const result = exportAdoptedGit(shelf, adopted, target);
      emit(io, parsed.json, result, `${result.target} ${result.gitHead ?? "unborn"}`);
      return 0;
    }
    const desk = targetDesk(shelf, cwd, command.desk);
    const target = resolve(cwd, command.target ?? desk.root);
    const result = exportNativeGit(shelf, desk, target);
    emit(io, parsed.json, result, `${result.target} ${result.gitHead ?? "unborn"}`);
    return 0;
  }
  const desk = targetDesk(shelf, cwd);
  const prior = trackingRules(shelf, desk);
  const result = configureTracking(shelf, desk, [...prior, { pattern: command.pattern, effect: command.effect }]);
  emit(io, parsed.json, result, result.map((rule) => `${rule.effect}\t${rule.pattern}`));
  return 0;
}

export function main(argv: readonly string[] = process.argv.slice(2), options: CliOptions = {}): number {
  const io = options.io ?? { out: (text: string) => process.stdout.write(text), err: (text: string) => process.stderr.write(text) };
  let parsed: Parsed;
  try {
    parsed = parse(argv, options.now ?? new Date());
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    const json = argv.includes("--json");
    io.err(json ? `${JSON.stringify({ ok: false, error: message, exitCode: 2 })}\n` : `writ: ${message}\n`);
    return 2;
  }
  try {
    return execute(parsed, { ...options, io });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    io.err(parsed.json ? `${JSON.stringify({ ok: false, error: message, exitCode: 1 })}\n` : `writ: ${message}\n`);
    return 1;
  }
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === realpathSync(resolve(process.argv[1]))) {
  process.exitCode = main();
}
