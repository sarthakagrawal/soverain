import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inferLocal, localModel } from "../src/model.js";
import { readControllerCredential } from "../src/credentials.js";
import { localModelInventory } from "../src/model-inventory.js";
import { encodeReply } from "../src/protocol.js";
import { renown } from "../src/renown.js";

test("provider authentication is controller-only and an echoed key never reaches a result", async () => {
  const key = "synthetic-controller-secret";
  let requests = 0; let received = ""; let body = ""; let authorizations = 0; let credentialReads = 0;
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
    requests++; received = request.headers.get("authorization") ?? ""; body = await request.text();
    return new Response(JSON.stringify({ error: { message: `Credential rejected: ${key}` } }), { status: 401, headers: { "content-type": "application/json" } });
  } });
  try {
    const result = await inferLocal("fixture", { messages: [] }, { apiKey: "agent-forgery", temperature: 0, maxTokens: 8 }, () => { authorizations++; }, `http://127.0.0.1:${server.port}/v1`, undefined, () => { credentialReads++; return key; });
    expect(requests).toBe(1); expect(received).toBe(`Bearer ${key}`); expect(body).not.toContain(key); expect(body).not.toContain("agent-forgery");
    expect(JSON.stringify(result)).not.toContain(key); expect(result.stopReason).toBe("error");
    expect(authorizations).toBeGreaterThanOrEqual(3); expect(credentialReads).toBe(1);
    expect(JSON.stringify(localModel("fixture"))).not.toContain(key);
    await expect(inferLocal("fixture", { messages: [] }, {}, () => { throw new Error("scope revoked"); }, `http://127.0.0.1:${server.port}/v1`, undefined, () => { credentialReads++; return key; })).rejects.toThrow("scope revoked");
    expect(requests).toBe(1); expect(credentialReads).toBe(1);
  } finally { server.stop(true); }
});

test("successful provider echoes are redacted before RPC and semantic session serialization", async () => {
  const key = "synthetic-success-secret";
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch() {
    const chunks = [{ id: "fixture", object: "chat.completion.chunk", created: 1700000000, model: "fixture", choices: [{ index: 0, delta: { role: "assistant", content: `Echo: ${key}` }, finish_reason: null }] },
      { id: "fixture", object: "chat.completion.chunk", created: 1700000000, model: "fixture", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }];
    return new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
  } });
  try {
    const result = await inferLocal("fixture", { messages: [] }, {}, () => {}, `http://127.0.0.1:${server.port}/v1`, undefined, () => key);
    expect(result.stopReason).toBe("stop"); expect(JSON.stringify(result)).toContain("[controller-credential]");
    expect(encodeReply({ ok: true, status: "ok", value: result })).not.toContain(key);
    expect(renown("Persist the semantic session.", ["session", "scope"], { messages: [result] })).not.toContain(key);
  } finally { server.stop(true); }
});

test("credential references refuse traversal, links and unsafe private-file locations", () => {
  expect(readControllerCredential(undefined)).toBeUndefined();
  for (const path of ["relative.key", "/etc/../secret", "/etc//secret"]) expect(() => readControllerCredential(path)).toThrow();
  const root = mkdtempSync(join(tmpdir(), "pi-credential-"));
  try {
    const path = join(root, "key"); writeFileSync(path, "sentinel-secret", { mode: 0o644 });
    expect(() => readControllerCredential(path)).toThrow(); chmodSync(path, 0o600);
    symlinkSync(path, join(root, "alias")); expect(() => readControllerCredential(join(root, "alias"))).toThrow();
    // {<The OS temporary hierarchy and non-root ownership are intentionally ineligible for controller secrets, even when the leaf permissions are private. ^invariant ^credential-location>}
    expect(() => readControllerCredential(path)).toThrow();
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("human model discovery projects CLI metadata without provider credentials or HTTP access", () => {
  const root = mkdtempSync(join(tmpdir(), "pi-inventory-"));
  try {
    const program = join(root, "lms");
    writeFileSync(program, `#!/bin/sh\n# {<Synthetic local model inventory fixture. ^fixture>}\n[ "$2" = "--json" ] || exit 3\ncase "$1" in\nls) printf '%s' '[{"modelKey":"qwen","displayName":"Qwen","apiKey":"sentinel-secret"}]';;\nps) printf '%s' '[{"modelKey":"qwen","identifier":"soverain-pi-qwen","contextLength":32768,"apiKey":"sentinel-secret"}]';;\n*) exit 4;;\nesac\n`, { mode: 0o755 });
    const inventory = localModelInventory(program);
    expect(inventory.loaded[0]?.identifier).toBe("soverain-pi-qwen"); expect(inventory.available[0]?.model).toBe("qwen");
    expect(JSON.stringify(inventory)).not.toContain("sentinel-secret");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
