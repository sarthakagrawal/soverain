import { fstatSync, lstatSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, sep } from "node:path";

export interface SystemdSocketExpectation {
  readonly name: string;
  readonly path: string;
  readonly clientUid: number;
}
const NAME = /^[a-z][a-z0-9-]{0,63}$/u;

function safeRuntimePath(path: string): boolean {
  if (!isAbsolute(path) || !path.startsWith("/run/renown/") || /[\0\r\n]/u.test(path)) return false;
  const child = relative("/run/renown", path).split(sep).join("/");
  return child !== "" && child !== ".." && !child.startsWith("../")
    && child.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

export class ValidatedSystemdListener {
  #claimed = false;

  private constructor(readonly name: string, readonly path: string, private readonly descriptor: number) {
    Object.freeze(this);
  }

  static claim(expectations: readonly SystemdSocketExpectation[]): readonly ValidatedSystemdListener[] {
    if (process.platform !== "linux" || process.ppid !== 1 || expectations.length === 0 || expectations.length > 8) {
      throw new Error("secure IPC requires a bounded Linux systemd service");
    }
    const serviceUid = typeof process.getuid === "function" ? process.getuid() : -1;
    if (serviceUid <= 0) throw new Error("secure IPC daemon must use a dedicated non-root UID");
    const listenPid = Number(process.env["LISTEN_PID"] ?? "");
    const listenFds = Number(process.env["LISTEN_FDS"] ?? "");
    const names = (process.env["LISTEN_FDNAMES"] ?? "").split(":");
    if (listenPid !== process.pid || listenFds !== expectations.length || names.length !== expectations.length
      || new Set(names).size !== names.length || new Set(expectations.map((item) => item.name)).size !== expectations.length) {
      throw new Error("systemd descriptor inventory does not exactly match the certified service contract");
    }
    const byName = new Map(expectations.map((item) => [item.name, item] as const));
    const listeners = names.map((name, index) => {
      const expected = byName.get(name);
      if (expected === undefined || !NAME.test(expected.name) || !safeRuntimePath(expected.path)
        || !Number.isSafeInteger(expected.clientUid) || expected.clientUid <= 0 || expected.clientUid === serviceUid) {
        throw new Error("systemd listener expectation is invalid or does not separate service and client UIDs");
      }
      const fd = 3 + index;
      const descriptor = fstatSync(fd);
      const path = lstatSync(expected.path);
      const parentPath = dirname(expected.path);
      const parent = lstatSync(parentPath);
      if (!descriptor.isSocket() || !path.isSocket() || path.isSymbolicLink() || descriptor.dev !== path.dev || descriptor.ino !== path.ino
        || (path.mode & 0o777) !== 0o600 || path.uid !== expected.clientUid
        || !parent.isDirectory() || parent.isSymbolicLink() || parent.uid !== 0 || (parent.mode & 0o022) !== 0
        || realpathSync(parentPath) !== parentPath) {
        throw new Error("systemd listener is not the exact root-directory-protected client-owned 0600 socket");
      }
      return new ValidatedSystemdListener(expected.name, expected.path, fd);
    });
    delete process.env["LISTEN_PID"];
    delete process.env["LISTEN_FDS"];
    delete process.env["LISTEN_FDNAMES"];
    return Object.freeze(listeners);
  }

  takeDescriptor(): number {
    if (this.#claimed) throw new Error("validated systemd listener descriptor was already claimed");
    this.#claimed = true;
    return this.descriptor;
  }
}
