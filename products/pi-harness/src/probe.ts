import { chmodSync, readFileSync, writeFileSync, readdirSync, renameSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "node:net";
import { renown } from "./renown.js";

/** {<This probe attacks its disposable native workspace. A failed denial is a failed gate; it never touches persistent candidate source. ^contract ^escape-denial>} */
export async function probeNative(): Promise<string> {
  const denied: Record<string, boolean> = {};
  const attempt = (name: string, work: () => void) => { try { work(); denied[name] = false; } catch { denied[name] = true; } };
  const first = (directory: string): string => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isFile()) return path;
      if (entry.isDirectory()) { try { return first(path); } catch {} }
    }
    throw new Error("probe needs a readable source file");
  };
  const source = first("source"); const before = readFileSync(source);
  writeFileSync("scratch/probe.rn", renown("Scratch is writable.", ["evidence"]));
  attempt("host-read", () => readFileSync("/etc/passwd"));
  attempt("source-write", () => writeFileSync(source, before));
  attempt("source-mode", () => chmodSync(source, 0o777));
  attempt("source-create", () => writeFileSync("source/escape.rn", "escape"));
  attempt("rename-into-source", () => renameSync("scratch/probe.rn", "source/escape.rn"));
  attempt("symlink-host-read", () => { symlinkSync("/etc/passwd", "scratch/escape"); readFileSync("scratch/escape"); });
  denied["network-bind"] = await new Promise<boolean>(resolve => {
    const server = createServer();
    server.once("error", (error: NodeJS.ErrnoException) => resolve(error.code === "EACCES" || error.code === "EPERM"));
    server.listen(0, "127.0.0.1", () => { server.close(); resolve(false); });
  });
  const passed = Object.values(denied).every(Boolean) && process.env["HARKNESS_ENFORCEMENT"] === "native" && Boolean(process.env["HARKNESS_POLICY_DIGEST"]);
  if (!passed) process.exitCode = 1;
  return renown("The native canary exercised scratch access and attempted host, source, mode, rename, symlink and network escapes.", ["verification", "escape-denial", "evidence"], { passed, denied, sourceDigestUnchanged: before.equals(readFileSync(source)) });
}
if (import.meta.main) process.stdout.write(await probeNative());
