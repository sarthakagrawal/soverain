// The fold tree. Root -> one fold per value of the spine axis -> one leaf per record.
import { axisOf, type OversightAxis, type OversightDeclaration, type Record_ } from "./declaration.js";

export interface Descent {
  readonly to: string;
  readonly label: string;
  readonly preview: string;
}

export interface Segment {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  /** 0 = lightest state, ascending. */
  readonly rank: number;
}

export interface Fold {
  readonly id: string;
  readonly level: number;
  readonly group?: string;
  readonly title: string;
  readonly sentence: string;
  readonly items: readonly Record_[];
  readonly segments: readonly Segment[];
  readonly changed: string;
  readonly call: string;
  readonly descents: readonly Descent[];
  readonly leaf: boolean;
  readonly record?: Record_;
}

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const plural = (n: number, s: string, p?: string) => `${n} ${n === 1 ? s : p ?? `${s}s`}`;

export function segmentsFor(declaration: OversightDeclaration, items: readonly Record_[]): readonly Segment[] {
  const axis = axisOf(declaration, declaration.state);
  return (axis.states ?? []).map((s, rank) => ({
    key: s.key,
    label: s.label,
    rank,
    count: items.filter((i) => str(i[axis.field]) === s.key).length,
  }));
}

function groupBy(axis: OversightAxis, records: readonly Record_[]): Map<string, Record_[]> {
  const out = new Map<string, Record_[]>();
  for (const r of records) {
    const k = str(r[axis.field]);
    if (!out.has(k)) out.set(k, []);
    (out.get(k) as Record_[]).push(r);
  }
  return out;
}

function sortKeys(axis: OversightAxis, keys: readonly string[]): readonly string[] {
  // Declared states order ANY axis, not just the colouring one. Without this a
  // lifecycle sorts alphabetically, which reads as an order and is not one.
  if (axis.states && axis.states.length > 0) {
    const rank = new Map(axis.states.map((s, i) => [s.key, i]));
    return [...keys].sort((a, b) => (rank.get(a) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b) ?? Number.MAX_SAFE_INTEGER));
  }
  if (axis.order === "numeric" || keys.every((k) => k !== "" && !Number.isNaN(Number(k)))) {
    return [...keys].sort((a, b) => {
      const na = Number(a), nb = Number(b);
      if (Number.isNaN(na)) return 1;
      if (Number.isNaN(nb)) return -1;
      return na - nb;
    });
  }
  return [...keys].sort((a, b) => a.localeCompare(b));
}

function labelFor(axis: OversightAxis, items: readonly Record_[], key: string): string {
  const declared = axis.states?.find((s) => s.key === key);
  if (declared) return declared.label;
  if (axis.labelField) {
    const v = items.find((i) => str(i[axis.labelField as string]).length > 0);
    if (v) return str(v[axis.labelField as string]);
  }
  if (key === "") return "(none)";
  return axis.order === "numeric" || !Number.isNaN(Number(key)) ? `${axis.label} ${key}` : key.charAt(0).toUpperCase() + key.slice(1);
}

/** The top state (highest rank) is the "done" end of the ordered axis. */
function topState(declaration: OversightDeclaration) {
  const axis = axisOf(declaration, declaration.state);
  const states = axis.states ?? [];
  return { axis, state: states[states.length - 1] };
}

export function buildFolds(declaration: OversightDeclaration, records: readonly Record_[]): readonly Fold[] {
  const folds: Fold[] = [];
  const spine = axisOf(declaration, declaration.spine);
  const { axis: stateAxis, state: top } = topState(declaration);
  const done = (r: Record_) => str(r[stateAxis.field]) === top?.key;
  const doneCount = records.filter(done).length;
  const open = records.length - doneCount;

  const groups = groupBy(spine, records);
  const keys = sortKeys(spine, [...groups.keys()]);
  const otherAxes = declaration.axes.filter((a) => a.id !== spine.id && a.id !== stateAxis.id);

  folds.push({
    id: "root",
    level: 0,
    title: declaration.title,
    sentence: `${records.length} records across ${plural(keys.length, spine.label.toLowerCase())}, ${doneCount} at ${str(top?.label).toLowerCase()}.`,
    items: records,
    segments: segmentsFor(declaration, records),
    changed: `${doneCount} of ${records.length} are ${str(top?.label).toLowerCase()}. ${open === 0 ? "None are open." : `${open} still open.`}`,
    call: open === 0 ? `Nothing is open on this axis.` : `Move the ${open} not yet ${str(top?.label).toLowerCase()}.`,
    descents: keys.slice(0, 3).map((k) => {
      const items = groups.get(k) as Record_[];
      return {
        to: `spine-${k}`,
        label: labelFor(spine, items, k),
        preview: `${plural(items.length, "record")}, ${items.filter(done).length} ${str(top?.label).toLowerCase()}.`,
      };
    }),
    leaf: false,
  });

  for (const k of keys) {
    const items = groups.get(k) as Record_[];
    const d = items.filter(done).length;
    const secondary = otherAxes[0];
    const descents: Descent[] = [];
    if (secondary) {
      const sub = groupBy(secondary, items);
      for (const sk of sortKeys(secondary, [...sub.keys()]).slice(0, 3)) {
        const si = sub.get(sk) as Record_[];
        const first = si[0];
        if (!first) throw new Error(`empty group for key "${sk}"`);
        descents.push({
          to: `leaf-${str(first[declaration.identity.id])}`,
          label: labelFor(secondary, si, sk),
          preview: `${plural(si.length, "record")} here from this ${secondary.label.toLowerCase()}.`,
        });
      }
    }
    folds.push({
      id: `spine-${k}`,
      level: 1,
      group: "spine",
      title: labelFor(spine, items, k),
      sentence: `${plural(items.length, "record")} on this ${spine.label.toLowerCase()}, ${d} already ${str(top?.label).toLowerCase()}.`,
      items,
      segments: segmentsFor(declaration, items),
      changed: `${d} of ${items.length} ${str(top?.label).toLowerCase()}.`,
      call: d === items.length ? `Nothing open here.` : `Move the ${items.length - d} still open here.`,
      descents,
      leaf: false,
    });
  }

  for (const r of records) {
    const id = str(r[declaration.identity.id]);
    const title = str(r[declaration.identity.title]) || "(untitled)";
    const stateLabel = (stateAxis.states ?? []).find((s) => s.key === str(r[stateAxis.field]))?.label ?? "(no state)";
    folds.push({
      id: `leaf-${id}`,
      level: 2,
      title,
      sentence: `${labelFor(spine, [r], str(r[spine.field]))}, ${stateLabel.toLowerCase()}.`,
      items: [r],
      segments: segmentsFor(declaration, [r]),
      changed: `${stateAxis.label}: ${stateLabel.toLowerCase()}.`,
      call: done(r) ? `Nothing is owed on this axis.` : `Move it to ${str(top?.label).toLowerCase()}.`,
      descents: [],
      leaf: true,
      record: r,
    });
  }

  return folds;
}
