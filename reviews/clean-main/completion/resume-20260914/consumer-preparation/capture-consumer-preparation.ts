import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

/** {<Capture static consumer authority evidence without changing a consumer. ^contract>} */

type GitFile = {
  path: string;
  mode: string;
  blobOid: string;
  sha256: string;
  bytes: number;
  worktreeMatchesHead: boolean;
};

type Run = { status: number; stdout: string; stderr: string };

const repository = resolve(import.meta.dir, "../../../../..");
const publicRoot = resolve(repository, "reviews/clean-main/completion/resume-20260914/consumer-preparation");
const privateRoot = resolve(repository, ".soverain-dev/clean-main-completion/resume-20260914/consumer-preparation");
const aiRoot = "/Users/atlantic-01/dev/ai-skill-creation";
const mitaRoot = "/Users/atlantic-01/dev/mita";
const expectedRepository = "/Users/atlantic-01/dev/soverain2/.worktrees/clean-main";
const expectedHead = "52ad6ed060b60b123833e344356b45c25b39c578";
const startedAt = new Date().toISOString();

const aiEvidencePaths = [
  "package.json",
  "soverain.lock.json",
  "viewer/scripts/compile-corpus.ts",
  "viewer/scripts/verify-viewer.ts",
] as const;

const mitaProductPaths = [
  "packages/renown-bridge/src/bridge.test.ts",
  "packages/renown-bridge/src/definitions.ts",
  "packages/renown-bridge/src/documents.ts",
  "packages/renown-bridge/src/history.ts",
  "packages/renown-bridge/src/language-server.ts",
  "packages/renown-bridge/src/notes.ts",
  "packages/renown-bridge/src/operations.ts",
  "packages/renown-bridge/src/parity.ts",
  "src/bshown/corpus.ts",
  "src/bshown/rnd.ts",
] as const;

const mitaTypePaths = [
  "packages/memore-prototype/src/ports.ts",
  "packages/memore-prototype/src/soverain-types.ts",
  "packages/memore-prototype/src/types.ts",
] as const;

const mitaManifestPaths = [
  "package.json",
  "packages/memore-prototype/package.json",
  "packages/renown-bridge/package.json",
] as const;

const mitaEvidencePaths = ["bun.lock", ...mitaManifestPaths, ...mitaProductPaths, ...mitaTypePaths] as const;
const publicPackagePaths = [
  "packages/harkness-core/package.json",
  "packages/harkness-run/package.json",
  "packages/renown-core/package.json",
  "packages/renown-identity/package.json",
  "packages/renown-index/package.json",
  "packages/renown-lsp/package.json",
  "packages/renown-rnd/package.json",
  "packages/soverain-ir/package.json",
  "packages/soverain-kernel/package.json",
  "packages/soverain-sqlite/package.json",
  "packages/writ-core/package.json",
] as const;

function fail(message: string): never {
  throw new Error(message);
}

function sha256(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function inside(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(`${root}${sep}`);
}

function run(command: string, args: readonly string[], cwd: string): Run {
  const result = spawnSync(command, [...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    status: result.status ?? 128,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function git(root: string, args: readonly string[], allowed = [0]): Run {
  const result = run("git", [
    "--no-optional-locks",
    "-c", "core.fsmonitor=false",
    "-c", "diff.external=",
    "-c", "diff.textconv=",
    "-C", root,
    ...args,
  ], repository);
  if (!allowed.includes(result.status)) {
    fail(`git:${root}:${args.join(":")}:${String(result.status)}:${result.stderr.trim()}`);
  }
  return result;
}

function describeGitFile(root: string, path: string): GitFile {
  const absolute = resolve(root, path);
  if (!inside(realpathSync(root), realpathSync(absolute))) fail(`escaped:${absolute}`);
  const row = git(root, ["ls-files", "-s", "--", path]).stdout.trim();
  const match = /^(\d{6}) ([0-9a-f]{40,64}) 0\t(.+)$/u.exec(row);
  if (match === null || match[3] !== path) fail(`untracked-or-unmerged:${root}:${path}:${row}`);
  const bytes = readFileSync(absolute);
  const head = git(root, ["show", `HEAD:${path}`]).stdout;
  return {
    path,
    mode: match[1]!,
    blobOid: match[2]!,
    sha256: sha256(bytes),
    bytes: bytes.byteLength,
    worktreeMatchesHead: Buffer.from(head).equals(bytes),
  };
}

function state(root: string): unknown {
  const status = git(root, ["status", "--porcelain=v1", "--untracked-files=all"]).stdout
    .split("\n")
    .filter(Boolean);
  return {
    root,
    realRoot: realpathSync(root),
    head: git(root, ["rev-parse", "HEAD"]).stdout.trim(),
    branch: git(root, ["symbolic-ref", "--short", "HEAD"]).stdout.trim(),
    status,
  };
}

function exactLines(root: string, paths: readonly string[], pattern: RegExp): unknown[] {
  const rows: unknown[] = [];
  for (const path of paths) {
    const lines = readFileSync(resolve(root, path), "utf8").split("\n");
    for (let index = 0; index < lines.length; index++) {
      const text = lines[index]!;
      pattern.lastIndex = 0;
      if (pattern.test(text)) rows.push({ path, line: index + 1, text });
    }
  }
  return rows;
}

function jsonPointers(value: unknown, match: (value: string) => boolean, pointer = ""): unknown[] {
  if (typeof value === "string") return match(value) ? [{ pointer, value }] : [];
  if (Array.isArray(value)) return value.flatMap((entry, index) => jsonPointers(entry, match, `${pointer}/${String(index)}`));
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, entry]) =>
    jsonPointers(entry, match, `${pointer}/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`));
}

function copyPreimage(consumer: string, root: string, paths: readonly string[]): void {
  for (const path of paths) {
    const destination = resolve(privateRoot, "preimages", consumer, path);
    if (!inside(privateRoot, destination)) fail(`private-escape:${destination}`);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(resolve(root, path), destination);
  }
}

function candidateMitaManifest(path: string): string {
  const source = JSON.parse(readFileSync(resolve(mitaRoot, path), "utf8")) as Record<string, unknown>;
  if (path === "package.json") delete source.overrides;
  const dependencies = { ...(source.dependencies as Record<string, string> | undefined) };
  const peers = { ...(source.peerDependencies as Record<string, string> | undefined) };
  for (const [name, value] of Object.entries(dependencies)) {
    if (name.startsWith("@soverain/") && /^file:.*soverain2/u.test(value)) {
      delete dependencies[name];
      peers[name] = "*";
    }
  }
  source.dependencies = dependencies;
  source.peerDependencies = Object.fromEntries(Object.entries(peers).sort(([left], [right]) => left.localeCompare(right)));
  return `${JSON.stringify(source, null, 2)}\n`;
}

function writePatchFixture(consumer: "ai-skill-creation" | "mita"): { preimage: string; candidate: string; application: string } {
  const base = resolve(privateRoot, "patch-fixtures", consumer);
  const preimage = resolve(base, "preimage");
  const candidate = resolve(base, "candidate");
  const application = resolve(base, "application");
  mkdirSync(preimage, { recursive: true });
  mkdirSync(candidate, { recursive: true });
  mkdirSync(application, { recursive: true });
  if (consumer === "ai-skill-creation") {
    for (const target of [preimage, application]) {
      copyFileSync(resolve(aiRoot, "soverain.lock.json"), resolve(target, "soverain.lock.json"));
    }
  } else {
    for (const path of ["bun.lock", ...mitaManifestPaths]) {
      for (const target of [preimage, application]) {
        const destination = resolve(target, path);
        mkdirSync(dirname(destination), { recursive: true });
        copyFileSync(resolve(mitaRoot, path), destination);
      }
    }
    for (const path of mitaManifestPaths) {
      const destination = resolve(candidate, path);
      mkdirSync(dirname(destination), { recursive: true });
      writeFileSync(destination, candidateMitaManifest(path), "utf8");
    }
  }
  return { preimage, candidate, application };
}

function createPatch(fixture: { preimage: string; candidate: string }, output: string): string {
  const preimageRelative = relative(repository, fixture.preimage);
  const candidateRelative = relative(repository, fixture.candidate);
  const result = run("git", [
    "diff", "--no-index", "--binary", "--src-prefix=a/", "--dst-prefix=b/",
    preimageRelative, candidateRelative,
  ], repository);
  if (result.status !== 1) fail(`candidate-diff:${output}:${String(result.status)}:${result.stderr}`);
  let patch = result.stdout;
  for (const [from, to] of [
    [`a/${preimageRelative}/`, "a/"],
    [`b/${preimageRelative}/`, "b/"],
    [`a/${candidateRelative}/`, "a/"],
    [`b/${candidateRelative}/`, "b/"],
  ] as const) patch = patch.replaceAll(from, to);
  writeFileSync(output, patch, "utf8");
  return patch;
}

function applyReviewPatch(application: string, patchPath: string): unknown {
  const check = run("patch", ["-E", "-p1", "--dry-run", "-i", patchPath], application);
  if (check.status !== 0) fail(`patch-check:${patchPath}:${check.stderr}`);
  const apply = run("patch", ["-E", "-p1", "-i", patchPath], application);
  if (apply.status !== 0) fail(`patch-apply:${patchPath}:${apply.stderr}`);
  return { checkStatus: check.status, applyStatus: apply.status };
}

function treeFiles(root: string, paths: readonly string[]): unknown[] {
  return paths.map((path) => {
    const absolute = resolve(root, path);
    if (!existsSync(absolute)) return { path, operation: "delete" };
    const bytes = readFileSync(absolute);
    return {
      path,
      operation: "write",
      mode: (lstatSync(absolute).mode & 0o111) === 0 ? "100644" : "100755",
      sha256: sha256(bytes),
      bytes: bytes.byteLength,
    };
  });
}

if (realpathSync(repository) !== expectedRepository) fail(`wrong-repository:${repository}`);
if (git(repository, ["rev-parse", "HEAD"]).stdout.trim() !== expectedHead) fail("wrong-head");
mkdirSync(publicRoot, { recursive: true });
mkdirSync(privateRoot, { recursive: true });

const aiState = state(aiRoot);
const mitaState = state(mitaRoot);
const aiFiles = aiEvidencePaths.map((path) => describeGitFile(aiRoot, path));
const mitaFiles = mitaEvidencePaths.map((path) => describeGitFile(mitaRoot, path));
copyPreimage("ai-skill-creation", aiRoot, aiEvidencePaths);
copyPreimage("mita", mitaRoot, mitaEvidencePaths);

const aiLock = JSON.parse(readFileSync(resolve(aiRoot, "soverain.lock.json"), "utf8")) as {
  revision: string;
  root: string;
  exports: Record<string, string>;
};
const aiDistDigests = Object.entries(aiLock.exports).map(([name, pinnedSha256]) => {
  const path = `packages/${name}/dist/index.js`;
  const bytes = readFileSync(resolve(repository, path));
  return { name, path, pinnedSha256, authoritySha256: sha256(bytes), matches: pinnedSha256 === sha256(bytes) };
});
const aiLockLines = exactLines(aiRoot, ["soverain.lock.json"], /"(?:revision|root|integration)"/u);
const aiSourceLines = exactLines(
  aiRoot,
  ["viewer/scripts/compile-corpus.ts", "viewer/scripts/verify-viewer.ts"],
  /SOVERAIN_LOCK|SOVERAIN2_ROOT|soverainRevision|fe7c7499/u,
);

const mitaFileDependencies = mitaManifestPaths.flatMap((path) => {
  const value = JSON.parse(readFileSync(resolve(mitaRoot, path), "utf8"));
  return jsonPointers(value, (entry) => /^file:.*soverain2/u.test(entry)).map((row) => ({ path, ...row as object }));
});
const mitaProductReferences = exactLines(
  mitaRoot,
  mitaProductPaths,
  /soverain2\/products\/renown-vscode\/(?:src|dist)|soverain2\/products\/renown-vscode\/package\.json/u,
);
const mitaLockReferences = exactLines(mitaRoot, ["bun.lock"], /@soverain\/.*file:.*soverain2/u);

const moduleLinks = [
  "harkness-core",
  "renown-core",
  "renown-identity",
  "renown-index",
  "renown-lsp",
  "soverain-ir",
  "soverain-kernel",
  "soverain-sqlite",
].map((name) => {
  const link = resolve(mitaRoot, "node_modules/@soverain", name);
  const canonical = resolve(repository, "packages", name);
  const resolved = realpathSync(link);
  const resolvedStat = statSync(resolved);
  const canonicalStat = statSync(canonical);
  const installedManifest = readFileSync(resolve(resolved, "package.json"));
  const canonicalManifest = readFileSync(resolve(canonical, "package.json"));
  return {
    package: `@soverain/${name}`,
    link,
    linkTarget: readlinkSync(link),
    resolved,
    resolvedInsideMita: inside(realpathSync(mitaRoot), resolved),
    resolvedInsideSoverain2Root: inside(realpathSync(repository), resolved),
    sameDirectoryIdentity: resolvedStat.dev === canonicalStat.dev && resolvedStat.ino === canonicalStat.ino,
    installedManifestSha256: sha256(installedManifest),
    canonicalManifestSha256: sha256(canonicalManifest),
    manifestBytesMatch: installedManifest.equals(canonicalManifest),
  };
});

const publicPackages = publicPackagePaths.map((path) => {
  const bytes = readFileSync(resolve(repository, path));
  const value = JSON.parse(bytes.toString("utf8")) as { name: string; exports?: unknown };
  return { path, name: value.name, exports: value.exports ?? null, sha256: sha256(bytes) };
});
const localTypeSearch = run("rg", [
  "-n", "--no-heading",
  String.raw`bshown\.(mem|moir|memoir|renown-envelope)/1|\b(MemV1|MoirV1|MemoirV1|RenownEnvelopeV1|BshownDigest|BshownActorId)\b`,
  "packages", "-g", "*.ts", "-g", "*.json", "-g", "*.rn",
], repository);
if (![0, 1].includes(localTypeSearch.status)) fail(`type-search:${String(localTypeSearch.status)}`);

const aiFixture = writePatchFixture("ai-skill-creation");
const mitaFixture = writePatchFixture("mita");
const aiPatchPath = resolve(publicRoot, "ai-skill-creation-remove-authority-lock.patch");
const mitaPatchPath = resolve(publicRoot, "mita-remove-file-authority.patch");
const aiPatch = createPatch(aiFixture, aiPatchPath);
const mitaPatch = createPatch(mitaFixture, mitaPatchPath);
const aiApplication = applyReviewPatch(aiFixture.application, aiPatchPath);
const mitaApplication = applyReviewPatch(mitaFixture.application, mitaPatchPath);

for (const path of mitaManifestPaths) JSON.parse(readFileSync(resolve(mitaFixture.application, path), "utf8"));
if (existsSync(resolve(aiFixture.application, "soverain.lock.json"))) fail("ai-lock-survived");
if (existsSync(resolve(mitaFixture.application, "bun.lock"))) fail("mita-lock-survived");

const candidate = {
  aiSkillCreation: {
    paths: treeFiles(aiFixture.application, ["soverain.lock.json"]),
    patch: { path: relative(repository, aiPatchPath), sha256: sha256(aiPatch), bytes: Buffer.byteLength(aiPatch) },
    fixture: aiApplication,
    applicability: "review-fragment-source-migration-required",
  },
  mita: {
    paths: treeFiles(mitaFixture.application, ["bun.lock", ...mitaManifestPaths]),
    patch: { path: relative(repository, mitaPatchPath), sha256: sha256(mitaPatch), bytes: Buffer.byteLength(mitaPatch) },
    fixture: mitaApplication,
    applicability: "review-fragment-fleet-resolver-required",
  },
};

const evidence = {
  schema: "soverain/consumer-preparation-external-state@1",
  capturedAtStart: startedAt,
  capturedAtEnd: new Date().toISOString(),
  scopeCommit: expectedHead,
  consumers: {
    aiSkillCreation: {
      state: aiState,
      files: aiFiles,
      lock: { revision: aiLock.revision, root: aiLock.root, exports: aiLock.exports },
      lockLines: aiLockLines,
      sourceLines: aiSourceLines,
      distDigests: aiDistDigests,
    },
    mita: {
      state: mitaState,
      files: mitaFiles,
      fileDependencies: mitaFileDependencies,
      lockReferences: mitaLockReferences,
      productReferences: mitaProductReferences,
      materializedModules: moduleLinks,
      localTypeSearch: {
        root: "packages",
        pattern: String.raw`bshown\.(mem|moir|memoir|renown-envelope)/1|\b(MemV1|MoirV1|MemoirV1|RenownEnvelopeV1|BshownDigest|BshownActorId)\b`,
        status: localTypeSearch.status,
        rows: localTypeSearch.stdout.split("\n").filter(Boolean),
      },
    },
  },
  canonical: { publicPackages },
  candidate,
};
writeFileSync(resolve(privateRoot, "external-state.json"), `${JSON.stringify(evidence, null, 2)}\n`, "utf8");

const publicInventory = {
  schema: "soverain/consumer-preparation-inventory@1",
  capturedAtStart: evidence.capturedAtStart,
  capturedAtEnd: evidence.capturedAtEnd,
  scope: "consumer-compatibility-preparation-1/r03c",
  scopeCommit: expectedHead,
  authorityRoot: repository,
  sources: {
    scope: {
      path: "scopes/clean-main/consumer-compatibility-preparation-20260914.rn",
      sha256: "2a8463a2137c0e9a842713e336f06649714464cab5d1c5eb95d49d07473aac86",
    },
    compatibilitySnapshot: {
      path: ".soverain-dev/clean-main-completion/protection/fleet-compatibility-snapshot.json",
      sha256: sha256(readFileSync(resolve(repository, ".soverain-dev/clean-main-completion/protection/fleet-compatibility-snapshot.json"))),
    },
    linuxRoute: {
      path: "reviews/clean-main/completion/protection/linux-consumer-compatibility-route.rn",
      sha256: sha256(readFileSync(resolve(repository, "reviews/clean-main/completion/protection/linux-consumer-compatibility-route.rn"))),
    },
    externalState: {
      path: ".soverain-dev/clean-main-completion/resume-20260914/consumer-preparation/external-state.json",
      sha256: sha256(`${JSON.stringify(evidence, null, 2)}\n`),
    },
  },
  consumers: {
    aiSkillCreation: {
      state: aiState,
      preimages: aiFiles,
      findings: {
        authorityPinLines: [3, 14],
        pinnedRevision: aiLock.revision,
        configuredRoot: aiLock.root,
        pinnedExportCount: Object.keys(aiLock.exports).length,
        currentExportDigestMismatchCount: aiDistDigests.filter((row) => !row.matches).length,
        compilerDependencyPaths: ["viewer/scripts/compile-corpus.ts", "viewer/scripts/verify-viewer.ts"],
        lockLines: aiLockLines,
        sourceLines: aiSourceLines,
        distDigests: aiDistDigests,
      },
      candidate: candidate.aiSkillCreation,
      stateAfterCandidate: "non-applicable-review-fragment",
    },
    mita: {
      state: mitaState,
      preimages: mitaFiles,
      findings: {
        fileDependencyCount: mitaFileDependencies.length,
        fileDependencyManifestCount: mitaManifestPaths.length,
        lockReferenceLineCount: mitaLockReferences.length,
        productReferenceLineCount: mitaProductReferences.length,
        productReferencePathCount: new Set(mitaProductReferences.map((row: any) => row.path)).size,
        materializedModuleCount: moduleLinks.length,
        materializedInsideMitaCount: moduleLinks.filter((row) => row.resolvedInsideMita).length,
        localCanonicalTypeReplicaStatus: localTypeSearch.status === 1 ? "not-demonstrated" : "needs-review",
        localTypeBoundaryEvidence: {
          canonicalSearchPattern: String.raw`bshown\.(mem|moir|memoir|renown-envelope)/1|\b(MemV1|MoirV1|MemoirV1|RenownEnvelopeV1|BshownDigest|BshownActorId)\b`,
          canonicalSearchStatus: localTypeSearch.status,
          canonicalSearchRows: localTypeSearch.stdout.split("\n").filter(Boolean),
          publicReexportPath: "packages/memore-prototype/src/soverain-types.ts",
          publicReexportPackages: ["@soverain/renown-core", "@soverain/harkness-core"],
          domainSchemaPath: "packages/memore-prototype/src/types.ts",
          domainSchemaLiterals: ["bshown.mem/1", "bshown.moir/1", "bshown.memoir/1", "bshown.renown-envelope/1"],
          domainPortPath: "packages/memore-prototype/src/ports.ts",
        },
      },
      fileDependencies: mitaFileDependencies,
      productReferences: mitaProductReferences,
      materializedModules: moduleLinks,
      candidate: candidate.mita,
      stateAfterCandidate: "non-applicable-review-fragment",
    },
  },
  canonical: { publicPackages },
  decisions: {
    fleetResolverContract: "missing-required-before-application",
    mitaProductBoundary: "missing-required-before-compatibility-pass",
    mitaLocalCanonicalTypeReplica: "not-demonstrated-by-current-bytes",
  },
  repairBrief: {
    aiSkillCreation: {
      fragmentApplicable: false,
      exactSourcePaths: ["viewer/scripts/compile-corpus.ts", "viewer/scripts/verify-viewer.ts"],
      requiredChanges: [
        "require-SOVERAIN2_ROOT",
        "resolve-public-package-exports",
        "remove-consumer-revision-and-export-digest-pins",
        "derive-reported-revision-from-selected-authority",
        "retain-catalog-authority-identity",
        "retain-cross-runtime-verification",
      ],
      receiptDependency: "fleet-selected-tree-and-public-export-binding",
    },
    mita: {
      fragmentApplicable: false,
      manifestPaths: [...mitaManifestPaths],
      generatedPath: "bun.lock",
      resolverDependency: "fleet-SOVERAIN2_ROOT-package-binding",
      sourcePathCount: new Set(mitaProductReferences.map((row: any) => row.path)).size,
      publicBoundaryDependencies: ["renown-lsp-child-entry", "host-neutral-renown-workbench", "clean-renown-rnd-root-export", "fleet-parity-receipt"],
    },
  },
  execution: {
    externalConsumerCommandsRun: 0,
    externalConsumerFilesWritten: 0,
    externalGitMutations: 0,
    fixturePatchChecks: 2,
    fixturePatchApplications: 2,
    passingCompatibilityReceipt: false,
  },
};
writeFileSync(resolve(publicRoot, "consumer-preparation-inventory.json"), `${JSON.stringify(publicInventory, null, 2)}\n`, "utf8");

process.stdout.write(`${JSON.stringify({
  ok: true,
  inventory: relative(repository, resolve(publicRoot, "consumer-preparation-inventory.json")),
  aiPatch: candidate.aiSkillCreation.patch,
  mitaPatch: candidate.mita.patch,
  counts: {
    aiPinnedExports: Object.keys(aiLock.exports).length,
    aiMismatchedExports: aiDistDigests.filter((row) => !row.matches).length,
    mitaFileDependencies: mitaFileDependencies.length,
    mitaLockReferenceLines: mitaLockReferences.length,
    mitaProductReferenceLines: mitaProductReferences.length,
    mitaProductReferencePaths: new Set(mitaProductReferences.map((row: any) => row.path)).size,
    mitaMaterializedModules: moduleLinks.length,
  },
}, null, 2)}\n`);
