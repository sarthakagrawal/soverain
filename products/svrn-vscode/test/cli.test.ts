import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { runCli } from "../src/cli.ts";
import { DEFAULT_CONFIG } from "../src/core/config.ts";
import { RECORD, put, scratch } from "./contract-fixtures.ts";

async function run(args: string[]) { let out = ""; let err = ""; const code = await runCli(args, { out: (text) => { out += text; }, err: (text) => { err += text; } }); return { code, out, err }; }
function workspace() { const root = scratch("svrn-cli-"); put(root, "svrn/config.rn", DEFAULT_CONFIG); put(root, "renown-registry.json", "{}\n"); put(root, "decisions.rn", RECORD); return root; }

describe("SVRN CLI", () => {
  test("decisions returns open queue", async () => { const root = workspace(); const result = await run(["decisions", "--workspace", root, "--json"]); expect(result.code).toBe(0); expect(JSON.parse(result.out)[0].id).toBe("choose-cache"); });
  test("decide yes returns zero", async () => { const root = workspace(); expect((await run(["decide", "choose-cache", "yes", "--workspace", root, "--date", "2026-08-21"])).code).toBe(0); });
  test("decide refusal returns two", async () => { const root = workspace(); await run(["decide", "choose-cache", "yes", "--workspace", root, "--date", "2026-08-21"]); expect((await run(["decide", "choose-cache", "no", "--workspace", root, "--date", "2026-08-21"])).code).toBe(2); });
  test("propagate dry run writes no targets", async () => { const root = workspace(); const home = scratch("svrn-cli-home-"); const path = join(home, ".claude/CLAUDE.md"); const result = await run(["propagate", "--workspace", root, "--home", home, "--dry-run", "--json"]); expect(result.code).toBe(0); expect(Bun.file(path).size).toBe(0); });
  test("propagate refusal returns two", async () => { const root = workspace(); put(root, "svrn/config.rn", DEFAULT_CONFIG.replace("path: ~/.claude/CLAUDE.md", "path: /outside/CLAUDE.md")); expect((await run(["propagate", "--workspace", root, "--home", scratch()])).code).toBe(2); });
  test("compile renders one target outside targets", async () => { const root = workspace(); const out = scratch("svrn-out-"); const result = await run(["compile", "--workspace", root, "--target", "claude-global", "--out", out, "--json"]); expect(result.code).toBe(0); expect(result.out).toContain("claude-global"); });
  test("config init is idempotent", async () => { const root = scratch(); expect((await run(["config", "init", "--workspace", root])).code).toBe(0); expect((await run(["config", "init", "--workspace", root])).code).toBe(0); });
  test("config check returns one for diagnostics", async () => { const root = workspace(); put(root, "svrn/config.rn", "MALFORMED"); expect((await run(["config", "check", "--workspace", root])).code).toBe(1); });
  test("registry upgrade dry run leaves bytes", async () => { const root = workspace(); const path = put(root, "renown-registry.json", "{}\n"); const before = await Bun.file(path).text(); expect((await run(["registry", "upgrade", "--workspace", root, "--dry-run", "--json"])).code).toBe(0); expect(await Bun.file(path).text()).toBe(before); });
  test("check returns one on rule rag not action", async () => { const root = workspace(); put(root, "svrn/config.rn", DEFAULT_CONFIG.replace("when: product-philosophy | design-philosophy | philosophy | principle", "when: undeclared")); expect((await run(["check", "--workspace", root, "--home", scratch()])).code).toBe(1); });
  test("usage errors return sixty four", async () => expect((await run(["MALFORMED"])).code).toBe(64));
  test("json output has sorted keys and no timestamp", async () => { const root = workspace(); const result = await run(["decisions", "--workspace", root, "--json"]); expect(result.out).not.toMatch(/timestamp|createdAt/); expect(Object.keys(JSON.parse(result.out)[0])).toEqual([...Object.keys(JSON.parse(result.out)[0])].sort()); });
});
