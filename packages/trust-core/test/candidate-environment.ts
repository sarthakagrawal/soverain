import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { BunPlugin } from "bun";

export const ROOT = resolve(import.meta.dir, "../../..");
export const HPKE = process.env.TRUST_HPKE_ROOT ?? resolve(ROOT, ".soverain-dev/sovereign-mesh-hpke/node_modules/hpke-js");
export const STAGED = resolve(ROOT, "fleet/type-change-candidates/staging/sovereign-mesh");

/** {<This compiler-only view substitutes the explicitly staged root exports while resolving each canonical package through its declared source export. It is a test artifact, never a consumer dependency authority or an activation. ^contract ^candidate-verification>} */
export const candidatePlugin: BunPlugin = { name: "canonical-mesh-candidate", setup(build) {
  build.onResolve({ filter: /^hpke-js$/ }, () => ({ path: resolve(HPKE, "esm/mod.js") }));
  build.onResolve({ filter: /^@soverain\/[^/]+$/ }, args => ({ path: args.path, namespace: "canonical-mesh-export" }));
  build.onLoad({ filter: /.*/, namespace: "canonical-mesh-export" }, args => {
    const name = args.path.slice("@soverain/".length), staged = resolve(STAGED, `packages/${name}/src/index.ts`), packageRoot = resolve(ROOT, "packages", name);
    let source: string, directory: string;
    if (existsSync(staged)) { source = readFileSync(staged, "utf8"); directory = resolve(packageRoot, "src"); }
    else {
      const manifest = JSON.parse(readFileSync(resolve(packageRoot, "package.json"), "utf8"));
      const exported = manifest.exports?.["."]?.bun;
      if (typeof exported !== "string") throw new Error(`No declared canonical source export: ${args.path}`);
      const entry = resolve(packageRoot, exported); source = readFileSync(entry, "utf8"); directory = dirname(entry);
    }
    return { loader: "ts", resolveDir: directory, contents: source.replace(/from ["'](\.[^"']+)["']/g, (_, path: string) => `from ${JSON.stringify(resolve(directory, path))}`) };
  });
} };
