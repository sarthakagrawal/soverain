import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";

import {
  SOURCE_CACHE_DIRECTORY,
  attestCorpus,
  cachePathFor,
} from "../../../engineering/x10-quote-attestation/packages/dialectic-core/src/attest.ts";

type Probe = Record<string, unknown>;

const run = mkdtempSync(join(import.meta.dir, "containment-run-"));

function corpus(name: string, sources: Record<string, { readonly url: string; readonly text: string }>): {
  readonly root: string;
  readonly manifest: string;
} {
  const root = join(run, name, "corpus");
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "fixture.rn"), "#!renown/1.1\n# fixture\n\n{<fixture>}\n", "utf8");
  const manifest = join(run, name, "manifest.json");
  writeFileSync(manifest, JSON.stringify({ schema: "dialectic/source-manifest@1", sources }), "utf8");
  return { root, manifest };
}

function rejection(action: () => unknown): string | null {
  try {
    action();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function inside(root: string, candidate: string): boolean {
  const rel = relative(realpathSync(root), realpathSync(candidate));
  return rel === "" || (!rel.startsWith(".." + sep) && rel !== "..");
}

const probes: Probe[] = [];

try {
  {
    const fixture = corpus("manifest-id", {
      "../outside": { url: "https://example.test/separator", text: "separator bytes" },
      "..": { url: "https://example.test/dot", text: "dot bytes" },
    });
    const result = attestCorpus(fixture.root, fixture.manifest);
    const cacheRoot = join(fixture.root, SOURCE_CACHE_DIRECTORY);
    const separator = cachePathFor(fixture.root, "../outside");
    const dot = cachePathFor(fixture.root, "..");
    probes.push({
      clause: "manifest-id-separator-and-dot",
      outcome: "wrote-encoded-names",
      ok: result.ok,
      cacheRoot,
      files: readdirSync(cacheRoot).sort(),
      separator,
      separatorInside: inside(cacheRoot, separator),
      separatorBytes: readFileSync(separator, "utf8"),
      dot,
      dotInside: inside(cacheRoot, dot),
      dotBytes: readFileSync(dot, "utf8"),
      parentOutsideExists: existsSync(join(dirname(fixture.root), "outside.txt")),
    });
  }

  {
    const fixture = corpus("ancestor-symlink", {
      "source-one": { url: "https://example.test/source-one", text: "replacement bytes" },
    });
    const outside = join(run, "ancestor-symlink", "outside");
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, "sentinel.txt"), "outside bytes", "utf8");
    symlinkSync(outside, join(fixture.root, ".dialectic"), "dir");
    const error = rejection(() => attestCorpus(fixture.root, fixture.manifest));
    probes.push({
      clause: "symlinked-cache-ancestor",
      outcome: "rejected-before-writing",
      error,
      outsideEntries: readdirSync(outside).sort(),
      sentinelBytes: readFileSync(join(outside, "sentinel.txt"), "utf8"),
    });
  }

  {
    const fixture = corpus("leaf-symlink", {
      "source-one": { url: "https://example.test/source-one", text: "replacement bytes" },
    });
    const outside = join(run, "leaf-symlink", "outside");
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, "sentinel.txt"), "outside bytes", "utf8");
    mkdirSync(join(fixture.root, SOURCE_CACHE_DIRECTORY), { recursive: true });
    const destination = cachePathFor(fixture.root, "source-one");
    symlinkSync(outside, destination, "dir");
    const error = rejection(() => attestCorpus(fixture.root, fixture.manifest));
    probes.push({
      clause: "symlinked-cache-leaf",
      outcome: "rejected-before-writing",
      error,
      leafIsSymlink: lstatSync(destination).isSymbolicLink(),
      outsideEntries: readdirSync(outside).sort(),
      sentinelBytes: readFileSync(join(outside, "sentinel.txt"), "utf8"),
    });
  }

  {
    const fixture = corpus("hard-link", {
      "source-one": { url: "https://example.test/source-one", text: "replacement bytes" },
    });
    const outside = join(run, "hard-link", "outside.txt");
    writeFileSync(outside, "outside bytes", "utf8");
    mkdirSync(join(fixture.root, SOURCE_CACHE_DIRECTORY), { recursive: true });
    const destination = cachePathFor(fixture.root, "source-one");
    linkSync(outside, destination);
    const error = rejection(() => attestCorpus(fixture.root, fixture.manifest));
    probes.push({
      clause: "hard-linked-cache-leaf",
      outcome: "rejected-before-writing",
      error,
      outsideBytes: readFileSync(outside, "utf8"),
      destinationBytes: readFileSync(destination, "utf8"),
      linkCount: lstatSync(destination).nlink,
    });
  }

  {
    const fixture = corpus("normal-write", {
      "source-one": { url: "https://example.test/source-one", text: "replacement bytes" },
    });
    mkdirSync(join(fixture.root, SOURCE_CACHE_DIRECTORY), { recursive: true });
    const destination = cachePathFor(fixture.root, "source-one");
    writeFileSync(destination, "old bytes", "utf8");
    const oldInode = statSync(destination).ino;
    const result = attestCorpus(fixture.root, fixture.manifest);
    const cacheRoot = join(fixture.root, SOURCE_CACHE_DIRECTORY);
    probes.push({
      clause: "normal-atomic-write",
      outcome: "wrote",
      ok: result.ok,
      destination,
      destinationInside: inside(cacheRoot, destination),
      destinationBytes: readFileSync(destination, "utf8"),
      inodeReplaced: statSync(destination).ino !== oldInode,
      sameFilesystem: statSync(cacheRoot).dev === statSync(destination).dev,
      cacheEntries: readdirSync(cacheRoot).sort(),
    });
  }

  process.stdout.write(JSON.stringify({ run, probes }, null, 2) + "\n");
} finally {
  rmSync(run, { recursive: true, force: true });
}
