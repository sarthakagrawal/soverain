import { test, expect } from "bun:test";
import { mkdtemp, mkdir, writeFile, rename, unlink, symlink, rm, readFile, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { LocalCatalog, libraryView, type CatalogSnapshot } from "../src/catalog.ts";
import { EncryptedLocalState } from "../src/local-state.ts";

test("catalog includes hidden files, keeps identity across rename, removes deletion and exposes failures", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "trust-catalog-")));
  try {
    await mkdir(join(root, ".hidden"));
    await writeFile(join(root, ".hidden", "one.rn"), "#!renown/1.1\n# First\n{<élan ^evidence>}\n");
    await writeFile(join(root, "bad.rn"), "#!renown/99.0\n{<bad ^secret>}");
    await writeFile(join(root, "invalid-encoding.rn"), Buffer.from([0xff, 0xfe, 0xff]));
    await symlink(join(root, ".hidden"), join(root, "escape"));
    const key = randomBytes(32), state = new EncryptedLocalState(join(root, "cache"), key);
    const catalog = new LocalCatalog(`h-${"a".repeat(64)}`, { load: () => state.read<CatalogSnapshot>("catalog"), save: value => state.write("catalog", value) });
    const disks = [{ id: "root", path: root, label: "Computer", local: true, authorized: true }, { id: "network", path: "/unavailable/network", label: "Network", local: false, authorized: true }];
    const first = await catalog.scan(disks);
    expect(first.documents).toHaveLength(1);
    expect(first.issues.map(issue => issue.reason)).toEqual(expect.arrayContaining(["invalid-renown", "invalid-encoding", "symlink", "network-disk"]));
    const view = libraryView(first, "élan", ["evidence"]);
    expect(view.total).toBe(1); expect(view.clusters[0]?.tag).toBe("evidence");
    const encrypted = await readFile(join(root, "cache", "catalog.sealed"));
    expect(encrypted.toString()).not.toContain("élan");
    expect((await catalog.restore())?.documents[0]?.id).toBe(first.documents[0]?.id);
    await rename(join(root, ".hidden", "one.rn"), join(root, "renamed.rn"));
    expect((await catalog.scan(disks)).documents[0]?.id).toBe(first.documents[0]?.id);
    await unlink(join(root, "renamed.rn"));
    expect((await catalog.scan(disks)).documents).toHaveLength(0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("first discovery retains partial results when cancelled and completed catalogs stay usable during refresh", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "trust-partial-")));
  try {
    await Promise.all(Array.from({ length: 220 }, (_, id) => writeFile(join(root, `file-${id}.rn`), `{<Idea ${id} ^idea>}\n`)));
    let saved: CatalogSnapshot | null = null;
    const catalog = new LocalCatalog(`h-${"c".repeat(64)}`, { load: async () => saved, save: async snapshot => { saved = snapshot; } }), abort = new AbortController();
    const disks = [{ id: "local", label: "Local", path: root, local: true, authorized: true }];
    await expect(catalog.scan(disks, { signal: abort.signal, progress: count => { if (count === 200) abort.abort(); } })).rejects.toThrow();
    expect(catalog.snapshot?.complete).toBe(false); expect(catalog.snapshot?.documents).toHaveLength(200);
    expect((await catalog.restore())?.documents).toHaveLength(200);
    const complete = await catalog.scan(disks); expect(complete.documents).toHaveLength(220);
    expect(libraryView(complete, "", [], 99999).offset).toBe(200);
    const refreshAbort = new AbortController();
    await expect(catalog.scan(disks, { signal: refreshAbort.signal, progress: count => { if (count === 200) { expect(catalog.snapshot).toBe(complete); refreshAbort.abort(); } } })).rejects.toThrow();
    expect(catalog.snapshot).toBe(complete);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("both views use bounded pages and deterministic clusters over ten thousand documents", () => {
  const documents = Array.from({ length: 10000 }, (_, i) => ({ id: `doc-${i}`, disk: "disk", path: `/books/${i % 100}/doc-${i}.rn`, fileIdentity: String(i), title: `Document ${i}`, modifiedAt: "2026-09-08T12:00:00Z", projection: { schema: "trust-document-projection@1", resource: { houseId: `h-${"a".repeat(64)}`, kind: "documents", id: `doc-${i}` }, edition: "a".repeat(64), source: "", text: `Document ${i}`, passages: [{ written: [{ name: `topic-${i % 100}` }] }] } }));
  const catalog = { schema: "trust-local-catalog@1", house: `h-${"a".repeat(64)}`, scannedAt: "2026-09-08T12:00:00Z", documents, issues: [] } as unknown as CatalogSnapshot;
  const start = performance.now(), all = libraryView(catalog), narrowed = libraryView(catalog, "", ["topic-7"]);
  expect(all.total).toBe(10000); expect(all.items).toHaveLength(100); expect(all.clusters).toHaveLength(100);
  expect(narrowed.total).toBe(100); expect(all.clusters.every(cluster => cluster.sample.length <= 12)).toBe(true);
  expect(performance.now() - start).toBeLessThan(2000);
});

test("a real ten-thousand-file library scans, indexes, follows folders and refreshes edits without rewriting sources", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "trust-ten-thousand-")));
  try {
    const { DisclosedRenownIndex } = await import("../src/disclosed-index.ts"), { folderChildren } = await import("../src/catalog.ts");
    await Promise.all(Array.from({ length: 100 }, (_, n) => mkdir(join(root, `folder-${n}`))));
    for (let batch = 0; batch < 100; batch++) await Promise.all(Array.from({ length: 100 }, (_, n) => { const id = batch * 100 + n; return writeFile(join(root, `folder-${n}`, `note-${id}.rn`), `#!renown/1.1\n# Note ${id}\n{<A connected idea ^topic-${n}>}\n`); }));
    let saved: CatalogSnapshot | null = null;
    const catalog = new LocalCatalog(`h-${"b".repeat(64)}`, { load: async () => saved, save: async snapshot => { saved = snapshot; } });
    const disks = [{ id: "local", label: "Local", path: root, local: true, authorized: true }], first = await catalog.scan(disks);
    expect(first.documents).toHaveLength(10_000); expect(first.issues).toHaveLength(0);
    const view = libraryView(first), children = folderChildren(view.folders, root);
    expect(view.items).toHaveLength(100); expect(children).toHaveLength(100); expect(children.every(child => child.count === 100)).toBeTrue();
    const index = new DisclosedRenownIndex("trust://local/library");
    try { index.replace(first.documents.map(document => document.projection)); expect(index.select("^topic-7").size).toBe(100); } finally { index.close(); }
    const untouched = join(root, "folder-7/note-7.rn"), bytes = await readFile(untouched);
    const second = await catalog.scan(disks); expect(second.documents.find(document => document.path === untouched)?.projection).toBe(first.documents.find(document => document.path === untouched)?.projection);
    expect(await readFile(untouched)).toEqual(bytes);
    await writeFile(untouched, "#!renown/1.1\n{<A revised idea ^revision>}\n");
    const third = await catalog.scan(disks); expect(third.documents.find(document => document.path === untouched)?.id).toBe(first.documents.find(document => document.path === untouched)?.id);
    expect(libraryView(third, "", ["revision"]).total).toBe(1);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 120_000);
