import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  desk,
  generateDesksModule,
  initLibrary,
  readDeskStore,
  systemGitRunner,
  upsertDesk,
  writeDeskStore,
} from "@soverain/writ-core";

export const NOW = "2026-08-18T12:00:00Z";

export function temporary(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function git(root: string, args: readonly string[]): string {
  const result = systemGitRunner.run({ cwd: root, args });
  if (result.exitCode !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

export function createCorpus(files: Readonly<Record<string, string>>, desks: readonly { name: string; pattern: string }[]): string {
  const root = temporary("shore-corpus-");
  const opened = initLibrary(root, systemGitRunner);
  if (!opened.ok) throw new Error(JSON.stringify(opened.errors));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text, "utf8");
  }
  const initial = readDeskStore(opened.library);
  if (!initial.ok) throw new Error(JSON.stringify(initial.errors));
  let store = initial.store;
  for (const input of desks) {
    store = upsertDesk(store, desk({ name: input.name, pattern: input.pattern, guidance: `${input.name} files selected for a test.` }));
  }
  writeDeskStore(opened.library, store);
  mkdirSync(join(root, "writ"), { recursive: true });
  writeFileSync(join(root, "writ/desks.ts"), generateDesksModule(store), "utf8");
  git(root, ["add", "-A"]);
  git(root, ["-c", "user.name=Shore Test", "-c", "user.email=shore@test.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "seed corpus"]);
  return root;
}
