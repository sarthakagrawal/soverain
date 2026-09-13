import { Subprocess } from "resource://gre/modules/Subprocess.sys.mjs";
import { PrivateBrowsingUtils } from "resource://gre/modules/PrivateBrowsingUtils.sys.mjs";
import { AboutNewTab } from "resource:///modules/AboutNewTab.sys.mjs";

const privateHosts = new WeakMap();
let profileHost = null;

async function key(privateMode) {
  if (privateMode) return crypto.getRandomValues(new Uint8Array(32));
  const label = "Wholenest Sovereign Mesh", path = PathUtils.join(PathUtils.profileDir, "wholenest-trust.key");
  const store = Cc["@mozilla.org/security/oskeystore;1"].getService(Ci.nsIOSKeyStore);
  if (!await store.asyncSecretAvailable(label)) await store.asyncGenerateSecret(label);
  if (await IOUtils.exists(path)) return new Uint8Array(await store.asyncDecryptBytes(label, await IOUtils.readUTF8(path)));
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  await IOUtils.writeUTF8(path, await store.asyncEncryptBytes(label, bytes), { tmpPath: `${path}.tmp` });
  return bytes;
}

class MeshHost {
  #process = null;
  #pending = new Map();
  #ready = null;
  constructor(privateMode) { this.privateMode = privateMode; }
  async start() {
    if (this.#ready) return this.#ready;
    this.#ready = this.#start();
    try { return await this.#ready; } catch (error) { this.#ready = null; this.close(); throw error; }
  }
  async #start() {
    const root = Services.env.get("SOVERAIN2_ROOT"), node = Services.env.get("SOVERAIN2_NODE");
    if (!root || !PathUtils.isAbsolute(root) || !node || !PathUtils.isAbsolute(node)) throw new Error("Choose the canonical Soverain runtime before opening the mesh library.");
    const program = `import { createRequire } from 'node:module'; import { realpathSync } from 'node:fs'; import { resolve, sep } from 'node:path'; const root=realpathSync(process.env.SOVERAIN2_ROOT); const require=createRequire(resolve(root,'package.json')); const load=async name=>{const entry=require.resolve(name);if(!realpathSync(entry).startsWith(root+sep))throw new Error('SOVERAIN_AUTHORITY_ESCAPE');return import(entry)}; const [trust,chromatic]=await Promise.all([load('@soverain/trust-core'),load('@soverain/chromatic')]); await trust.runNativeMeshHost(chromatic.DEFAULT_READING_HUE,trust.createMeshWillAdapter(),trust.openMeshWillAdapter);`;
    this.#process = await Subprocess.call({ command: node, arguments: ["--input-type=module", "--eval", program], environment: { SOVERAIN2_ROOT: root }, environmentAppend: true, stderr: "pipe" });
    void this.#read(this.#process);
    void this.#process.stderr.readString().catch(() => {});
    const directory = PathUtils.join(PathUtils.profileDir, "trust-state");
    if (!this.privateMode) await IOUtils.makeDirectory(directory, { permissions: 0o700 });
    const bytes = await key(this.privateMode); let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte);
    const initialized = await this.#send({ method: "initialize", directory: this.privateMode ? PathUtils.profileDir : directory, key: btoa(binary), private: this.privateMode });
    bytes.fill(0); return initialized;
  }
  async #read(process) {
    let buffer = "";
    try {
      for (;;) {
        const chunk = await process.stdout.readString(); if (!chunk) throw new Error("The local knowledge service stopped."); buffer += chunk;
        if (buffer.length > 32_000_000) throw new Error("The local knowledge response is too large.");
        for (;;) { const end = buffer.indexOf("\n"); if (end < 0) break; const frame = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1); const pending = this.#pending.get(frame.id); if (!pending) continue; this.#pending.delete(frame.id); if (frame.ok) pending.resolve(frame.value); else pending.reject(new Error(frame.error)); }
      }
    } catch (error) { if (process !== this.#process) return; for (const pending of this.#pending.values()) pending.reject(error); this.#pending.clear(); this.#ready = null; this.close(); }
  }
  #send(frame) {
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => { this.#pending.set(id, { resolve, reject }); this.#process.stdin.write(JSON.stringify({ ...frame, id }) + "\n").catch(error => { this.#pending.delete(id); reject(error); }); });
  }
  async request(request) { await this.start(); return this.#send({ request }); }
  close() { this.#process?.kill(); this.#process = null; }
}

/** {<Only browser chrome receives this bridge. The content process gets no file paths, native session key, filesystem methods or callable broker. A Trust page uses a null principal and cannot invoke this service. ^invariant ^native-authority>} */
export const WholenestMesh = Object.freeze({
  async request(window, input) {
    const privateMode = PrivateBrowsingUtils.isWindowPrivate(window);
    let host;
    if (privateMode) { host = privateHosts.get(window); if (!host) { host = new MeshHost(true); privateHosts.set(window, host); window.addEventListener("unload", () => host.close(), { once: true }); } }
    else { profileHost ??= new MeshHost(false); host = profileHost; }
    const result = await host.request(input);
    if (input.method === "settings" && input.settings && !privateMode) {
      Services.prefs.setStringPref("browser.startup.homepage", result.settings.home);
      Services.prefs.setStringPref("wholenest.mesh.newTab", result.settings.newTab);
      AboutNewTab.newTabURL = result.settings.newTab;
    }
    return result;
  },
});
