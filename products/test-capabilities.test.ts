import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  WINNOW_SETUP_COMMAND,
  WINNOW_SOURCE_ADAPTER,
  inspectWinnowSourceAdapter,
  winnowSourceAdapterPresent,
  winnowSourceAdapterSkipReason,
} from "./test-capabilities.ts";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test("Winnow adapter predicate distinguishes an absent and present setup fixture", () => {
  const root = mkdtempSync(join(tmpdir(), "winnow-capability-"));
  roots.push(root);
  expect(winnowSourceAdapterPresent(root)).toBe(false);
  const adapter = join(root, WINNOW_SOURCE_ADAPTER);
  mkdirSync(dirname(adapter), { recursive: true });
  writeFileSync(adapter, "fixture\n");
  const bridge = join(root, "products/winnow/legislation/bridge.py");
  mkdirSync(dirname(bridge), { recursive: true });
  writeFileSync(bridge, "fixture\n");
  const pass = () => ({ status: 0, stdout: '{"ok":true,"result":{"adapter":"winnow-source-adapter/1"}}', stderr: "" });
  expect(winnowSourceAdapterPresent(root, undefined, pass)).toBe(true);
  expect(winnowSourceAdapterPresent(root, undefined, () => ({ status: 1, stdout: "", stderr: "missing module" }))).toBe(false);
  expect(inspectWinnowSourceAdapter(root, undefined, () => ({ status: 0, stdout: "not json", stderr: "" })).detail).toBe("probe returned invalid JSON");
});

test("Winnow adapter predicate honors an explicit runtime and the skip reason names setup", () => {
  const root = mkdtempSync(join(tmpdir(), "winnow-capability-explicit-"));
  roots.push(root);
  const configured = join(root, "configured-python");
  expect(winnowSourceAdapterPresent(root, configured)).toBe(false);
  writeFileSync(configured, "fixture\n");
  const bridge = join(root, "products/winnow/legislation/bridge.py");
  mkdirSync(dirname(bridge), { recursive: true });
  writeFileSync(bridge, "fixture\n");
  expect(winnowSourceAdapterPresent(root, configured, () => ({ status: 0, stdout: '{"ok":true,"result":{"adapter":"winnow-source-adapter/1"}}', stderr: "" }))).toBe(true);
  expect(winnowSourceAdapterSkipReason("Winnow fixture")).toContain(WINNOW_SETUP_COMMAND);
});
