# Renown authoring

Host-neutral Renown authoring, definition views, semantic transactions, and deterministic save history.

Consumers resolve `@soverain/renown-authoring` from the Fleet-provided `SOVERAIN2_ROOT`. The public root provides Bun source exports and compiled Node exports with declarations.

The editor owns event subscriptions and notifications. `SaveCommitQueue` owns reusable queue operations. Document revision primitives remain in `@soverain/renown-rnd`.

The existing editor regression suite exercises the extracted operations. Integration approval remains pending the candidate gates.

Authored record: [README.rn](README.rn).
