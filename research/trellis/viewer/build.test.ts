import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { load } from "cheerio";
import { buildHTML, collectDocuments, projectDocument, writeViewer } from "./build";

const temporary = await mkdtemp(join(import.meta.dir, ".test-"));
afterAll(async () => { await rm(temporary, { recursive: true, force: true }); });
const project = (source: string) => projectDocument({ path: "fixture.rn", source: `#!renown/1.1\n${source}` });
const payload = (html: string) => JSON.parse(load(html)("#trellis-data").text());

describe("canonical Renown projection", () => {
  test("nested rags propagate upward, with duplicate occurrences and meta trees intact", () => {
    const doc = project("# Fixture\n\n{<Outer {<Inner ^risk(why[0.5]) ^risk>} tail ^recommendation>}");
    const [outer, inner] = doc.claims;
    expect(outer.writtenNames).toEqual(["recommendation"]);
    expect(outer.fullNames).toEqual(["recommendation", "risk"]);
    expect(inner.fullNames).toEqual(["risk"]);
    expect(inner.written).toHaveLength(2);
    expect(String(inner.meta[0].children[0].name)).toBe("why");
    expect(JSON.stringify(inner.meta[0].children[0].modifier)).toBe('{"kind":"scalar","value":"0.5"}');
    expect(outer.full.map(pair => String(pair.name))).toEqual(["risk", "risk", "recommendation"]);
    const $ = load(doc.html);
    expect($("section.rn-sequence")).toHaveLength(1);
    expect($("span.rn-sequence")).toHaveLength(1);
    expect($(".rn-inline").attr("data-rags")).toBe("risk");
    $(".claim-toolbar, .claim-rags").remove();
    expect($("section > .claim-body").text().trim()).toBe("Outer Inner tail");
    expect(doc.html).not.toContain("TRELLIS");
  });

  test("preserves multibyte source spans and surrounding unannotated prose", () => {
    const doc = project("# 🌿\n\nBefore 😀.\n\n{<Café 🌱 and 𝕋 ^recommendation>}\n\nAfter.");
    const claim = doc.claims[0];
    expect(Buffer.from(doc.source).subarray(claim.span.startByte, claim.span.endByte).toString()).toBe(claim.source);
    expect(claim.source).toBe("{<Café 🌱 and 𝕋 ^recommendation>}");
    expect(load(doc.html).text()).toContain("Before 😀.");
    expect(load(doc.html).text()).toContain("After.");
    expect(claim.text).toBe("Café 🌱 and 𝕋");
  });

  test("leaves fenced code, inline code, and escaped Renown literal", () => {
    const doc = project("# Examples\n\n```rn\n{<not a sequence ^risk>}\n```\n\nInline `{<literal ^risk>}` and \\^risk and \\{<escaped.\n\n{<Real ^evidence>}");
    expect(doc.claims).toHaveLength(1);
    const $ = load(doc.html);
    expect($("pre code").text()).toBe("{<not a sequence ^risk>}\n");
    expect($("p code").text()).toBe("{<literal ^risk>}");
    expect($.text()).toContain("and ^risk and {<escaped.");
  });

  test("handles an inline sequence after prose, adjacent sequences, and a multiline table", () => {
    const doc = project("# Host Markdown\n\nProse {<one ^risk>}{<two ^evidence>} after.\n\n{<\n| Item | Value |\n| --- | --- |\n| x | 1 |\n\n^theorem-target>}\n");
    const $ = load(doc.html);
    expect(doc.claims).toHaveLength(3);
    expect($("p > .rn-inline")).toHaveLength(2);
    expect($("section table")).toHaveLength(1);
    expect($("td").map((_, node) => $(node).text()).get()).toEqual(["x", "1"]);
  });

  test("preserves exact name case and modifiers without promoting meta rags", () => {
    const doc = project("{<Case ^Risk ^risk[0.2] ^confidence[0,1](why)>}");
    expect(doc.claims[0].writtenNames).toEqual(["Risk", "confidence", "risk"]);
    expect(JSON.stringify(doc.claims[0].written[1].modifier)).toBe('{"kind":"scalar","value":"0.2"}');
    expect(doc.claims[0].fullNames).not.toContain("why");
  });

  test("rejects malformed Renown instead of emitting an approximate view", () => {
    expect(() => project("{<unclosed ^risk")).toThrow("Invalid Renown");
    expect(() => project("{<Bad ^risk(^why)>}")).toThrow("Invalid Renown");
  });
});

describe("standalone artifact boundaries", () => {
  test("project maturity metadata cannot change the research artifact", async () => {
    const corpus = await mkdtemp(join(temporary, "metadata-"));
    await mkdir(join(corpus, "research"));
    await writeFile(join(corpus, "README.rn"), "#!renown/1.1\n{<Measured at first commit. ^maturity>}");
    await writeFile(join(corpus, "research", "README.rn"), "#!renown/1.1\n{<A research document remains included. ^evidence>}");
    const first = await collectDocuments(corpus);
    expect(first.map(document => document.path)).toEqual(["research/README.rn"]);
    const artifact = await buildHTML(first);
    await writeFile(join(corpus, "README.rn"), "#!renown/1.1\n{<Measured at a later commit. ^maturity>}");
    expect(await buildHTML(await collectDocuments(corpus))).toBe(artifact);
    await writeFile(join(corpus, "research", "README.rn"), "#!renown/1.1\n{<Changed research remains observable. ^evidence>}");
    expect(await buildHTML(await collectDocuments(corpus))).not.toBe(artifact);
    await rm(corpus, { recursive: true });
  });

  test("renders hostile source as inert text and keeps the JSON script contained", async () => {
    const source = '#!renown/1.1\n# Unsafe input\n\n{<Text <script>alert(1)</script> <img src=x onerror=alert(2)> [bad](javascript:alert(3)) ^risk>}\n\n![remote](https://example.com/tracker.png)\n\n</script><script>globalThis.injected=true</script>';
    const html = await buildHTML([{ path: "unsafe.rn", source }]);
    const $ = load(html);
    expect($("script")).toHaveLength(2);
    expect($("img")).toHaveLength(0);
    const doc = payload(html).documents[0];
    const content = load(doc.html);
    expect(content("script, img, [onerror]")).toHaveLength(0);
    expect(content('a[href^="javascript:"]')).toHaveLength(0);
    expect(content.text()).toContain("<script>alert(1)</script>");
    expect(doc.source).toBe(source);
    expect($("script[src], link[href]")).toHaveLength(0);
    expect($("meta[http-equiv='Content-Security-Policy']").attr("content")).toContain("connect-src 'none'");
  });

  test("identical input bytes produce identical HTML regardless of discovery order", async () => {
    const a = { path: "alpha.rn", source: "#!renown/1.1\n# A\n{<First ^recommendation>}" };
    const b = { path: "beta.rn", source: "#!renown/1.1\n# B\n{<Second ^assumption>}" };
    const first = await buildHTML([a, b]);
    expect(await buildHTML([b, a])).toBe(first);
    const changed = payload(await buildHTML([a, { ...b, source: b.source + "\nChanged." }]));
    expect(changed.manifest.corpusDigest).not.toBe(payload(first).manifest.corpusDigest);
    expect(first).not.toContain("/Users/atlantic-01");
  });

  test("fails before replacing an existing output when one document is invalid", async () => {
    const input = join(temporary, "invalid.rn");
    const output = join(temporary, "existing.html");
    await writeFile(input, "#!renown/1.1\n{<Incomplete");
    await writeFile(output, "previous valid output");
    await expect(writeViewer(temporary, output)).rejects.toThrow("Invalid Renown");
    expect(await readFile(output, "utf8")).toBe("previous valid output");
    await rm(input);
  });

  test("rejects duplicate paths and symlink corpus escapes", async () => {
    const input = { path: "same.rn", source: "#!renown/1.1\nText." };
    await expect(buildHTML([input, input])).rejects.toThrow("duplicate");
    await expect(buildHTML([{ ...input, path: "../escape.rn" }])).rejects.toThrow("Invalid");
    await expect(collectDocuments(join(import.meta.dir, "../../../.."))).rejects.toThrow("escapes the research worktree");
    await expect(writeViewer(temporary, join(temporary, "source.rn"))).rejects.toThrow(".html extension");
    const link = join(temporary, "outside");
    await symlink("/", link);
    await expect(collectDocuments(temporary)).rejects.toThrow("Symlinks");
    await rm(link);
  });

  test("rejects invalid UTF-8 bytes without silently replacing source characters", async () => {
    const path = join(temporary, "bad-encoding.rn");
    await writeFile(path, Buffer.from([0xc3, 0x28]));
    await expect(collectDocuments(temporary)).rejects.toThrow();
    await rm(path);
  });

  test("projects the research corpus, including all forty numbered recommendations", async () => {
    const inputs = await collectDocuments(join(import.meta.dir, ".."));
    const data = payload(await buildHTML(inputs));
    expect(data.documents).toHaveLength(inputs.length);
    expect(data.documents.length).toBeGreaterThanOrEqual(17);
    const selected = data.documents.find((doc: any) => doc.path === "a6/research.rn");
    expect(selected.claims.some((claim: any) => claim.writtenNames.includes("architecture-live-graph-selected"))).toBe(true);
    const design = data.documents.find((doc: any) => doc.path === "a6/design.rn");
    expect(design.claims.filter((claim: any) => claim.writtenNames.includes("design-direction"))).toHaveLength(24);
    const recommendations = data.documents.find((doc: any) => doc.path === "recommendations.rn");
    const numbered = recommendations.claims.filter((claim: any) => /^R\d{2}\./.test(claim.text));
    expect(numbered).toHaveLength(40);
    expect(numbered.every((claim: any) => claim.writtenNames.includes("recommendation"))).toBe(true);
    for (const doc of data.documents) {
      const $ = load(doc.html);
      expect($(".rn-sequence")).toHaveLength(doc.claims.length);
      expect(doc.html).not.toContain("\uE000TRELLIS");
    }
  });
});
