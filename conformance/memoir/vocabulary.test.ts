/**
 * T1.1 — the memoir vocabulary as typed rags.
 *
 * {<Contract: plans/PLAN_arc-hue-one-substrate_20260902.rn §P1 T1.1 under
 * [ADR-0048]. done-when: a record using every declared tag compiles; one using
 * `^influence(x[1.5])` fails RN006; the declaration set is monotone (adding it
 * fails no existing conformance fixture except the ones written to fail).
 * mutation: widen share to [0,2] — the domain test must fail. ^contract ^t1-1>}
 *
 * {<Two enforcement layers, because one cannot do the job. The registry is a
 * per-NAME symbol table (renown-spec §3.5, `checkDeclarations` in
 * packages/renown-index/src/registry.ts): it can pin the DOMAIN of a modifier
 * on a declared name, and nothing else. So the numeric vocabulary — `^at`,
 * the influence shares, the rational parts — is enforced by
 * RN006 here, and the STRUCTURAL vocabulary (which kind names `^mem` admits,
 * which `^value-kind` names exist, whether a share row sums past one) is
 * enforced by the RN2xx checks T1.3 puts in `packages/renown-algebra`, because
 * no per-name declaration can close a set of meta-rag NAMES. ^rule
 * ^two-layers ^why>}
 */
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import {
  MEMOIR_DIR,
  REPO_ROOT,
  REGISTRY_FILE,
  ADVERSARIAL_REGISTRY_FILE,
  VOCABULARY_FILE,
  indexProbe,
  parseRecord,
  parseDiagnostics,
  writtenTags,
  metaTree,
  codesOf,
} from "./harness.ts";
import { isRagNameForVersion } from "../../packages/renown-core/src/name.ts";
import { parseRegistryFile } from "../../packages/renown-index/src/registry.ts";

const HEADER = "#!renown/1.1\n# probe\n\n";
const probe = (body: string): string => `${HEADER}${body}\n`;

function registry(): Record<string, unknown> {
  return JSON.parse(readFileSync(REGISTRY_FILE, "utf8")) as Record<string, unknown>;
}

function tags(): Record<string, { dimension: string; required?: boolean; modifierKinds?: string[] }> {
  return registry()["tags"] as Record<string, { dimension: string; required?: boolean; modifierKinds?: string[] }>;
}

function dimensions(): Record<string, Record<string, unknown>> {
  return registry()["dimensions"] as Record<string, Record<string, unknown>>;
}

/** The `^declares(<name>)` / `^structural(<name>)` rags of the readable document. */
function namedInVocabulary(rag: "declares" | "structural"): readonly string[] {
  const source = readFileSync(VOCABULARY_FILE, "utf8");
  const graph = parseRecord(source, "vocabulary/memoir.rn");
  const names: string[] = [];
  for (const id of graph.ragIds) {
    const tree = metaTree(graph, id);
    if (tree.name !== rag) continue;
    for (const child of tree.children) names.push(child.name);
  }
  return [...new Set(names)].sort();
}

/**
 * The registry declares two disjoint things: the vocabulary's own typed names,
 * and the corpus's roster of influence-target handles. The readable document
 * carries the RULE for handles, never the roster, so only the former is
 * compared name for name.
 */
function vocabularyTagNames(): readonly string[] {
  return Object.entries(tags())
    .filter(([, declaration]) => declaration.dimension !== "influence-share")
    .map(([name]) => name)
    .sort();
}

function handleTagNames(): readonly string[] {
  return Object.entries(tags())
    .filter(([, declaration]) => declaration.dimension === "influence-share")
    .map(([name]) => name)
    .sort();
}

describe("T1.1 — the declaration document", () => {
  test("`vocabulary/memoir.rn` is renown 1.1 and parses with no diagnostics", () => {
    const source = readFileSync(VOCABULARY_FILE, "utf8");
    expect(source.startsWith("#!renown/1.1\n")).toBeTrue();
    expect(parseDiagnostics(source, "vocabulary/memoir.rn")).toEqual([]);
  });

  test("every declared name passes the renown 1.1 rag-name grammar", () => {
    for (const name of Object.keys(tags())) {
      expect(isRagNameForVersion(name, "renown/1.1")).toBeTrue();
    }
  });

  test("the readable document and the enforced registry declare the same typed names", () => {
    expect(namedInVocabulary("declares")).toEqual(vocabularyTagNames());
  });

  test("every structural name the document claims is a valid 1.1 rag name, and none is registry-typed", () => {
    const structural = namedInVocabulary("structural");
    expect(structural.length).toBeGreaterThan(0);
    for (const name of structural) {
      expect(isRagNameForVersion(name, "renown/1.1")).toBeTrue();
      expect(Object.keys(tags())).not.toContain(name);
    }
  });

  test("the handle roster is declared by the corpus, on the influence-share dimension alone", () => {
    const handles = handleTagNames();
    expect(handles.length).toBeGreaterThan(0);
    for (const name of handles) {
      expect(tags()[name]!.modifierKinds).toEqual(["scalar"]);
      expect(tags()[name]!.required ?? false).toBeFalse();
    }
  });

  test("the registry file is a well-formed `renown/registry@2` layer", () => {
    const outcome = parseRegistryFile(readFileSync(REGISTRY_FILE, "utf8"));
    expect(outcome.ok).toBeTrue();
  });

  test("the adversarial corpus carries a byte-identical copy of the declarations", () => {
    expect(readFileSync(ADVERSARIAL_REGISTRY_FILE, "utf8")).toBe(readFileSync(REGISTRY_FILE, "utf8"));
  });
});

describe("T1.1 — a record using every declared tag compiles", () => {
  test("the full-vocabulary probe indexes with no diagnostic", () => {
    const indexed = indexProbe({
      "full.rn": probe(
        [
          "{<A thought. ^mem(thought) ^at[1755129600] ^author(agent-fable) ^house(root) ^handle(alpha)>}",
          "",
          "{<A decision, with its narrative beneath it. {<the narrative. ^moir ^handle(beta)>} ^mem(decision) ^at[1755133200] ^author(agent-fable) ^house(root) ^handle(gamma)>}",
          "",
          "{<A result. ^mem(result) ^at[1755136800] ^author(agent-fable) ^house(root) ^handle(delta) ^influence(alpha[0.5],beta[0.5])>}",
          "",
          "{<An outcome. ^mem(outcome) ^at[1755140400] ^author(primary-superuser) ^house(root) ^handle(epsilon) ^value-kind(merged) ^unit(count) ^amount(n[10],d[1]) ^about(gamma) ^influence(delta[1])>}",
          "",
          "{<A view. ^mem(attention) ^at[1755144000] ^author(site-sarthak-one) ^house(root) ^handle(zeta) ^about(gamma)>}",
          "",
          "{<A like. ^mem(like) ^at[1755147600] ^author(reader-one) ^house(root) ^handle(eta) ^about(gamma)>}",
          "",
          "{<A ruling. ^mem(ruling) ^at[1755151200] ^author(primary-superuser) ^house(root) ^handle(theta) ^about(gamma)>}",
        ].join("\n"),
      ),
    });
    expect(indexed.diagnostics).toEqual([]);
    expect(indexed.ok).toBeTrue();
  });
});

describe("T1.1 — `^influence(x[1.5])` fails RN006", () => {
  test("a share above one is a declaration violation on the influence-share dimension", () => {
    const indexed = indexProbe({
      "over.rn": probe("{<An outcome. ^mem(outcome) ^at[1] ^house(root) ^handle(y) ^influence(x[1.5])>}"),
    });
    expect(codesOf(indexed)).toEqual(["RN006"]);
    expect(indexed.diagnostics[0]!.diagnostic.message).toContain("1.5");
    expect(indexed.diagnostics[0]!.diagnostic.severity).toBe("error");
  });

  test("a negative share is a declaration violation too", () => {
    const indexed = indexProbe({
      "under.rn": probe("{<An outcome. ^mem(outcome) ^at[1] ^house(root) ^handle(y) ^influence(x[-0.5])>}"),
    });
    expect(codesOf(indexed)).toEqual(["RN006"]);
  });

  test("a share inside [0,1] does not violate", () => {
    const indexed = indexProbe({
      "ok.rn": probe("{<An outcome. ^mem(outcome) ^at[1] ^house(root) ^handle(y) ^influence(x[1],alpha[0])>}"),
    });
    expect(indexed.diagnostics).toEqual([]);
  });

  test("MUTATION GUARD: the influence-share domain is exactly the closed unit interval", () => {
    const share = dimensions()["influence-share"]!;
    expect(share["scale"]).toBe("probability");
    expect(share["domain"]).toEqual({ lo: "0", hi: "1", loClosed: true, hiClosed: true });
  });
});

describe("T1.1 — `^will` and `^potential` are reserved output rags", () => {
  test("a record may not write `^will` at all", () => {
    const bare = indexProbe({ "w.rn": probe("{<A mem. ^mem(thought) ^at[1] ^house(root) ^will>}") });
    expect(codesOf(bare)).toEqual(["RN006"]);
    const scalar = indexProbe({ "w2.rn": probe("{<A mem. ^mem(thought) ^at[1] ^house(root) ^will[1]>}") });
    expect(codesOf(scalar)).toEqual(["RN006"]);
    const meta = indexProbe({ "w3.rn": probe("{<A mem. ^mem(thought) ^at[1] ^house(root) ^will(n[13],d[32])>}") });
    expect(codesOf(meta)).toEqual(["RN006"]);
  });

  test("a record may not write `^potential` at all", () => {
    const bare = indexProbe({ "p.rn": probe("{<A mem. ^mem(thought) ^at[1] ^house(root) ^potential>}") });
    expect(codesOf(bare)).toEqual(["RN006"]);
    const scalar = indexProbe({ "p2.rn": probe("{<A mem. ^mem(thought) ^at[1] ^house(root) ^potential[0.25]>}") });
    expect(codesOf(scalar)).toEqual(["RN006"]);
  });

  test("the reservation is spelled as an empty `modifierKinds` plus `required`", () => {
    for (const reserved of ["will", "potential"]) {
      const declaration = tags()[reserved];
      expect(declaration).toBeDefined();
      expect(declaration!.required).toBeTrue();
      expect(declaration!.modifierKinds).toEqual([]);
    }
  });
});

describe("T1.1 — the numeric vocabulary", () => {
  test("`^at` admits an integer epoch and rejects a fractional one", () => {
    expect(indexProbe({ "a.rn": probe("{<m ^mem(thought) ^at[0] ^house(root)>}") }).diagnostics).toEqual([]);
    expect(codesOf(indexProbe({ "b.rn": probe("{<m ^mem(thought) ^at[1.5] ^house(root)>}") }))).toEqual(["RN006"]);
    expect(codesOf(indexProbe({ "c.rn": probe("{<m ^mem(thought) ^at[-1] ^house(root)>}") }))).toEqual(["RN006"]);
    expect(codesOf(indexProbe({ "d.rn": probe("{<m ^mem(thought) ^at ^house(root)>}") }))).toEqual(["RN006"]);
  });

  test("`^signal-weight` is withdrawn: it is not declared, so no value of it violates — policy owns it, not the record", () => {
    expect(Object.keys(tags())).not.toContain("signal-weight");
    expect(indexProbe({ "a.rn": probe("{<m ^mem(outcome) ^at[1] ^signal-weight[0.5] ^house(root)>}") }).diagnostics).toEqual([]);
    expect(indexProbe({ "b.rn": probe("{<m ^mem(outcome) ^at[1] ^signal-weight[2] ^house(root)>}") }).diagnostics).toEqual([]);
  });

  test("`^amount(n[..],d[..])` carries an exact rational: an integer numerator of either sign, a denominator of at least one", () => {
    expect(indexProbe({ "a.rn": probe("{<m ^mem(outcome) ^at[1] ^amount(n[-1],d[1]) ^house(root)>}") }).diagnostics).toEqual([]);
    expect(codesOf(indexProbe({ "b.rn": probe("{<m ^mem(outcome) ^at[1] ^amount(n[1],d[0]) ^house(root)>}") }))).toEqual(["RN006"]);
    expect(codesOf(indexProbe({ "c.rn": probe("{<m ^mem(outcome) ^at[1] ^amount(n[0.5],d[1]) ^house(root)>}") }))).toEqual(["RN006"]);
  });

  test("R0.1's glued spelling `n13` cannot carry a negative numerator, which is why the record uses `n[..]`", () => {
    // `n-1` scans as the NAME `n-1` under the 1.1 grammar (a `-` followed by a
    // digit run is a name segment), so ADR-0048 R0.1's `^will(n13,d32)` has no
    // spelling for a refund's -1. The bracketed form does.
    const graph = parseRecord(probe("{<m ^amount(n-1,d1) ^amount(n[-1],d[1])>}"), "spelling.rn");
    const trees = [...graph.ragIds].map((id) => metaTree(graph, id)).filter((tree) => tree.name === "amount");
    expect(trees[0]!.children[0]).toMatchObject({ name: "n-1", modifier: null });
    expect(trees[1]!.children[0]).toMatchObject({ name: "n", modifier: { kind: "scalar", value: "-1" } });
  });
});

describe("T1.1 — the declaration set is monotone", () => {
  /** Every `renown-registry.json` in the tree that is not the memoir's own. */
  function otherRegistries(dir: string, found: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry === ".git" || entry === "dist" || entry === ".worktrees") continue;
      const path = join(dir, entry);
      const stats = statSync(path);
      if (stats.isDirectory()) otherRegistries(path, found);
      else if (entry === "renown-registry.json" && !path.startsWith(MEMOIR_DIR)) found.push(path);
    }
    return found;
  }

  test("no other corpus registry in the repository declares a memoir tag name", () => {
    const memoirNames = new Set(Object.keys(tags()));
    const collisions: string[] = [];
    for (const path of otherRegistries(REPO_ROOT)) {
      const parsed = JSON.parse(readFileSync(path, "utf8")) as { tags?: Record<string, unknown> };
      for (const name of Object.keys(parsed.tags ?? {})) {
        if (memoirNames.has(name)) collisions.push(`${path}: ${name}`);
      }
    }
    expect(collisions).toEqual([]);
  });

  test("the declarations live only under conformance/memoir, so no existing fixture can see them", () => {
    expect(REGISTRY_FILE.startsWith(MEMOIR_DIR)).toBeTrue();
    expect(ADVERSARIAL_REGISTRY_FILE.startsWith(MEMOIR_DIR)).toBeTrue();
  });
});
