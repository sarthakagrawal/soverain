// soverain/oversight@1 — a project's declaration of how it is overseen.
//
// A declaration says: what the records are, which axes classify them, which
// axis the folds descend on, which axis colours the bars, and what may be
// counted. The last one carries the rule that matters: a metric must name a
// field that exists on the records, or declare itself unmeasured WITH A REASON.
// There is no third option, so a dashboard cannot show a number nothing backs.

export interface OversightAxisState {
  readonly key: string;
  readonly label: string;
}

export interface OversightAxis {
  readonly id: string;
  readonly label: string;
  /** Record field this axis reads. */
  readonly field: string;
  /** Optional field carrying a human label for the value (e.g. category_name). */
  readonly labelField?: string;
  /** Ordered states, lightest-to-darkest. Required for the `state` axis. */
  readonly states?: readonly OversightAxisState[];
  readonly order?: "natural" | "numeric";
}

export interface OversightMetric {
  readonly id: string;
  readonly label: string;
  /** Field backing this metric. Required unless `unmeasured` is declared. */
  readonly field?: string;
  /** Count records whose `field` equals this. Defaults to counting non-null. */
  readonly equals?: string | number | boolean;
  /** The honest zero: this cannot be measured yet, and here is why. */
  readonly unmeasured?: { readonly reason: string };
}

/**
 * A field computed from another before folding. The case that forces it: a
 * content tree where the lifecycle stage is carried by the directory, not by
 * frontmatter. Declaring the mapping keeps it inspectable instead of hiding it
 * in a renderer.
 */
export interface DerivedField {
  readonly field: string;
  readonly from: string;
  /** Longest matching prefix of `from` wins. */
  readonly prefix: { readonly [prefix: string]: string };
  readonly fallback?: string;
}

export interface OversightDeclaration {
  readonly schema: "soverain/oversight@1";
  readonly project: string;
  readonly title: string;
  readonly source: { readonly path: string; readonly collection?: string };
  readonly identity: { readonly id: string; readonly title: string };
  readonly axes: readonly OversightAxis[];
  /** Axis id the folds descend on. */
  readonly spine: string;
  /** Axis id whose ordered states colour every bar. */
  readonly state: string;
  readonly metrics: readonly OversightMetric[];
  readonly derived?: readonly DerivedField[];
  readonly note?: string;
}

export type Record_ = { readonly [key: string]: unknown };

export interface DeclarationProblem {
  readonly code: string;
  readonly message: string;
}

const has = (r: Record_, f: string) => Object.prototype.hasOwnProperty.call(r, f);

/**
 * Validates a declaration against the records it will render. Returns every
 * problem found; an empty array means the declaration is renderable.
 */
export function validateDeclaration(
  declaration: OversightDeclaration,
  records: readonly Record_[],
): readonly DeclarationProblem[] {
  const problems: DeclarationProblem[] = [];
  const p = (code: string, message: string) => problems.push({ code, message });

  if (declaration.schema !== "soverain/oversight@1") p("schema", `unknown schema "${String(declaration.schema)}"`);
  if (records.length === 0) p("no-records", "the source resolved to zero records");

  const ids = new Set<string>();
  for (const axis of declaration.axes) {
    if (ids.has(axis.id)) p("duplicate-axis", `two axes share the id "${axis.id}"`);
    ids.add(axis.id);
    if (records.length > 0 && !records.some((r) => has(r, axis.field))) {
      p("axis-field-missing", `axis "${axis.id}" reads field "${axis.field}", which no record carries`);
    }
  }

  const spine = declaration.axes.find((a) => a.id === declaration.spine);
  if (!spine) p("spine-unknown", `spine "${declaration.spine}" is not one of the declared axes`);

  const state = declaration.axes.find((a) => a.id === declaration.state);
  if (!state) p("state-unknown", `state axis "${declaration.state}" is not one of the declared axes`);
  else if (!state.states || state.states.length === 0) {
    p("state-unordered", `state axis "${state.id}" must declare ordered states — the bars are coloured by them`);
  } else {
    const declared = new Set(state.states.map((s) => s.key));
    for (const r of records) {
      const v = r[state.field];
      if (v !== undefined && v !== null && !declared.has(String(v))) {
        p("state-undeclared", `record state "${String(v)}" is not among the declared states of "${state.id}"`);
        break;
      }
    }
  }

  // THE RULE. A metric names a field that exists, or declares itself unmeasured
  // with a reason. Silence is not an option, so no number is ever unbacked.
  const metricIds = new Set<string>();
  for (const m of declaration.metrics) {
    if (metricIds.has(m.id)) p("duplicate-metric", `two metrics share the id "${m.id}"`);
    metricIds.add(m.id);
    const measured = typeof m.field === "string" && m.field.length > 0;
    if (measured && m.unmeasured) p("metric-both", `metric "${m.id}" declares both a field and unmeasured`);
    if (!measured && !m.unmeasured) {
      p("metric-unbacked", `metric "${m.id}" names no field and does not declare itself unmeasured — a number nothing backs`);
    }
    if (!measured && m.unmeasured && m.unmeasured.reason.trim().length === 0) {
      p("metric-no-reason", `metric "${m.id}" is unmeasured but gives no reason`);
    }
    if (measured && records.length > 0 && !records.some((r) => has(r, m.field as string))) {
      p("metric-field-missing", `metric "${m.id}" reads field "${m.field}", which no record carries — declare it unmeasured instead`);
    }
  }

  return problems;
}

/** Applies every declared derived field. Pure; returns new records. */
export function applyDerived(
  declaration: OversightDeclaration,
  records: readonly Record_[],
): readonly Record_[] {
  const derived = declaration.derived ?? [];
  if (derived.length === 0) return records;
  return records.map((r) => {
    const next: { [k: string]: unknown } = { ...r };
    for (const d of derived) {
      const source = String(r[d.from] ?? "");
      let best = "";
      let value = d.fallback;
      for (const [prefix, mapped] of Object.entries(d.prefix)) {
        if (source.startsWith(prefix) && prefix.length >= best.length) { best = prefix; value = mapped; }
      }
      if (value !== undefined) next[d.field] = value;
    }
    return next;
  });
}

export function axisOf(declaration: OversightDeclaration, id: string): OversightAxis {
  const axis = declaration.axes.find((a) => a.id === id);
  if (!axis) throw new Error(`no axis "${id}"`);
  return axis;
}

export interface MetricValue {
  readonly id: string;
  readonly label: string;
  readonly measured: boolean;
  readonly value: number | null;
  readonly total: number;
  readonly reason?: string;
}

export function computeMetrics(
  declaration: OversightDeclaration,
  records: readonly Record_[],
): readonly MetricValue[] {
  return declaration.metrics.map((m): MetricValue => {
    if (typeof m.field !== "string" || m.field.length === 0) {
      return { id: m.id, label: m.label, measured: false, value: null, total: records.length, reason: m.unmeasured?.reason ?? "" };
    }
    const field = m.field;
    const value = records.filter((r) =>
      m.equals === undefined ? r[field] !== undefined && r[field] !== null : String(r[field]) === String(m.equals),
    ).length;
    return { id: m.id, label: m.label, measured: true, value, total: records.length };
  });
}
