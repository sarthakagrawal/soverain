#!/usr/bin/env bun
import { createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import {
  canonicalCandidateDigest,
  loadProtectedChangeManifest,
} from "../../../../../fleet/src/protected-change.ts";
import {
  isGovernancePath,
  isProtectedPath,
  loadProtectedManifest,
} from "../../../../../fleet/src/protected.ts";

type JsonRecord = Record<string, unknown>;
type Mode = "100644" | "100755";

const ROOT = realpathSync(resolve(import.meta.dir, "../../../../../"));
const DEFINITION_PATH = "reviews/clean-main/completion/post-signature-20260915/controller/preparation-definition.json";
const GENERATOR_PATH = "reviews/clean-main/completion/post-signature-20260915/controller/generate-preparation.ts";
const GIT_ENV = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_COMMON_DIR",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
] as const;

function fail(message: string): never {
  throw new Error(message);
}

function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function stableJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function object(value: unknown, label: string): JsonRecord {
  if (value === null || typeof value !== "object" || Array.isArray(value)) fail(`${label} must be an object.`);
  return value as JsonRecord;
}

function exactKeys(value: JsonRecord, keys: readonly string[], label: string): void {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    fail(`${label} fields differ: ${actual.join(",")}.`);
  }
}

function stringValue(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) fail(`${label} must be a nonempty string.`);
  return value;
}

function stringList(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) fail(`${label} must be strings.`);
  if (new Set(value).size !== value.length) fail(`${label} contains duplicates.`);
  return [...value];
}

function jsonFile(path: string): JsonRecord {
  return object(JSON.parse(readFileSync(repoPath(path), "utf8")), path);
}

function repoPath(logical: string, allowMissing = false): string {
  if (
    logical.startsWith("/") ||
    logical.endsWith("/") ||
    logical.includes("\\") ||
    logical.includes("//") ||
    logical.split("/").some((part) => part === "" || part === "." || part === ".." || part.toLowerCase() === ".git")
  ) fail(`Unsafe repository path: ${logical}.`);
  const target = resolve(ROOT, logical);
  if (target !== ROOT && !target.startsWith(`${ROOT}${sep}`)) fail(`Repository path escapes: ${logical}.`);
  let cursor = ROOT;
  for (const part of logical.split("/")) {
    cursor = join(cursor, part);
    if (!existsSync(cursor)) {
      if (allowMissing) break;
      fail(`Repository path is missing: ${logical}.`);
    }
    if (lstatSync(cursor).isSymbolicLink()) fail(`Repository path traverses a symlink: ${logical}.`);
  }
  return target;
}

function runGit(args: readonly string[]): { status: number; stdout: Buffer; stderr: Buffer } {
  const result = spawnSync("git", ["-C", ROOT, ...args], {
    encoding: null,
    timeout: 900_000,
    maxBuffer: 128 * 1024 * 1024,
  });
  return {
    status: result.status ?? -1,
    stdout: Buffer.from(result.stdout ?? ""),
    stderr: Buffer.from(result.stderr ?? ""),
  };
}

function gitText(args: readonly string[], expected = 0): string {
  const result = runGit(args);
  if (result.status !== expected) fail(`Git command failed (${args.join(" ")}): ${result.stderr.toString("utf8").trim()}.`);
  return result.stdout.toString("utf8").trim();
}

function verifyDigest(path: string, digest: string): Buffer {
  if (!/^[0-9a-f]{64}$/.test(digest)) fail(`Invalid digest for ${path}.`);
  const bytes = readFileSync(repoPath(path));
  if (sha256(bytes) !== digest) fail(`Digest changed: ${path}.`);
  return bytes;
}

function mode(path: string): Mode {
  const stat = lstatSync(path);
  return (stat.mode & 0o111) === 0 ? "100644" : "100755";
}

function treeEntry(commit: string, path: string): { mode: Mode; blob: string; bytes: Buffer } | null {
  const result = runGit(["ls-tree", commit, "--", path]);
  if (result.status !== 0) fail(`Cannot inspect ${path} at ${commit}.`);
  const line = result.stdout.toString("utf8").trim();
  if (line === "") return null;
  const matched = /^(100644|100755) blob ([0-9a-f]{40,64})\t(.+)$/.exec(line);
  if (!matched || matched[3] !== path) fail(`Unexpected tree entry for ${path}.`);
  const shown = runGit(["show", `${commit}:${path}`]);
  if (shown.status !== 0) fail(`Cannot read ${path} at ${commit}.`);
  return { mode: matched[1] as Mode, blob: matched[2]!, bytes: shown.stdout };
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function verifySignature(definition: JsonRecord, head: string): void {
  const required = object(definition.requiredGovernanceAncestor, "requiredGovernanceAncestor");
  exactKeys(required, ["commit", "allowedPrincipal", "allowedKeyFingerprint", "exactChangedPaths", "humanReceipt", "rootVerification"], "requiredGovernanceAncestor");
  const commit = stringValue(required.commit, "requiredGovernanceAncestor.commit");
  if (runGit(["merge-base", "--is-ancestor", commit, head]).status !== 0) fail("Signed governance commit is not an ancestor.");
  const contracts = object(definition.installedContracts, "installedContracts");
  const signersBinding = object(contracts.allowedSigners, "allowedSigners");
  exactKeys(signersBinding, ["path", "sha256"], "allowedSigners");
  const signers = repoPath(stringValue(signersBinding.path, "allowedSigners.path"));
  verifyDigest(stringValue(signersBinding.path, "allowedSigners.path"), stringValue(signersBinding.sha256, "allowedSigners.sha256"));
  const verified = runGit(["-c", "gpg.format=ssh", "-c", `gpg.ssh.allowedSignersFile=${signers}`, "verify-commit", "--raw", commit]);
  const output = `${verified.stdout.toString("utf8")}\n${verified.stderr.toString("utf8")}`;
  const principal = stringValue(required.allowedPrincipal, "allowedPrincipal");
  const fingerprint = stringValue(required.allowedKeyFingerprint, "allowedKeyFingerprint");
  if (verified.status !== 0 || !output.includes(`Good \"git\" signature for ${principal}`) || !output.includes(fingerprint)) {
    fail("Governance ancestor lacks the required allowlisted signature.");
  }
  const changed = gitText(["diff-tree", "--no-commit-id", "--name-only", "-r", commit]).split("\n").filter(Boolean).sort();
  const expected = stringList(required.exactChangedPaths, "exactChangedPaths").sort();
  if (!sameStrings(changed, expected)) fail("Governance ancestor path set changed.");
  for (const label of ["humanReceipt", "rootVerification"] as const) {
    const binding = object(required[label], label);
    exactKeys(binding, ["path", "sha256"], label);
    verifyDigest(stringValue(binding.path, `${label}.path`), stringValue(binding.sha256, `${label}.sha256`));
  }
  const receipt = jsonFile(stringValue(object(required.humanReceipt, "humanReceipt").path, "humanReceipt.path"));
  if (receipt.commit !== commit || receipt.status !== "committed-verified-not-pushed") fail("Human receipt does not bind the governance commit.");
  const rootReceipt = jsonFile(stringValue(object(required.rootVerification, "rootVerification").path, "rootVerification.path"));
  if (rootReceipt.commit !== commit || rootReceipt.humanReceiptSha256 !== object(required.humanReceipt, "humanReceipt").sha256) fail("Root verification does not bind the human receipt.");
}

function verifyPacket(requireCommitted: boolean, requestedBase?: string): {
  definition: JsonRecord;
  sourceMap: JsonRecord;
  head: string;
  tree: string;
  payloadPaths: JsonRecord[];
  sources: { path: string; source: string }[];
} {
  for (const name of GIT_ENV) if (process.env[name]) fail(`Refusing inherited ${name}.`);
  const definition = jsonFile(DEFINITION_PATH);
  exactKeys(definition, ["schema", "status", "changeId", "expectedRoot", "expectedSourceBranch", "anchorCommit", "requiredGovernanceAncestor", "approvedPacket", "proposal", "sourceMap", "installedContracts", "payload", "candidate", "controllerArtifacts", "implementerId", "auditorId", "requiredGateIds", "guarantees", "heldFinalGovernancePath"], "definition");
  if (definition.schema !== "soverain/protected-change-preparation-definition@1") fail("Unsupported definition schema.");
  if (definition.status !== "awaiting-committed-proposal-base" || definition.changeId !== "clean-main-completion-20260915") fail("Preparation definition identity differs.");
  if (realpathSync(stringValue(definition.expectedRoot, "expectedRoot")) !== ROOT) fail("Repository root differs.");
  if (gitText(["rev-parse", "--show-toplevel"]) !== ROOT) fail("Git top level differs.");
  if (gitText(["branch", "--show-current"]) !== definition.expectedSourceBranch) fail("Source branch differs.");
  const head = gitText(["rev-parse", "HEAD"]);
  if (requestedBase !== undefined && (requestedBase !== head || !/^[0-9a-f]{40,64}$/.test(requestedBase))) fail("Requested base must equal HEAD.");
  const anchor = stringValue(definition.anchorCommit, "anchorCommit");
  if (runGit(["merge-base", "--is-ancestor", anchor, head]).status !== 0) fail("Preparation anchor is not an ancestor.");
  verifySignature(definition, head);

  const approved = object(definition.approvedPacket, "approvedPacket");
  exactKeys(approved, ["path", "sha256", "unionPath", "unionSha256", "sequencePath", "sequenceSha256"], "approvedPacket");
  verifyDigest(stringValue(approved.path, "approvedPacket.path"), stringValue(approved.sha256, "approvedPacket.sha256"));
  verifyDigest(stringValue(approved.unionPath, "approvedPacket.unionPath"), stringValue(approved.unionSha256, "approvedPacket.unionSha256"));
  verifyDigest(stringValue(approved.sequencePath, "approvedPacket.sequencePath"), stringValue(approved.sequenceSha256, "approvedPacket.sequenceSha256"));

  const proposal = object(definition.proposal, "proposal");
  exactKeys(proposal, ["path", "sha256"], "proposal");
  const proposalPath = stringValue(proposal.path, "proposal.path");
  const proposalDigest = stringValue(proposal.sha256, "proposal.sha256");
  verifyDigest(proposalPath, proposalDigest);

  const sourceBinding = object(definition.sourceMap, "sourceMap");
  exactKeys(sourceBinding, ["path", "sha256", "payloadSha256"], "sourceMap");
  const sourceMapPath = stringValue(sourceBinding.path, "sourceMap.path");
  verifyDigest(sourceMapPath, stringValue(sourceBinding.sha256, "sourceMap.sha256"));
  const sourceMap = jsonFile(sourceMapPath);
  exactKeys(sourceMap, ["schema", "changeId", "status", "anchorCommit", "requiredGovernanceAncestor", "approvedUnion", "phaseOneDefinition", "humanReceipt", "rootVerification", "counts", "heldFinalGovernancePath", "payloadDigest", "entries"], "sourceMap");
  if (sourceMap.schema !== "soverain/protected-change-source-map@1" || sourceMap.changeId !== definition.changeId || sourceMap.anchorCommit !== anchor || sourceMap.requiredGovernanceAncestor !== object(definition.requiredGovernanceAncestor, "requiredGovernanceAncestor").commit) fail("Source-map identity differs.");
  if (sourceMap.payloadDigest !== sourceBinding.payloadSha256) fail("Source-map payload binding differs.");

  const contracts = object(definition.installedContracts, "installedContracts");
  exactKeys(contracts, ["controller", "manifestSchema", "preparationSchema", "protectedPolicy", "signerPolicy", "allowedSigners"], "installedContracts");
  for (const label of ["controller", "manifestSchema", "preparationSchema", "protectedPolicy", "signerPolicy"] as const) {
    const binding = object(contracts[label], label);
    exactKeys(binding, ["path", "sha256"], label);
    verifyDigest(stringValue(binding.path, `${label}.path`), stringValue(binding.sha256, `${label}.sha256`));
  }

  const phaseBinding = object(sourceMap.phaseOneDefinition, "phaseOneDefinition");
  const unionBinding = object(sourceMap.approvedUnion, "approvedUnion");
  for (const [label, binding] of [["phaseOneDefinition", phaseBinding], ["approvedUnion", unionBinding]] as const) {
    exactKeys(binding, ["path", "sha256"], label);
    verifyDigest(stringValue(binding.path, `${label}.path`), stringValue(binding.sha256, `${label}.sha256`));
  }
  if (unionBinding.path !== approved.unionPath || unionBinding.sha256 !== approved.unionSha256) fail("Union bindings differ.");
  const phaseOne = jsonFile(stringValue(phaseBinding.path, "phaseOneDefinition.path"));
  const held = stringList(object(phaseOne.held, "phaseOne.held").protectedAndOrdinaryPaths, "protectedAndOrdinaryPaths").sort();
  if (held.length !== 43) fail("Phase-one held set must contain forty-three paths.");
  const union = jsonFile(stringValue(unionBinding.path, "approvedUnion.path"));
  if (!Array.isArray(union.entries)) fail("Approved union entries are missing.");
  const unionByPath = new Map((union.entries as unknown[]).map((item) => {
    const entry = object(item, "union entry");
    return [stringValue(entry.path, "union path"), entry] as const;
  }));

  if (!Array.isArray(sourceMap.entries)) fail("Source-map entries are missing.");
  const entries = (sourceMap.entries as unknown[]).map((item) => object(item, "source-map entry"));
  const paths = entries.map((entry) => stringValue(entry.path, "entry.path"));
  if (!sameStrings(paths, [...paths].sort()) || !sameStrings(paths, held)) fail("Source-map paths differ from the approved held set.");
  const payloadBasis: JsonRecord[] = [];
  const sources: { path: string; source: string }[] = [];
  const policy = loadProtectedManifest(ROOT);
  const allowed = new Set(policy.allowedGateIds);
  const requiredGates = stringList(definition.requiredGateIds, "requiredGateIds");
  const exactGates = ["renown-targeted", "typescript-build", "build-health", "fleet-protected", "impacted-consumers-linux"];
  if (!sameStrings(requiredGates, exactGates) || requiredGates.some((gate) => !allowed.has(gate))) fail("Required gate set differs.");
  if (!proposalPath.startsWith(`${policy.proposalRoot.replace(/\/+$/u, "")}/`)) fail("Proposal lies outside proposalRoot.");

  let ordinary = 0;
  let protectedCount = 0;
  for (const entry of entries) {
    exactKeys(entry, ["path", "operation", "classification", "anchorPreimage", "candidate", "source"], "source-map entry");
    const path = stringValue(entry.path, "entry.path");
    const operation = stringValue(entry.operation, "entry.operation");
    if (operation !== "add" && operation !== "modify") fail(`Unsupported operation: ${path}.`);
    const classification = stringValue(entry.classification, "entry.classification");
    const governed = isGovernancePath(path, policy);
    const protectedPath = isProtectedPath(path, policy);
    const actualClassification = governed ? "governance" : protectedPath ? "protected" : "ordinary";
    if (classification !== actualClassification || governed) fail(`Classification differs: ${path}.`);
    if (classification === "ordinary") ordinary += 1;
    else protectedCount += 1;

    const candidate = object(entry.candidate, "entry.candidate");
    exactKeys(candidate, ["mode", "sha256", "size"], "entry.candidate");
    const candidateMode = stringValue(candidate.mode, "candidate.mode") as Mode;
    if (candidateMode !== "100644" && candidateMode !== "100755") fail(`Invalid candidate mode: ${path}.`);
    const candidateSha = stringValue(candidate.sha256, "candidate.sha256");
    const source = stringValue(entry.source, "entry.source");
    if (!source.startsWith(".soverain-dev/clean-main-completion/post-signature-20260915/controller/payload/")) fail(`Unexpected private source: ${path}.`);
    const sourcePath = repoPath(source);
    const stat = lstatSync(sourcePath);
    if (!stat.isFile() || stat.nlink !== 1 || mode(sourcePath) !== candidateMode || stat.size !== candidate.size || sha256(readFileSync(sourcePath)) !== candidateSha) fail(`Private source differs: ${path}.`);
    sources.push({ path, source });

    const approvedEntry = unionByPath.get(path);
    if (!approvedEntry) fail(`Approved union lacks ${path}.`);
    const approvedCandidate = object(approvedEntry.candidate, "approved candidate");
    if (approvedEntry.operation !== operation || approvedEntry.classification !== classification || approvedCandidate.mode !== candidateMode || approvedCandidate.sha256 !== candidateSha || approvedCandidate.size !== candidate.size) fail(`Approved union differs: ${path}.`);

    const anchorEntry = treeEntry(anchor, path);
    const sourceAnchor = entry.anchorPreimage === null ? null : object(entry.anchorPreimage, "anchorPreimage");
    if (operation === "add") {
      if (anchorEntry !== null || sourceAnchor !== null) fail(`Addition preimage differs: ${path}.`);
    } else {
      if (anchorEntry === null || sourceAnchor === null) fail(`Modification preimage missing: ${path}.`);
      exactKeys(sourceAnchor, ["commit", "mode", "blob", "sha256", "size"], "anchorPreimage");
      if (sourceAnchor.commit !== anchor || sourceAnchor.mode !== anchorEntry.mode || sourceAnchor.blob !== anchorEntry.blob || sourceAnchor.sha256 !== sha256(anchorEntry.bytes) || sourceAnchor.size !== anchorEntry.bytes.length) fail(`Anchor preimage differs: ${path}.`);
    }
    const headEntry = treeEntry(head, path);
    if ((operation === "add") !== (headEntry === null)) fail(`Operation differs at HEAD: ${path}.`);
    if (anchorEntry !== null && (headEntry === null || headEntry.mode !== anchorEntry.mode || sha256(headEntry.bytes) !== sha256(anchorEntry.bytes))) fail(`HEAD preimage differs: ${path}.`);
    const livePath = repoPath(path, operation === "add");
    if (operation === "add") {
      if (existsSync(livePath)) fail(`Addition already exists: ${path}.`);
    } else if (!lstatSync(livePath).isFile() || mode(livePath) !== headEntry!.mode || sha256(readFileSync(livePath)) !== sha256(headEntry!.bytes)) fail(`Working preimage differs: ${path}.`);
    payloadBasis.push({ path, operation, mode: candidateMode, sha256: candidateSha });
  }
  if (ordinary !== 8 || protectedCount !== 35) fail("Payload classification counts differ.");
  const payloadDigest = sha256(stableJson({ schema: "protected-change-payload@1", payloadPaths: payloadBasis }));
  if (payloadDigest !== sourceMap.payloadDigest) fail("Payload digest differs.");
  if (sourceMap.heldFinalGovernancePath !== definition.heldFinalGovernancePath || paths.includes(stringValue(definition.heldFinalGovernancePath, "heldFinalGovernancePath"))) fail("Final governance path boundary differs.");

  const artifacts = object(definition.controllerArtifacts, "controllerArtifacts");
  exactKeys(artifacts, ["manifest", "audit", "evidence", "approval", "approvalSignature"], "controllerArtifacts");
  const artifactRoot = `fleet/protected-changes/${definition.changeId}`;
  const expectedArtifacts = {
    manifest: `${artifactRoot}/manifest.json`,
    audit: `${artifactRoot}/audit.json`,
    evidence: `${artifactRoot}/evidence.json`,
    approval: `${artifactRoot}/approval.json`,
    approvalSignature: `${artifactRoot}/approval.sig`,
  };
  if (stableJson(artifacts) !== stableJson(expectedArtifacts)) fail("Controller artifact paths differ from the installed convention.");
  for (const path of Object.values(artifacts)) {
    const logical = stringValue(path, "controller artifact");
    if (treeEntry(head, logical) !== null || existsSync(repoPath(logical, true))) fail(`Controller artifact already exists: ${logical}.`);
  }
  const candidate = object(definition.candidate, "candidate");
  exactKeys(candidate, ["root", "branch", "privateOutputRoot", "validitySeconds", "commitSubject"], "candidate");
  if (resolve(stringValue(candidate.root, "candidate.root")) !== join(ROOT, `.worktrees/protected-${definition.changeId}`)) fail("Candidate root differs from controller convention.");
  if (stringValue(candidate.branch, "candidate.branch") !== `codex/protected-${definition.changeId}`) fail("Candidate branch differs.");
  if (existsSync(stringValue(candidate.root, "candidate.root"))) fail("Candidate root already exists.");
  if (runGit(["show-ref", "--verify", "--quiet", `refs/heads/${candidate.branch}`]).status !== 1) fail("Candidate branch already exists or is unreadable.");
  if (definition.implementerId === definition.auditorId) fail("Implementer and auditor identities must differ.");
  if (stringList(definition.guarantees, "guarantees").length === 0) fail("Guarantees are empty.");

  if (requireCommitted) {
    if (requestedBase !== head) fail("Committed preparation base differs.");
    if (gitText(["status", "--porcelain=v1", "--untracked-files=all"]) !== "") fail("Preparation generation requires a clean source checkout.");
    for (const path of [DEFINITION_PATH, GENERATOR_PATH, proposalPath, sourceMapPath]) {
      const committed = treeEntry(head, path);
      if (committed === null || sha256(committed.bytes) !== sha256(readFileSync(repoPath(path)))) fail(`Committed packet file differs: ${path}.`);
    }
  }
  return { definition, sourceMap, head, tree: gitText(["rev-parse", `${head}^{tree}`]), payloadPaths: payloadBasis, sources };
}

function writeExclusive(path: string, value: unknown): void {
  writeFileSync(path, stableJson(value), { flag: "wx", mode: 0o644 });
  chmodSync(path, 0o644);
}

function generate(base: string): JsonRecord {
  const checked = verifyPacket(true, base);
  const definition = checked.definition;
  const candidate = object(definition.candidate, "candidate");
  const nonce = randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + Number(candidate.validitySeconds) * 1000).toISOString();
  const manifest = {
    schema: "protected-change-manifest@1",
    changeId: definition.changeId,
    repository: { root: candidate.root, baseCommit: base },
    proposal: object(definition.proposal, "proposal"),
    payloadPaths: checked.payloadPaths,
    controllerArtifacts: object(definition.controllerArtifacts, "controllerArtifacts"),
    implementerId: definition.implementerId,
    auditorId: definition.auditorId,
    requiredGateIds: definition.requiredGateIds,
    guarantees: definition.guarantees,
    candidateDigest: "",
    nonce,
    expiresAt,
    commitSubject: candidate.commitSubject,
  };
  manifest.candidateDigest = canonicalCandidateDigest(manifest as never);
  const outputRoot = repoPath(stringValue(candidate.privateOutputRoot, "privateOutputRoot"), true);
  mkdirSync(outputRoot, { recursive: true, mode: 0o700 });
  const runRoot = join(outputRoot, `${base}-${nonce}`);
  mkdirSync(runRoot, { mode: 0o700 });
  const manifestPath = join(runRoot, "manifest.json");
  writeExclusive(manifestPath, manifest);
  loadProtectedChangeManifest(manifestPath);
  const manifestLogical = relative(ROOT, manifestPath).split(sep).join("/");
  const preparation = {
    schema: "protected-change-preparation@1",
    manifest: { path: manifestLogical, sha256: sha256(readFileSync(manifestPath)) },
    sources: checked.sources,
  };
  const preparationPath = join(runRoot, "preparation.json");
  writeExclusive(preparationPath, preparation);
  const preparationLogical = relative(ROOT, preparationPath).split(sep).join("/");
  const receipt = {
    schema: "soverain/protected-change-preparation-generation-receipt@1",
    status: "generated-unexecuted",
    changeId: definition.changeId,
    baseCommit: base,
    baseTree: checked.tree,
    governanceAncestor: object(definition.requiredGovernanceAncestor, "requiredGovernanceAncestor").commit,
    proposal: definition.proposal,
    sourceMap: definition.sourceMap,
    payloadDigest: checked.sourceMap.payloadDigest,
    candidateDigest: manifest.candidateDigest,
    nonce,
    expiresAt,
    manifest: { path: manifestLogical, sha256: preparation.manifest.sha256 },
    preparation: { path: preparationLogical, sha256: sha256(readFileSync(preparationPath)) },
    payloadCount: checked.payloadPaths.length,
    auditStatus: "not-performed",
    linuxEvidenceStatus: "not-performed",
    controllerPreparationStatus: "not-invoked",
    generatedAt: new Date().toISOString(),
  };
  const receiptPath = join(runRoot, "generation-receipt.json");
  writeExclusive(receiptPath, receipt);
  return { ...receipt, generationReceipt: { path: relative(ROOT, receiptPath).split(sep).join("/"), sha256: sha256(readFileSync(receiptPath)) } };
}

function main(): void {
  const operation = process.argv[2] ?? "verify";
  if (operation === "verify" && process.argv.length === 3) {
    const checked = verifyPacket(false);
    process.stdout.write(stableJson({ schema: "soverain/protected-change-preparation-check@1", status: "ready-for-record-commit", head: checked.head, baseTree: checked.tree, payloadCount: checked.payloadPaths.length, payloadDigest: checked.sourceMap.payloadDigest, finalManifestGenerated: false }));
    return;
  }
  if (operation === "generate" && process.argv[3] === "--base" && process.argv.length === 5) {
    process.stdout.write(stableJson(generate(process.argv[4]!)));
    return;
  }
  fail("Usage: generate-preparation.ts verify | generate --base <committed-head>.");
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
