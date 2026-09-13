import { constants } from "node:fs";
import { open, realpath, rename, unlink, lstat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import type { PublicArtifact, PublicArtifactStore } from "./publication.js";
import { canonicalJson, TrustError } from "./validation.js";

/** {<A public process receives only this separate released-artifact directory. No catalog key or private profile is needed to restore its public index. Mutations are used solely after the publisher's broker has released the exact artifact. ^contract ^public-store>} */
export class ReleasedArtifactStore implements PublicArtifactStore {
  constructor(private readonly directory: string, private readonly writable = false) {}
  async #root(): Promise<string> { const root = resolve(this.directory); if (await realpath(root) !== root) throw new TrustError("TRUST_PUBLIC_STORE_SYMLINK"); return root; }
  async revision(): Promise<string> {
    const file = join(await this.#root(), "publications.json");
    try { const stat = await lstat(file); if (!stat.isFile() || stat.isSymbolicLink()) throw new TrustError("TRUST_PUBLIC_STORE_INVALID"); return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`; }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return "absent"; throw error; }
  }
  async load(): Promise<readonly PublicArtifact[]> {
    const file = join(await this.#root(), "publications.json");
    try {
      const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try { const stat = await handle.stat(); if (!stat.isFile() || stat.size > 512_000_000 || await realpath(file) !== file) throw new TrustError("TRUST_PUBLIC_STORE_INVALID"); return JSON.parse(await handle.readFile("utf8")); } finally { await handle.close(); }
    } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
  }
  async replace(artifacts: readonly PublicArtifact[]): Promise<void> {
    if (!this.writable) throw new TrustError("TRUST_PUBLIC_STORE_READ_ONLY");
    const root = await this.#root(), temporary = join(root, `${randomUUID()}.pending`), body = canonicalJson(artifacts);
    if (Buffer.byteLength(body) > 512_000_000) throw new TrustError("TRUST_PUBLIC_STORE_FULL");
    const file = await open(temporary, "wx", 0o600);
    try {
      try { await file.writeFile(body); await file.sync(); } finally { await file.close(); }
      if (await this.#root() !== root) throw new TrustError("TRUST_PUBLIC_STORE_CHANGED");
      await rename(temporary, join(root, "publications.json"));
      const directory = await open(root, constants.O_RDONLY); try { await directory.sync(); } finally { await directory.close(); }
    } finally { await unlink(temporary).catch(error => { if (error.code !== "ENOENT") throw error; }); }
  }
}
