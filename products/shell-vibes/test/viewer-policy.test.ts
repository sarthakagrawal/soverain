import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { repositoryRoot } from "./helpers.ts";

describe("loopback Review viewer", () => {
  const html = readFileSync(resolve(repositoryRoot, "products/shell-vibes/viewer/index.html"), "utf8");
  const script = readFileSync(resolve(repositoryRoot, "products/shell-vibes/viewer/app.js"), "utf8");
  const server = readFileSync(resolve(repositoryRoot, "products/shell-vibes/src/review-server.ts"), "utf8");

  test("puts BLUF and closeout state ahead of deep evidence", () => {
    const lower = html.toLocaleLowerCase("en-US");
    expect(lower.indexOf("bluf")).toBeGreaterThanOrEqual(0);
    expect(lower.indexOf("bluf")).toBeLessThan(lower.indexOf("evidence crevices"));
    expect(html).toContain("closeout-state");
    expect(html.toLocaleLowerCase("en-US")).toContain("george carlin anti-sanctimony test");
  });

  test("implements Mita judgments, corrections, save state, and selection without inline scripts", () => {
    expect(script).toContain('[["true", "True"], ["partly", "Partly"], ["wrong", "Wrong"]]');
    expect(script).toContain("correction");
    expect(script).toContain("Git import pending");
    expect(script).toContain("selectedProposalId");
    expect(html).not.toMatch(/<script[^>]*>[^<]+<\/script>/);
  });

  test("serves loopback-only with same-origin CSRF and restrictive CSP", () => {
    expect(server).toContain('hostname: "127.0.0.1"');
    expect(server).toContain('request.headers.get("x-shell-vibes-csrf")');
    expect(server).toContain("default-src 'self'");
    expect(server).toContain("MAX_BODY");
  });
});
