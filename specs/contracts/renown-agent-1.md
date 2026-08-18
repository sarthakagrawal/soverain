# `renown-agent/1` local-AI and certified-publication contract

Status: accepted with ADR-0020, 2026-08-18.

This contract defines the optional Renown VS Code local-AI surface. It extends
the v0.4 editor contract; it does not replace or weaken any existing language,
authoring, definition, package, semantic-write, or save-history behavior.

## 1. Security properties and limits

The default mode is `off`. In `off`, normal extension activation MUST NOT
create an AI client, connect to a broker or model, read a model credential,
open an AI output channel, or create an AI artifact. AI errors MUST NOT disable
any v0.4 feature.

`local-preview` is an explicitly disclosed, read-only Mac workflow. It is not
contained or certified. It MUST have no proposal, apply, corpus discovery,
identity-state, filesystem-tool, or persistent-output authority.

`certified-linux` is fail-closed and MUST NOT downgrade to `local-preview`.
When every prerequisite is current, the conditional claim is:

1. model-visible corpus context released through the broker consists only of
   exact ranges selected from the authorized committed `.rn` Git objects;
2. every released range has a durable, content-addressed metadata receipt;
3. the only machine publication operation is an insertion of new complete
   sequences whose original prefix and suffix remain byte-identical; and
4. trusted code, not the model, attaches `^machine-provenance1` directly to
   every inserted sequence.

The claim assumes an uncompromised trusted base: Linux and macOS kernels and
administrators, firmware, VS Code, the extension's clean-buffer evidence,
`renown-agentd`, `renown-applyd`, `renown-auditd`, native Harkness, Writ adapter
and verifier, parser/validator, Git transaction coordinator, LM Studio, keys,
SSH, systemd, and witnesses. It does not erase disclosed information, constrain
pretrained model knowledge, repair a compromised host, or prove the absence of
an unlogged path controlled by a compromised trusted component.

The native worker is an exact byte relay, not the model. LM Studio remains on
the Mac. Native evidence covers only the isolated relay invocation.

## 2. Extension surface

The manifest adds exactly these settings:

| setting | type | default | bounds |
|---|---|---|---|
| `renown.ai.mode` | string enum | `off` | `off`, `local-preview`, `certified-linux` |
| `renown.ai.insertionPolicy` | string enum | `machine-zones` | `machine-zones`, `top-level`, `any-valid-point` |
| `renown.ai.vocabularyRetries` | integer | `2` | 0 through 2 |

It adds exactly these commands: `renown.ai.openPanel`, `renown.ai.preview`,
`renown.ai.proposeInsertion`, `renown.ai.createMachineZone`, and
`renown.ai.showSessionAudit`. Their UI titles are the five `Renown AI: …`
titles in the manifest. The `renown.aiStatus` Explorer view is passive.

The controller MUST be loaded lazily after an enabled AI command is invoked.
The extension host MUST contain no Harkness, Writ, checkpoint, audit, native,
LM Studio, or apply implementation. It is a bounded protocol client and editor
attestation source only.

`renown.ai.createMachineZone` is a user edit. It requires a file-backed `.rn`
document, an empty selection, and inserts `{< ^machine-zone1>}\n`. It MUST NOT
be attributed to the model.

## 3. Transport envelope

The extension and broker use one UTF-8 JSON object followed by `\n` on one
owner-only Unix-stream-socket connection. There is exactly one request and one
reply per connection. Trailing non-whitespace bytes are forbidden.

Request:

```ts
interface Request {
  id: string;       // /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/
  method: string;   // same grammar
  params: unknown;
}
```

Success and error replies have closed, mutually exclusive schemas:

```ts
type Reply =
  | { id: string; ok: true; result: unknown }
  | { id: string; ok: false; error: { code: string; message: string } };
```

Unknown fields, wrong IDs, wrong method shapes, multiple replies, malformed
UTF-8/JSON, and ambiguous `result` plus `error` replies MUST fail. Agent
requests are at most 1 MiB; replies accepted by the extension are at most
32 MiB. The extension validates socket type, symlink status, owner, mode 0600,
and non-group/world-writable parent before connecting.

Extension cancellation or timeout MUST destroy the socket. Broker socket close
MUST abort the active inference signal and the LM Studio HTTP request. Preview
timeouts are 140 seconds for writer and 620 seconds for formal or mixed work;
hello uses 15 seconds. No partial result is accepted.

## 4. Public broker methods

Every object described below is closed-schema: additional fields are errors.

### `hello {}`

Returns:

```ts
{
  protocol: "renown-agent/1";
  serviceMode: "local-preview" | "certified-linux";
  certified: boolean;
  prerequisites: {
    nativeHarkness: boolean;
    sessionRevocation: boolean;
    writRenown: boolean;
    writtenEnforcement: boolean;
    auditV2: boolean;
    identityCheckpoints: boolean;
    witnessedAudit: boolean;
  };
  evidence: Record<string, Sha256Hex>;
  quarantined: boolean;
}
```

Certification is true if and only if all seven prerequisite values are true
and the coordinator is not quarantined. A missing, false, malformed, stale, or
unverified value means unavailable.

### `preview`

Available only from a `local-preview` broker:

```ts
{
  task: "formal" | "writer" | "mixed";
  prompt: string;             // 1 byte/character through the 1 MiB request bound
  selection: string | null;   // only after explicit per-request approval
}
```

Returns `{ task, text, model }`, where model is `local-math`, `local-writer`, or
`mixed`. The extension MUST render `text` only through the read-only
`renown-ai-preview:` content provider. This method has no apply equivalent.

### `session.open`

Available only in certified mode:

```ts
{
  repositoryRoot: string;
  corpusRoot: string;
  scopeRevision: SafeId;
  policyRevision: SafeId;
  paths: RelativeRnPath[];       // unique, 1 through 256
  query: RagQuery | null;
  insertionPolicy: "machine-zones" | "top-level" | "any-valid-point";
}
```

Production rejects request-supplied identity bounds and uses the deployment's
`RENOWN_IDENTITY_ROOT` and complete `RENOWN_IDENTITY_PATHS_JSON` inventory.
Test-only construction MAY supply those two fields when deployment bounds are
absent. Identity root MUST resolve outside and disjoint from repository and
corpus. Corpus MUST be beneath the repository. Every scoped path MUST be a
clean, tracked, committed `.rn` file beneath the corpus.

`RagQuery` is `rag(name)`, `not(term)`, `all(terms)`, or `any(terms)` with
non-empty 1–64 term arrays, maximum depth 32, maximum 1024 nodes, and canonical
rag-name grammar. The session pins HEAD, exact paths, scope/policy revisions,
grounding revision/digest, insertion policy, and Harkness workspace.

### `disclosure.prepare`

Parameters are `{ sessionId, editor }`. `editor` is a complete snapshot:

```ts
{
  schemaVersion: "renown/editor-snapshot@1";
  complete: true;
  documents: { path: RelativePath; dirty: boolean; bytesSha256: Sha256Hex }[];
}
```

At most 4096 unique documents are allowed. All open scoped files MUST be clean
and byte-equal to disk and the pinned Git blob. The coordinator selects via
`writ-renown`, then independently checks the receipt schema/digest and each
fragment's Git object, path, object ID, bounds, bytes, and content digest. It
MUST reject a fragment outside the grounded exact-path set.

Before returning, the coordinator MUST store and fsync the governed access
receipt and create an encrypted identity checkpoint. It returns a
`renown/disclosure-descriptor@1` containing a fresh 256-bit challenge,
checkpoint digest, receipt digest, HEAD, and only fragment metadata. It MUST
NOT return fragment plaintext. Only one challenge may be pending per session.

### `proposal.create`

```ts
{
  sessionId: SafeId;
  challenge: Sha256Hex;
  oneWayConsent: true;
  targetPath: RelativeRnPath;
  bytePosition: nonnegative safe integer;
  editor: EditorCleanAttestation;
  task: "formal" | "writer" | "mixed";
  prompt: string;
  corpusVocabularyOnly: boolean;
  vocabularyRetries: 0 | 1 | 2;
}
```

The challenge is one-use and is consumed before disclosure. The target MUST
pass the target rules in section 7. The broker appends and witnesses proposal
and fragment-release intents before releasing plaintext. The native relay MUST
return the exact disclosed bytes unchanged. Release and proposal results are
then appended, including failure closure on every error path.

The model output MUST be complete canonical Renown sequences and optional
surrounding whitespace. Markdown fences, commentary, patches, operations, and
reserved protocol atoms are forbidden. A proposal response includes the
proposal, provenance record, signed Written manifest, one-use approval token,
and disclosure-receipt digest; it does not edit the file.

### `proposal.apply`

Parameters are `{ proposalDigest, approvalToken, editor }`. The in-memory
proposal association and durable approval are each one-use. Apply is delegated
to the separately privileged apply service. Success reloads only the target
corpus context. Failure MUST NOT trigger a fallback editor edit.

### `session.narrow`

Parameters are `{ sessionId, retainedPaths }`. Retained paths may only remove
members of the original exact set. Revocation writes an intent, kills and waits
for the complete native session cgroup, verifies a
`renown/native-revocation@1` result with `cgroupEmpty: true`, revokes Harkness,
and closes the session. It then restores only the newest checkpoint whose full
receipt-dependency set is still authorized by the retained paths. Revocation
failure quarantines the coordinator.

### `audit.status {}`

Requires current certification. Returns `{ certification, access }`, where
`access` is the verified content-addressed receipt inventory. It MUST fail if
an audit-referenced receipt is absent or invalid.

## 5. LM Studio contract

The broker requires `LM_STUDIO_API_KEY`; it MUST NOT hardcode, persist, or log
the token. Local transport is only `127.0.0.1:1234`; certified transport is only
the configured Unix socket forwarded to that loopback endpoint. HTTP redirects,
proxies, cloud endpoints, alternate hosts, and alternate model names are not
fallbacks.

Before every inference call, the broker performs authenticated
`GET /v1/models` and requires exact IDs `local-math` and `local-writer`. Chat is
authenticated `POST /v1/chat/completions`, `stream: true`, strict SSE, exactly
one choice with index zero, exact response model, `[DONE]` exactly once, and no
tool/function call. JSON inventory is bounded to 1 MiB and SSE to 32 MiB.

| route | model | temperature | top_p | max_tokens | timeout |
|---|---|---:|---:|---:|---:|
| formal | `local-math` | 0.2 | 0.95 | 8192 | 600 s |
| writer | `local-writer` | 0.2 | 0.9 | 4096 | 120 s |
| mixed analysis | `local-math` | 0.2 | 0.95 | 8192 | 600 s |
| mixed presentation | `local-writer` | 0.2 | 0.9 | 4096 | 120 s |

Mixed math returns a strict conclusion envelope. The broker replaces each
formal conclusion with a unique immutable placeholder and sends the writer
only labels/placeholders. Every placeholder MUST occur exactly once; trusted
code restores the exact formal bytes.

For corpus-vocabulary-only work, trusted code derives a normalized lexical
allowlist from authorized human fragments, validates every generated lexical
item, and rejects or retries. Formal output receives no retry. Writer and mixed
presentation receive at most the configured 0–2 retries. Total certified call
budget is at most three calls; a mixed request requires a two-call base. Model
claims of compliance are not evidence.

## 6. Audit and receipt contract

Audit v2 records canonical, chained, keyed intent/result metadata with
monotonic sequence and previous hash. It MUST NOT record prompts, fragments,
model output, API keys, approval tokens, private keys, or source plaintext. An
intent is fsynced before its action. A result is fsynced after. The separately
owned Mac witness signs acknowledgement of the current chain record.

Agent audit socket role permits fragment-release, proposal, checkpoint, and
revocation. Apply role permits apply. A role may close only its own action
types. Apply may assert a witnessed proposal intent but may not append or close
one. Only agent may call `receipt.put` and `receipt.list`.

Access receipts use `renown/certified-read@1` and contain repository/corpus/
registry commitments, scope/policy/grounding commitments, Writ receipt digest,
HEAD, and fragment path/range/content digests. They contain no `content` field.
Each is named by its digest, regular, non-symlink, service-owned, mode 0600,
schema/digest/bounds checked, file-fsynced, and parent-directory-fsynced.

Witnessing detects chain truncation only relative to the latest independently
held acknowledgement. It is not described as tamper-proof.

## 7. Insertion-only publication

Eligible targets are regular, non-symlink, strict UTF-8, file-backed `.rn`
documents beneath the selected corpus and repository. They MUST be tracked,
committed, clean on disk/index, saved and byte-equal in VS Code, and have no
pending/persisted save item. Registry, definition cards, lock files, migration
files, Markdown, plaintext, `.rnd`, `.generations`, generated paths, BOM, and
non-UTF-8 inputs are forbidden.

The clean editor attestation is closed-schema
`renown/editor-clean@1`: target path, base digest, pinned HEAD, save-queue
barrier digest, nonnegative document version, `clean: true`, and ISO timestamp
within 30 seconds of trusted broker time.

Trusted transformation injects `^machine-provenance1` directly into every
inserted sequence. `machine-provenance` and `machine-zone` are reserved,
undeclared protocol atoms excluded from automatic registration and pinning; a
registry collision blocks apply. Policy position is parser-derived.

Written manifest and approval bind repository/corpus commitments, target,
base/final/insertion digests, byte position, policy, model, endpoint, registry,
identity lock, scope/policy revisions, checkpoint, Writ receipt, audit intent,
session, expiry, and provenance. Apply rechecks every binding and proves:

```text
after = before[0:p] || insertion || before[p:]
after[0:p] = before[0:p]
after[p+len(insertion):] = before[p:]
```

It parses and validates the prospective result, preserves `.renown/lock.json`
byte-for-byte, uses the shared semantic-write mutex/save barrier/journal/CAS,
disables hooks and repository-supplied Git configuration, and atomically
publishes only the target plus provenance sidecar. No model or worker holds
this authority.

## 8. Certified deployment

Production uses three distinct locked non-root service UIDs: agent, apply, and
audit. The VS Code Remote SSH user is distinct. Four systemd-owned mode-0600
Unix sockets separate VS Code→agent, agent→apply, agent→audit, and apply→audit.
Startup verifies PID-1 socket activation, descriptor names/counts, inode/path,
owners, modes, parent directories, and distinct peer/service UIDs.

Agent repository access is read-only; apply alone receives repository write.
Audit owns its log and receipt root. Agent identity root is writable only as
needed for the complete checkpoint inventory and MUST be disjoint from corpus
and repository. Secrets are per-service, mode 0600, and never shared beyond
their public/transport counterparts.

Native certification requires the exact production Linux binary and kernel,
Landlock ABI 10 or newer, user/mount/PID/network namespaces, synthetic tmpfs
root, `no_new_privs`, seccomp, rlimits, cgroup v2, non-dumpability, closed
descriptors, ptrace/signal isolation, and root-run escape/revocation tests. A
root-owned signed, expiring attestation binds these facts. Kernel, binary,
cgroup, or deployment change invalidates it.

LM and witness SSH tunnels are independent Unix-socket forwards with separate
accounts/keys, no shell/PTY/agent/X11/TCP forwarding, and no edit to the primary
VS Code Remote SSH connection. Port 1234 MUST NOT listen on Linux or Tailscale.

Normative deployment files are under `deploy/renown-local-ai/`. The TLA+
insertion/publication state model is under `formal/renown-local-ai/`.

## 9. Recovery

Each disclosure first creates an encrypted, content-addressed checkpoint of the
complete configured identity inventory and its full receipt-dependency set.
Files outside the inventory, symlinks, unsafe permissions, and extra/missing
inventory members fail checkpoint creation. `soul.md` has no special status; it
is included only if the operator lists it.

Scope narrowing restores only a dependency-compatible checkpoint after native
cgroup revocation evidence. Incompatible checkpoints are destroyed. Accepted
Git, provenance, audit, and witness history remain because identity restoration
is not event erasure.

Any suspected unlogged bypass requires quarantine, evidence preservation, key
rotation, and new session genesis. Reimage and re-attest when kernel,
administrator, firmware, or another trusted-base compromise is plausible.
