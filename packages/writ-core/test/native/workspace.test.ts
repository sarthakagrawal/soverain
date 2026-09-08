import { afterEach, describe, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VersionedWorkspace, type WorkspaceOptions } from "../../src/native/workspace.js";

const temporary: string[] = [];
afterEach(() => { for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true }); });
function fixture(fault?: WorkspaceOptions["fault"]) {
  const dir = mkdtempSync(join(tmpdir(), "pi-writ-")); temporary.push(dir);
  const root = join(dir, "candidate"); mkdirSync(root);
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  git("init", "-q", "-b", "experiment/pi/test"); git("config", "user.email", "test@invalid"); git("config", "user.name", "Test");
  writeFileSync(join(root, "script.sh"), "exit 0\n"); chmodSync(join(root, "script.sh"), 0o755);
  git("add", "script.sh"); git("commit", "-qm", "base");
  const options: WorkspaceOptions = { root, stateDirectory: join(dir, "private"), branch: "experiment/pi/test", run: "test", process: "test-agent", instant: () => 1700000000000, ...(fault ? { fault } : {}) };
  return { root, git, options, workspace: new VersionedWorkspace(options) };
}
describe("durable Writ workspace", () => {
  test("real SHA1 baseline, executable history, idempotency and completion commit", () => {
    const { root, git, options, workspace } = fixture();
    const original = workspace.read("script.sh");
    const edit = [{ path: "script.sh", expected: original.expected, content: Buffer.from("exit 1\n") }];
    const receipt = workspace.transact("edit1", edit);
    expect(workspace.transact("edit1", edit)).toEqual(receipt);
    expect(() => workspace.transact("edit1", [{ ...edit[0]!, content: Buffer.from("other") }])).toThrow("reused");
    const reopened = new VersionedWorkspace(options);
    expect(reopened.history("script.sh")).toHaveLength(1);
    reopened.transact("edit2", [{ path: "script.sh", expected: reopened.read("script.sh").expected, content: Buffer.from("exit 2\n") }]);
    const delivery = reopened.checkpoint("done", "#!renown/1.1\n{<Completed test. ^checkpoint>}");
    expect(delivery.commit).toHaveLength(40);
    expect(git("log", "--oneline").split("\n")).toHaveLength(2);
    expect(git("ls-tree", "HEAD", "script.sh")).toStartWith("100755");
    expect(statSync(join(root, "script.sh")).mode & 0o777).toBe(0o755);
    expect(readFileSync(join(root, "records/pi/test/versions/edit1.rn"), "utf8")).toContain("^version");
    expect(new VersionedWorkspace(options).checkpoint("done", "ignored")).toEqual(delivery);
    expect(git("status", "--porcelain")).toBe("");
  });
  for (const point of ["intent", "version", "file-prepared", "file"] as const) test(`recovers interruption at ${point} without duplicate versions`, () => {
    let fail = true;
    const { options, workspace } = fixture(p => { if (p === point && fail) { fail = false; throw new Error("interrupted"); } });
    const edits = [{ path: "script.sh", expected: workspace.read("script.sh").expected, content: Buffer.from("exit 3\n") }];
    expect(() => workspace.transact("edit", edits)).toThrow("interrupted");
    const resumed = new VersionedWorkspace(options);
    expect(resumed.transact("edit", edits).version).toHaveLength(40);
    expect(resumed.history("script.sh")).toHaveLength(1);
    expect(Buffer.from(resumed.read("script.sh").content).toString()).toBe("exit 3\n");
    expect(resumed.checkpoint("done", "{<Recovered. ^checkpoint>}").commit).toHaveLength(40);
  });
  for (const point of ["checkpoint-intent", "checkpoint-ref", "checkpoint-branch"] as const) test(`recovers ${point} without duplicate commits`, () => {
    let fail = true;
    const { options, workspace, git } = fixture(p => { if (p === point && fail) { fail = false; throw new Error("interrupted"); } });
    workspace.transact("result", [{ path: "result.rn", expected: null, content: Buffer.from("{<Read-only result. ^result>}") }]);
    expect(() => workspace.checkpoint("done", "{<Done. ^checkpoint>}")).toThrow("interrupted");
    const resumed = new VersionedWorkspace(options);
    expect(resumed.checkpoint("done", "{<Done. ^checkpoint>}").commit).toBe(git("rev-parse", "HEAD"));
    expect(git("rev-list", "--count", "HEAD")).toBe("2");
  });
  test("rejects divergence, stale predecessors and symlink escape", () => {
    const { root, workspace } = fixture();
    expect(() => workspace.transact("stale", [{ path: "script.sh", expected: null, content: Buffer.from("bad") }])).toThrow("stale");
    symlinkSync(tmpdir(), join(root, "escape"));
    expect(() => workspace.read("escape/stolen")).toThrow("symlink");
    rmSync(join(root, "escape"));
    writeFileSync(join(root, "script.sh"), "uncaptured");
    expect(() => workspace.checkpoint("done", "{<Done. ^checkpoint>}")).toThrow("divergence");
  });
  test("preserves tracked excluded files and refuses their divergence before publication", () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-preserved-")); temporary.push(dir);
    const root = join(dir, "source"); mkdirSync(join(root, "dist"), { recursive: true });
    const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
    git("init", "-q", "-b", "experiment/pi/test"); git("config", "user.name", "Test"); git("config", "user.email", "test@invalid");
    writeFileSync(join(root, "dist/keep.js"), "keep\n"); chmodSync(join(root, "dist/keep.js"), 0o755); git("add", "."); git("commit", "-qm", "base");
    const workspace = new VersionedWorkspace({ root, stateDirectory: join(dir, "private"), run: "test", branch: "experiment/pi/test", process: "test", instant: () => 1700000000000 });
    const base = git("rev-parse", "HEAD");
    writeFileSync(join(root, "dist/keep.js"), "changed\n");
    expect(() => workspace.checkpoint("done", "{<Done. ^checkpoint>}")).toThrow("baseline diverged");
    expect(git("rev-parse", "HEAD")).toBe(base);
    writeFileSync(join(root, "dist/keep.js"), "keep\n");
    workspace.checkpoint("done", "{<Done. ^checkpoint>}");
    expect(git("show", "HEAD:dist/keep.js")).toBe("keep");
    expect(git("ls-tree", "HEAD", "dist/keep.js")).toStartWith("100755");
    expect(git("status", "--porcelain")).toBe("");
  });
  test("SIGKILL before atomic rename reconciles only its journaled temporary sibling", () => {
    const { options, root } = fixture();
    const child = join(options.stateDirectory, "kill-writer.ts");
    const module = new URL("../../src/native/workspace.ts", import.meta.url).pathname;
    writeFileSync(child, `import { VersionedWorkspace } from ${JSON.stringify(module)};\nconst workspace = new VersionedWorkspace({...${JSON.stringify(options)}, instant:()=>1700000000000, fault:point=>{if(point==='file-prepared')process.kill(process.pid,'SIGKILL');}});\nworkspace.transact('killed',[{path:'script.sh',expected:workspace.read('script.sh').expected,content:Buffer.alloc(8*1024*1024,65)}]);\n`);
    const killed = spawnSync(process.execPath, [child], { encoding: "utf8", timeout: 30000 });
    expect(killed.signal).toBe("SIGKILL");
    expect(readdirSync(root).some(name => name.endsWith(".pending"))).toBe(true);
    const reopened = new VersionedWorkspace(options);
    expect(readdirSync(root).some(name => name.endsWith(".pending"))).toBe(false);
    expect(reopened.read("script.sh").content.byteLength).toBe(8 * 1024 * 1024);
    expect(reopened.history("script.sh")).toHaveLength(1);
    expect(reopened.checkpoint("done", "{<Recovered. ^checkpoint>}").commit).toHaveLength(40);
  });
  test("ignored source divergence cannot be hidden from a checkpoint witness", () => {
    const { root, workspace, git } = fixture(); const base = git("rev-parse", "HEAD");
    writeFileSync(join(root, ".gitignore"), "hidden.ts\n"); writeFileSync(join(root, "hidden.ts"), "uncaptured\n");
    expect(() => workspace.checkpoint("done", "{<Done. ^checkpoint>}")).toThrow("divergence");
    expect(git("rev-parse", "HEAD")).toBe(base);
  });
  test("first open refuses ambient ignored files rather than adopting them into Git", () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-ambient-")); temporary.push(dir);
    const root = join(dir, "source"); mkdirSync(root);
    const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
    git("init", "-q", "-b", "experiment/pi/test"); git("config", "user.name", "Test"); git("config", "user.email", "test@invalid");
    writeFileSync(join(root, ".gitignore"), "secret.env\n"); git("add", "."); git("commit", "-qm", "base");
    const base = git("rev-parse", "HEAD"); writeFileSync(join(root, "secret.env"), "synthetic test value\n");
    expect(git("status", "--porcelain")).toBe("");
    expect(() => new VersionedWorkspace({ root, stateDirectory: join(dir, "state"), run: "test", branch: "experiment/pi/test", process: "test", instant: Date.now })).toThrow("initial workspace");
    expect(git("rev-parse", "HEAD")).toBe(base);
    expect(git("ls-tree", "HEAD", "secret.env")).toBe("");
  });
});
