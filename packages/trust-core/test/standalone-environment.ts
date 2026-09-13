import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { candidatePlugin, ROOT } from "./candidate-environment.ts";
import type { BunPlugin } from "bun";

export { ROOT };
export const DEPENDENCIES = resolve(ROOT, ".soverain-dev/standalone-trust/dependencies/node_modules");
export const STANDALONE_STAGE = resolve(ROOT, "fleet/type-change-candidates/staging/standalone-trust");
/** {<This resolver builds a review candidate from canonical source and pinned third-party dependencies. It does not install, activate, or independently version a consumer package. ^contract ^candidate-verification>} */
export const standalonePlugin: BunPlugin = { name: "standalone-trust-candidate", setup(build) {
  build.onResolve({ filter: /^(canonicalize|libsodium-wrappers|hpke-js)$/ }, args => ({ path: resolve(DEPENDENCIES, args.path, args.path === "canonicalize" ? "lib/canonicalize.js" : args.path === "hpke-js" ? "esm/mod.js" : "dist/modules/libsodium-wrappers.js") }));
  build.onResolve({ filter: /^@soverain\/trust-core\/(protocol|service|renown|wholenest|linux|client|ipc)$/ }, args => {
    const name = args.path.split("/").at(-1)!, manifest = JSON.parse(readFileSync(resolve(STANDALONE_STAGE, "packages/trust-core/package.json"), "utf8")), source = manifest.exports?.[`./${name}`]?.bun;
    if (source !== `./src/standalone-${name}.ts`) throw new Error("Unexpected staged standalone export");
    return { path: resolve(ROOT, "packages/trust-core", source) };
  });
  candidatePlugin.setup(build);
} };
