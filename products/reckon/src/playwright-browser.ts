import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";

import type { EncryptedRecordStore } from "@soverain/private-store";

import type { ApprovalReceipt } from "./approval.js";
import { BrowserCommitUncertainError, type BrowserCommitResult, type BrowserObservation, type BrowserRecipe, type BrowserRequest, type BrowserVerification, type GuardedBrowserPort } from "./actions.js";

interface PlaywrightRequest {
  method(): string;
  url(): string;
  postDataBuffer(): Buffer | null;
}

interface PlaywrightRoute {
  request(): PlaywrightRequest;
  continue(): Promise<void>;
  abort(): Promise<void>;
}

interface PlaywrightLocator {
  textContent(): Promise<string | null>;
  fill(value: string): Promise<void>;
  click(): Promise<void>;
}

interface PlaywrightPage {
  route(pattern: string, handler: (route: PlaywrightRoute) => Promise<void>): Promise<void>;
  goto(url: string, options: { readonly waitUntil: "domcontentloaded" }): Promise<unknown>;
  locator(selector: string): PlaywrightLocator;
  waitForTimeout(milliseconds: number): Promise<void>;
}

interface PlaywrightContext {
  newPage(): Promise<PlaywrightPage>;
  storageState(): Promise<unknown>;
  close(): Promise<void>;
}

interface PlaywrightBrowser {
  newContext(options: { readonly storageState?: unknown; readonly serviceWorkers?: "allow" | "block" }): Promise<PlaywrightContext>;
  close(): Promise<void>;
}

interface PlaywrightChromium {
  launch(options: { readonly executablePath: string; readonly headless: boolean }): Promise<PlaywrightBrowser>;
}

interface PlaywrightModule {
  readonly chromium: PlaywrightChromium;
}

interface BrowserStep {
  readonly action: "fill" | "click";
  readonly selector: string;
  readonly value?: string | { readonly handle: string };
}

function digest(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function targetUrl(recipe: BrowserRecipe): string {
  const value = recipe.payload.url;
  if (typeof value !== "string" || new URL(value).origin !== recipe.origin) throw new Error("Guarded browser recipe has no same-origin target URL");
  return value;
}

function steps(recipe: BrowserRecipe): readonly BrowserStep[] {
  const value = recipe.payload.steps;
  if (!Array.isArray(value)) throw new Error("Guarded browser commit recipe has no steps");
  return value.map((item) => {
    if (typeof item !== "object" || item === null) throw new Error("Guarded browser step is invalid");
    const record = item as Record<string, unknown>;
    const valueIsHandle = typeof record.value === "object" && record.value !== null && !Array.isArray(record.value) &&
      Object.keys(record.value).length === 1 && typeof (record.value as { handle?: unknown }).handle === "string";
    if ((record.action !== "fill" && record.action !== "click") || typeof record.selector !== "string" ||
      (record.value !== undefined && typeof record.value !== "string" && !valueIsHandle)) {
      throw new Error("Guarded browser step is invalid");
    }
    return record as unknown as BrowserStep;
  });
}

function requestOf(request: PlaywrightRequest): BrowserRequest {
  const body = request.postDataBuffer();
  return { method: request.method().toUpperCase(), url: request.url(), bodyDigest: body === null ? null : digest(body) };
}

function matches(left: BrowserRequest, right: BrowserRequest): boolean {
  return left.method === right.method && left.url === right.url && left.bodyDigest === right.bodyDigest;
}

export interface PlaywrightBrowserOptions {
  readonly records: EncryptedRecordStore;
  readonly executablePath?: string;
  readonly headless?: boolean;
  readonly load?: () => PlaywrightModule;
  readonly resolveHandle?: (handle: string) => string | null;
}

export class PlaywrightCoreBrowserPort implements GuardedBrowserPort {
  readonly #records: EncryptedRecordStore;
  readonly #executablePath: string;
  readonly #headless: boolean;
  readonly #load: () => PlaywrightModule;
  readonly #resolveHandle: (handle: string) => string | null;

  constructor(options: PlaywrightBrowserOptions) {
    this.#records = options.records;
    this.#executablePath = options.executablePath ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    this.#headless = options.headless ?? false;
    this.#load = options.load ?? (() => createRequire(import.meta.url)("playwright-core") as PlaywrightModule);
    this.#resolveHandle = options.resolveHandle ?? (() => null);
  }

  async observe(recipe: BrowserRecipe): Promise<BrowserObservation> {
    return this.#withPage(async (page) => {
      const observedRequests: BrowserRequest[] = [];
      let mutationCount = 0;
      await page.route("**/*", async (route) => {
        const request = requestOf(route.request());
        observedRequests.push(request);
        if (new URL(request.url).origin !== recipe.origin) {
          await route.abort();
        } else if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
          mutationCount += 1;
          await route.abort();
        } else await route.continue();
      });
      await page.goto(targetUrl(recipe), { waitUntil: "domcontentloaded" });
      const terms: Record<string, string> = {};
      for (const [name, selector] of Object.entries(recipe.selectors)) terms[name] = (await page.locator(selector).textContent())?.trim() ?? "";
      const availabilityKey = typeof recipe.payload.availabilityKey === "string" ? recipe.payload.availabilityKey : "availability";
      return {
        origin: recipe.origin,
        selectors: recipe.selectors,
        terms,
        availability: terms[availabilityKey] ?? "unknown",
        observedRequests,
        mutationCount,
      };
    });
  }

  async commit(recipe: BrowserRecipe, _receipt: ApprovalReceipt): Promise<BrowserCommitResult> {
    return this.#withPage(async (page) => {
      const material: BrowserRequest[] = [];
      let sent = false;
      await page.route("**/*", async (route) => {
        const request = requestOf(route.request());
        if (["GET", "HEAD", "OPTIONS"].includes(request.method)) {
          if (new URL(request.url).origin === recipe.origin) await route.continue();
          else await route.abort();
          return;
        }
        const expected = recipe.commitRequests[material.length];
        if (expected === undefined || !matches(request, expected)) {
          await route.abort();
          throw new Error("Browser attempted an unapproved request shape");
        }
        material.push(request);
        sent = true;
        await route.continue();
      });
      try {
        await page.goto(targetUrl(recipe), { waitUntil: "domcontentloaded" });
        for (const step of steps(recipe)) {
          const selector = recipe.selectors[step.selector];
          if (selector === undefined) throw new Error(`Guarded browser step names unknown selector ${step.selector}`);
          if (step.action === "fill") {
            const value = typeof step.value === "object" && step.value !== null
              ? this.#resolveHandle(step.value.handle)
              : step.value ?? "";
            if (value === null) throw new Error(`Guarded browser cannot resolve private handle ${step.value && typeof step.value === "object" ? step.value.handle : "unknown"}`);
            await page.locator(selector).fill(value);
          }
          else await page.locator(selector).click();
        }
        await page.waitForTimeout(250);
        if (material.length !== recipe.commitRequests.length) throw new Error("Browser did not issue every approved request");
        const verificationKey = typeof recipe.payload.verificationKey === "string" ? recipe.payload.verificationKey : "confirmation";
        const selector = recipe.selectors[verificationKey];
        const confirmation = selector === undefined ? null : (await page.locator(selector).textContent())?.trim() ?? null;
        return { outcome: "submitted", effectId: confirmation === null ? randomUUID() : digest(Buffer.from(confirmation)), requests: material, evidence: { confirmation } };
      } catch (error) {
        if (!sent) throw error;
        return { outcome: "ambiguous", effectId: null, requests: material, evidence: { error: error instanceof Error ? error.message : String(error) } };
      }
    }, (result, error) => result.requests.length === 0 ? error : new BrowserCommitUncertainError(result, error));
  }

  verify(_recipe: BrowserRecipe, result: BrowserCommitResult): Promise<BrowserVerification> {
    if (result.outcome === "ambiguous") return Promise.resolve({ outcome: "ambiguous", evidence: result.evidence });
    const evidence = result.evidence as { confirmation?: unknown };
    return Promise.resolve(evidence.confirmation === null || evidence.confirmation === undefined || evidence.confirmation === ""
      ? { outcome: "ambiguous", evidence: result.evidence }
      : { outcome: "verified", evidence: result.evidence });
  }

  async #withPage<T>(operation: (page: PlaywrightPage) => Promise<T>, cleanupFailure?: (result: T, error: unknown) => unknown): Promise<T> {
    const browser = await this.#load().chromium.launch({ executablePath: this.#executablePath, headless: this.#headless });
    const storageState = this.#records.getJson<unknown>("guarded-browser-profile");
    // Service-worker fetches never pass through `page.route`, so a site that
    // submits its material request via a service worker would bypass the
    // request-shape guard entirely. Block service workers so every request
    // this adapter's containment story relies on actually goes through
    // `page.route`. This does not close the separate WebSocket gap: `page.route`
    // never observes WebSocket traffic regardless of this setting.
    const context = await browser.newContext(storageState === null ? { serviceWorkers: "block" } : { storageState, serviceWorkers: "block" });
    let succeeded = false;
    let result: T | undefined;
    let operationError: unknown;
    try {
      result = await operation(await context.newPage());
      succeeded = true;
    } catch (error) {
      operationError = error;
    }
    let cleanupError: unknown;
    try {
      this.#records.putJson("guarded-browser-profile", await context.storageState());
    } catch (error) {
      cleanupError = error;
    }
    try { await context.close(); } catch (error) { cleanupError ??= error; }
    try { await browser.close(); } catch (error) { cleanupError ??= error; }
    if (!succeeded) throw operationError;
    if (cleanupError !== undefined) throw cleanupFailure === undefined ? cleanupError : cleanupFailure(result as T, cleanupError);
    return result as T;
  }
}
