import { plugin, type BunPlugin } from "bun";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** {<Tests compile proposed public exports from staged bytes without installing or authoring protected package files. This loader is never a production authority or activation path. ^constraint ^candidate>} */
const root = resolve(import.meta.dir, "../../..");
const packages = new Set(["writ-core", "harkness-run", "renown-recall"]);
export const candidatePlugin: BunPlugin = { name: "pi-candidate-public-exports", setup(build) {
  build.onResolve({ filter: /^@soverain\/(writ-core|harkness-run|renown-recall)$/ }, args => {
    const name = args.path.slice("@soverain/".length);
    if (!packages.has(name)) return;
    return { path: name, namespace: "pi-candidate" };
  });
  build.onLoad({ filter: /.*/, namespace: "pi-candidate" }, args => {
    const source = readFileSync(resolve(root, `fleet/type-change-candidates/staging/pi-harness/packages/${args.path}/src/index.ts`), "utf8");
    const contents = source.replaceAll(/from "\.\/([^"]+)\.js"/g, (_, path) => `from "${root}/packages/${args.path}/src/${path}.ts"`);
    return { contents, loader: "ts" };
  });
} };
plugin(candidatePlugin);
