import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loopbackCapability, loopbackSkipReason } from "../../test-capabilities.ts";

const chromePath = [
  process.env.DARKSIGHT_CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
].find((candidate): candidate is string => typeof candidate === "string" && existsSync(candidate));
const browserAvailable = loopbackCapability.available && chromePath !== undefined;
const browserReason = !loopbackCapability.available
  ? loopbackSkipReason("Darksight browser story")
  : "{<Darksight browser story skipped because no supported Chromium executable is installed; set DARKSIGHT_CHROME_PATH and rerun. ^skip ^reason ^browser-capability>}";
const browserDescribe = describe.skipIf(!browserAvailable);
if (!browserAvailable) console.log(browserReason);

const temporary: string[] = [];
const children: Bun.Subprocess[] = [];

afterEach(() => {
  for (const child of children.splice(0)) child.kill();
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true });
});

function chromeExecutable(): string {
  if (chromePath === undefined) throw new Error("A Chromium browser is required for Darksight's parity-critical browser story");
  return chromePath;
}

async function firstLine(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const next = await reader.read();
    if (next.done) throw new Error("Darksight browser server exited before reporting its URL");
    text += decoder.decode(next.value, { stream: true });
    const newline = text.indexOf("\n");
    if (newline >= 0) {
      await reader.cancel();
      return text.slice(0, newline).trim();
    }
  }
}

async function renderedDocument(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let html = "";
  for (;;) {
    const next = await reader.read();
    if (next.done) throw new Error("Headless Chrome closed before serializing the Darksight document");
    html += decoder.decode(next.value, { stream: true });
    if (html.includes("</html>")) {
      await reader.cancel();
      return html;
    }
  }
}

async function availablePort(): Promise<number> {
  const socket = createServer();
  await new Promise<void>((resolveListen, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", resolveListen);
  });
  const address = socket.address();
  await new Promise<void>((resolveClose, reject) => socket.close((error) => error === undefined ? resolveClose() : reject(error)));
  if (typeof address !== "object" || address === null) throw new Error("Could not reserve a browser-story port");
  return address.port;
}

async function renderStory(story: "corpus" | "document" | "authoring" | "definition" | "language" | "rnd-reconcile" | "rnd" | "rnd-tools" | "audit" | "compose-create" | "compose-adopt" | "compose-convert" | "migrate" | "settings" | "theme"): Promise<string> {
  const port = await availablePort();
  const server = Bun.spawn({
    cmd: [process.execPath, resolve(import.meta.dir, "browser-server.ts")],
    env: { ...process.env, DARKSIGHT_BROWSER_PORT: String(port) },
    stdout: "pipe",
    stderr: "pipe",
  });
  children.push(server);
  if (!(server.stdout instanceof ReadableStream)) throw new Error("Darksight browser server stdout is unavailable");
  const announcement = await firstLine(server.stdout);
  const prefix = "Darksight browser story: ";
  if (!announcement.startsWith(prefix)) throw new Error(announcement);

  const profile = mkdtempSync(join(tmpdir(), "darksight-chrome-"));
  temporary.push(profile);
  const evidenceDirectory = process.env.DARKSIGHT_BROWSER_EVIDENCE_DIR ?? profile;
  mkdirSync(evidenceDirectory, { recursive: true });
  const screenshot = join(evidenceDirectory, `${story}.png`);
  const browser = Bun.spawn({
    cmd: [
      chromeExecutable(),
      "--headless=new",
      "--disable-gpu",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-default-apps",
      "--disable-sync",
      "--no-first-run",
      "--no-default-browser-check",
      `--user-data-dir=${profile}`,
      "--window-size=1440,900",
      `--screenshot=${screenshot}`,
      "--virtual-time-budget=4000",
      "--dump-dom",
      `${announcement.slice(prefix.length)}?story=${story}`,
    ],
    stdout: "pipe",
    stderr: "pipe",
  });
  children.push(browser);
  if (!(browser.stdout instanceof ReadableStream)) throw new Error("Headless Chrome stdout is unavailable");
  let html: string;
  try {
    html = await Promise.race([
      renderedDocument(browser.stdout),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Headless Chrome did not render Darksight within forty-five seconds")), 45_000)),
    ]);
  } catch (error) {
    browser.kill();
    const stderr = browser.stderr instanceof ReadableStream ? await new Response(browser.stderr).text() : "";
    throw new Error(`${error instanceof Error ? error.message : String(error)}${stderr.length === 0 ? "" : `\n${stderr}`}`);
  }
  browser.kill();
  await browser.exited;
  expect(existsSync(screenshot), `Chrome did not capture ${story} evidence`).toBe(true);
  return html;
}

/**
 * {<Loopback browser boundary: a real headless Chrome renders Darksight's
 * served pages end to end, proving the browser-facing surface — not just its
 * server-side HTML generation — because a claim about what a browser actually
 * paints cannot be proven any other way. ^browser>}
 */
browserDescribe("Darksight browser boundary", () => {
  test("opening an .rn-only corpus produces a visible populated workspace", async () => {
    const html = await renderStory("corpus");
    expect(html).toContain('data-workspace-state="corpus-open"');
    expect(html).toContain('<div id="workspace-status" class="availability available">corpus open</div>');
    expect(html).toContain('<dd id="rn-count">2</dd>');
    expect(html).toContain('<span class="tree-title">darksight</span>');
  }, 60_000);

  test("selecting a corpus document reaches the native editor surface", async () => {
    const html = await renderStory("document");
    expect(html).toContain('<section id="document-view" class="document-view"');
    expect(html).toContain('<h1 id="stage-title">darksight</h1>');
    expect(html).toContain('<span id="document-state">saved</span>');
    expect(html).toContain("The corpus reached the editor.");
  }, 60_000);

  test("editing and saving an .rn document crosses the native authoring adapter", async () => {
    const html = await renderStory("authoring");
    expect(html).toContain('<span id="document-state">saved</span>');
    expect(html).toContain('data-version-token="browser-v2"');
    expect(html).toContain('data-dirty="false"');
    expect(html).toContain("saved research/darksight.rn · 01234567");
  }, 60_000);

  test("editing a definition appends a classified Renown revision", async () => {
    const html = await renderStory("definition");
    expect(html).toContain('data-version-token="definition-v2"');
    expect(html).toContain('data-dirty="false"');
    expect(html).toContain('data-definition-revision="clarify"');
    expect(html).toContain("saved entities/cave.rn · fedcba98");
    expect(html).not.toContain('<dialog id="definition-revision" class="definition-revision" aria-labelledby="definition-revision-title" open="">');
  }, 60_000);

  test("native language intelligence completes, explains, hints, repairs, and navigates", async () => {
    const html = await renderStory("language");
    expect(html).toContain('data-language-story="complete"');
    expect(html).toContain('data-language-calls="completion,receipt,hover,inlays,actions,definition"');
    expect(html).toContain('<strong id="editor-assist-title">go to definition</strong>');
    expect(html).toContain('<span>entities/cave.rn</span>');
    expect(html).toContain("recorded completion receipt · ^cave");
  }, 60_000);

  test("an .rnd divergence exposes lineage and both candidate revisions before publishing", async () => {
    const html = await renderStory("rnd-reconcile");
    expect(html).toContain('data-rnd-reconcile-story="complete"');
    expect(html).toContain('<dialog id="rnd-reconciliation" class="definition-revision rnd-reconciliation" aria-labelledby="rnd-reconciliation-title" open="">');
    expect(html).toContain("One prior sequence became two. Choose which result retains its identity.");
    expect(html).toContain("The editor follows one path.");
    expect(html).toContain("The recorded loose head follows another.");
    expect(html).toContain('name="identity:split-1"');
    expect(html).toContain('name="divergence:seq-shadow"');
    expect(html).toContain('data-dirty="true"');
  }, 60_000);

  test("publishing an .rnd projection requires and preserves explicit lineage choices", async () => {
    const html = await renderStory("rnd");
    expect(html).toContain('data-rnd-story="complete"');
    expect(html).toContain('data-rnd-resolution="split-1:1|seq-shadow:loose"');
    expect(html).toContain('data-version-token="rnd-v2"');
    expect(html).toContain('data-dirty="false"');
    expect(html).toContain("published research/monochrome-destiny.rnd");
    expect(html).not.toContain('<dialog id="rnd-reconciliation" class="definition-revision rnd-reconciliation" aria-labelledby="rnd-reconciliation-title" open="">');
  }, 60_000);

  test("the .rnd workbench previews, compares, records, and applies revisions natively", async () => {
    const html = await renderStory("rnd-tools");
    expect(html).toContain('data-rnd-tools-story="complete"');
    expect(html).toContain('data-rnd-tool-calls="preview,inspect,compare,record,apply"');
    expect(html).toContain("recorded loose-head revision · seq-origin");
    expect(html).toContain("applied recorded revision · seq-shadow");
    expect(html).toContain('data-dirty="false"');
  }, 60_000);

  test("the audit surface reports corpus evidence and restarts language state", async () => {
    const html = await renderStory("audit");
    expect(html).toContain('data-audit-story="complete"');
    expect(html).toContain('data-audit-calls="audit,restart"');
    expect(html).toContain('<dialog id="audit-dialog" class="definition-revision audit-dialog" aria-labelledby="audit-title" open="">');
    expect(html).toContain("renown/audit@1");
    expect(html).toContain("75%");
    expect(html).toContain("research/darksight.rn");
    expect(html).toContain("language service restarted");
  }, 60_000);

  for (const [story, operation, path] of [
    ["compose-create", "rnd.create", "research/created.rnd"],
    ["compose-adopt", "rnd.adopt", "research/adopted.rnd"],
    ["compose-convert", "rnd.convert", "research/converted.rnd"],
  ] as const) test(`${story.replace("compose-", "")} composition reaches its native .rnd editor`, async () => {
    const html = await renderStory(story);
    expect(html).toContain(`data-compose-story="${story}"`);
    expect(html).toContain(`data-compose-call="${operation}:${path}"`);
    expect(html).toContain(`<strong id="document-path">${path}</strong>`);
    expect(html).toContain(`composed ${path} · ${story.replace("compose-", "")}`);
    expect(html).toContain('data-dirty="false"');
  }, 60_000);

  test("legacy migration preserves reviewed recovery evidence before replacing the package", async () => {
    const html = await renderStory("migrate");
    expect(html).toContain('data-migration-story="complete"');
    expect(html).toContain('data-migration-calls="preview,apply"');
    expect(html).toContain('<span id="document-kind">RND</span>');
    expect(html).toContain("migrated research/old-research.rnd · recovery preserved");
    expect(html).not.toContain('<dialog id="rnd-migration-dialog" class="definition-revision" aria-labelledby="rnd-migration-title" open="">');
  }, 60_000);

  test("service-owned settings persist receipt and diagnostic conditions", async () => {
    const html = await renderStory("settings");
    expect(html).toContain('data-settings-story="complete"');
    expect(html).toContain('data-settings-update="false:false:64"');
    expect(html).toContain("Renown settings saved");
    expect(html).toContain('<dialog id="settings-dialog" class="definition-revision settings-dialog" aria-labelledby="settings-title" open="">');
    expect(html).toContain("The custom server module path remains development-only parity debt");
  }, 60_000);

  test("light mode preserves the same application surface and persists its choice", async () => {
    const html = await renderStory("theme");
    expect(html).toContain('<html lang="en" data-theme="light">');
    expect(html).toContain('<button id="theme-toggle" class="theme-toggle" type="button" aria-pressed="true" aria-label="Switch to dark mode">dark</button>');
    expect(html).toContain('id="show-capabilities"');
    expect(html).toContain('id="corpus-path"');
  }, 60_000);
});
