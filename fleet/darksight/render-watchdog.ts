#!/usr/bin/env bun
import { readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

const parsed = parseArgs({
  args: Bun.argv.slice(2),
  strict: true,
  options: {
    root: { type: "string" },
    bun: { type: "string" },
    runner: { type: "string" },
  },
});
if (parsed.values.root === undefined || parsed.values.bun === undefined || parsed.values.runner === undefined) {
  throw new Error("usage: render-watchdog --root <clean-authority-checkout> --bun <absolute-bun> --runner '<json-argv-array>'");
}
const root = realpathSync(resolve(parsed.values.root));
const bun = realpathSync(resolve(parsed.values.bun));
const runner: unknown = JSON.parse(parsed.values.runner);
if (!Array.isArray(runner) || runner.length === 0 || runner.some((item) => typeof item !== "string" || item.length === 0)) {
  throw new Error("--runner must be a non-empty JSON array of strings");
}
const escapeXml = (value: string): string => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
const template = readFileSync(resolve(import.meta.dir, "launchd/app.soverain.darksight-parity.plist.template"), "utf8");
process.stdout.write(template
  .replaceAll("__ROOT__", escapeXml(root))
  .replaceAll("__BUN__", escapeXml(bun))
  .replaceAll("__AI_RUNNER_JSON__", escapeXml(JSON.stringify(runner))));

