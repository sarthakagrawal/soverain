import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

/** {<An in-tree research module locates its own Soverain2 authority by walking upward to the directory that carries both AGENTS.md and a package manifest named soverain2. An explicit SOVERAIN2_ROOT remains authoritative and is never replaced by the inferred root. ^contract ^canonical-authority ^research-module>} */
export function resolveCanonicalSoverain2Root(start: string, explicit?: string): string {
  if (explicit !== undefined) return realpathSync(explicit);
  let candidate = realpathSync(start);
  while (true) {
    const agents = join(candidate, "AGENTS.md");
    const manifest = join(candidate, "package.json");
    if (existsSync(agents) && existsSync(manifest)) {
      try {
        if ((JSON.parse(readFileSync(manifest, "utf8")) as { readonly name?: unknown }).name === "soverain2") return candidate;
      } catch {
      }
    }
    const parent = dirname(candidate);
    if (parent === candidate) throw new Error("Cannot locate the containing Soverain2 repository.");
    candidate = parent;
  }
}
