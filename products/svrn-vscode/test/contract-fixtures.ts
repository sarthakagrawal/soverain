import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const RECORD = `{<record: design-question
schema: soverain/design-question@1
id: choose-cache
kind: question
status: open
phase: design
title: Choose cache
question: Keep it?
whyFundamental: It binds storage.
options: yes — stable || no — simpler
recommendation: Keep it.
defaultIfUnanswered: no cache
unblocks: build
answer:
^design-question>}`;

export function scratch(prefix = "svrn-test-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function put(root: string, path: string, text: string): string {
  const absolute = join(root, path);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, text, "utf8");
  return absolute;
}

export function read(path: string): string {
  return readFileSync(path, "utf8");
}

export function replacementOnly(before: string, after: string, first: string, second: string): boolean {
  return after === before.replace(/^status: open$/m, first).replace(/^answer:.*$/m, second);
}
