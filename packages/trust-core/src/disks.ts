import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { homedir, platform } from "node:os";
import { readFile, realpath, stat } from "node:fs/promises";
import type { AuthorizedDisk } from "./catalog.js";

const localTypes = new Set(["apfs", "hfs", "ext4", "ext3", "ext2", "btrfs", "xfs", "zfs", "vfat", "exfat", "ntfs", "fuseblk", "overlay"]);

/** {<Darwin SF_DATALESS is 0x40000000 in the installed macOS SDK sys/stat.h. Query metadata through stat before opening source; do not hydrate a cloud-provider placeholder to discover its contents. An unavailable metadata probe fails the file read. ^contract ^cloud-placeholder ^provenance>} */
export async function isLocalPlaceholder(path: string): Promise<boolean> {
  if (platform() !== "darwin") return false;
  const { stdout } = await promisify(execFile)("/usr/bin/stat", ["-f", "%f", path], { encoding: "utf8", timeout: 10_000, maxBuffer: 1024 });
  const flags = stdout.trim(); if (!/^\d+$/.test(flags)) throw new Error("TRUST_FILE_FLAGS_UNAVAILABLE");
  return (BigInt(flags) & 0x40000000n) !== 0n;
}

/** {<Previously observed mounts remain visible as unavailable when disconnected. Their paths are not probed or scanned merely because they appear in the saved inventory. ^contract ^disconnected-disk>} */
export function reconcileDisks(current: readonly AuthorizedDisk[], previous: readonly AuthorizedDisk[]): readonly AuthorizedDisk[] {
  return [...current.map(disk => ({ ...disk, available: disk.available !== false })), ...previous.filter(disk => !current.some(item => item.path === disk.path)).map(disk => ({ ...disk, authorized: false, available: false }))];
}
/** {<Mount inventory precedes discovery. Network, pseudo and unavailable mounts are visible as excluded locations; only local disks and the readable home root are scanned. Filesystem permission failures remain explicit. ^contract ^disk-discovery>} */
export async function localDiskInventory(excluded: readonly string[] = []): Promise<readonly AuthorizedDisk[]> {
  const mounts: { path: string; local: boolean }[] = [];
  if (platform() === "darwin") {
    const { stdout } = await promisify(execFile)("/sbin/mount", [], { encoding: "utf8", timeout: 10_000 });
    for (const line of stdout.split("\n")) { const match = / on (.+) \(([^,)]+)/.exec(line); if (match) mounts.push({ path: match[1]!, local: localTypes.has(match[2]!) }); }
  } else if (platform() === "linux") {
    for (const line of (await readFile("/proc/self/mountinfo", "utf8")).split("\n")) { const parts = line.split(" - "), fields = parts[0]?.split(" "), type = parts[1]?.split(" ")[0]; if (fields?.[4] && type) mounts.push({ path: fields[4].replace(/\\(\d{3})/g, (_all, octal: string) => String.fromCharCode(parseInt(octal, 8))), local: localTypes.has(type) }); }
  }
  const home = await realpath(homedir()), homeMount = [...mounts].sort((a, b) => b.path.length - a.path.length).find(mount => home === mount.path || home.startsWith(`${mount.path === "/" ? "" : mount.path}/`));
  mounts.unshift({ path: home, local: homeMount?.local ?? false });
  const result: AuthorizedDisk[] = [], seen = new Set<string>();
  for (const mount of mounts) {
    if (seen.has(mount.path)) continue; seen.add(mount.path);
    let path = mount.path, id = `mount:${path}`, authorized = false, available = false;
    try { path = await realpath(path); const info = await stat(path); id = `disk-${info.dev}`; available = info.isDirectory(); authorized = available && mount.local && !excluded.includes(id); } catch {}
    result.push({ id, path, label: path === home ? "Home" : path, local: mount.local, authorized, available });
  }
  return result;
}
