# `@soverain/renown-checkpoint`

Encrypted, content-addressed snapshots of a dedicated agent identity-state
directory. A checkpoint records an exact and complete regular-file inventory
plus the Writ/audit receipt digests on which that state depends.

Restore is deliberately unavailable without a native revocation proof stating
that the old session's cgroup is empty and naming its durable audit result.
After scope narrowing, the store restores the newest checkpoint whose complete
dependency set remains authorized and unlinks incompatible ciphertexts.

The identity root must be separate from the corpus, Git history, provenance,
audit log, and checkpoint store. This package restores files; it does not erase
facts already disclosed to a model, prove kernel integrity, securely overwrite
SSD blocks, or recover a host whose trusted base is compromised. Those cases
require session genesis, key rotation, quarantine, and—when warranted—reimage.
