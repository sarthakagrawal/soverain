const { mkdirSync, writeFileSync } = require("node:fs");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");

function loadPlaywright() {
  try {
    return require("playwright");
  } catch (error) {
    const modules = process.env.REWRITE_PLAYWRIGHT_MODULES;
    if (!modules) {
      throw new Error("Playwright is not installed in this workspace. Set REWRITE_PLAYWRIGHT_MODULES to a node_modules directory containing playwright.", { cause: error });
    }
    return require(resolve(modules, "playwright"));
  }
}

const { chromium } = loadPlaywright();

const root = resolve(__dirname, "../..");
const outputDir = resolve(process.argv[2] ?? "rewrite-loop/runs/reference-2026-08-18/visual-qa");
const inlineDocument = resolve(process.argv[3] ?? "/private/tmp/soverain-rewrite-vault-rendered.html");
const viewer = resolve(root, "rewrite-loop/viewer/index.html");

mkdirSync(outputDir, { recursive: true });

async function inspect(page, label) {
  return page.locator("body").evaluate((body, currentLabel) => ({
    label: currentLabel,
    title: document.title,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    document: { width: body.scrollWidth, height: body.scrollHeight },
    horizontalOverflow: Math.max(0, body.scrollWidth - window.innerWidth),
    headings: Array.from(document.querySelectorAll("h1, h2")).slice(0, 8).map((node) => node.textContent?.trim()),
  }), label);
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error}`));
  page.on("console", (message) => { if (message.type() === "error") errors.push(`console: ${message.text()}`); });

  await page.goto(pathToFileURL(viewer).href);
  await page.waitForTimeout(250);
  const hero = (await page.locator("#bluf-heading").textContent())?.trim();
  const verdicts = await page.locator("#verdict-grid").innerText();
  const desktop = await inspect(page, "standalone-desktop");
  await page.screenshot({ path: resolve(outputDir, "standalone-desktop.png") });

  await page.locator('[data-view="iterations"]').click();
  await page.screenshot({ path: resolve(outputDir, "standalone-iterations.png") });
  const iterations = await inspect(page, "standalone-iterations");

  await page.locator('[data-view="witnesses"]').click();
  await page.screenshot({ path: resolve(outputDir, "standalone-witnesses.png") });
  const witnesses = await inspect(page, "standalone-witnesses");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.waitForTimeout(200);
  await page.evaluate(() => window.scrollTo(0, 0));
  const mobile = await inspect(page, "standalone-mobile");
  await page.screenshot({ path: resolve(outputDir, "standalone-mobile.png") });

  const inline = await browser.newPage({ viewport: { width: 1180, height: 900 }, deviceScaleFactor: 1 });
  inline.on("pageerror", (error) => errors.push(`inline-pageerror: ${error}`));
  await inline.goto(pathToFileURL(inlineDocument).href);
  await inline.waitForTimeout(200);
  const inlineFrame = inline.frameLocator("iframe");
  const inlineTitle = (await inlineFrame.locator("#sr-title").textContent())?.trim();
  const inlineMetrics = await inspect(inlineFrame, "inline-desktop");
  await inline.locator("iframe").evaluate((element, height) => { element.style.height = `${height}px`; }, inlineMetrics.document.height);
  await inline.screenshot({ path: resolve(outputDir, "inline-vault.png"), fullPage: true });

  await browser.close();

  const report = {
    schema: "soverain/rewrite-visual-qa@1",
    generatedAt: new Date().toISOString(),
    viewer,
    inlineDocument,
    errors,
    semanticChecks: {
      hero,
      expectedHero: "Sell the proof. Earn the platform.",
      verdicts,
      inlineTitle,
      expectedInlineTitle: "Sell the proof. Earn the platform.",
    },
    views: [desktop, iterations, witnesses, mobile, inlineMetrics],
    ok: errors.length === 0
      && hero === "Sell the proof. Earn the platform."
      && /Christian media org/.test(verdicts)
      && /Profitable, not fundable yet/.test(verdicts)
      && inlineTitle === "Sell the proof. Earn the platform."
      && [desktop, iterations, witnesses, mobile, inlineMetrics].every((entry) => entry.horizontalOverflow <= 1),
  };
  writeFileSync(resolve(outputDir, "visual-qa.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.ok) process.exitCode = 1;
})().catch((error) => {
  process.stderr.write(`${error.stack ?? error}\n`);
  process.exitCode = 1;
});
