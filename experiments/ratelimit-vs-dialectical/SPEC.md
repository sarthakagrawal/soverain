# Task: token-bucket rate limiter + retry-with-backoff

Implement `index.ts` in this directory, exporting exactly the members declared
in `interface.ts` (also in this directory): `createRateLimiter`,
`TimeoutError`, and `retryWithBackoff`. Read `interface.ts` in full — it is
the contract, including the precise jitter formula and FIFO/timeout
semantics.

`spec.test.ts` (also in this directory) is the acceptance suite. **Do not
edit `interface.ts` or `spec.test.ts`.** Your only deliverable is
`index.ts`. Run it with:

```
bun test experiments/ratelimit-vs-dialectical/spec.test.ts
```

You may structure `index.ts` however you like internally (data structures,
whether refill is lazy or timer-driven, helper functions/classes) as long as
the public contract and the test suite pass. No external dependencies —
plain TypeScript against Bun's runtime and `bun:test` only.

When you're done: all 15 tests in `spec.test.ts` pass, `bunx tsc --noEmit`
on `index.ts` is clean, and you've committed `index.ts` (only) to this
branch.
