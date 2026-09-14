import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import test from "node:test";

const root = new URL("../products/nested/browser/gecko/", import.meta.url);
const component = new URL("overlay/browser/components/wholenest/", root);

test("Gecko downstream is pinned to an immutable ESR release and uniquely branded", async () => {
  const [upstream, configure, brands] = await Promise.all([
    readFile(new URL("upstream.json", root), "utf8").then(JSON.parse),
    readFile(new URL("branding/configure.sh", root), "utf8"),
    readFile(new URL("branding/locales/en-US/brand.ftl", root), "utf8"),
  ]);
  assert.equal(upstream.channel, "esr");
  assert.match(upstream.revision, /^FIREFOX_\d+_\d+(?:_\d+)?esr_RELEASE$/);
  assert.doesNotMatch(upstream.revision, /tip|main|default/i);
  assert.equal(upstream.version, "153.1.0esr");
  assert.equal(upstream.revision, "FIREFOX_153_1_0esr_RELEASE");
  assert.equal(upstream.repository, "https://github.com/mozilla-firefox/firefox.git");
  assert.match(configure, /MOZ_APP_DISPLAYNAME=Nested/);
  assert.match(configure, /MOZ_APP_REMOTINGNAME=nested/);
  assert.match(configure, /MOZ_MACBUNDLE_ID=nested/);
  assert.match(configure, /MOZ_MACBUNDLE_NAME=Nested\.app/);
  assert.doesNotMatch(`${configure}\n${brands}`, /Mozilla Firefox|Firefox Browser/);
});

test("ESR discovery follows Mozilla's point-release tag scheme", async () => {
  const { latestEsrTagFromLsRemote } = await import(new URL("nested.mjs", root));
  const latest = latestEsrTagFromLsRemote([
    "c754d4f2d60ffacfa3aaab1134fed75ed4c9d3ef\trefs/tags/FIREFOX_153_0esr_RELEASE",
    "468445e58d3acc7e4e059be99856daff1f2ae8f1\trefs/tags/FIREFOX_153_1_0esr_RELEASE",
  ].join("\n"));
  assert.equal(latest.tag, "FIREFOX_153_1_0esr_RELEASE");
  assert.equal(latest.version, "153.1.0esr");
});

test("page actor is a bounded declarative interpreter with transactional restore", async () => {
  const [child, parent] = await Promise.all([
    readFile(new URL("actors/WholenestPageChild.sys.mjs", component), "utf8"),
    readFile(new URL("actors/WholenestPageParent.sys.mjs", component), "utf8"),
  ]);
  for (const message of ["ObservePage", "ResolveSelection", "PreviewVariant", "ApplyVariant", "RestoreOriginal", "ReportDrift"]) assert.match(child, new RegExp(message));
  assert.match(child, /#journal = new Map/);
  assert.match(child, /\.reverse\(\)/);
  assert.match(child, /WHOLENEST_PATCH_TARGET_STALE/);
  assert.doesNotMatch(child, /eval\s*\(|new Function|innerHTML\s*=|insertAdjacentHTML|executeScript/);
  assert.doesNotMatch(child, /fetch\s*\(|XMLHttpRequest|WebSocket/);
  assert.match(child, /this\.contentWindow/);
  assert.doesNotMatch(child, /\bcontent\.(?:document|getSelection|getComputedStyle|MutationObserver)/);
  assert.match(child, /Wholenest:SelectionChanged/);
  assert.match(parent, /wholenest-page-selection/);
  assert.match(parent, /selectedBrowser/);
});

test("privileged browser controls are backed by live Gecko tabs and surfaces", async () => {
  const service = await readFile(new URL("WholenestService.sys.mjs", component), "utf8");
  for (const operation of ["newTab", "selectTab", "closeTab", "openBrowserSurface", "addTabsProgressListener", "updateVariantPatch", "setVariantDefault", "applyDefault", "handoffFlight"]) assert.match(service, new RegExp(operation));
  assert.match(service, /gBrowser\.tabs/);
  assert.match(service, /getElementById\("menu_devToolbox"\)/);
  assert.match(service, /command\.doCommand\(\)/);
  assert.doesNotMatch(service, /BrowserCommands\?\.toggleDevTools|BrowserCommands\.toggleDevTools/);
  assert.match(service, /allStored\(window, "wholenest-page-variant\/1"\)/);
  assert.match(service, /addTrustedTab\(Services\.prefs\.getStringPref\("wholenest\.mesh\.newTab", "trust:\/\/local\/library"\)/);
  for (const operation of ["getBuildInfo", "getCapabilities", "getDefaultBrowserStatus", "requestDefaultBrowser"]) assert.match(service, new RegExp(operation));
  assert.match(service, /setAsDefault\(\)/);
  assert.match(service, /nativeTextShare: false/);
  assert.doesNotMatch(service, /executeScript|eval\s*\(|new Function/);
});

test("Nested profile and alpha services are isolated from Firefox and Mozilla endpoints", async () => {
  const [mozconfig, startup, vault] = await Promise.all([
    readFile(new URL("mozconfig.macos-arm64", root), "utf8"),
    readFile(new URL("WholenestStartup.sys.mjs", component), "utf8"),
    readFile(new URL("WholenestVault.sys.mjs", component), "utf8"),
  ]);
  assert.match(mozconfig, /--with-app-name=nested/);
  assert.match(mozconfig, /--with-user-appdir=Nested/);
  assert.match(mozconfig, /--disable-updater/);
  assert.match(mozconfig, /--disable-update-agent/);
  assert.match(mozconfig, /--disable-crashreporter/);
  assert.match(startup, /"browser\.startup\.homepage": "trust:\/\/local\/library"/);
  assert.match(startup, /AboutNewTab\.newTabURL = Services\.prefs\.getStringPref\("wholenest\.mesh\.newTab", "trust:\/\/local\/library"\)/);
  for (const preference of ["app.normandy.enabled", "datareporting.policy.dataSubmissionEnabled", "toolkit.telemetry.enabled"]) assert.match(startup, new RegExp(preference.replaceAll(".", "\\.")));
  assert.match(vault, /Nested private corpus/);
  assert.match(vault, /wholenest\.sqlite/);
  const series = JSON.parse(await readFile(new URL("patches/series.json", root), "utf8"));
  const identityPatch = series.operations.find(({ id }) => id === "set-nested-project-identity")?.to ?? "";
  assert.match(identityPatch, /MOZ_APP_VENDOR\", \"Wholenest/);
  assert.match(identityPatch, /MOZ_APP_UA_NAME\", \"Firefox/);
  assert.match(identityPatch, /MOZ_APP_PROFILE\", \"Nested/);
  assert.equal(series.operations.find(({ id }) => id === "disable-mozilla-health-reporting")?.to, 'imply_option("MOZ_SERVICES_HEALTHREPORT", False)');
  assert.equal(series.operations.find(({ id }) => id === "disable-mozilla-normandy")?.to, 'imply_option("MOZ_NORMANDY", False)');
  assert.match(series.operations.find(({ id }) => id === "gate-telemetry-pingsender-build")?.to ?? "", /MOZ_DATA_REPORTING/);
  assert.match(series.operations.find(({ id }) => id === "gate-macos-pingsender-packaging")?.to ?? "", /MOZ_DATA_REPORTING/);
  assert.match(series.operations.find(({ id }) => id === "gate-package-manifest-pingsender")?.to ?? "", /MOZ_DATA_REPORTING/);
});

test("Studio mounts around the live tabbox and has a native-chrome fallback", async () => {
  const [startup, bootstrapCss] = await Promise.all([
    readFile(new URL("WholenestStartup.sys.mjs", component), "utf8"),
    readFile(new URL("content/chrome-bootstrap.css", component), "utf8"),
  ]);
  assert.match(startup, /nativeParent\.insertBefore\(root, tabbox\)/);
  assert.match(startup, /tabbox\.parentElement === nativeParent/);
  assert.doesNotMatch(startup, /root\.append\(tabbox\)|root\.appendChild\(tabbox\)/);
  assert.match(startup, /root\.remove\(\)/);
  assert.doesNotMatch(bootstrapCss, /#navigator-toolbox\s*,[^}]*display:\s*none/s);
  assert.doesNotMatch(bootstrapCss, /#browser-bottombox[^}]*display:\s*none/s);
});

test("profile vault uses a fixed SQLite name, AES-GCM, and the OS key store", async () => {
  const [vault, service] = await Promise.all([
    readFile(new URL("WholenestVault.sys.mjs", component), "utf8"),
    readFile(new URL("WholenestService.sys.mjs", component), "utf8"),
  ]);
  assert.match(vault, /wholenest\.sqlite/);
  assert.match(vault, /AES-GCM/);
  assert.match(vault, /oskeystore/);
  assert.match(vault, /asyncDecryptBytes\(KEY_LABEL, wrapped\)/);
  assert.match(vault, /writeUTF8\(keyPath, wrapped/);
  assert.match(vault, /telemetryFilename: DATABASE/);
  assert.doesNotMatch(vault, /places\.sqlite|cookies\.sqlite|logins\.json/);
  assert.match(vault, /async all\(/);
  for (const operation of ["getNote", "listNotes", "deleteNote", "exportCorpus"]) assert.match(service, new RegExp(operation));
  for (const operation of ["evaluatePrinciples", "keepPrinciple", "challengePrinciple"]) assert.match(service, new RegExp(operation));
  for (const operation of ["captureTrace", "getMemoryStatus", "setMemoryPaused", "RAW_RETENTION_MS"]) assert.match(service, new RegExp(operation));
  assert.match(service, /ephemeralPrivateRecords = new WeakMap/);
});

test("Gecko preparation validates its boundary without requiring a source checkout", () => {
  const result = spawnSync(process.execPath, [new URL("prepare.mjs", root).pathname, "--check"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /internally valid/);
});

test("preparation replaces inherited application art with Nested identity", async () => {
  const prepare = await readFile(new URL("prepare.mjs", root), "utf8");
  assert.match(prepare, /branding["'], ["']identity\.svg/);
  assert.match(prepare, /about-logo\.png/);
  assert.match(prepare, /about-logo-private\.png/);
  assert.match(prepare, /about-wordmark\.svg/);
  assert.match(prepare, /Assets\\\.car/);
  assert.match(prepare, /document\.icns/);
  assert.match(prepare, /firefox\.icns/);
  assert.match(prepare, /iconutil/);
});

test("about:nested uses a dedicated safe content page and retains the compatibility alias", async () => {
  const [aboutModule, jar, components] = await Promise.all([
    readFile(new URL("AboutWholenest.sys.mjs", component), "utf8"),
    readFile(new URL("jar.mn", component), "utf8"),
    readFile(new URL("components.conf", component), "utf8"),
  ]);
  assert.match(aboutModule, /content\/about\.html/);
  assert.doesNotMatch(aboutModule, /content\/index\.html/);
  assert.match(jar, /content\/wholenest\/about\.html/);
  assert.match(jar, /content\/wholenest\/build-manifest\.json/);
  assert.match(components, /what=nested/);
  assert.match(components, /what=wholenest/);
});

test("installer is security-pinned, signed, transactional, and never sets the default automatically", async () => {
  const installer = await readFile(new URL("nested.mjs", root), "utf8");
  for (const command of ["[\"build\"]", "[\"package\"]", "[\"macos-sign\","]) assert.ok(installer.includes(command), `missing mach ${command}`);
  assert.match(installer, /\["macos-sign", "-c", "release", "-s", signingIdentity/);
  assert.match(installer, /\["mochitest", "--flavor", "browser", "--headless"/);
  assert.match(installer, /nested-local-alpha/);
  assert.match(installer, /codesign[^\n]+--verify/);
  assert.match(installer, /Nested\.previous-/);
  assert.match(installer, /launchVerification\(stagedApp\)/);
  assert.match(installer, /launchVerification\(installPath\)/);
  assert.match(installer, /forbiddenPackagedHelpers/);
  assert.match(installer, /validatePackageContents\(stagedApp\)/);
  for (const helper of ["pingsender", "updater", "update-agent", "crashreporter", "minidump-analyzer"]) assert.match(installer, new RegExp(helper));
  assert.match(installer, /lipo[^\n]+-archs/);
  assert.match(installer, /nested-build\/1/);
  assert.match(installer, /Security pin/);
  assert.doesNotMatch(installer, /setAsDefault/);
  assert.doesNotMatch(installer, /Library\/Application Support\/Nested/);
});

test("install acceptance covers real native browser behavior without changing the OS default", async () => {
  const acceptance = JSON.parse(await readFile(new URL("acceptance.json", root), "utf8"));
  assert.equal(acceptance.schema, "nested-browser-acceptance/1");
  const requirements = new Set(acceptance.tests.map(({ requirement }) => requirement));
  for (const requirement of [
    "find-bar-and-keyboard-commands",
    "bookmark-storage-and-native-surfaces",
    "password-save-recall-and-policy",
    "extension-installation",
    "downloads",
    "site-permissions",
    "non-drm-media",
    "devtools",
    "session-restore",
    "default-browser-dispatch-with-os-call-stubbed",
  ]) assert.ok(requirements.has(requirement), `missing acceptance coverage for ${requirement}`);
  assert.equal(acceptance.tests.length, requirements.size, "acceptance requirements must be unique");
  for (const entry of acceptance.tests) {
    assert.match(entry.path, /\.js$/);
    assert.doesNotMatch(entry.path, /(^\/|\.\.)/);
  }
});
