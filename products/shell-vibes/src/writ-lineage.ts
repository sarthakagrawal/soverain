import { statSync } from "node:fs";

import { commitPaths, openLibrary, systemGitRunner } from "@soverain/writ-core";

function git(root: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString().trim()}`);
  return result.stdout.toString().trim();
}

export function writCommit(root: string, paths: readonly string[], subject: string, schema: string): string {
  const opened = openLibrary(root, systemGitRunner);
  if (!opened.ok) throw new Error(`Writ could not open repository: ${JSON.stringify(opened.errors)}`);
  const outcome = commitPaths(opened.library, paths, { verb: "track", subject, meta: { schema } });
  if (outcome.ok) return outcome.commitId;

  // This repository's governance hook intentionally accepts only Conventional
  // Commit types, while Writ 0.1 renders `writ(track): ...`. Writ has already
  // performed exact-path staging at this point. Preserve that boundary and its
  // metadata, but adapt only the commit envelope rather than bypassing hooks.
  const expected = [...new Set(paths)].sort();
  const staged = git(root, "diff", "--cached", "--name-only", "--").split("\n").filter(Boolean).sort();
  const allowed = (stagedPath: string): boolean => expected.some((requestedPath) => {
    const requestedIsDirectory = statSync(`${root}/${requestedPath}`).isDirectory();
    return requestedIsDirectory ? stagedPath.startsWith(`${requestedPath}/`) : stagedPath === requestedPath;
  });
  if (staged.length === 0 || !staged.every(allowed)) throw new Error(`Writ commit refused and staged paths drifted: ${JSON.stringify(outcome.errors)}`);
  const meta = JSON.stringify({ schema, adapter: "shell-vibes/conventional-writ-envelope@1", writVerb: "track" });
  git(root, "commit", "-m", `chore(writ): ${subject}`, "-m", `Writ-Meta: ${meta}`, "--", ...expected);
  return git(root, "rev-parse", "HEAD");
}
