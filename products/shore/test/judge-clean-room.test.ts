import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { SpawnRequest, Spawner } from "@soverain/sprint-core";
import { loopbackCapability, loopbackSkipReason } from "../../test-capabilities.ts";
import { createCorpusGrant } from "../src/corpus.js";
import type { Evidence } from "../src/contracts.js";
import { createShoreServer } from "../src/server.js";
import { ShoreStore } from "../src/store.js";
import { NOW, createCorpus, temporary } from "./helpers.js";

const loopbackReason = loopbackSkipReason("Shore reviewed hypothesis judge");
const loopbackDescribe = loopbackCapability.available ? describe : describe.skip;
if (!loopbackCapability.available) console.log(loopbackReason);

const servers: ReturnType<typeof createShoreServer>["server"][] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

async function post(base: string, path: string, value: unknown): Promise<{ readonly status: number; readonly value: any }> {
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify(value),
  });
  return { status: response.status, value: await response.json() };
}

/**
 * {<The reviewed loopback judge: a hypothesis judge call leaves the process
 * only through a `Spawner` invoked over the loopback HTTP surface, and the
 * clean-room assertion — that unselected evidence never reaches the spawned
 * request — is provable only by inspecting the exact bytes transmitted.
 * ^browser>}
 */
loopbackDescribe("reviewed hypothesis judge", () => {
  test("the exact selected packet is approved, command output is pinned, and altered candidates lose publication", async () => {
    const corpusRoot = createCorpus({
      "selected/visible.md": "2026-08-18 You compare alternatives before making a consequential decision.",
      "private/canary.md": "SHORE-UNSELECTED-CANARY must never enter a packet, report, or model fixture.",
    }, [
      { name: "selected", pattern: "selected/**" },
      { name: "private", pattern: "private/**" },
    ]);
    const dataRoot = temporary("shore-judge-state-");
    let transmitted = "";
    const spawner: Spawner = {
      kind: "recorded",
      spawn(request: SpawnRequest) {
        expect(request.env).toEqual({});
        expect(request.cwd).toContain("shore-packet-");
        expect(request.args).toHaveLength(1);
        transmitted = readFileSync(request.args[0]!, "utf8");
        const modelRequest = JSON.parse(transmitted) as { evidence: Evidence[] };
        return {
          exitCode: 0,
          signal: null,
          timedOut: false,
          stderr: "",
          stdout: JSON.stringify({ candidates: [{
            text: "You tend to compare alternatives before consequential decisions.",
            domain: "decision-making",
            rationale: "The authorized writing explicitly connects comparison with consequential choice.",
            evidenceIds: [modelRequest.evidence[0]!.evidenceId],
          }] }),
        };
      },
    };
    const app = createShoreServer({
      host: "127.0.0.1",
      port: 0,
      dataRoot,
      hypothesisSpawner: spawner,
      env: { SHORE_JUDGE: "command", SHORE_JUDGE_COMMAND: "/fixture/pinned-judge" },
    });
    const grant = createCorpusGrant({
      name: "reviewed egress",
      desks: [{ root: corpusRoot, desk: "selected" }],
      modelEgress: { mode: "review-required", provider: "fixture-provider", model: "fixture-model@1" },
      now: NOW,
    });
    app.store.append("shore/corpus-grant@1", grant, "record reviewed grant");
    servers.push(app.server);
    await new Promise<void>((resolve, reject) => {
      app.server.once("error", reject);
      app.server.listen(app.port, app.host, () => resolve());
    });
    const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;

    expect((await post(base, `/api/grants/${encodeURIComponent(grant.grantId)}/read`, { domain: "decision-making", relation: "supports" })).status).toBe(201);
    const visibleSearch = await post(base, "/api/search", { grantId: grant.grantId, query: "alternatives" });
    const canarySearch = await post(base, "/api/search", { grantId: grant.grantId, query: "SHORE-UNSELECTED-CANARY" });
    expect(visibleSearch.value.hits).toHaveLength(1);
    expect(canarySearch.value.hits).toEqual([]);
    const preview = await post(base, `/api/grants/${encodeURIComponent(grant.grantId)}/judge-preview`, { subject: "test subject" });
    expect(preview.status).toBe(200);
    expect(preview.value.request.provider).toBe("fixture-provider");
    expect(preview.value.request.model).toBe("fixture-model@1");
    expect(JSON.stringify(preview.value)).not.toContain("SHORE-UNSELECTED-CANARY");

    const refused = await post(base, "/api/readings/judge", {
      subject: "test subject",
      grantId: grant.grantId,
      approvedRequestDigest: "0".repeat(64),
    });
    expect(refused.status).toBe(400);
    expect(refused.value.error).toContain("does not match");
    expect(transmitted).toBe("");

    const judged = await post(base, "/api/readings/judge", {
      subject: "test subject",
      grantId: grant.grantId,
      approvedRequestDigest: preview.value.request.digest,
    });
    expect(judged.status).toBe(201);
    expect(judged.value.judge).toMatchObject({ provider: "command", model: "fixture-model@1" });
    expect(transmitted).not.toContain("SHORE-UNSELECTED-CANARY");

    const changed = structuredClone(judged.value.candidates);
    changed[0].text = "A claim the recorded judge did not return.";
    const rejectedReading = await post(base, "/api/readings", {
      subject: "test subject",
      grantId: grant.grantId,
      candidates: changed,
      judgeOutputId: judged.value.judgeOutputId,
    });
    expect(rejectedReading.status).toBe(400);
    expect(rejectedReading.value.error).toContain("changed after");

    const wrongSubject = await post(base, "/api/readings", {
      subject: "different subject",
      grantId: grant.grantId,
      candidates: judged.value.candidates,
      judgeOutputId: judged.value.judgeOutputId,
    });
    expect(wrongSubject.status).toBe(400);
    expect(wrongSubject.value.error).toContain("different reading subject");

    const published = await post(base, "/api/readings", {
      subject: "test subject",
      grantId: grant.grantId,
      candidates: judged.value.candidates,
      judgeOutputId: judged.value.judgeOutputId,
    });
    expect(published.status).toBe(201);
    expect(published.value.reading.judge).toMatchObject({ provider: "command", model: "fixture-model@1" });
    expect(JSON.stringify(published.value.reading)).not.toContain("SHORE-UNSELECTED-CANARY");
    expect(new ShoreStore(dataRoot).judgeOutputs()).toHaveLength(1);
  });
});
