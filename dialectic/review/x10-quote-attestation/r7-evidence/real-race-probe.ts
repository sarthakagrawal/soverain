// R7 review evidence, Claude Opus 5, 2026-09-10.
// An UNMOCKED containment test of the staged source-cache writer: node:fs is not
// interposed. A second process with write access to <corpus>/.dialectic repeatedly
// swaps the validated cache directory for a symlink to a directory outside the
// corpus, while this process runs the real attest over a many-entry manifest.
// Win condition: any byte appears outside the corpus. Everything lives in one
// temporary directory this probe creates and removes.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { attestCorpus } from "../../../engineering/x10-quote-attestation/packages/dialectic-core/src/attest.ts";

const ENTRIES = Number(process.env.RACE_ENTRIES ?? "1500");
const SECONDS = Number(process.env.RACE_SECONDS ?? "25");
const HOLD_NS = Number(process.env.RACE_HOLD_NS ?? "0");

const run = mkdtempSync(join(import.meta.dir, "real-race-run-"));
let swapper: ReturnType<typeof spawn> | null = null;
try {
  const root = join(run, "corpus");
  const outside = join(run, "outside");
  const cacheRoot = join(root, ".dialectic", "sources");
  mkdirSync(cacheRoot, { recursive: true });
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(root, "fixture.rn"), "#!renown/1.1\n# fixture\n\n{<fixture>}\n", "utf8");

  const sources: Record<string, { url: string; text: string }> = {};
  for (let i = 0; i < ENTRIES; i += 1) {
    sources["src" + String(i).padStart(5, "0")] = { url: "https://example.test/s" + i, text: "redirected bytes " + i };
  }
  const manifest = join(root, "manifest.json");
  writeFileSync(manifest, JSON.stringify({ schema: "dialectic/source-manifest@1", sources }), "utf8");

  const swapperSource = join(run, "swapper.ts");
  writeFileSync(swapperSource, [
    'import { renameSync, symlinkSync, unlinkSync, rmSync } from "node:fs";',
    'const cacheRoot = process.argv[2]!; const outside = process.argv[3]!;',
    'const held = cacheRoot + "-held"; const deadline = Date.now() + Number(process.argv[4]) * 1000;',
    'const hold = BigInt(process.argv[5] ?? "0");',
    'while (Date.now() < deadline) {',
    '  try { renameSync(cacheRoot, held); symlinkSync(outside, cacheRoot, "dir"); } catch {}',
    '  if (hold > 0n) { const until = process.hrtime.bigint() + hold; while (process.hrtime.bigint() < until) {} }',
    '  try { unlinkSync(cacheRoot); } catch {}',
    '  try { renameSync(held, cacheRoot); } catch { try { rmSync(cacheRoot, { recursive: true, force: true }); renameSync(held, cacheRoot); } catch {} }',
    '}',
  ].join("\n"), "utf8");
  swapper = spawn(process.execPath, ["run", swapperSource, cacheRoot, outside, String(SECONDS), String(HOLD_NS)], { stdio: "ignore" });

  const deadline = Date.now() + SECONDS * 1000;
  let attempts = 0;
  let rejections = 0;
  let completions = 0;
  let win: string[] | null = null;
  while (Date.now() < deadline) {
    attempts += 1;
    try {
      attestCorpus(root, manifest);
      completions += 1;
    } catch {
      rejections += 1;
    }
    const escaped = existsSync(outside) ? readdirSync(outside) : [];
    if (escaped.length > 0) { win = escaped.sort(); break; }
  }

  const sample = win === null ? null : readFileSync(join(outside, win[0] as string), "utf8");
  console.log(JSON.stringify({
    clause: "unmocked-cache-directory-swap",
    interposition: "none — node:fs is the real module",
    entriesPerRun: ENTRIES,
    seconds: SECONDS,
    attempts,
    completions,
    rejections,
    escaped: win,
    escapedBytes: sample,
    durableEscape: win === null ? null : win.filter((name) => !name.startsWith(".")),
    verdict: win === null ? "no escape observed in this run" : "BYTES LANDED OUTSIDE THE CORPUS",
  }, null, 2));
} finally {
  swapper?.kill("SIGKILL");
  rmSync(run, { recursive: true, force: true });
}
