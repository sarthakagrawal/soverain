// index.ts — implementation of the token-bucket rate limiter and
// retry-with-backoff contract fixed by interface.ts. See interface.ts for
// the authoritative documentation of every exported member; this file is
// self-contained and does not import from interface.ts.

export interface RateLimiter {
  acquire(timeoutMs?: number): Promise<void>;
  availableTokens(): number;
  dispose(): void;
}

export interface RateLimiterOptions {
  capacity: number;
  refillPerSecond: number;
  initialTokens?: number;
  now?: () => number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
}

export class TimeoutError extends Error {
  constructor(message = "acquire() timed out waiting for a token") {
    super(message);
    this.name = "TimeoutError";
    // Restore prototype chain for environments that mangle it when
    // extending built-ins through transpilation.
    Object.setPrototypeOf(this, TimeoutError.prototype);
  }
}

interface Waiter {
  resolve: () => void;
  reject: (err: unknown) => void;
  timeoutHandle: unknown;
}

export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  // Clamp so a negative capacity can never make the bucket's ceiling
  // negative: refill() below caps `tokens` at `capacity` on every tick, so
  // an unclamped negative capacity would drag availableTokens() below zero,
  // violating the interface's documented "integer >= 0" invariant.
  const capacity = Math.max(0, options.capacity);
  const refillPerSecond = options.refillPerSecond;
  const nowFn = options.now ?? Date.now;
  const setTimeoutFn: (fn: () => void, ms: number) => unknown =
    options.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimeoutFn: (handle: unknown) => void =
    options.clearTimeout ?? ((handle) => clearTimeout(handle as Parameters<typeof clearTimeout>[0]));

  // Clamp so a misconfigured initialTokens (negative, or above capacity)
  // can never put the bucket into a state availableTokens() couldn't
  // otherwise reach through normal refill.
  let tokens = Math.max(0, Math.min(capacity, options.initialTokens ?? capacity));
  let lastRefillTime = nowFn();
  const queue: Waiter[] = [];
  let refillTimerHandle: unknown = undefined;
  let disposed = false;

  function refill(): void {
    const t = nowFn();
    const elapsedMs = t - lastRefillTime;
    if (elapsedMs > 0) {
      if (refillPerSecond > 0) {
        tokens = Math.min(capacity, tokens + (elapsedMs / 1000) * refillPerSecond);
      }
      lastRefillTime = t;
    }
  }

  function clearRefillTimer(): void {
    if (refillTimerHandle !== undefined) {
      clearTimeoutFn(refillTimerHandle);
      refillTimerHandle = undefined;
    }
  }

  function scheduleNextRefillTimer(): void {
    clearRefillTimer();
    if (disposed) return;
    if (queue.length === 0) return;
    if (tokens >= 1) return;
    // A non-positive refill rate means a token will never arrive on its
    // own. Scheduling a timer here would require a finite delay; passing
    // Infinity to a real setTimeout gets silently clamped to ~1ms by both
    // Node and Bun (a 32-bit-overflow footgun), which would spin the
    // refill timer in a near-tight loop forever. Simplest correct answer:
    // don't schedule anything — waiters with no timeoutMs wait forever
    // (correct, since no token is ever coming), and waiters with a
    // timeoutMs still get rejected by their own timer.
    if (refillPerSecond <= 0) return;
    const needed = 1 - tokens;
    const ms = (needed / refillPerSecond) * 1000;
    refillTimerHandle = setTimeoutFn(() => {
      refillTimerHandle = undefined;
      processQueue();
    }, ms);
  }

  function processQueue(): void {
    refill();
    while (queue.length > 0 && tokens >= 1) {
      const waiter = queue.shift()!;
      tokens -= 1;
      if (waiter.timeoutHandle !== undefined) {
        clearTimeoutFn(waiter.timeoutHandle);
      }
      waiter.resolve();
    }
    scheduleNextRefillTimer();
  }

  function acquire(timeoutMs?: number): Promise<void> {
    if (disposed) {
      return Promise.reject(new Error("RateLimiter has been disposed"));
    }
    return new Promise<void>((resolve, reject) => {
      const waiter: Waiter = { resolve, reject, timeoutHandle: undefined };

      if (timeoutMs !== undefined) {
        waiter.timeoutHandle = setTimeoutFn(() => {
          const idx = queue.indexOf(waiter);
          if (idx !== -1) {
            queue.splice(idx, 1);
            reject(new TimeoutError());
          }
        }, timeoutMs);
      }

      // Every acquire() — whether a token is free right now or not — goes
      // through the same push-then-process path. This avoids duplicating
      // the "consume a token and resolve" logic between a fast/immediate
      // branch and the queued branch, and it's still correct for FIFO:
      // pushing before processing means an already-queued waiter is always
      // shifted out ahead of one that just arrived in the same tick.
      queue.push(waiter);
      processQueue();
    });
  }

  function availableTokens(): number {
    refill();
    return Math.floor(tokens);
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    clearRefillTimer();
    // Reject anyone still waiting rather than leaving their promise
    // pending forever. A caller awaiting acquire() across a dispose() has
    // no other way to find out the limiter is gone — and clearing timers
    // alone lets the process exit, but silently strands the caller's
    // promise, which is a real (if untested) hang for anyone relying on
    // that promise settling.
    const pending = queue.splice(0, queue.length);
    for (const waiter of pending) {
      if (waiter.timeoutHandle !== undefined) {
        clearTimeoutFn(waiter.timeoutHandle);
      }
      waiter.reject(new Error("RateLimiter disposed"));
    }
  }

  return { acquire, availableTokens, dispose };
}

export interface RetryOptions {
  maxAttempts: number;
  baseDelayMs: number;
  factor?: number;
  maxDelayMs?: number;
  jitter?: number;
  random?: () => number;
  isRetryable?: (err: unknown) => boolean;
  setTimeout?: (fn: () => void, ms: number) => unknown;
}

export async function retryWithBackoff<T>(fn: () => Promise<T>, options: RetryOptions): Promise<T> {
  const {
    maxAttempts,
    baseDelayMs,
    factor = 2,
    maxDelayMs = Infinity,
    jitter = 0,
    random = Math.random,
    isRetryable = () => true,
    setTimeout: setTimeoutFn = (fn: () => void, ms: number) => setTimeout(fn, ms),
  } = options;

  let attempt = 0;

  for (;;) {
    attempt += 1;
    try {
      return await fn();
    } catch (err) {
      // Exhausted attempts or a fatal (non-retryable) error: rethrow the
      // most recent rejection without spending a delay or consulting
      // isRetryable again once we're out of attempts anyway.
      if (attempt >= maxAttempts || !isRetryable(err)) {
        throw err;
      }

      const raw = Math.min(maxDelayMs, baseDelayMs * Math.pow(factor, attempt - 1));
      const actual = raw * (1 - jitter + jitter * random());

      await new Promise<void>((resolve) => {
        setTimeoutFn(() => resolve(), actual);
      });
    }
  }
}
