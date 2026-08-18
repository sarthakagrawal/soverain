# Certified insertion finite model

`CertifiedInsertion.tla` models the first certified release as a finite state
machine. It covers exact file scopes, checkpoint-before-release, write-ahead
audit, one-use approval, Written, insertion-only publication, direct
provenance, forged-provenance/replacement rejection, crash quarantine, cgroup
reaping, audited revocation, and compatible identity restoration.

Run TLC with the checked configuration:

```sh
java -XX:+UseParallelGC -jar tla2tools.jar \
  -config formal/renown-local-ai/CertifiedInsertion.cfg \
  formal/renown-local-ai/CertifiedInsertion.tla
```

The model is a finite control-plane proof, not a proof of the Linux kernel,
Git, LM Studio, JavaScript, Rust, or hardware. The implementation and
adversarial suites are separate release gates for those layers.

Last checked on 2026-08-18 with the official TLA+ Tools v1.7.2 jar (published
SHA-1 `7f21faa2cdae3189e7d5fadb4488f0dfcc658407`): TLC generated 758 states,
found all 519 distinct reachable states to depth 13, and reported no invariant
error. Terminal `Restored`/`Quarantined` states are intentional, so the checked
configuration disables deadlock-as-error.
