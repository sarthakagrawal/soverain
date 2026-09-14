// interface.ts — THE FIXED PUBLIC CONTRACT.
//
// Your index.ts must export exactly these names with exactly this behavior.
// You may structure internals however you like (data structures, timer
// strategy, file layout) as long as index.ts's exports satisfy this contract
// and spec.test.ts (distributed alongside this file, and NOT to be edited)
// passes unmodified.

/** A token-bucket rate limiter. */
export interface RateLimiter {
  /**
   * Resolves when a token has been consumed on the caller's behalf.
   *
   * Callers queue in FIFO order: if A calls acquire() while the bucket is
   * empty, then B calls acquire() before a token becomes available, A must
   * be granted the next available token before B is.
   *
   * If `timeoutMs` is given and that many milliseconds elapse before a
   * token becomes available to this caller, the returned promise rejects
   * with a TimeoutError and this caller's place in the queue is given up
   * (it must not block callers behind it, and must not consume a token).
   */
  acquire(timeoutMs?: number): Promise<void>;

  /** Number of whole tokens currently available (integer >= 0). */
  availableTokens(): number;

  /** Stops any internal timers so the process can exit cleanly. Idempotent. */
  dispose(): void;
}

export interface RateLimiterOptions {
  /** Maximum tokens the bucket can ever hold. */
  capacity: number;
  /** Tokens added per second while below capacity. May be fractional. */
  refillPerSecond: number;
  /** Tokens the bucket starts with. Defaults to `capacity`. */
  initialTokens?: number;
  /** Injectable clock, for deterministic tests. Defaults to Date.now. */
  now?: () => number;
  /** Injectable timer functions, for deterministic tests. Default to the real ones. */
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
}

export declare function createRateLimiter(options: RateLimiterOptions): RateLimiter;

export declare class TimeoutError extends Error {}

export interface RetryOptions {
  /** Total attempts including the first call. Must be >= 1. */
  maxAttempts: number;
  /** Delay before the first retry, in ms. */
  baseDelayMs: number;
  /** Multiplier applied to the delay after each failed attempt. Default 2. */
  factor?: number;
  /** Upper bound on any single delay, in ms. Default Infinity. */
  maxDelayMs?: number;
  /**
   * Full-jitter fraction in [0, 1]. The delay before retry N (1-indexed
   * retry count, i.e. after the 1st failure) is:
   *   raw = min(maxDelayMs, baseDelayMs * factor ** (N - 1))
   *   actual = raw * (1 - jitter + jitter * random())
   * Default 0 (no jitter, `random` need not be called).
   */
  jitter?: number;
  /** Injectable RNG in [0, 1), for deterministic tests. Default Math.random. */
  random?: () => number;
  /** Return false to stop retrying and rethrow immediately. Default: always retryable. */
  isRetryable?: (err: unknown) => boolean;
  /** Injectable timer, for deterministic tests. Defaults to the real one. */
  setTimeout?: (fn: () => void, ms: number) => unknown;
}

/**
 * Calls `fn()`. If it rejects, retries with exponential backoff (per
 * RetryOptions) until it resolves, `isRetryable` returns false for the
 * rejection, or `maxAttempts` attempts have been made — in which case the
 * most recent rejection is rethrown. No delay precedes the first attempt.
 */
export declare function retryWithBackoff<T>(
  fn: () => Promise<T>,
  options: RetryOptions
): Promise<T>;
