import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EncryptedRecordStore, InjectedKeyProvider } from "@soverain/private-store";

import { BrowserCommitUncertainError, type BrowserRecipe, type BrowserRequest } from "../src/actions.ts";
import { PlaywrightCoreBrowserPort } from "../src/playwright-browser.ts";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function request(method: string, url: string, body: Buffer | null = null) {
  return { method: () => method, url: () => url, postDataBuffer: () => body };
}

class FakePage {
  handler: ((route: FakeRoute) => Promise<void>) | null = null;
  readonly initial: ReturnType<typeof request>[];
  readonly material: ReturnType<typeof request> | null;
  readonly texts: Readonly<Record<string, string>>;
  readonly fills: string[] = [];

  constructor(initial: ReturnType<typeof request>[], material: ReturnType<typeof request> | null, texts: Readonly<Record<string, string>>) {
    this.initial = initial;
    this.material = material;
    this.texts = texts;
  }

  async route(_pattern: string, handler: (route: FakeRoute) => Promise<void>): Promise<void> {
    this.handler = handler;
  }

  async goto(): Promise<void> {
    for (const item of this.initial) await this.handler!(new FakeRoute(item));
  }

  locator(selector: string) {
    return {
      textContent: () => Promise.resolve(this.texts[selector] ?? null),
      fill: (value: string) => { this.fills.push(value); return Promise.resolve(); },
      click: async () => {
        if (this.material !== null) await this.handler!(new FakeRoute(this.material));
      },
    };
  }

  waitForTimeout(): Promise<void> {
    return Promise.resolve();
  }
}

class FakeRoute {
  continued = false;
  aborted = false;
  readonly item: ReturnType<typeof request>;

  constructor(item: ReturnType<typeof request>) {
    this.item = item;
  }

  request() { return this.item; }
  continue(): Promise<void> { this.continued = true; return Promise.resolve(); }
  abort(): Promise<void> { this.aborted = true; return Promise.resolve(); }
}

function driver(page: FakePage, storageState: unknown, onNewContext?: (options: Record<string, unknown>) => void) {
  const readStorage = typeof storageState === "function"
    ? storageState as () => Promise<unknown>
    : () => Promise.resolve(storageState);
  return {
    chromium: {
      launch: async () => ({
        newContext: async (options: Record<string, unknown>) => {
          onNewContext?.(options);
          return {
            newPage: () => Promise.resolve(page),
            storageState: readStorage,
            close: () => Promise.resolve(),
          };
        },
        close: () => Promise.resolve(),
      }),
    },
  };
}

function recipe(commitRequests: readonly BrowserRequest[] = []): BrowserRecipe {
  return {
    schema: "soverain/guarded-browser-recipe@1",
    recipeId: "recipe-1",
    origin: "https://portal.example",
    selectors: { price: "[data-price]", submit: "button", confirmation: "[data-confirmation]" },
    payload: { url: "https://portal.example/item", availabilityKey: "availability", verificationKey: "confirmation", steps: [{ action: "click", selector: "submit" }] },
    commitRequests,
  };
}

function port(page: FakePage, storageState: unknown, resolveHandle?: (handle: string) => string | null) {
  const root = mkdtempSync(join(tmpdir(), "reckon-browser-records-"));
  roots.push(root);
  const records = new EncryptedRecordStore(root, new InjectedKeyProvider({ id: "test-key", bytes: Buffer.alloc(32, 5) }));
  return { root, value: new PlaywrightCoreBrowserPort({ records, headless: true, load: () => driver(page, storageState) as never, ...(resolveHandle === undefined ? {} : { resolveHandle }) }) };
}

describe("Playwright guarded browser port", () => {
  test("aborts material and cross-origin requests during observation", async () => {
    const page = new FakePage([
      request("GET", "https://portal.example/item"),
      request("GET", "https://tracker.example/pixel"),
      request("POST", "https://portal.example/analytics", Buffer.from("event")),
    ], null, { "[data-price]": "USD 20", "[data-confirmation]": "" });
    const { value } = port(page, { cookies: [] });
    const observation = await value.observe(recipe());
    expect(observation.mutationCount).toBe(1);
    expect(observation.observedRequests).toHaveLength(3);
  });

  test("commits only the exact request and encrypts the dedicated profile", async () => {
    const body = Buffer.from("quantity=1");
    const material = request("POST", "https://portal.example/checkout", body);
    const shape = { method: "POST", url: "https://portal.example/checkout", bodyDigest: createHash("sha256").update(body).digest("hex") };
    const sentinel = "HEALTH-SENTINEL-browser-profile";
    const page = new FakePage([request("GET", "https://portal.example/item")], material, { "[data-confirmation]": "order-1" });
    const { root, value } = port(page, { cookies: [{ name: "session", value: sentinel }] });
    const result = await value.commit(recipe([shape]), {} as never);
    expect(result.outcome).toBe("submitted");
    expect(result.requests).toEqual([shape]);
    expect(readFileSync(join(root, "records", "guarded-browser-profile.private"), "utf8")).not.toContain(sentinel);
    expect(await value.verify(recipe([shape]), result)).toEqual({ outcome: "verified", evidence: { confirmation: "order-1" } });
  });

  test("resolves a private handle only inside the receipt-authorized commit", async () => {
    const body = Buffer.from("recipient=private");
    const material = request("POST", "https://portal.example/checkout", body);
    const shape = { method: "POST", url: "https://portal.example/checkout", bodyDigest: createHash("sha256").update(body).digest("hex") };
    const page = new FakePage([request("GET", "https://portal.example/item")], material, { "[data-confirmation]": "sent" });
    const { value } = port(page, { cookies: [] }, (handle) => handle === "person-abc" ? "private@example.com" : null);
    const handleRecipe = {
      ...recipe([shape]),
      selectors: { ...recipe().selectors, recipient: "input[name=recipient]" },
      payload: { ...recipe().payload, steps: [{ action: "fill", selector: "recipient", value: { handle: "person-abc" } }, { action: "click", selector: "submit" }] },
    } as BrowserRecipe;
    expect(JSON.stringify(handleRecipe)).not.toContain("private@example.com");
    await value.commit(handleRecipe, {} as never);
    expect(page.fills).toEqual(["private@example.com"]);
  });

  test("refuses a commit-phase request whose shape does not match what was approved", async () => {
    // The approved commit request shape is bound to what the human approved.
    // If the browser is driven (e.g. by a compromised or manipulated page) to
    // send a materially different request during the commit phase, it must be
    // refused rather than silently accepted just because a request arrived at
    // all — matching on presence alone (expected !== undefined) is not
    // enough; the request must actually match the approved shape.
    const approvedBody = Buffer.from("quantity=1");
    const shape = { method: "POST", url: "https://portal.example/checkout", bodyDigest: createHash("sha256").update(approvedBody).digest("hex") };
    const actualBody = Buffer.from("quantity=999");
    const material = request("POST", "https://portal.example/checkout", actualBody);
    const page = new FakePage([request("GET", "https://portal.example/item")], material, { "[data-confirmation]": "order-1" });
    const { value } = port(page, { cookies: [] });
    let threw = false;
    try {
      await value.commit(recipe([shape]), {} as never);
    } catch (error) {
      threw = true;
      expect(error instanceof Error ? error.message : String(error)).toContain("unapproved request shape");
    }
    expect(threw).toBe(true);
  });

  test("blocks service workers so the request-shape guard cannot be bypassed by a service-worker fetch", async () => {
    // page.route never sees a request issued from a service worker, so the
    // observation and commit-phase request-shape guards would simply not run
    // for a site that submits through one. Blocking service workers on the
    // context is what keeps every material request visible to page.route.
    const contexts: Record<string, unknown>[] = [];
    const root = mkdtempSync(join(tmpdir(), "reckon-browser-records-"));
    roots.push(root);
    const records = new EncryptedRecordStore(root, new InjectedKeyProvider({ id: "test-key", bytes: Buffer.alloc(32, 5) }));

    const observePage = new FakePage([request("GET", "https://portal.example/item")], null, { "[data-price]": "USD 20", "[data-confirmation]": "" });
    const observeValue = new PlaywrightCoreBrowserPort({ records, headless: true, load: () => driver(observePage, { cookies: [] }, (options) => contexts.push(options)) as never });
    await observeValue.observe(recipe());

    const body = Buffer.from("quantity=1");
    const material = request("POST", "https://portal.example/checkout", body);
    const shape = { method: "POST", url: "https://portal.example/checkout", bodyDigest: createHash("sha256").update(body).digest("hex") };
    const commitPage = new FakePage([request("GET", "https://portal.example/item")], material, { "[data-confirmation]": "order-1" });
    const commitValue = new PlaywrightCoreBrowserPort({ records, headless: true, load: () => driver(commitPage, { cookies: [] }, (options) => contexts.push(options)) as never });
    await commitValue.commit(recipe([shape]), {} as never);

    expect(contexts).toHaveLength(2);
    for (const options of contexts) expect(options.serviceWorkers).toBe("block");
  });

  test("classifies encrypted-profile failure after an approved request as uncertain", async () => {
    const body = Buffer.from("quantity=1");
    const material = request("POST", "https://portal.example/checkout", body);
    const shape = { method: "POST", url: "https://portal.example/checkout", bodyDigest: createHash("sha256").update(body).digest("hex") };
    const page = new FakePage([request("GET", "https://portal.example/item")], material, { "[data-confirmation]": "order-maybe" });
    const { value } = port(page, () => Promise.reject(new Error("profile persistence unavailable")));
    try {
      await value.commit(recipe([shape]), {} as never);
      throw new Error("Expected post-effect cleanup failure");
    } catch (error) {
      expect(error).toBeInstanceOf(BrowserCommitUncertainError);
      expect((error as BrowserCommitUncertainError).result.requests).toEqual([shape]);
    }
  });
});
