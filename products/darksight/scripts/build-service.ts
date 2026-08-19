#!/usr/bin/env bun
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

const args = parseArgs({
  args: Bun.argv.slice(2),
  strict: true,
  options: {
    target: { type: "string" },
    "target-triple": { type: "string" },
  },
});

const productRoot = resolve(import.meta.dir, "..");
const target = args.values.target ?? (process.arch === "arm64" ? "bun-darwin-arm64" : "bun-darwin-x64");
const targetTriple = args.values["target-triple"] ?? (process.arch === "arm64" ? "aarch64-apple-darwin" : "x86_64-apple-darwin");
if (!/^bun-darwin-(?:arm64|x64)$/.test(target)) throw new Error(`Unsupported Darksight service target: ${target}`);
if (!/^(?:aarch64|x86_64)-apple-darwin$/.test(targetTriple)) throw new Error(`Unsupported Tauri target triple: ${targetTriple}`);

const outputRoot = resolve(productRoot, "src-tauri/binaries");
mkdirSync(outputRoot, { recursive: true });
const output = resolve(outputRoot, `darksight-service-${targetTriple}`);
const built = Bun.spawnSync({
  cmd: ["bun", "build", "--compile", `--target=${target}`, resolve(productRoot, "src/service/server.ts"), "--outfile", output],
  cwd: resolve(productRoot, "../.."),
  stdout: "inherit",
  stderr: "inherit",
  env: process.env,
});
if (built.exitCode !== 0) process.exit(built.exitCode);
process.stdout.write(`${output}\n`);

