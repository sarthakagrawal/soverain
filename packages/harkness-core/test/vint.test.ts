/**
 * Red-phase suite for packages/harkness-core/src/vint.ts
 *
 * Context: design-questions/v3-function-valued-scopes-and-visas.rn, option A
 * ("functions allowed in templates only; the visa ... is the only object
 * enforcement ever sees") with option B's language as the first admitted
 * function class (time windows and metadata predicates). This suite is the
 * evidence for that reconciliation: every case either shows the closed term
 * algebra evaluating correctly, or shows an attempt to smuggle a function (or
 * some other unsafe shape) past `validatePermissionTerm`/`verifyVisa` being
 * refused.
 */
import { describe, test, expect } from "bun:test";
import * as V from "../src/vint.ts";

const world = (at: string, metadata: Readonly<Record<string, string>> = {}): unknown => ({ at, metadata });

const constTerm = (value: string): unknown => ({ op: "const", value });

const timeWindow = (from: string | null, until: string | null): unknown => ({ op: "timeWindow", from, until });

const whenTerm = (condition: unknown, thenTerm: unknown, otherwiseTerm: unknown): unknown => ({
  op: "when",
  condition,
  then: thenTerm,
  otherwise: otherwiseTerm,
});

function expectOk<T extends { readonly ok: boolean }>(outcome: T): asserts outcome is T & { readonly ok: true } {
  if (!outcome.ok) throw new Error(`expected ok:true, got errors: ${JSON.stringify((outcome as { errors?: unknown }).errors)}`);
}

function expectErr<T extends { readonly ok: boolean }>(outcome: T): asserts outcome is T & { readonly ok: false } {
  if (outcome.ok) throw new Error("expected ok:false, got a success");
}

describe("evaluation: a time-window template resolves against the world it is vinted with", () => {
  const template = whenTerm(timeWindow("2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z"), constTerm("allow"), constTerm("deny"));

  test("vints to DIFFERENT visas at two different `at` instants, each recording its own instant and world digest", () => {
    const inside = V.vint(template, world("2026-01-15T00:00:00Z"));
    const outside = V.vint(template, world("2026-06-01T00:00:00Z"));
    expectOk(inside);
    expectOk(outside);

    expect(inside.visa.permission).toBe("allow");
    expect(outside.visa.permission).toBe("deny");
    expect(inside.visa.vintedAt).toBe("2026-01-15T00:00:00Z");
    expect(outside.visa.vintedAt).toBe("2026-06-01T00:00:00Z");
    expect(inside.visa.worldDigest).not.toBe(outside.visa.worldDigest);
    expect(inside.visa.digest).not.toBe(outside.visa.digest);
    expect(inside.visa.identity).not.toBe(outside.visa.identity);
    // Same template both times.
    expect(inside.visa.templateDigest).toBe(outside.visa.templateDigest);
  });

  test("the same template and the same world vint to a byte-identical visa (determinism / round-trip)", () => {
    const w = world("2026-01-15T00:00:00Z", { tier: "gold" });
    const first = V.vint(template, w);
    const second = V.vint(template, w);
    expectOk(first);
    expectOk(second);
    expect(JSON.stringify(first.visa)).toBe(JSON.stringify(second.visa));
    expect(first.visa.digest).toBe(second.visa.digest);
    expect(first.visa.identity).toBe(second.visa.identity);
  });

  test("the visa is deep-frozen", () => {
    const outcome = V.vint(template, world("2026-01-15T00:00:00Z"));
    expectOk(outcome);
    expect(Object.isFrozen(outcome.visa)).toBe(true);
  });
});

describe("determinism under key reordering", () => {
  test("two structurally equal terms with different key insertion order produce the same templateDigest", () => {
    const a = JSON.parse('{"op":"const","value":"fs.read"}') as unknown;
    const b = JSON.parse('{"value":"fs.read","op":"const"}') as unknown;
    const w = world("2026-01-01T00:00:00Z");
    const outcomeA = V.vint(a, w);
    const outcomeB = V.vint(b, w);
    expectOk(outcomeA);
    expectOk(outcomeB);
    expect(outcomeA.visa.templateDigest).toBe(outcomeB.visa.templateDigest);
    expect(outcomeA.visa.digest).toBe(outcomeB.visa.digest);
  });
});

describe("THE GAP TEST: a naive \"just allow functions\" implementation would accept these; this one must not", () => {
  test("a template carrying an actual JS function as a const value is refused", () => {
    const evil: unknown = { op: "const", value: () => "fs.read" };
    const outcome = V.validatePermissionTerm(evil);
    expectErr(outcome);
    expect(outcome.errors.some((e) => e.code === "VI009")).toBe(true);

    // And vint() itself refuses it too — it never reaches evaluation.
    const vinted = V.vint(evil, world("2026-01-01T00:00:00Z"));
    expectErr(vinted);
    expect(vinted.errors.some((e) => e.code === "VI009")).toBe(true);
  });

  test("a closure smuggled at depth (on a key the grammar never reads) is refused", () => {
    const evil: unknown = whenTerm(
      { op: "metadataAbsent", key: "x" },
      { op: "const", value: "allow", extra: () => "boom" },
      constTerm("deny"),
    );
    const outcome = V.validatePermissionTerm(evil);
    expectErr(outcome);
    expect(outcome.errors.some((e) => e.code === "VI009")).toBe(true);
  });

  test("the Visa type/value can never carry a function: verifyVisa rejects a hand-built visa with one at any depth", () => {
    const fakeVisa: unknown = Object.freeze({
      schema: "harkness/visa@1",
      permission: "fs.read",
      vintedAt: "2026-01-01T00:00:00Z",
      worldDigest: "0".repeat(64),
      templateDigest: "0".repeat(64),
      digest: "0".repeat(64),
      identity: `vint:${"0".repeat(64)}`,
      sneaky: () => "boom",
    });
    const outcome = V.verifyVisa(fakeVisa);
    expectErr(outcome);
    expect(outcome.errors.some((e) => e.code === "VI009")).toBe(true);
  });
});

describe("over-expressiveness is refused at validation, before anything is evaluated", () => {
  test("a term over the depth cap is refused; exactly at the cap is accepted", () => {
    const chain = (remaining: number): unknown =>
      remaining === 0
        ? constTerm("base")
        : whenTerm({ op: "metadataAbsent", key: "x" }, chain(remaining - 1), constTerm("no"));

    // chain(MAX_TERM_DEPTH - 1) bottoms out at exactly MAX_TERM_DEPTH.
    const atCap = V.validatePermissionTerm(chain(V.MAX_TERM_DEPTH - 1));
    expectOk(atCap);

    // One level deeper must be refused.
    const overCap = V.validatePermissionTerm(chain(V.MAX_TERM_DEPTH));
    expectErr(overCap);
    expect(overCap.errors.some((e) => e.code === "VI002")).toBe(true);
  });

  test("a term over the node cap is refused; exactly at the cap is accepted", () => {
    // 1 (when) + 1 (anyOf) + N (metadataAbsent leaves) + 1 (then const) + 1 (otherwise const) = N + 4.
    const wide = (n: number): unknown =>
      whenTerm(
        { op: "anyOf", conditions: Array.from({ length: n }, (_, i) => ({ op: "metadataAbsent", key: `k${i}` })) },
        constTerm("allow"),
        constTerm("deny"),
      );

    const atCap = V.validatePermissionTerm(wide(V.MAX_TERM_NODES - 4));
    expectOk(atCap);

    const overCap = V.validatePermissionTerm(wide(V.MAX_TERM_NODES - 3));
    expectErr(overCap);
    expect(overCap.errors.some((e) => e.code === "VI003")).toBe(true);
  });

  test("an unknown op is refused", () => {
    const outcome = V.validatePermissionTerm({ op: "bogus", value: "x" });
    expectErr(outcome);
    expect(outcome.errors.some((e) => e.code === "VI004")).toBe(true);
  });

  test("an empty allOf is refused (not vacuous truth)", () => {
    const outcome = V.validatePermissionTerm(whenTerm({ op: "allOf", conditions: [] }, constTerm("allow"), constTerm("deny")));
    expectErr(outcome);
    expect(outcome.errors.some((e) => e.code === "VI005")).toBe(true);
  });

  test("an empty anyOf is refused (not vacuous truth)", () => {
    const outcome = V.validatePermissionTerm(whenTerm({ op: "anyOf", conditions: [] }, constTerm("allow"), constTerm("deny")));
    expectErr(outcome);
    expect(outcome.errors.some((e) => e.code === "VI005")).toBe(true);
  });

  test("a timeWindow with both bounds null is refused (not \"always\")", () => {
    const outcome = V.validatePermissionTerm(whenTerm(timeWindow(null, null), constTerm("allow"), constTerm("deny")));
    expectErr(outcome);
    expect(outcome.errors.some((e) => e.code === "VI008")).toBe(true);
  });

  test("a malformed timestamp is refused", () => {
    const outcome = V.validatePermissionTerm(
      whenTerm(timeWindow("not-a-timestamp", null), constTerm("allow"), constTerm("deny")),
    );
    expectErr(outcome);
    expect(outcome.errors.some((e) => e.code === "VI006")).toBe(true);
  });

  test("from >= until is refused", () => {
    const equalBounds = V.validatePermissionTerm(
      whenTerm(timeWindow("2026-01-01T00:00:00Z", "2026-01-01T00:00:00Z"), constTerm("allow"), constTerm("deny")),
    );
    expectErr(equalBounds);
    expect(equalBounds.errors.some((e) => e.code === "VI007")).toBe(true);

    const reversed = V.validatePermissionTerm(
      whenTerm(timeWindow("2026-02-01T00:00:00Z", "2026-01-01T00:00:00Z"), constTerm("allow"), constTerm("deny")),
    );
    expectErr(reversed);
    expect(reversed.errors.some((e) => e.code === "VI007")).toBe(true);
  });

  test("a prototype-polluted object is refused", () => {
    const polluted: unknown = Object.assign(Object.create({ evil: true }) as object, { op: "const", value: "x" });
    const outcome = V.validatePermissionTerm(polluted);
    expectErr(outcome);
    expect(outcome.errors.some((e) => e.code === "VI010")).toBe(true);
  });

  test("a literal own \"__proto__\" key (as JSON.parse produces) is refused", () => {
    const polluted = JSON.parse('{"op":"const","value":"x","__proto__":{"evil":true}}') as unknown;
    // Guard the test itself: confirm this really is an own enumerable key, not prototype-setting syntax.
    expect(Object.prototype.hasOwnProperty.call(polluted, "__proto__")).toBe(true);
    const outcome = V.validatePermissionTerm(polluted);
    expectErr(outcome);
    expect(outcome.errors.some((e) => e.code === "VI010")).toBe(true);
  });

  test("a function reached only through an array index is refused", () => {
    const evil: unknown = whenTerm(
      { op: "anyOf", conditions: [{ op: "metadataAbsent", key: "x" }, () => true] },
      constTerm("allow"),
      constTerm("deny"),
    );
    const outcome = V.validatePermissionTerm(evil);
    expectErr(outcome);
    expect(outcome.errors.some((e) => e.code === "VI009")).toBe(true);
  });

  test("a getter that would execute on read is refused without being invoked", () => {
    let invoked = false;
    const evil: unknown = Object.defineProperty({ op: "const" }, "value", {
      enumerable: true,
      get() {
        invoked = true;
        return "fs.read";
      },
    });
    const outcome = V.validatePermissionTerm(evil);
    expectErr(outcome);
    expect(outcome.errors.some((e) => e.code === "VI010")).toBe(true);
    expect(invoked).toBe(false);
  });

  test("symbol-keyed properties are refused", () => {
    const evil = { op: "const", value: "x" } as Record<string | symbol, unknown>;
    evil[Symbol("sneaky")] = () => "boom";
    const outcome = V.validatePermissionTerm(evil);
    expectErr(outcome);
    expect(outcome.errors.some((e) => e.code === "VI010")).toBe(true);
  });
});

describe("orchestrator hardening: the identity namespace and the leaf-string cap", () => {
  // ProtectedManifest.identity already mints `"visa:" + digest` (ADR-0051).
  // Two content-addressed records in one package must not share an identity
  // namespace, or a consumer keying on the string alone cannot tell a
  // grounding from a vinted permission.
  test("a Visa's identity is namespaced 'vint:', never 'visa:' which ProtectedManifest owns", () => {
    const outcome = V.vint(constTerm("fs.read"), world("2026-01-01T00:00:00Z"));
    expectOk(outcome);
    expect(outcome.visa.identity).toBe(`vint:${outcome.visa.digest}`);
    expect(outcome.visa.identity.startsWith("visa:")).toBe(false);
    expect(V.verifyVisa(outcome.visa).ok).toBe(true);
  });

  test("verifyVisa rejects a visa re-labelled into the manifest's 'visa:' namespace", () => {
    const outcome = V.vint(constTerm("fs.read"), world("2026-01-01T00:00:00Z"));
    expectOk(outcome);
    const relabelled = Object.freeze({ ...outcome.visa, identity: `visa:${outcome.visa.digest}` });
    const verified = V.verifyVisa(relabelled);
    expectErr(verified);
    expect(verified.errors.some((e) => e.code === "VI013")).toBe(true);
  });

  // The node and depth caps bound a term's SHAPE; without a leaf cap its SIZE
  // is unbounded, and a two-node term could carry a megabyte of text.
  test("a leaf string over MAX_STRING_LENGTH is refused (VI014); exactly at the cap is accepted", () => {
    const atCap = "a".repeat(V.MAX_STRING_LENGTH);
    const overCap = "a".repeat(V.MAX_STRING_LENGTH + 1);
    expectOk(V.validatePermissionTerm(constTerm(atCap)));

    const over = V.validatePermissionTerm(constTerm(overCap));
    expectErr(over);
    expect(over.errors.some((e) => e.code === "VI014")).toBe(true);

    // and inside a metadataIn values array, not only at a const
    const inArray = V.validatePermissionTerm(
      whenTerm({ op: "metadataIn", key: "role", values: [overCap] }, constTerm("y"), constTerm("n")),
    );
    expectErr(inArray);
    expect(inArray.errors.some((e) => e.code === "VI014")).toBe(true);
  });
});

describe("gate findings: size bounds and totality", () => {
  test("a metadataIn values list over MAX_LIST_LENGTH is refused (VI014); at the cap is accepted", () => {
    const atCap = Array.from({ length: V.MAX_LIST_LENGTH }, (_, i) => `r${i}`);
    const overCap = [...atCap, "one-too-many"];
    expectOk(V.validatePermissionTerm(whenTerm({ op: "metadataIn", key: "role", values: atCap }, constTerm("y"), constTerm("n"))));
    const over = V.validatePermissionTerm(whenTerm({ op: "metadataIn", key: "role", values: overCap }, constTerm("y"), constTerm("n")));
    expectErr(over);
    expect(over.errors.some((e) => e.code === "VI014")).toBe(true);
  });

  test("a metadata KEY over MAX_STRING_LENGTH is refused, not only a value", () => {
    const huge = "k".repeat(V.MAX_STRING_LENGTH + 1);
    const outcome = V.vint(constTerm("fs.read"), { at: "2026-01-01T00:00:00Z", metadata: { [huge]: "v" } });
    expectErr(outcome);
    expect(outcome.errors.some((e) => e.code === "VI014")).toBe(true);
  });

  // "Total; never throws" was false: a revoked Proxy throws from Array.isArray,
  // and a hostile ownKeys trap throws from the scan. Fail-closed by crash is not
  // fail-closed by verdict.
  test("a revoked Proxy and a hostile ownKeys trap yield a verdict, never an exception", () => {
    const revocable = Proxy.revocable({ op: "const", value: "x" }, {});
    revocable.revoke();
    const revoked = V.validatePermissionTerm(revocable.proxy);
    expectErr(revoked);
    expect(revoked.errors.some((e) => e.code === "VI010")).toBe(true);

    const hostile = new Proxy({ op: "const", value: "x" }, { ownKeys() { throw new TypeError("nope"); } });
    const trapped = V.validatePermissionTerm(hostile);
    expectErr(trapped);

    const world = Proxy.revocable({ at: "2026-01-01T00:00:00Z", metadata: {} }, {});
    world.revoke();
    expectErr(V.vint(constTerm("x"), world.proxy));

    const visa = Proxy.revocable({}, {});
    visa.revoke();
    expectErr(V.verifyVisa(visa.proxy));
  });

  test("a timestamp that matches the pattern but is not a real instant is refused", () => {
    for (const bad of ["2026-99-99T99:99:99Z", "2026-02-30T00:00:00Z", "2026-13-01T00:00:00Z"]) {
      const outcome = V.vint(constTerm("x"), { at: bad, metadata: {} });
      expectErr(outcome);
      expect(outcome.errors.some((e) => e.code === "VI006")).toBe(true);
    }
    expectOk(V.vint(constTerm("x"), { at: "2026-02-28T23:59:59Z", metadata: {} }));
  });

  test("verifyVisa applies MAX_STRING_LENGTH to permission — vint() could never emit a longer one", () => {
    const digestOf = V.vint(constTerm("fs.read"), world("2026-01-01T00:00:00Z"));
    expectOk(digestOf);
    const forged = Object.freeze({ ...digestOf.visa, permission: "p".repeat(V.MAX_STRING_LENGTH + 1) });
    const outcome = V.verifyVisa(forged);
    expectErr(outcome);
    expect(outcome.errors.some((e) => e.code === "VI014" || e.code === "VI013")).toBe(true);
  });
});

describe("tamper detection", () => {
  test("a visa with one field changed fails verifyVisa with a specific diagnostic", () => {
    const outcome = V.vint(constTerm("fs.read"), world("2026-01-01T00:00:00Z"));
    expectOk(outcome);
    const tampered = Object.freeze({ ...outcome.visa, permission: "fs.write" });
    const verified = V.verifyVisa(tampered);
    expectErr(verified);
    expect(verified.errors.some((e) => e.code === "VI013")).toBe(true);
  });

  test("a valid, untampered visa verifies", () => {
    const outcome = V.vint(constTerm("fs.read"), world("2026-01-01T00:00:00Z"));
    expectOk(outcome);
    const verified = V.verifyVisa(outcome.visa);
    expectOk(verified);
    expect(verified.visa.digest).toBe(outcome.visa.digest);
  });

  test("a visa that is not deep-frozen is refused", () => {
    const outcome = V.vint(constTerm("fs.read"), world("2026-01-01T00:00:00Z"));
    expectOk(outcome);
    const notFrozen = { ...outcome.visa };
    const verified = V.verifyVisa(notFrozen);
    expectErr(verified);
    expect(verified.errors.some((e) => e.code === "VI011")).toBe(true);
  });
});

describe("metadata predicates", () => {
  test("metadataEquals, metadataIn, metadataAbsent, allOf, anyOf, not all evaluate as documented", () => {
    const template = whenTerm(
      {
        op: "allOf",
        conditions: [
          { op: "metadataEquals", key: "tier", value: "gold" },
          { op: "anyOf", conditions: [{ op: "metadataIn", key: "region", values: ["us", "eu"] }] },
          { op: "not", condition: { op: "metadataAbsent", key: "tier" } },
        ],
      },
      constTerm("allow"),
      constTerm("deny"),
    );
    const allowed = V.vint(template, world("2026-01-01T00:00:00Z", { tier: "gold", region: "us" }));
    const deniedWrongTier = V.vint(template, world("2026-01-01T00:00:00Z", { tier: "silver", region: "us" }));
    const deniedNoRegion = V.vint(template, world("2026-01-01T00:00:00Z", { tier: "gold", region: "apac" }));
    expectOk(allowed);
    expectOk(deniedWrongTier);
    expectOk(deniedNoRegion);
    expect(allowed.visa.permission).toBe("allow");
    expect(deniedWrongTier.visa.permission).toBe("deny");
    expect(deniedNoRegion.visa.permission).toBe("deny");
  });
});

describe("world validation", () => {
  test("a malformed `at` on the world is refused", () => {
    const outcome = V.vint(constTerm("fs.read"), world("not-a-timestamp"));
    expectErr(outcome);
    expect(outcome.errors.some((e) => e.code === "VI006")).toBe(true);
  });

  test("a function inside world metadata is refused", () => {
    const evilWorld: unknown = { at: "2026-01-01T00:00:00Z", metadata: { tier: (() => "gold") as unknown as string } };
    const outcome = V.vint(constTerm("fs.read"), evilWorld);
    expectErr(outcome);
    expect(outcome.errors.some((e) => e.code === "VI009")).toBe(true);
  });
});
