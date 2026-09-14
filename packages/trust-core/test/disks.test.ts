import { expect, test } from "bun:test";
import { mkdtemp, writeFile, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { isLocalPlaceholder, reconcileDisks } from "../src/disks.ts";
import { LocalCatalog } from "../src/catalog.ts";
import { NativeMeshService } from "../src/native-service.ts";
import { EncryptedLocalState } from "../src/local-state.ts";
import { DEFAULT_READING_HUE } from "../../chromatic/src/reading.ts";

test("cloud-only files and disconnected mounts never enter the readable catalog", async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "trust-disk-")));
  try {
    const file = join(directory, "cloud.rn"); await writeFile(file, "{<Cloud source ^private>}\n");
    expect(await isLocalPlaceholder(file)).toBe(false);
    const disk = { id: "local", path: directory, label: "Local", local: true, authorized: true };
    const catalog = new LocalCatalog(`h-${"a".repeat(64)}`, { load: async () => null, save: async () => {} });
    const checked: string[] = [];
    const snapshot = await catalog.scan([disk], { unavailable: async path => { checked.push(path); return true; } });
    expect(checked).toEqual([file]); expect(snapshot.documents).toHaveLength(0);
    expect(snapshot.issues).toEqual([{ path: file, reason: "placeholder-or-sparse" }]);
    const disconnected = reconcileDisks([], [disk]);
    expect(disconnected).toEqual([{ ...disk, authorized: false, available: false }]);
    expect((await catalog.scan(disconnected)).issues).toEqual([{ path: directory, reason: "unavailable" }]);
    expect(reconcileDisks([disk], disconnected)).toEqual([{ ...disk, available: true }]);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("the native host remembers disconnected disks after restart without reopening their paths", async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "trust-disk-state-"))), key = randomBytes(32);
  const state = new EncryptedLocalState(join(directory, "state"), key); let service: NativeMeshService | null = null;
  try {
    const disk = { id: "external", path: join(directory, "not-mounted"), label: "My archive", local: true, authorized: true };
    service = await NativeMeshService.create({ state, key, disks: async () => [disk], hueSource: DEFAULT_READING_HUE });
    expect((await service.handle({ method: "settings" })).disks?.[0]?.label).toBe("My archive");
    await service.close();
    service = await NativeMeshService.create({ state, key, disks: async () => [], hueSource: DEFAULT_READING_HUE });
    expect((await service.handle({ method: "settings" })).disks).toEqual([{ ...disk, authorized: false, available: false }]);
  } finally { await service?.close(); state.close(); await rm(directory, { recursive: true, force: true }); }
});
