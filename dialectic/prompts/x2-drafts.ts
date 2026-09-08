#!/usr/bin/env bun
/**
 * `bun run dialectic/prompts/x2-drafts.ts --base <sha> --out <dir> <branch>...`
 *
 * {<Exports the FIRST commit's .rn files of each build branch into <out>/<branch-slug>/,
 * so experiment X2 reads the first complete draft exactly as committed, never the
 * repaired tree. The first commit is the oldest commit on the branch after the
 * base that touched the branch's build directory; the file list is `git show
 * --name-only` of that commit filtered to .rn under dialectic/. ^decision ^why
 * ^first-draft-not-repaired>}
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const argv = process.argv.slice(2);
const baseAt = argv.indexOf("--base");
const outAt = argv.indexOf("--out");
if (baseAt === -1 || outAt === -1) {
  process.stderr.write("usage: x2-drafts.ts --base <sha> --out <dir> <branch>...\n");
  process.exit(2);
}
const base = argv[baseAt + 1]!;
const out = argv[outAt + 1]!;
const branches = argv.filter((a, i) => i !== baseAt && i !== baseAt + 1 && i !== outAt && i !== outAt + 1);
function git(args: string[]): string {
  const p = Bun.spawnSync(["git", ...args], { stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${new TextDecoder().decode(p.stderr)}`);
  return new TextDecoder().decode(p.stdout);
}
for (const branch of branches) {
  const first = git(["log", "--reverse", "--format=%H", `${base}..${branch}`]).trim().split("\n")[0];
  if (!first) {
    process.stdout.write(`${branch}\tno commits after ${base}\n`);
    continue;
  }
  const files = git(["show", "--name-only", "--format=", first]).trim().split("\n").filter((f) => f.startsWith("dialectic/") && f.endsWith(".rn"));
  const slug = branch.replace(/[^a-z0-9]+/gi, "-");
  let written = 0;
  for (const file of files) {
    const content = git(["show", `${first}:${file}`]);
    const target = join(out, slug, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content, "utf8");
    written += 1;
  }
  process.stdout.write(`${branch}\t${first.slice(0, 7)}\t${written} files -> ${join(out, slug)}\n`);
}
