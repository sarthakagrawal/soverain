import { expect, test } from "bun:test";
import { PassThrough } from "node:stream";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RenownRpc } from "../src/rpc.js";
import { runPairedExperiment } from "../src/experiment.js";
import { encodeReply } from "../src/protocol.js";
import { payload, renown } from "../src/renown.js";

test("bidirectional RPC routes native model requests inside a pending launch", async () => {
  const leftToRight = new PassThrough(); const rightToLeft = new PassThrough();
  const left = new RenownRpc(rightToLeft, leftToRight, async document => renown("Scoped model response.", ["response"], { received: document }));
  const right: RenownRpc = new RenownRpc(leftToRight, rightToLeft, async () => right.request(renown("Scoped model call.", ["request", "scope"])));
  try { expect(payload<{ received: string }>(await left.request(renown("Launch.", ["launch", "scope"]))).received).toContain("Scoped model call"); }
  finally { left.close(); right.close(); leftToRight.destroy(); rightToLeft.destroy(); }
});
test("unterminated oversized frames close RPC before parsing", async () => {
  const input = new PassThrough(); const output = new PassThrough(); output.resume();
  const peer = new RenownRpc(input, output);
  const pending = peer.request(renown("Pending task.", ["request"]));
  const rejected = pending.catch(error => error as Error);
  input.write(Buffer.alloc(8 * 1024 * 1024 + 1, 65));
  expect(String(await rejected)).toContain("too large");
  await expect(peer.request(renown("After close.", ["request"]))).rejects.toThrow("too large");
  peer.close(); input.destroy(); output.destroy();
});

for (const failFirst of [false, true]) test(`Sprint executes both real child fixtures and judges actual returns, fail-first=${failFirst}`, () => {
  const root = mkdtempSync(join(tmpdir(), "pi-sprint-test-"));
  try {
    const fixture = { name: "fixture", prompt: renown("Fixture task.", ["request"]), model: "fixture-model", mac: { scope: "mac", run: "mac" }, hetzner: { scope: "hetzner", run: "hetzner" }, report: { scope: "report", run: "report" } };
    const replies = Object.fromEntries((["mac", "hetzner"] as const).map(loop => [loop, encodeReply({ ok: !(failFirst && loop === "mac"), status: failFirst && loop === "mac" ? "failed" : "ok", value: {
      kind: "CompletionReturn", commit: "a".repeat(40), branch: `experiment/pi/${loop}`, status: failFirst && loop === "mac" ? "failed" : "passed", witness: { covered: true, invertible: true }, metrics: { model: fixture.model, placement: loop }, verification: [{ status: "passed", nativeSpecDigest: "b".repeat(64), sourceDigest: "c".repeat(64), current: true }],
    } })]));
    /** {<These child programs are explicit synthetic Sprint fixtures. Production acceptance still requires the admitted controller and native canary; this test proves invocation, ordering and judgment plumbing only. ^constraint ^test-evidence>} */
    const script = `import { appendFileSync } from 'node:fs';\nconst loop = process.argv[process.argv.indexOf('--loop') + 1];\nappendFileSync(${JSON.stringify(join(root, "order"))}, loop + '\\n');\nprocess.stdout.write(${JSON.stringify(replies)}[loop]);\n`;
    writeFileSync(join(root, "cli.ts"), script);
    writeFileSync(join(root, "fixture.rn"), renown("Synthetic Sprint execution fixture.", ["experiment"], fixture));
    const result = runPairedExperiment({ fixture: join(root, "fixture.rn"), config: join(root, "config.rn"), cli: join(root, "cli.ts"), database: join(root, "sprint.sqlite") });
    expect(readFileSync(join(root, "order"), "utf8")).toBe("mac\nhetzner\n");
    expect(result.passed).toBe(!failFirst);
    expect(Object.keys(payload<{ placements: object }>(result.record).placements)).toEqual(["mac", "hetzner"]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
