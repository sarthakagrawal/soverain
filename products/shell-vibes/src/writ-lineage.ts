import { commitPaths, openLibrary, systemGitRunner } from "@soverain/writ-core";

export function writCommit(root: string, paths: readonly string[], subject: string, schema: string): string {
  const opened = openLibrary(root, systemGitRunner);
  if (!opened.ok) throw new Error(`Writ could not open repository: ${JSON.stringify(opened.errors)}`);
  const outcome = commitPaths(opened.library, paths, { verb: "track", subject, meta: { schema } });
  if (!outcome.ok) throw new Error(`Writ commit refused: ${JSON.stringify(outcome.errors)}`);
  return outcome.commitId;
}
