import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { loopbackCapability, loopbackSkipReason } from "../../test-capabilities.ts";
import { createCorpusGrant } from "../src/corpus.js";
import { importLegacyAnswers, importLegacyHtml } from "../src/legacy.js";
import { createShoreServer } from "../src/server.js";
import { ShoreStore } from "../src/store.js";
import { NOW, createCorpus, temporary } from "./helpers.js";

const loopbackReason = loopbackSkipReason("Shore local application boundary");
const loopbackDescribe = loopbackCapability.available ? describe : describe.skip;
if (!loopbackCapability.available) console.log(loopbackReason);

const servers = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
});

const legacy = `<!doctype html><script>
const REPORT = {"reportId":"mita-fixture","subjectId":"person","generatedAt":"2026-08-18T00:00:00.000Z","scorerVersion":"1.0","statements":[{"id":"S01","proposition":"You test claims against evidence.","scope":"process","role":"anchor","provenance":[{"sourceId":"C1","ref":"L1","date":"2026-08-17T00:00:00.000Z","quote":"The exact private quotation belongs only in the evidence ledger."}],"confidence":100,"band":"settled","why":"One historical source."}]};
const S = REPORT.statements;
</script>`;

describe("legacy import", () => {
  test("normalizes the name, bounds the bet, preserves local excerpts, and imports answers idempotently", () => {
    const store = new ShoreStore(temporary("shore-legacy-"));
    const imported = importLegacyHtml(store, legacy);
    expect(imported.reading.statements[0]!.bet).toBe(.95);
    expect(JSON.stringify(imported.reading)).not.toContain("exact private quotation");
    expect(JSON.stringify(imported.reading)).not.toContain("Mita");
    expect(imported.grant.name).toBe("Legacy import: shore-fixture");
    const answers = JSON.stringify({
      reportId: "mita-fixture",
      resolutions: [{ statementId: "S01", resolverId: "self", resolverRole: "self", verdict: "true", note: "kept", resolvedAt: "2026-08-18T15:00:00.000Z" }],
      edits: [{ statementId: "S01", correctedText: "You usually test consequential claims against evidence." }],
    });
    const first = importLegacyAnswers(store, imported.reading, answers, NOW);
    const second = importLegacyAnswers(store, imported.reading, answers, NOW);
    expect(first[0]!.resolvedAt).toBe("2026-08-18T15:00:00Z");
    expect(second[0]!.resolutionId).toBe(first[0]!.resolutionId);
    expect(first[0]!.correction?.proposition.text).toBe("You usually test consequential claims against evidence.");
    expect(store.list("shore/resolution@1")).toHaveLength(1);
    expect(store.drafts()).toHaveLength(1);
    expect(store.drafts()[0]!.correctedText).toBe("You usually test consequential claims against evidence.");
    const card = join(store.root, `renown/entities/${imported.reading.statements[0]!.proposition.handle}.rn`);
    expect(readFileSync(card, "utf8")).toContain("def-v2(active)");
    expect(readFileSync(card, "utf8")).not.toContain("def-v3(active)");
  });
});

/**
 * {<Local application boundary: Shore refuses to bind any host but loopback
 * (`0.0.0.0` throws), so the accessible UI it serves is reachable only from
 * the machine that started it. ^browser>}
 */
loopbackDescribe("local application boundary", () => {
  test("serves an accessible Shore UI and rejects non-loopback binding", async () => {
    expect(() => createShoreServer({ host: "0.0.0.0", dataRoot: temporary("shore-refuse-") })).toThrow("loopback");
    const dataRoot = temporary("shore-server-");
    const app = createShoreServer({ host: "127.0.0.1", port: 0, dataRoot });
    const corpusRoot = createCorpus({ "selected/read.md": "2026-08-18 This is selected evidence for a revoked grant." }, [{ name: "selected", pattern: "selected/**" }]);
    const grant = createCorpusGrant({ name: "revocable", desks: [{ root: corpusRoot, desk: "selected" }], now: NOW });
    app.store.append("shore/corpus-grant@1", grant, "record revocable grant");
    servers.push(app.server);
    await new Promise((resolve, reject) => {
      app.server.once("error", reject);
      app.server.listen(app.port, app.host, resolve);
    });
    const port = (app.server.address() as AddressInfo).port;
    const health = await fetch(`http://127.0.0.1:${port}/api/health`).then((response) => response.json());
    const html = await fetch(`http://127.0.0.1:${port}/`).then((response) => response.text());
    expect(health).toEqual({ ok: true, schema: "shore-health/1", localOnly: true });
    expect(html).toContain("<h1>Shore</h1>");
    expect(html).not.toContain(">Mita<");
    expect(html).toContain("Skip to the reading");
    const repeatedGrant = await fetch(`http://127.0.0.1:${port}/api/grants`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: `http://127.0.0.1:${port}` },
      body: JSON.stringify({ name: "revocable", desks: [{ root: corpusRoot, desk: "selected" }] }),
    }).then((response) => response.json());
    expect(repeatedGrant).toMatchObject({ ok: true, created: false, grant: { grantId: grant.grantId } });
    const imported = await fetch(`http://127.0.0.1:${port}/api/import/legacy`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: `http://127.0.0.1:${port}` },
      body: JSON.stringify({ html: legacy }),
    }).then((response) => response.json());
    expect(imported).toMatchObject({ ok: true, statements: 1, evidence: 1 });
    const draft = await fetch(`http://127.0.0.1:${port}/api/drafts`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: `http://127.0.0.1:${port}` },
      body: JSON.stringify({ readingSeal: imported.readingSeal, statementId: "S01", resolverId: "self", resolverRole: "self", correctedText: "A durable correction draft", note: "A durable note", editKind: "narrow" }),
    }).then((response) => response.json());
    expect(draft).toMatchObject({ ok: true, draft: { resolverId: "self", correctedText: "A durable correction draft" } });
    await fetch(`http://127.0.0.1:${port}/api/drafts`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: `http://127.0.0.1:${port}` },
      body: JSON.stringify({ readingSeal: imported.readingSeal, statementId: "S01", resolverId: "reader-1", resolverRole: "trusted-reader", correctedText: "Reader-specific draft", note: "", editKind: "clarify" }),
    });
    const state = await fetch(`http://127.0.0.1:${port}/api/state`).then((response) => response.json());
    expect(JSON.stringify(state.readings)).not.toContain("exact private quotation");
    expect(state.evidence[0].source.root).toBeUndefined();
    expect(state.drafts.map((record) => record.resolverId).sort()).toEqual(["reader-1", "self"]);
    expect(new ShoreStore(dataRoot).drafts().map((record) => record.correctedText).sort()).toEqual(["A durable correction draft", "Reader-specific draft"]);
    const challenged = await fetch(`http://127.0.0.1:${port}/api/resolutions`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: `http://127.0.0.1:${port}` },
      body: JSON.stringify({
        readingSeal: imported.readingSeal,
        statementId: "S01",
        resolverId: "self",
        resolverRole: "self",
        verdict: "unclear",
        evidenceChallenge: { evidenceId: state.evidence[0].evidenceId, reason: "This span is too narrow for the claim." },
      }),
    }).then((response) => response.json());
    expect(challenged).toMatchObject({ ok: true, resolution: { evidenceChallenge: { reason: "This span is too narrow for the claim." } } });
    const cacheFile = join(dataRoot, "packets", "derived.tmp");
    mkdirSync(join(dataRoot, "packets"), { recursive: true });
    writeFileSync(cacheFile, "derived only", "utf8");
    const cleared = await fetch(`http://127.0.0.1:${port}/api/caches/clear`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: `http://127.0.0.1:${port}` },
      body: "{}",
    }).then((response) => response.json());
    expect(cleared).toMatchObject({ ok: true, retained: ["Writ source history", "sealed Shore records"] });
    expect(existsSync(cacheFile)).toBe(false);
    expect(new ShoreStore(dataRoot).list("shore/reading@1")).toHaveLength(1);
    const revoked = await fetch(`http://127.0.0.1:${port}/api/grants/${encodeURIComponent(grant.grantId)}/revoke`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: `http://127.0.0.1:${port}` },
      body: "{}",
    }).then((response) => response.json());
    expect(revoked).toMatchObject({ ok: true, created: true });
    const cannotReopen = await fetch(`http://127.0.0.1:${port}/api/grants`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: `http://127.0.0.1:${port}` },
      body: JSON.stringify({ name: "revocable", desks: [{ root: corpusRoot, desk: "selected" }] }),
    });
    expect(cannotReopen.status).toBe(400);
    expect(await cannotReopen.text()).toContain("was revoked");
    const refused = await fetch(`http://127.0.0.1:${port}/api/grants/${encodeURIComponent(grant.grantId)}/read`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: `http://127.0.0.1:${port}` },
      body: "{}",
    });
    expect(refused.status).toBe(400);
    expect(await refused.text()).toContain("is revoked");
  });

  test("the interface includes keyboard, forced-color, evidence, and unscored-verdict affordances", () => {
    const root = join(import.meta.dir, "..", "public");
    const html = readFileSync(join(root, "index.html"), "utf8");
    const css = readFileSync(join(root, "styles.css"), "utf8");
    expect(css).toContain(":focus-visible");
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(html).toContain("data-verdict=\"unclear\"");
    expect(html).toContain("What Shore could not see");
    expect(html).toContain("Agreement with you");
    expect(html).toContain("aria-live=\"polite\"");
    expect(html).toContain("id=\"reading-select\"");
    expect(html).toContain("id=\"calibration-detail\"");
    expect(html).toContain("Pack + chosen excerpts");
    expect(html).toContain("Challenge one cited evidence span");
    const app = readFileSync(join(root, "app.js"), "utf8");
    expect(app).not.toContain("localStorage");
    expect(app).toContain("Brier measures agreement with this resolver, not truth");
  });
});
