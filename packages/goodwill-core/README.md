# `@soverain/goodwill-core`

Deterministic, storage-neutral Goodwill evaluation for Soverain design
principles. The package contains records, validators, exact arithmetic,
evaluation, experiments, sensitivity analysis, and influence receipts. It has
no authority, activation, filesystem, network, model, clock, or persistence
implementation.

```ts
import {
  canonicalGoodwillEvidence,
  createGoodwillEvaluator,
  validateGoodwillEvidenceQuery,
} from "@soverain/goodwill-core";

const evaluator = createGoodwillEvaluator({ scorerDigest });
const events = await ledger.readEvidence({
  evaluatorPrincipal,
  cutoff: policy.cutoff,
  permittedVisibility: [{ scope: "project", sensitivity: "internal" }],
});
const snapshot = evaluator.evaluate({ evaluatorPrincipal, principle, policy, events });
```

Fleet supplies the first ledger adapter. Other tools may implement the small
`GoodwillLedger` port or pass validated evidence directly to the pure evaluator.
Ledger implementations can share `validateGoodwillEvidenceQuery` and
`canonicalGoodwillEvidence` to fail closed on malformed reads and return deeply
immutable events in emitter, sequence, and event-identity order.
No deep imports are supported.
