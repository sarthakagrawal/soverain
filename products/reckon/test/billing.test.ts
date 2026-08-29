import { describe, expect, test } from "bun:test";

import {
  BILLING,
  BILLING_SITE,
  BillingRefusal,
  FORBIDDEN_ENV,
  assertNoCredentialFlags,
  assertSubscriptionOnly,
  isForbiddenEnvName,
  strippedNames,
  subscriptionEnv,
} from "../src/billing.ts";

/**
 * {<This suite's job is not to check that a constant is spelled correctly. It is
 * to make flipping reckon onto API billing IMPOSSIBLE TO DO QUIETLY: the flip
 * turns this file red, so it cannot reach a branch without a human having read
 * a failing test and decided anyway. ^regression ^human-flips-this-or-nobody-does>}
 */
describe("reckon spends a subscription, never API credit", () => {
  test("the pin is subscription, and this test is the tripwire on changing it", () => {
    expect(BILLING).toBe("subscription");
    expect(BILLING_SITE).toBe("products/reckon/src/billing.ts");
  });

  test("the pin is not readable from anywhere a process could set it", async () => {
    // A source literal, not an env var, a flag, or a file reckon can write —
    // otherwise an agent could grant itself the other purse.
    const source = await Bun.file(new URL("../src/billing.ts", import.meta.url)).text();
    const pin = source.slice(source.indexOf("export const BILLING"));
    expect(pin.slice(0, 60)).toContain('"subscription" = "subscription"');
    expect(source).not.toContain("process.env.BILLING");
    expect(source).not.toContain("RECKON_BILLING");
  });
});

describe("the environment handed to an agent", () => {
  const dirty = {
    PATH: "/usr/bin",
    HOME: "/Users/someone",
    OPENAI_API_KEY: "sk-live-should-never-be-passed",
    GEMINI_API_KEY: "AIzaSyShouldNeverBePassed",
    GOOGLE_APPLICATION_CREDENTIALS: "/tmp/sa.json",
    GOOGLE_GENAI_USE_VERTEXAI: "true",
    SOME_VENDOR_API_KEY: "unknown-provider-key",
    LANG: "en_US.UTF-8",
  };

  test("every credential-shaped name is stripped, named or not", () => {
    const child = subscriptionEnv(dirty);
    expect(child.OPENAI_API_KEY).toBeUndefined();
    expect(child.GEMINI_API_KEY).toBeUndefined();
    expect(child.GOOGLE_APPLICATION_CREDENTIALS).toBeUndefined();
    expect(child.GOOGLE_GENAI_USE_VERTEXAI).toBeUndefined();
    // Not in FORBIDDEN_ENV by name — caught by shape, which is the point.
    expect(FORBIDDEN_ENV).not.toContain("SOME_VENDOR_API_KEY");
    expect(child.SOME_VENDOR_API_KEY).toBeUndefined();
  });

  test("what the subscription login actually needs survives", () => {
    // A CLI logs in through its own config directory and a browser; stripping
    // credential-shaped variables must not take the path to either.
    const child = subscriptionEnv(dirty);
    expect(child.PATH).toBe("/usr/bin");
    expect(child.HOME).toBe("/Users/someone");
    expect(child.LANG).toBe("en_US.UTF-8");
  });

  test("the parent environment is never mutated", () => {
    subscriptionEnv(dirty);
    expect(dirty.OPENAI_API_KEY).toBe("sk-live-should-never-be-passed");
  });

  test("a run can say what it refused to pass on, by name only", () => {
    const names = strippedNames(dirty);
    expect(names).toContain("OPENAI_API_KEY");
    expect(names).toContain("SOME_VENDOR_API_KEY");
    expect(names.join(" ")).not.toContain("sk-live");
  });

  test("the Vertex path counts as API billing", () => {
    // Vertex bills a cloud project rather than an API key, and would be a
    // silent second purse if only *_API_KEY were stripped.
    expect(isForbiddenEnvName("GOOGLE_GENAI_USE_VERTEXAI")).toBe(true);
    expect(isForbiddenEnvName("GOOGLE_CLOUD_PROJECT")).toBe(true);
  });
});

describe("the gate immediately before a spawn", () => {
  test("a clean environment passes", () => {
    expect(() => { assertSubscriptionOnly({ PATH: "/usr/bin", HOME: "/h" }); }).not.toThrow();
  });

  /**
   * {<The gate inspects the value ABOUT TO BE HANDED OVER, not the intention to
   * scrub it — because the scrub and the spawn are two lines of code and the
   * failure this module exists to prevent is a third line appearing between
   * them. ^regression ^check-what-you-are-about-to-hand-over>}
   */
  test("a credential that survived the scrub is refused at the door", () => {
    expect(() => { assertSubscriptionOnly({ PATH: "/usr/bin", OPENAI_API_KEY: "sk-x" }); })
      .toThrow(BillingRefusal);
    try {
      assertSubscriptionOnly({ OPENAI_API_KEY: "sk-x" });
    } catch (thrown) {
      const said = String(thrown);
      expect(said).toContain("OPENAI_API_KEY");
      expect(said).toContain("never API credit");
      expect(said).toContain(BILLING_SITE);
      // It names the variable; it must never quote the value.
      expect(said).not.toContain("sk-x");
    }
  });

  test("a command line carrying a key is refused too", () => {
    expect(() => { assertNoCredentialFlags(["exec", "do the thing"]); }).not.toThrow();
    expect(() => { assertNoCredentialFlags(["--api-key", "sk-abc12345"]); }).toThrow(BillingRefusal);
    expect(() => { assertNoCredentialFlags(["-p", "hi", "--key=AIzaSyABCDEFGH"]); }).toThrow(BillingRefusal);
    expect(() => { assertNoCredentialFlags(["-c", "api_key=sk-abcdefgh12"]); }).toThrow(BillingRefusal);
  });

  test("an ordinary prompt that merely mentions keys is not refused", () => {
    // The guard must not become a reason people stop writing briefs.
    expect(() => {
      assertNoCredentialFlags(["exec", "explain how API keys differ from a subscription"]);
    }).not.toThrow();
  });
});
