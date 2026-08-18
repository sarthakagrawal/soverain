import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";

import { sha256, strictUtf8 } from "./common.js";

const EXCLUDED_BASENAMES = new Set(["renown-registry.json", "lock.json", "migration.json"]);

export function rootCommitment(kind: "repository" | "corpus", path: string): string {
  return createHash("sha256").update(`renown/${kind}-root@1\0`).update(realpathSync(path)).digest("hex");
}

export type TargetInspection =
  | { readonly ok: true; readonly absolutePath: string; readonly relativePath: string; readonly bytes: Buffer; readonly sha256: string }
  | { readonly ok: false; readonly code: string; readonly message: string };

function beneath(root: string, child: string): string | null {
  const rel = relative(root, child);
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`)) ? rel : null;
}

export function inspectInsertionTarget(repositoryRoot: string, corpusRoot: string, requestedPath: string): TargetInspection {
  let repository: string;
  let corpus: string;
  let target: string;
  try {
    repository = realpathSync(repositoryRoot);
    corpus = realpathSync(corpusRoot);
    const requestedInfo = lstatSync(requestedPath);
    if (!requestedInfo.isFile() || requestedInfo.isSymbolicLink()) return { ok: false, code: "RT001", message: "target must be a regular non-symlink file" };
    target = realpathSync(requestedPath);
  } catch {
    return { ok: false, code: "RT001", message: "target or configured root does not resolve" };
  }
  if (beneath(repository, corpus) === null || beneath(repository, target) === null || beneath(corpus, target) === null) {
    return { ok: false, code: "RT002", message: "target must resolve beneath both repository and corpus roots" };
  }
  const relativePath = relative(corpus, target).split(sep).join("/");
  const segments = relativePath.split("/");
  const basename = segments.at(-1) ?? "";
  if (!basename.endsWith(".rn") || basename.slice(0, -3).includes(".") || EXCLUDED_BASENAMES.has(basename)
    || segments.some((segment) => segment.endsWith(".rnd") || segment === ".generations" || segment === "generated" || segment === ".generated")
    || /(?:^|[-_.])(?:card|lock|migration)(?:[-_.]|$)/u.test(basename)) {
    return { ok: false, code: "RT003", message: "target class is excluded from certified insertion" };
  }
  const bytes = readFileSync(target);
  if (strictUtf8(bytes) === null) return { ok: false, code: "RT004", message: "target must be strict UTF-8 without BOM" };
  return { ok: true, absolutePath: target, relativePath, bytes, sha256: sha256(bytes) };
}
