import { deepEqual, equal, ok } from "node:assert/strict";
import { test } from "node:test";

import { applyDerived, computeMetrics, validateDeclaration, type OversightDeclaration } from "../src/oversight/declaration.ts";
import { buildFolds } from "../src/oversight/fold.ts";
import { lintFolds, MAX_DESCENTS, MAX_WORDS } from "../src/oversight/lint.ts";
import { parseFrontmatter } from "../src/oversight/source.ts";
import { pickRamp } from "../src/oversight/render.ts";

const base: OversightDeclaration = {
  schema: "soverain/oversight@1",
  project: "t", title: "T",
  source: { path: "x.json" },
  identity: { id: "id", title: "title" },
  axes: [
    { id: "grp", label: "Group", field: "grp" },
    { id: "st", label: "State", field: "st", states: [{ key: "a", label: "A" }, { key: "b", label: "B" }] },
  ],
  spine: "grp", state: "st",
  metrics: [{ id: "done", label: "done", field: "st", equals: "b" }],
};
const records = [
  { id: "1", title: "One", grp: "x", st: "a" },
  { id: "2", title: "Two", grp: "x", st: "b" },
  { id: "3", title: "Three", grp: "y", st: "b" },
];

test("a clean declaration validates", () => {
  deepEqual(validateDeclaration(base, records), []);
});

test("a metric with no field and no unmeasured declaration is REFUSED", () => {
  const d = { ...base, metrics: [{ id: "ghost", label: "ghost" }] } as OversightDeclaration;
  const codes = validateDeclaration(d, records).map((p) => p.code);
  ok(codes.includes("metric-unbacked"), "an unbacked number must be refused");
});

test("an unmeasured metric passes only WITH a reason", () => {
  const withReason = { ...base, metrics: [{ id: "sent", label: "sent", unmeasured: { reason: "no call record exists" } }] } as OversightDeclaration;
  deepEqual(validateDeclaration(withReason, records), []);
  const without = { ...base, metrics: [{ id: "sent", label: "sent", unmeasured: { reason: "  " } }] } as OversightDeclaration;
  ok(validateDeclaration(without, records).some((p) => p.code === "metric-no-reason"));
});

test("a metric naming a field no record carries is REFUSED", () => {
  const d = { ...base, metrics: [{ id: "w", label: "w", field: "written" }] } as OversightDeclaration;
  ok(validateDeclaration(d, records).some((p) => p.code === "metric-field-missing"));
});

test("the state axis must declare ordered states", () => {
  const d = { ...base, axes: [{ id: "grp", label: "G", field: "grp" }, { id: "st", label: "S", field: "st" }] } as OversightDeclaration;
  ok(validateDeclaration(d, records).some((p) => p.code === "state-unordered"));
});

test("a state present in the data but undeclared is REFUSED", () => {
  ok(validateDeclaration(base, [...records, { id: "4", title: "F", grp: "y", st: "zzz" }]).some((p) => p.code === "state-undeclared"));
});

test("an unknown spine is REFUSED", () => {
  ok(validateDeclaration({ ...base, spine: "nope" } as OversightDeclaration, records).some((p) => p.code === "spine-unknown"));
});

test("metrics count, and unmeasured ones carry null rather than zero", () => {
  const d = { ...base, metrics: [base.metrics[0]!, { id: "s", label: "s", unmeasured: { reason: "why" } }] } as OversightDeclaration;
  const m = computeMetrics(d, records);
  equal(m[0]?.value, 2);
  equal(m[1]?.value, null, "an unmeasured metric is null, never 0 — 0 would read as a measurement");
  equal(m[1]?.measured, false);
});

test("derived fields map by longest prefix, with a fallback", () => {
  const d = { ...base, derived: [{ field: "stage", from: "_p", prefix: { "a/": "one", "a/b/": "two" }, fallback: "none" }] } as OversightDeclaration;
  const out = applyDerived(d, [{ _p: "a/x" }, { _p: "a/b/y" }, { _p: "z/q" }]);
  equal(out[0]?.stage, "one");
  equal(out[1]?.stage, "two", "the longer prefix must win");
  equal(out[2]?.stage, "none");
});

test("every fold's bar segments sum to its item count", () => {
  for (const f of buildFolds(base, records)) {
    if (f.leaf) continue;
    equal(f.segments.reduce((a, s) => a + s.count, 0), f.items.length, `fold ${f.id}`);
  }
});

test("folds respect the descent cap", () => {
  for (const f of buildFolds(base, records)) ok(f.descents.length <= MAX_DESCENTS);
});

test("a clean fold tree lints clean", () => {
  deepEqual(lintFolds(buildFolds(base, records)), []);
});

test("an over-long sentence BREAKS the lint", () => {
  const folds = buildFolds(base, records);
  const long = { ...folds[0]!, sentence: Array.from({ length: MAX_WORDS + 1 }, () => "word").join(" ") };
  const v = lintFolds([long, ...folds.slice(1)]);
  equal(v.length, 1);
  equal(v[0]?.rule, "sentence");
});

test("a declared exemption is skipped, and only that one", () => {
  const folds = buildFolds(base, records);
  const broken = { ...folds[0]!, sentence: "", changed: "", call: "" };
  ok(lintFolds([broken, ...folds.slice(1)]).length > 0);
  deepEqual(lintFolds([broken, ...folds.slice(1)], [{ id: broken.id, reason: "declared" }]), []);
});

test("frontmatter parses scalars and simple lists", () => {
  const fm = parseFrontmatter('---\ntitle: "A Note"\nfeatured: true\ncount: 3\nauthorIds:\n  - one\n  - two\n---\nbody');
  equal(fm.title, "A Note");
  equal(fm.featured, true);
  equal(fm.count, 3);
  deepEqual(fm.authorIds, ["one", "two"]);
});

test("the ordinal ramp is the right length and never repeats a step", () => {
  for (const mode of ["light", "dark"] as const) {
    for (const n of [2, 3, 4, 5, 6]) {
      const ramp = pickRamp(n, mode);
      equal(ramp.length, n);
      equal(new Set(ramp).size, n, `${mode} ramp of ${n} must have distinct steps`);
    }
  }
});
