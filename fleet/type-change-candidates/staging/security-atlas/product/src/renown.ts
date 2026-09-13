import { createHash } from 'node:crypto';
import { core } from './authority.ts';

export const SEGMENTATION = 'bun-1.3.10-icu-74.2-unicode-15.1-en-word';
if (process.versions.bun !== '1.3.10' || process.versions.icu !== '74.2' || process.versions.unicode !== '15.1') {
  throw new Error('The pinned Renown word segmenter is unavailable. Use Bun 1.3.10 with ICU 74.2.');
}
const segmenter = new Intl.Segmenter('en', { granularity: 'word' });
export const words = (text: string) => [...segmenter.segment(text)].filter(p => p.isWordLike);
export const digest = (text: string | Uint8Array) => createHash('sha256').update(text).digest('hex');
const escape = (text: string) => text.replace(/\^|\{<|>\}/g, match => '\\' + match);
const unescape = (text: string) => text.replace(/\\(\^|\{<|>\})/g, '$1');
export type Value = null | string | boolean | number | Value[] | { [key: string]: Value };

export function parse(source: string, documentId = 'record.rn') {
  if (Buffer.byteLength(source) > 2_000_000) throw new Error('Record exceeds the two megabyte admission limit.');
  if (!source.isWellFormed()) throw new Error('Ill-formed Unicode cannot be preserved.');
  const out = core.parseDocument(source, { documentId: documentId as never, profile: core.textProfile });
  if (!out.ok) throw new Error('Invalid Renown: ' + out.diagnostics.map(d => d.code).join(', '));
  return out;
}

export function validate(source: string, documentId = 'record.rn') {
  const parsed = parse(source, documentId);
  const rows = [...parsed.graph.sequences.values()];
  const ragIds = parsed.graph.ragIds;
  const bytes = Buffer.from(source);
  const violations: { id: string; units: number; startByte: number }[] = [];
  const children = new Map<string, typeof rows>();
  for (const row of rows) {
    const parent = row.sequence[0];
    if (parent) children.set(parent, [...(children.get(parent) ?? []), row]);
  }
  const extent = (id: string): number => {
    const row = parsed.graph.sequences.get(id as never)!;
    return Math.max(row.span!.endByte, ...row.sequence[2].map(child => extent(child))) + (row.sequence[2].length ? 1 : 0);
  };
  let maximum = 0;
  for (const row of rows) {
    if (row.virtualKind || !row.span) continue;
    let units = 0;
    if (ragIds.has(row.id as never)) {
      units = words(row.sequence[1]).length + row.sequence[2].length;
    } else {
      const descendants = children.get(row.id) ?? [];
      const ranges = descendants.map(child => ragIds.has(child.id as never)
        ? [child.span!.startByte - (bytes[child.span!.startByte - 1] === 94 ? 1 : 0), extent(child.id)]
        : [child.span!.startByte, child.span!.endByte]).sort((a, b) => a[0]! - b[0]!);
      let direct = '', cursor = row.span.startByte + 2;
      for (const [start, end] of ranges) {
        if (start! > cursor) direct += bytes.subarray(cursor, start).toString('utf8') + ' ';
        cursor = Math.max(cursor, end!);
      }
      direct += bytes.subarray(cursor, row.span.endByte - 2).toString('utf8');
      units = words(unescape(direct)).length + descendants.length;
    }
    maximum = Math.max(maximum, units);
    if (units > 15) violations.push({ id: row.id, units, startByte: row.span.startByte });
  }
  const roots = (children.get(parsed.documentRootId) ?? []).filter(r => !ragIds.has(r.id as never));
  let cursor = 0;
  for (const row of roots) {
    if (bytes.subarray(cursor, row.span!.startByte).toString().trim()) throw new Error('Authoritative text must be inside a sequence.');
    cursor = row.span!.endByte;
  }
  if (bytes.subarray(cursor).toString().trim()) throw new Error('Authoritative text must be inside a sequence.');
  if (violations.length) throw new Error('Fifteen-unit invariant failed: ' + JSON.stringify(violations));
  return { parsed, maximum, sequences: rows.filter(r => !r.virtualKind).length, segmentation: SEGMENTATION };
}

function group(nodes: string[], tag: string): string {
  while (nodes.length > 14) {
    const next: string[] = [];
    for (let i = 0; i < nodes.length; i += 14) next.push('{<^group ' + nodes.slice(i, i + 14).join('') + '>}');
    nodes = next;
  }
  return '{<^' + tag + ' ' + nodes.join('') + '>}';
}

function literal(text: string): string {
  if (!text.isWellFormed()) throw new Error('Ill-formed Unicode cannot be preserved.');
  const chunks: string[] = [];
  for (const part of text.split(/([\r\n\t`])/)) {
    if (/^[\r\n\t`]$/.test(part)) {
      chunks.push('{<^character ' + part.codePointAt(0) + '>}');
      continue;
    }
    const offsets = words(part).map(w => w.index);
    let from = 0;
    for (let i = 13; i < offsets.length; i += 13) {
      const to = offsets[i]!;
      chunks.push('{<^literal |' + escape(part.slice(from, to)) + '|>}');
      from = to;
    }
    if (part.length) chunks.push('{<^literal |' + escape(part.slice(from)) + '|>}');
  }
  return group(chunks, 'text');
}

export function encode(value: Value, rag?: string): string {
  const visit = (v: Value, depth: number): string => {
    if (depth > 64) throw new Error('Structured record nesting exceeds the admission limit.');
    if (v === null) return '{<^null >}';
    if (typeof v === 'string') return literal(v);
    if (typeof v === 'boolean') return '{<^boolean ' + v + '>}';
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) throw new Error('Nonfinite number.');
      return '{<^number ' + v + '>}';
    }
    if (Array.isArray(v)) return group(v.map(item => visit(item, depth + 1)), 'list');
    return group(Object.entries(v).sort(([a], [b]) => a.localeCompare(b, 'en')).map(([key, item]) =>
      '{<^field ' + literal(key) + visit(item, depth + 1) + '>}'), 'object');
  };
  if (rag && !/^[a-z][a-z-]*$/.test(rag)) throw new Error('Invalid record kind.');
  const body = visit(value, 0);
  const result = rag ? '{<^' + rag + ' ' + body + '>}' : body;
  validate(result);
  if (JSON.stringify(canonical(decode(result))) !== JSON.stringify(canonical(value))) throw new Error('Renown round trip failed.');
  return result + '\n';
}

function canonical(value: Value): Value {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b, 'en')).map(([k, v]) => [k, canonical(v)]));
  return value;
}

export function decode(source: string): Value {
  const { parsed } = validate(source);
  const rows = [...parsed.graph.sequences.values()];
  const kids = (id: string) => rows.filter(r => r.sequence[0] === id && !parsed.graph.ragIds.has(r.id as never));
  const tag = (id: string) => parsed.graph.sequences.get(id as never)!.sequence[2].map(rid => parsed.graph.sequences.get(rid)!.sequence[1]);
  const expanded = (id: string): typeof rows => kids(id).flatMap(row => tag(row.id).includes('group') ? expanded(row.id) : [row]);
  const visit = (row: typeof rows[number], depth: number): Value => {
    if (depth > 96) throw new Error('Record nesting exceeds the decoding limit.');
    const tags = tag(row.id), child = expanded(row.id);
    if (tags.includes('literal')) {
      if (!row.sequence[1].startsWith('|') || !row.sequence[1].endsWith('|')) throw new Error('Invalid literal frame.');
      return row.sequence[1].slice(1, -1);
    }
    if (tags.includes('character')) {
      const code = Number(row.sequence[1]);
      if (![9, 10, 13, 96].includes(code)) throw new Error('Invalid character escape.');
      return String.fromCodePoint(code);
    }
    if (tags.includes('text')) {
      const fragments = child.map(c => visit(c, depth + 1));
      if (fragments.some(f => typeof f !== 'string')) throw new Error('Invalid text fragments.');
      return fragments.join('');
    }
    if (tags.includes('null')) return null;
    if (tags.includes('number')) { const n = Number(row.sequence[1]); if (!Number.isFinite(n)) throw new Error('Invalid number.'); return n; }
    if (tags.includes('boolean')) { if (!['true', 'false'].includes(row.sequence[1])) throw new Error('Invalid boolean.'); return row.sequence[1] === 'true'; }
    if (tags.includes('list')) return child.map(c => visit(c, depth + 1));
    if (tags.includes('object')) {
      const obj: { [key: string]: Value } = Object.create(null);
      for (const field of child) {
        const pair = kids(field.id);
        if (!tag(field.id).includes('field') || pair.length !== 2) throw new Error('Invalid field.');
        const name = visit(pair[0]!, depth + 1);
        if (typeof name !== 'string' || Object.hasOwn(obj, name)) throw new Error('Invalid or repeated field name.');
        obj[name] = visit(pair[1]!, depth + 1);
      }
      return obj;
    }
    if (child.length === 1) return visit(child[0]!, depth + 1);
    throw new Error('Unknown structured Renown record.');
  };
  const roots = kids(parsed.documentRootId);
  if (roots.length !== 1) throw new Error('Expected one structured Renown root.');
  return visit(roots[0]!, 0);
}
