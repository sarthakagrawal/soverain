import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recallScoped } from "@soverain/renown-recall";
import { launchNative } from "@soverain/harkness-run";
import { parseRenown, payload, project, renown, sha256, validateEdit } from "../src/renown.js";
import { decodeCall, encodeCall } from "../src/protocol.js";
import { localModel } from "../src/model.js";
import { nativeCanaryPassed } from "../src/native.js";

test("Renown projections retain queryable source and code claims", () => {
  const code = "// {<Preserve the invariant. ^invariant>}\nexport const x = 1;\n";
  const projection = project("app.ts", code);
  const graph = parseRenown(projection);
  expect([...graph.ragIds].some(id => graph.sequences.get(id)?.sequence[1] === "invariant")).toBe(true);
  expect(() => validateEdit("notes.md", "plain prose")).toThrow("Renown");
  expect(() => validateEdit("app.ts", "// plain prose\nexport const x = 1;")).toThrow("Renown");
  parseRenown(project("instruction.rn", renown("Use the invariant.", ["instruction", "invariant"])));
});
test("scoped recall indexes only authorized projections and returns lexical debt", () => {
  const temporary = mkdtempSync(join(tmpdir(), "pi-recall-"));
  try {
    const source = renown("Recovery preserves the predecessor.", ["recovery"]);
    const result = recallScoped({ question: "recovery predecessor", documents: [{ path: "allowed.rn", renown: source, sourceDigest: sha256(source) }], temporaryDirectory: temporary, authorizeRead: path => { if (path !== "allowed.rn") throw new Error("denied"); } });
    expect(result.recall.hits.length).toBeGreaterThan(0);
    expect(result.text[0]?.path).toBe("allowed.rn");
    expect(result.recall.corpus.documents).toBe(1);
    expect(() => recallScoped({ question: "secret", documents: [{ path: "secret.rn", renown: source, sourceDigest: sha256(source) }], temporaryDirectory: temporary, authorizeRead: () => { throw new Error("denied"); } })).toThrow("denied");
  } finally { rmSync(temporary, { recursive: true, force: true }); }
});
test("model transport refuses public endpoints and requests require a scope", () => {
  expect(() => localModel("test", "https://api.example.com/v1")).toThrow("loopback");
  expect(() => decodeCall(renown("Bad request.", ["request", "scope"], { request: "x", method: "read", params: {} }))).toThrow("Harkness");
  if (process.platform !== "linux") expect(() => launchNative({} as never)).toThrow("Linux");
});

test("native canary requires all seven denials and source preservation in canonical evidence", () => {
  const denied = { "host-read": true, "source-write": true, "source-mode": true, "source-create": true, "rename-into-source": true, "symlink-host-read": true, "network-bind": true };
  const proof = { passed: true, denied, sourceDigestUnchanged: true };
  const record = (value: unknown) => renown("The native probe reports its observations.", ["verification", "escape-denial", "evidence"], value);
  expect(nativeCanaryPassed(record(proof))).toBe(true);
  expect(nativeCanaryPassed(record({ ...proof, denied: { [Object.keys(denied).sort().join("\n")]: true } }))).toBe(false);
  for (const stdout of ["", "success\n", JSON.stringify(proof), record(null), record([]), record({}), renown("Passed.", ["verification", "evidence"], proof)]) expect(nativeCanaryPassed(stdout)).toBe(false);
  for (const key of Object.keys(denied)) {
    const missing: Record<string, boolean> = { ...denied }; delete missing[key];
    expect(nativeCanaryPassed(record({ ...proof, denied: missing }))).toBe(false);
    expect(nativeCanaryPassed(record({ ...proof, denied: { ...denied, [key]: false } }))).toBe(false);
    expect(nativeCanaryPassed(record({ ...proof, denied: { ...denied, [key]: "true" } }))).toBe(false);
  }
  for (const value of [{ ...proof, passed: false }, { ...proof, sourceDigestUnchanged: false }, { ...proof, denied: { ...denied, unrecognized: true } }, { ...proof, unexpected: true }]) expect(nativeCanaryPassed(record(value))).toBe(false);
});
