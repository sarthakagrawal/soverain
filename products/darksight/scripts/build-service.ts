#!/usr/bin/env bun
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

const args = parseArgs({
  args: Bun.argv.slice(2),
  strict: true,
  options: {
    target: { type: "string" },
    "target-triple": { type: "string" },
    "output-root": { type: "string" },
  },
});

const productRoot = resolve(import.meta.dir, "..");
const target = args.values.target ?? (process.arch === "arm64" ? "bun-darwin-arm64" : "bun-darwin-x64");
const targetTriple = args.values["target-triple"] ?? (process.arch === "arm64" ? "aarch64-apple-darwin" : "x86_64-apple-darwin");
if (!/^bun-darwin-(?:arm64|x64)$/.test(target)) throw new Error(`Unsupported Darksight service target: ${target}`);
if (!/^(?:aarch64|x86_64)-apple-darwin$/.test(targetTriple)) throw new Error(`Unsupported Tauri target triple: ${targetTriple}`);

const authorityRoot = resolve(productRoot, "../..");
const outputRoot = resolve(args.values["output-root"] ?? resolve(productRoot, "src-tauri/binaries"));
mkdirSync(outputRoot, { recursive: true });
const output = resolve(outputRoot, `darksight-service-${targetTriple}`);

function publicEntry(packageName: string): string | null {
  const name = packageName.slice("@soverain/".length);
  const directory = resolve(authorityRoot, "packages", name);
  const manifestPath = join(directory, "package.json");
  if (!existsSync(manifestPath)) return null;
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { readonly name?: unknown; readonly exports?: unknown };
  if (manifest.name !== packageName || typeof manifest.exports !== "object" || manifest.exports === null) return null;
  const rootExport = (manifest.exports as Record<string, unknown>)["."];
  const entry = typeof rootExport === "string"
    ? rootExport
    : typeof rootExport === "object" && rootExport !== null
      ? (rootExport as Record<string, unknown>).bun ?? (rootExport as Record<string, unknown>).default
      : undefined;
  if (typeof entry !== "string" || !entry.startsWith("./")) return null;
  const path = resolve(directory, entry);
  const local = relative(directory, path);
  return local.length > 0 && !local.startsWith("..") && !isAbsolute(local) ? path : null;
}

const built = await Bun.build({
  entrypoints: [resolve(productRoot, "src/service/server.ts")],
  compile: { target: target as Bun.Build.CompileTarget, outfile: output },
  packages: "bundle",
  plugins: [{
    name: "soverain-public-packages",
    setup(build) {
      build.onResolve({ filter: /^@soverain\/[a-z0-9-]+$/ }, (request) => {
        const path = publicEntry(request.path);
        if (path === null) throw new Error(`No public root export exists for ${request.path}`);
        return { path };
      });
    },
  }],
});
if (!built.success) {
  for (const log of built.logs) console.error(log);
  process.exit(1);
}
process.stdout.write(`${output}\n`);
