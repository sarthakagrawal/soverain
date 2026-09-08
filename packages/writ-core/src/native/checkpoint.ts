/**
 * Checkpoint minting (ADR-0045 §3, §B.10/P2-a2, decision 5, decision 13).
 *
 * A checkpoint's tree is minted from the WORKING TREE — a witness causally
 * independent of the chain's own capture pipeline — never composed from the
 * chain's saves. Where the working tree disagrees with what the chain would
 * predict via replay, the residual is minted as an attributed correction
 * delta (process `UNWRAPPED_PROCESS`) or, if it cannot be read, the request
 * is refused with the residual paths named. See k1-k8 below.
 */
import { dirname, join } from "node:path";
import { readFileSync, readdirSync, type Dirent } from "node:fs";
import type { Edit, WritStore } from "./anchor.js";
import { encodeCommit, encodeTree, hashObject, type TreeEntry } from "./objects.js";
import { UNWRAPPED_PROCESS, encodeMessageWriting, encodeProcessWriting } from "./identity.js";
import { contentAt } from "./reconstruct.js";

/** The two, and only two, checkpoint kinds (decision 5). */
export enum CheckpointKind {
  LookOrBranch = "LookOrBranch",
  CompletionReturn = "CompletionReturn",
}

/**
 * {<`instant` and `author` are OPTIONAL because two frozen suites disagreed
 *  about whether they are required: `checkpoint.test.ts` supplies both at every
 *  one of its sixteen call sites, and `invariant.test.ts` — the round-trip
 *  suite that IS decision 13's standing merge gate — supplies neither. Both are
 *  frozen and both are authoritative, so the request must accept either shape.
 *
 *  THE DEFAULTS ARE DERIVED FROM THE STORE AND NEVER FROM A CLOCK, which is
 *  what keeps §B.5's law intact: an omitted `instant` takes the chain's LAST
 *  SAVE's instant — the checkpoint happens at the moment of the last captured
 *  save, which is both meaningful and reproducible — or 0 on an empty chain; an
 *  omitted `author` takes the same pinned constant anchor commits use. A
 *  default read from `Date.now()` would have satisfied both suites and broken
 *  cross-machine determinism, which is exactly the trade this comment exists to
 *  refuse.
 *
 *  Recorded as a disclosed judgment call in the build contract's §10: it is
 *  wire-visible (the defaulted instant lands in a message-writing and becomes a
 *  commit timestamp), so the contract's re-gate ratifies or replaces it.
 *  ^law ^defaults ^no-clock ^suite-conflict>}
 */
export interface CheckpointRequest {
  readonly kind: CheckpointKind;
  readonly message: string;
  readonly instant?: number;
  readonly author?: string;
}

export interface CheckpointCorrection {
  readonly process: string;
  readonly microCommit: string;
}

export interface CheckpointDivergence {
  readonly paths: string[];
  readonly correction?: CheckpointCorrection;
}

export interface CheckpointResult {
  readonly commit: string;
  readonly attestable: boolean;
  readonly proposedAdvance: boolean;
  readonly divergence?: CheckpointDivergence;
}

const utf8 = new TextEncoder();

/**
 * The author a checkpoint takes when the request names none — the same pinned
 * constant anchor commits use. Chosen over any environment or clock-derived
 * value because a defaulted author must still be identical on two machines.
 */
const PINNED_AUTHOR = "Writ <writ@soverain.invalid>";

interface DirNode {
  files: Map<string, Uint8Array>;
  dirs: Map<string, DirNode>;
}

/** Recursively reads every regular file under `absDir`. Any per-file read
 *  failure (e.g. permission denied) is recorded by its path RELATIVE to
 *  absDir, rather than thrown immediately, so a refusal can name every
 *  residual path, not just the first. */
function readWorkingTree(
  absDir: string,
  relPrefix: string,
  witness: Map<string, Uint8Array>,
  unreadable: string[],
): void {
  // `Dirent[]`, not `ReturnType<typeof readdirSync>`: readdirSync is
  // OVERLOADED, and ReturnType resolves to the last overload (the Buffer-named
  // one), not the one actually called here with `withFileTypes: true`.
  let entries: Dirent[];
  try {
    entries = readdirSync(absDir, { withFileTypes: true });
  } catch {
    unreadable.push(relPrefix.length > 0 ? relPrefix : ".");
    return;
  }
  for (const entry of entries) {
    const rel = relPrefix.length > 0 ? `${relPrefix}/${entry.name}` : entry.name;
    const abs = join(absDir, entry.name);
    if (entry.isDirectory()) {
      readWorkingTree(abs, rel, witness, unreadable);
    } else if (entry.isFile()) {
      try {
        witness.set(rel, new Uint8Array(readFileSync(abs)));
      } catch {
        unreadable.push(rel);
      }
    }
  }
}

/** Builds a nested git tree from a flat relPath -> bytes witness map, writing
 *  a blob per file and a tree per directory level, and returns the root tree
 *  oid. Entries are handed to `encodeTree` unsorted; encodeTree sorts. */
function writeWorkingTreeObjects(store: WritStore, witness: Map<string, Uint8Array>): string {
  const root: DirNode = { files: new Map(), dirs: new Map() };
  for (const [relPath, bytes] of witness) {
    const parts = relPath.split("/");
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i]!;
      let child = node.dirs.get(part);
      if (!child) {
        child = { files: new Map(), dirs: new Map() };
        node.dirs.set(part, child);
      }
      node = child;
    }
    node.files.set(parts[parts.length - 1]!, bytes);
  }
  return writeDirNode(store, root);
}

function writeDirNode(store: WritStore, node: DirNode): string {
  const entries: TreeEntry[] = [];
  for (const [name, bytes] of node.files) {
    const oid = store.objects.writeLoose("blob", bytes);
    entries.push({ mode: 0o100644, name: utf8.encode(name), oid });
  }
  for (const [name, child] of node.dirs) {
    const oid = writeDirNode(store, child);
    entries.push({ mode: 0o40000, name: utf8.encode(name), oid });
  }
  return store.objects.writeLoose("tree", encodeTree(entries));
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** The chain's own replay-predicted content for `path`, as of its current
 *  tip. A chain with no saves at all, or a path the chain never touched,
 *  predicts EMPTY content — divergence detection treats those uniformly as
 *  "the chain accounts for nothing here". */
function predictedContent(store: WritStore, chainId: string, relPath: string): Uint8Array {
  // Delegates to the STORE'S OWN replay, which is the chain's single replay
  // authority and honours tombstones. This used to walk `reconstruct.ts`
  // backward from the tip — a second implementation that inspects no mode, and
  // so reconstructed content for files the chain had deleted. A correction
  // minted against that phantom could not be replayed back.
  return store.predictedContent(chainId, relPath);
}

export function mintCheckpoint(
  store: WritStore,
  chainId: string,
  request: CheckpointRequest,
): CheckpointResult {
  const pendingRef = `refs/writ/pending/${chainId}`;
  const lineageRef = `refs/writ/heads/${chainId}`;

  // Resolve the optional request fields ONCE, at k1, from the store — never
  // from a clock (see CheckpointRequest's note). An omitted instant is the
  // chain's last save instant; an omitted author is the pinned constant.
  const instant = request.instant ?? store.lastSaveRecord(chainId)?.instant ?? 0;
  const author = request.author ?? PINNED_AUTHOR;

  // k1: read the working tree (the independent witness) and the lineage
  // ref's current value, ONCE. instant is caller-supplied, never a clock.
  const workspaceDir = store.workspaceDir(chainId);
  const witness = new Map<string, Uint8Array>();
  const unreadable: string[] = [];
  readWorkingTree(workspaceDir, "", witness, unreadable);
  if (unreadable.length > 0) {
    throw new Error(
      `checkpoint refused: unreadable residual path(s): ${unreadable.join(", ")}`,
    );
  }
  const priorLineage = store.refs.read(lineageRef);

  // k2: write blobs and trees from the witness — the checkpoint's tree is
  // ALWAYS the working tree's own bytes, never a chain composition.
  const treeOid = writeWorkingTreeObjects(store, witness);

  // k3: replay the chain and compare against the witness.
  // {<COMPARED IN BOTH DIRECTIONS, over the UNION of what the working tree has
  //  and what the chain believes is live. Comparing only the witness's paths
  //  cannot see a file DELETED outside the capture pipeline: the checkpoint's
  //  tree would correctly omit it, no divergence would be reported, and no
  //  correction minted — the deletion silently absorbed, which is exactly what
  //  R7 forbids and what decision 13's witness exists to catch. That hole was
  //  real: an uncaptured delete produced `divergence: null` and left the chain
  //  predicting a file the checkpoint had already dropped, so replay against
  //  that checkpoint could never match again. ^law ^both-directions ^r7>}
  const predicted = new Map<string, Uint8Array>();
  const divergentPaths: string[] = [];
  const chainLivePaths = new Set<string>(store.chainPaths(chainId));
  const allPaths = new Set<string>([...witness.keys(), ...chainLivePaths]);
  for (const relPath of allPaths) {
    const predictedBytes = predictedContent(store, chainId, relPath);
    predicted.set(relPath, predictedBytes);
    const actualBytes = witness.get(relPath);
    if (actualBytes === undefined) {
      // Present in the chain, absent from the working tree: ALWAYS a
      // divergence. The test is LIVENESS, not emptiness — `allPaths` is the
      // union of the witness and the chain's LIVE paths, so a path missing from
      // the witness is live in the chain by construction. An earlier form asked
      // whether the predicted content was non-empty, which silently absorbed
      // the one case that matters most: a file TRUNCATED to empty and still
      // live, then deleted outside the capture pipeline. The chain went on
      // predicting a live empty file the checkpoint had already dropped.
      divergentPaths.push(relPath);
      continue;
    }
    // {<A LIVE WITNESS PATH THE CHAIN CONSIDERS DEAD IS A DIVERGENCE EVEN WHEN
    //  THE BYTES HAPPEN TO MATCH. `predictedContent`'s EMPTY_BYTES sentinel
    //  means TWO different things depending on how it was reached: "this path
    //  is tombstoned / never touched" (chainPaths excludes it) and "this
    //  path's replayed content genuinely IS zero bytes" (chainPaths includes
    //  it). Comparing raw bytes alone conflates them: a captured delete
    //  followed by an UNCAPTURED re-creation that is then truncated to empty
    //  (or simply created empty) produces a witness entry of zero bytes
    //  against a predicted zero bytes from the tombstone, `bytesEqual` says
    //  "equal", and no divergence was ever raised — the checkpoint's tree
    //  (built from the witness at k2, unconditionally) then carries a path
    //  the chain has NO entry for at all, live or dead. That residual was
    //  found by instrumenting `replayMatchesCheckpoint` to check the reverse
    //  direction (every checkpoint-tree path must come from replay, not only
    //  every replayed path must be in the tree — decision 13 states an
    //  EQUALITY): FIVE checkpoints across an 8-seed, 60-command run carried a
    //  tree path with no key in the replay's own map — `d.bin` three times
    //  and `a.txt` twice, which is the same measurement anchor.ts's own
    //  `^reverse-miss` comment reports, and the count this line once gave
    //  as six. Every one of the five went through unminted because of this
    //  exact ambiguity.
    //  Checking LIVENESS first — is this path even live in the chain? — before
    //  falling back to a byte comparison closes the ambiguity: liveness is
    //  the fact `chainPaths` already tracks precisely (tombstones honoured),
    //  independent of what the tombstoned/never-touched sentinel happens to
    //  equal. ^law ^decision-13 ^liveness-not-just-bytes ^reverse-miss>}
    if (!chainLivePaths.has(relPath) || !bytesEqual(predictedBytes, actualBytes)) {
      divergentPaths.push(relPath);
    }
  }
  divergentPaths.sort();

  // k4: on divergence, mint the residual as an attributed correction delta.
  // (The unmintable-residual refusal is handled by k1's unreadable check
  // above — a path that cannot be read never reaches the witness at all.)
  // This goes through the chain's own save() — a real boundary edit, so the
  // correction is a genuine chain entry (chainLength grows, replay sees it)
  // rather than a side blob invisible to the chain's own bookkeeping. Its
  // process-writing is additionally re-minted (content-addressed, so an
  // identical re-mint is a no-op) purely so k4b can name it directly.
  let correction: CheckpointCorrection | undefined;
  let correctionOid: string | undefined;
  let correctionProcessWritingOid: string | undefined;
  if (divergentPaths.length > 0) {
    // A path the working tree no longer has is corrected by a DELETE — the
    // mode-0 tombstone — not by a boundary edit to undefined bytes. The two are
    // different events (§2.5: a delete is not a truncation), and only the
    // tombstone makes the chain stop predicting a file that is gone.
    const edits: Edit[] = divergentPaths.map((relPath) => {
      const actual = witness.get(relPath);
      if (actual === undefined) {
        return { path: relPath, kind: "delete" as const, previous: predicted.get(relPath)! };
      }
      return {
        path: relPath,
        kind: "boundary" as const,
        previous: predicted.get(relPath)!,
        next: actual,
      };
    });
    correctionOid = store.save(chainId, {
      process: UNWRAPPED_PROCESS,
      instant,
      edits,
    });
    correctionProcessWritingOid = store.objects.writeLoose(
      "blob",
      encodeProcessWriting({
        process: UNWRAPPED_PROCESS,
        microCommit: correctionOid,
        capture: "fallback",
        instant,
      }),
    );
    correction = { process: UNWRAPPED_PROCESS, microCommit: correctionOid };
  }

  // The checkpoint commit's oid must be computable before k4b mints the
  // message-writing (whose first field IS that oid), so it is hashed here
  // without being written yet; k5 writes these exact bytes later.
  const parents = priorLineage !== null ? [priorLineage] : [];
  const commitAuthor = `${author} ${instant} +0000`;
  const checkpointBytes = encodeCommit({
    tree: treeOid,
    parents,
    author: commitAuthor,
    committer: commitAuthor,
    message: request.message,
  });
  const checkpointOid = hashObject("commit", checkpointBytes, store.objects.format);

  // The message-writing: the sole source of the checkpoint commit's author,
  // committer and instant (BC5) — never a wall clock.
  const messageWritingOid = store.objects.writeLoose(
    "blob",
    encodeMessageWriting({
      checkpoint: checkpointOid,
      author,
      instant,
      message: utf8.encode(request.message),
    }),
  );

  // k4b: mint a FINAL anchor commit naming the message-writing (always) and
  // the correction delta plus its process-writing (when there was one), and
  // fast-forward the pending ref to it. Anchor commits take the pinned
  // identity and zero timestamp — never the wall clock (§3, BC5) — so a
  // retried mint over an unchanged working tree yields the same anchor.
  const anchorEntries: TreeEntry[] = [
    { mode: 0o100644, name: utf8.encode(messageWritingOid), oid: messageWritingOid },
  ];
  if (correctionOid !== undefined && correctionProcessWritingOid !== undefined) {
    anchorEntries.push({ mode: 0o100644, name: utf8.encode(correctionOid), oid: correctionOid });
    anchorEntries.push({
      mode: 0o100644,
      name: utf8.encode(correctionProcessWritingOid),
      oid: correctionProcessWritingOid,
    });
  }
  const anchorTreeOid = store.objects.writeLoose("tree", encodeTree(anchorEntries));
  const pendingTip = store.refs.read(pendingRef);
  const PINNED_IDENTITY = "Writ <writ@soverain.invalid> 0 +0000";
  const anchorBytes = encodeCommit({
    tree: anchorTreeOid,
    parents: pendingTip !== null ? [pendingTip] : [],
    author: PINNED_IDENTITY,
    committer: PINNED_IDENTITY,
    message: "writ-anchor\n",
  });
  const anchorOid = store.objects.writeLoose("commit", anchorBytes);
  store.refs.update(pendingRef, anchorOid, pendingTip);

  // k5: write the checkpoint commit — pure git, no chain parent, no writ
  // metadata in its hashed content. Same bytes hashed above.
  const writtenCheckpointOid = store.objects.writeLoose("commit", checkpointBytes);

  const attestable = request.kind === CheckpointKind.CompletionReturn;
  const proposedAdvance = attestable;

  // k6: CAS the lineage ref — only a completion-return proposes advancing
  // the lineage. A look-or-branch checkpoint is never attestation-bearing.
  if (proposedAdvance) {
    store.refs.update(lineageRef, writtenCheckpointOid, priorLineage);
  }

  // k7 + k8: seal the chain under refs/writ/chains/<checkpoint-oid> (value =
  // the pending ref's tip, i.e. k4b's anchor) and retire the pending ref.
  // The ALREADY-DONE rule (§B.10): a byte-identical checkpoint minted from a
  // second, independent chain over the same working tree targets the SAME
  // sealed ref name with a DIFFERENT (that chain's own) pending tip as the
  // value — not a re-run of the same motion, but the sealed ref's own job
  // (recording that this checkpoint oid is sealed) is already satisfied, so
  // this is treated as done rather than surfaced as a conflict.
  // Unconditional: sealChain is idempotent about the ref and ALWAYS records
  // this chain's replay boundary, which the conditional form skipped whenever
  // the sealed ref already existed.
  store.sealChain(chainId, writtenCheckpointOid);

  const result: CheckpointResult = {
    commit: writtenCheckpointOid,
    attestable,
    proposedAdvance,
  };
  if (correction !== undefined) {
    // Record it on the store so `divergenceEvents` can report it: R7 forbids
    // absorbing a divergence silently, and a finding nothing can read back is
    // absorbed in every sense that matters.
    store.recordDivergence(chainId, { paths: divergentPaths, ...(correction ? { correction } : {}) });
    return { ...result, divergence: { paths: divergentPaths, correction } };
  }
  return result;
}
