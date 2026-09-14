import { expect, test } from "bun:test";
import { resolve } from "node:path";
test("CLI and Python exchange a large private snapshot and verify it with the owner offline", async () => {
  const root = process.cwd(), python = Bun.which("python3"), node = Bun.which("node"); expect(python && node).toBeTruthy();
  const child = Bun.spawn([python!, resolve(root, "packages/trust-core/test/standalone-python-test.py"), root, node!, resolve(root, ".soverain-dev/standalone-trust/artifact/standalone-cli.mjs")], { stdout: "pipe", stderr: "pipe", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  expect(stderr).toBe(""); expect(code).toBe(0); expect(JSON.parse(stdout)).toMatchObject({ passed: true, tamperRejected: true, replayRejected: true });
}, 30_000);
