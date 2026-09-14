// catscript/test/renown-parity.test.ts — the consumer-side reader against the canonical parser
//
// {<For every fixture, a CatScript program embedding the fixture is compiled and
// run; its `Renown.dump` projection must equal the projection of
// `renown ast --json` from packages/renown-index: the same sequence tree, the
// same stripped text (whitespace runs collapsed, both sides), the same written
// rags with the same scalar values and meta-children, in order. A difference is
// a finding about std/renown.cat, never about the canonical parser. ^invariant
// ^parity ^canonical-wins>}

import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const here = resolve(import.meta.dir, "..");
const repo = resolve(here, "..");
const bin = join(here, "lean", ".lake", "build", "bin", "catscript");
const std = join(here, "std");
const fixtures = join(here, "test", "fixtures");
const out = join(here, "test", ".out");
mkdirSync(out, { recursive: true });
const compilerReady = existsSync(bin);
const compilerReason = `{<CatScript compiler artifact is absent at ${bin}; run \`lake build\` in catscript/lean. Parity tests are skipped, and \`bun run doctor\` reports the missing prerequisite. ^skip ^reason ^build-prerequisite>}`;
if (!compilerReady) console.log(compilerReason);

type Rag = { name: string; value: number | null; children: Rag[] };
type Seq = { value: string; rags: Rag[]; children: Seq[] };

function run(cmd: string[], cwd = here): { code: number; stdout: string; stderr: string } {
  const p = Bun.spawnSync(cmd, { cwd, env: { ...process.env, CATSCRIPT_STD: std } });
  return { code: p.exitCode, stdout: new TextDecoder().decode(p.stdout), stderr: new TextDecoder().decode(p.stderr) };
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

/** The canonical projection: `renown ast --json` folded into the same tree the CatScript reader prints. */
function canonical(path: string): Seq[] {
  const cli = join(repo, "packages", "renown-index", "src", "cli.ts");
  const r = run(["bun", cli, "ast", path, "--json"], repo);
  if (r.code !== 0) throw new Error(r.stderr);
  const ast = JSON.parse(r.stdout);
  const occ = new Map<string, any>(ast.occurrences.map((o: any) => [o.id, o]));
  const rag = (id: string): Rag => {
    const o = occ.get(id);
    const value = o.modifier && o.modifier.kind === "scalar" ? Number(o.modifier.value) : null;
    return { name: o.name, value, children: (o.metaRags ?? []).map(rag) };
  };
  const seqs = ast.sequences.filter((s: any) => s.virtualKind === null);
  const build = (parentId: string): Seq[] =>
    seqs
      .filter((s: any) => s.parentId === parentId)
      .map((s: any) => ({ value: norm(s.value), rags: (s.rags ?? []).map(rag), children: build(s.id) }));
  const doc = ast.sequences.find((s: any) => s.virtualKind === "document");
  return build(doc.id);
}

/** The reader's projection: a program embedding the fixture, compiled and run. */
function reader(name: string, source: string, mode: "run" | "build"): Seq[] {
  const literal = JSON.stringify(source);
  const program = `import { Renown.parse, Renown.dump } from "std/renown"\n\nfn main() {\n  match Renown.parse(${literal}) {\n    Err(e) => print("error: " ++ e),\n    Ok(doc) => print(Renown.dump(doc)),\n  }\n}\n`;
  const cat = join(out, `parity-${name}.cat`);
  Bun.write(cat, program);
  Bun.spawnSync(["sleep", "0"]);
  let stdout: string;
  if (mode === "run") {
    const r = run([bin, "run", cat]);
    if (r.code !== 0) throw new Error(r.stderr);
    stdout = r.stdout;
  } else {
    const rs = join(out, `parity-${name}.rs`);
    const exe = join(out, `parity-${name}`);
    const b = run([bin, "build", cat, "-o", rs]);
    if (b.code !== 0) throw new Error(b.stderr);
    const c = run(["rustc", "--edition", "2021", "-O", rs, "-o", exe]);
    if (c.code !== 0) throw new Error(c.stderr);
    const e = run([exe]);
    if (e.code !== 0) throw new Error(e.stderr);
    stdout = e.stdout;
  }
  if (stdout.startsWith("error:")) throw new Error(stdout);
  const parsed = JSON.parse(stdout);
  const fix = (s: Seq): Seq => ({ value: norm(s.value), rags: s.rags, children: s.children.map(fix) });
  return parsed.sequences.map(fix);
}

const names = readdirSync(fixtures).filter((f) => f.endsWith(".rn")).map((f) => f.slice(0, -3)).sort();

const compilerDescribe = compilerReady ? describe : describe.skip;
compilerDescribe("renown parity", () => {
  test("the compiler is built", () => {
    expect(existsSync(bin), `missing ${bin}: run \`lake build\` in catscript/lean`).toBe(true);
  });
  for (const name of names) {
    const path = join(fixtures, `${name}.rn`);
    const source = readFileSync(path, "utf8");
    test(`${name}: interpreter agrees with renown ast`, () => {
      expect(reader(name, source, "run")).toEqual(canonical(path));
    });
    test(`${name}: compiled Rust agrees with renown ast`, () => {
      expect(reader(name, source, "build")).toEqual(canonical(path));
    });
  }
});
