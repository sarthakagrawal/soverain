import { describe, expect, test } from "bun:test";
import {
  SprintError,
  compileChainDefinitions,
  draftManifest,
  freezeManifest,
  manifestDigest,
  sprintChain,
  sprintStep,
  verifyManifest,
  type Clock,
  type CompileOptions,
  type IsoUtcTimestamp,
} from "../src/index.js";

const clockAt = (value: string): Clock => ({ now: () => value as IsoUtcTimestamp });
const digest = "a".repeat(64);
const promptDigest = "b".repeat(64);
const chain = sprintChain("hello", [
  sprintStep({ noun: "first", spine: { artifact: "first.mjs", digest }, tissue: "first tissue" }),
  sprintStep({ noun: "second", spine: { artifact: "second.mjs", digest }, tissue: "second tissue" }),
]);
const irOptions: CompileOptions = {
  namespace: "test",
  revision: "1",
  compilerVersion: "test-1",
  provenance: {
    author: "test",
    tool: "bun:test",
    source: null,
    createdAt: "2026-08-18T12:00:00Z" as IsoUtcTimestamp,
  },
};

function draft(label = "same") {
  return draftManifest(chain, {
    workspace: "/tmp/sprint-test",
    label,
    judge: { provider: "recorded", promptVersion: "sprint-tissue@1", promptDigest },
    spawner: { kind: "recorded", enforcement: "none" },
    irOptions,
  });
}

describe("run manifests", () => {
  test("digest excludes time and includes label", () => {
    expect(manifestDigest(draft())).toBe(manifestDigest(draft()));
    expect(manifestDigest(draft("a"))).not.toBe(manifestDigest(draft("b")));
    expect(freezeManifest(draft(), clockAt("2026-08-18T12:00:00Z")).digest).toBe(
      freezeManifest(draft(), clockAt("2026-08-18T12:01:00Z")).digest,
    );
  });

  test("every field in the digest-bearing draft projection is load-bearing", () => {
    const source = JSON.parse(JSON.stringify(draft())) as Record<string | number, unknown>;
    const leaves: (string | number)[][] = [];
    const visit = (value: unknown, path: (string | number)[]) => {
      if (value !== null && typeof value === "object") {
        for (const [key, child] of Object.entries(value)) visit(child, [...path, Array.isArray(value) ? Number(key) : key]);
      } else leaves.push(path);
    };
    visit(source, []);
    expect(leaves.length).toBeGreaterThan(15);
    const baseline = manifestDigest(source as unknown as ReturnType<typeof draft>);
    for (const path of leaves) {
      const changed = structuredClone(source);
      let cursor = changed;
      for (const segment of path.slice(0, -1)) cursor = cursor[segment] as Record<string | number, unknown>;
      const key = path.at(-1)!;
      const prior = cursor[key];
      cursor[key] = typeof prior === "number" ? prior + 1 : `${String(prior)}-mutated`;
      expect(manifestDigest(changed as unknown as ReturnType<typeof draft>)).not.toBe(baseline);
    }
  });

  test("freeze is recursive and run id is content addressed", () => {
    const manifest = freezeManifest(draft(), clockAt("2026-08-18T12:00:00Z"));
    expect(Object.isFrozen(manifest)).toBe(true);
    expect(Object.isFrozen(manifest.steps)).toBe(true);
    expect(Object.isFrozen(manifest.steps[0])).toBe(true);
    expect(manifest.runId).toBe(`run:${manifest.digest}`);
    expect(verifyManifest(manifest).ok).toBe(true);
  });

  test("rejects unfrozen and forged manifests separately", () => {
    const manifest = freezeManifest(draft(), clockAt("2026-08-18T12:00:00Z"));
    const unfrozen = JSON.parse(JSON.stringify(manifest));
    const first = verifyManifest(unfrozen);
    expect(first.ok).toBe(false);
    if (!first.ok) expect(first.errors[0]?.code).toBe("SP003");

    unfrozen.chainNoun = "forged";
    Object.freeze(unfrozen.steps.map(Object.freeze));
    Object.freeze(unfrozen.steps);
    Object.freeze(unfrozen.judge);
    Object.freeze(unfrozen.spawner);
    Object.freeze(unfrozen);
    const second = verifyManifest(unfrozen);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.errors[0]?.code).toBe("SP004");
  });

  test("compiled definitions link successor-first and pin the full chain", () => {
    const definitions = compileChainDefinitions(chain, irOptions);
    expect(definitions.map((definition) => definition.id)).toEqual(["sprint/hello/0001", "sprint/hello/0000"]);
    expect(definitions[0]?.importGraph).toHaveLength(0);
    expect(definitions[1]?.importGraph[0]?.id).toBe("sprint/hello/0001");
    expect(definitions[0]?.sourceDigest).toBe(definitions[1]?.sourceDigest);
  });

  test("rejects invalid clock output", () => {
    expect(() => freezeManifest(draft(), clockAt("not-time"))).toThrow(SprintError);
  });
});
