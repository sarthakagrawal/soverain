/**
 * {<The seam every network call in this package goes through, with the same
 * interlock the subprocess seam carries: a live request is impossible without an
 * explicit opt-in, so a test cannot reach a vendor by accident.
 * ^module ^fetcher ^offline-by-default>}
 *
 * {<A fixture is keyed by method, URL and body and never by headers, because
 * headers are where the user's key lives and a fixture file is a thing people
 * paste into issues. ^fixture-identity ^no-secrets-in-fixtures>}
 */
import { createHash } from "node:crypto";

import { LIVE_INTERLOCK_ENV, LIVE_INTERLOCK_VALUE, InterlockError, liveAllowed } from "./launcher.js";

export interface HttpRequest {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly timeoutMs: number;
}

export interface HttpResponse {
  readonly status: number;
  readonly body: string;
}

export interface Fetcher {
  readonly kind: "live" | "recorded" | "mock";
  fetch(request: HttpRequest): Promise<HttpResponse>;
}

export function requestKey(request: HttpRequest): string {
  return createHash("sha256").update(JSON.stringify({ body: request.body, url: request.url })).digest("hex");
}

export interface RecordedResponse {
  readonly key: string;
  readonly response: HttpResponse;
}

export function recordedFetcher(fixtures: readonly RecordedResponse[]): Fetcher {
  const records = new Map(fixtures.map((fixture) => [fixture.key, fixture.response]));
  return Object.freeze({
    kind: "recorded" as const,
    async fetch(request: HttpRequest): Promise<HttpResponse> {
      const found = records.get(requestKey(request));
      if (found === undefined) return { status: 0, body: `no recorded response for ${requestKey(request)}` };
      return found;
    },
  });
}

/** {<A live fetcher refuses to exist without the interlock. ^function ^interlock>} */
export function liveFetcher(processEnv: Readonly<Record<string, string | undefined>> = process.env): Fetcher {
  if (!liveAllowed(processEnv)) {
    throw new InterlockError(
      `${LIVE_INTERLOCK_ENV}=${LIVE_INTERLOCK_VALUE} is required before this package makes a network request`,
    );
  }
  return Object.freeze({
    kind: "live" as const,
    async fetch(request: HttpRequest): Promise<HttpResponse> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), request.timeoutMs);
      try {
        const response = await fetch(request.url, {
          method: "POST",
          headers: { ...request.headers },
          body: request.body,
          signal: controller.signal,
        });
        return { status: response.status, body: await response.text() };
      } catch (error) {
        return { status: 0, body: error instanceof Error ? error.message : String(error) };
      } finally {
        clearTimeout(timer);
      }
    },
  });
}
