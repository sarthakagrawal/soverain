export type Hunk = {
  readonly offset: number;
  readonly removed: Uint8Array;
  readonly inserted: Uint8Array;
};
export type Delta = { readonly hunks: readonly Hunk[] };

const EMPTY = new Uint8Array(0);

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

export function isCanonical(d: Delta): boolean {
  const arr = d.hunks;
  for (let i = 0; i < arr.length; i++) {
    const h = arr[i]!;
    if (bytesEqual(h.removed, h.inserted)) return false;
    if (i + 1 < arr.length && !(arr[i + 1]!.offset > h.offset + h.removed.length)) return false;
  }
  return true;
}

export function canonicalize(hunks: readonly Hunk[]): Delta {
  // {<Rule 1 — canonical order is offset-ascending; sorting first lets every
  // later rule scan hunks in one linear pass over predecessor order. ^invariant>}
  let arr = hunks.slice().sort((x, y) => x.offset - y.offset);

  // {<Rule 2 — two hunks touching the same byte range cannot both be honest
  // descriptions of one edit, so an overlap is refused rather than silently
  // reconciled: reconciling it would mint a delta for an edit nobody made. ^hazard>}
  for (let i = 0; i + 1 < arr.length; i++) {
    const a = arr[i]!;
    const nextH = arr[i + 1]!;
    if (a.offset + a.removed.length > nextH.offset) {
      throw new Error(`canonicalize: overlapping hunks at offsets ${a.offset} and ${nextH.offset}`);
    }
  }

  let changed = true;
  while (changed) {
    changed = false;

    // {<Rule 3 — a hunk whose removed bytes equal its inserted bytes is a
    // no-op a capture stream can still emit (a save with no change); keeping
    // it would give one edit two encodings. ^invariant>}
    const dropped = arr.filter((h) => !bytesEqual(h.removed, h.inserted));
    if (dropped.length !== arr.length) {
      arr = dropped;
      changed = true;
    }

    // {<Rule 4 — hunks that abut with no untouched byte between them must
    // fuse into one, otherwise the same edit has more than one canonical
    // shape and idempotence breaks. ^invariant>}
    const merged: Hunk[] = [];
    for (const h of arr) {
      const prev = merged[merged.length - 1];
      if (prev !== undefined && prev.offset + prev.removed.length === h.offset) {
        merged[merged.length - 1] = {
          offset: prev.offset,
          removed: concatBytes(prev.removed, h.removed),
          inserted: concatBytes(prev.inserted, h.inserted),
        };
        changed = true;
      } else {
        merged.push(h);
      }
    }
    arr = merged;
  }

  return { hunks: arr };
}

export function identityDelta(): Delta {
  return { hunks: [] };
}

export function wholeContentReplace(oldContent: Uint8Array, newContent: Uint8Array): Delta {
  return canonicalize([{ offset: 0, removed: oldContent, inserted: newContent }]);
}

export function applyDelta(d: Delta, content: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  let cursor = 0;
  for (const h of d.hunks) {
    parts.push(content.slice(cursor, h.offset));
    const end = h.offset + h.removed.length;
    // {<The removed bytes are checked against the actual predecessor content
    // byte-for-byte before anything is applied; this is what stops a delta
    // from silently rewriting bytes nobody removed. ^hazard>}
    if (end > content.length || !bytesEqual(content.slice(h.offset, end), h.removed)) {
      throw new Error(`applyDelta: removed bytes at offset ${h.offset} do not match content`);
    }
    parts.push(h.inserted);
    cursor = end;
  }
  parts.push(content.slice(cursor));
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

export function invert(d: Delta): Delta {
  let shift = 0;
  const hunks: Hunk[] = d.hunks.map((h) => {
    const inverted: Hunk = { offset: h.offset + shift, removed: h.inserted, inserted: h.removed };
    shift += h.inserted.length - h.removed.length;
    return inverted;
  });
  return { hunks };
}

type Seg =
  | { readonly kind: "copy"; readonly iStart: number; readonly iLen: number; readonly pStart: number }
  | {
      readonly kind: "insert";
      readonly iStart: number;
      readonly iLen: number;
      readonly bytes: Uint8Array;
      readonly srcHunkIndex: number;
    };

export function compose(d1: Delta, d2: Delta): Delta {
  // {<compose never reads or allocates the intermediate content: d1's hunks
  // alone describe it as a handful of {copy-range-from-predecessor, literal}
  // segments, and d2's hunks are mapped onto those segments by arithmetic, so
  // a gigabyte-wide copy segment costs one object, not a gigabyte of bytes. ^why>}
  const segs: Seg[] = [];
  let predCursor = 0;
  let iCursor = 0;
  d1.hunks.forEach((h, idx) => {
    if (h.offset > predCursor) {
      segs.push({ kind: "copy", iStart: iCursor, iLen: h.offset - predCursor, pStart: predCursor });
      iCursor += h.offset - predCursor;
    }
    if (h.inserted.length > 0) {
      segs.push({ kind: "insert", iStart: iCursor, iLen: h.inserted.length, bytes: h.inserted, srcHunkIndex: idx });
      iCursor += h.inserted.length;
    }
    predCursor = h.offset + h.removed.length;
  });
  segs.push({ kind: "copy", iStart: iCursor, iLen: Infinity, pStart: predCursor });

  let segIdx = 0;
  const advanceTo = (pos: number): void => {
    while (segs[segIdx]!.iStart + segs[segIdx]!.iLen <= pos) segIdx++;
  };

  const insertEdits = new Map<number, Array<{ localOff: number; localLen: number; bytes: Uint8Array }>>();
  const pushEdit = (idx: number, localOff: number, localLen: number, bytes: Uint8Array): void => {
    const existing = insertEdits.get(idx);
    if (existing) existing.push({ localOff, localLen, bytes });
    else insertEdits.set(idx, [{ localOff, localLen, bytes }]);
  };

  const outHunks: Hunk[] = [];

  for (const h2 of d2.hunks) {
    const sPos = h2.offset;
    const ePos = h2.offset + h2.removed.length;
    let insertPlaced = false;
    const takeInsert = (): Uint8Array => {
      if (insertPlaced) return EMPTY;
      insertPlaced = true;
      return h2.inserted;
    };

    if (sPos === ePos) {
      advanceTo(sPos);
      const seg = segs[segIdx]!;
      if (seg.kind === "copy") {
        outHunks.push({ offset: seg.pStart + (sPos - seg.iStart), removed: EMPTY, inserted: takeInsert() });
      } else {
        pushEdit(seg.srcHunkIndex, sPos - seg.iStart, 0, takeInsert());
      }
      continue;
    }

    let curPos = sPos;
    while (curPos < ePos) {
      advanceTo(curPos);
      const seg = segs[segIdx]!;
      const segEnd = seg.iStart + seg.iLen;
      const chunkEnd = Math.min(ePos, segEnd);
      const localStart = curPos - seg.iStart;
      const localLen = chunkEnd - curPos;
      if (seg.kind === "copy") {
        const removedSlice = h2.removed.slice(curPos - sPos, curPos - sPos + localLen);
        outHunks.push({ offset: seg.pStart + localStart, removed: removedSlice, inserted: takeInsert() });
      } else {
        pushEdit(seg.srcHunkIndex, localStart, localLen, takeInsert());
      }
      curPos = chunkEnd;
    }
  }

  const resultHunks: Hunk[] = d1.hunks.map((h, idx) => {
    const edits = insertEdits.get(idx);
    if (!edits) return h;
    let rebuilt = EMPTY;
    let cursor = 0;
    const take = (start: number, endPos: number): Uint8Array => {
      const out = new Uint8Array(endPos - start);
      out.set(h.inserted.subarray(start, endPos));
      return out;
    };
    for (const ed of edits) {
      rebuilt = concatBytes(concatBytes(rebuilt, take(cursor, ed.localOff)), ed.bytes) as Uint8Array<ArrayBuffer>;
      cursor = ed.localOff + ed.localLen;
    }
    rebuilt = concatBytes(rebuilt, take(cursor, h.inserted.length)) as Uint8Array<ArrayBuffer>;
    return { offset: h.offset, removed: h.removed, inserted: rebuilt };
  });

  return canonicalize([...resultHunks, ...outHunks]);
}

export function encodeDelta(d: Delta): Uint8Array {
  if (!isCanonical(d)) {
    throw new Error("encodeDelta: refuses to encode a non-canonical delta");
  }
  let total = 4;
  for (const h of d.hunks) total += 8 + 4 + h.removed.length + 4 + h.inserted.length;
  const buf = new Uint8Array(total);
  const view = new DataView(buf.buffer);
  let p = 0;
  view.setUint32(p, d.hunks.length, false);
  p += 4;
  for (const h of d.hunks) {
    view.setBigUint64(p, BigInt(h.offset), false);
    p += 8;
    view.setUint32(p, h.removed.length, false);
    p += 4;
    buf.set(h.removed, p);
    p += h.removed.length;
    view.setUint32(p, h.inserted.length, false);
    p += 4;
    buf.set(h.inserted, p);
    p += h.inserted.length;
  }
  return buf;
}

export function decodeDelta(bytes: Uint8Array): Delta {
  if (bytes.length < 4) throw new Error("decodeDelta: truncated payload (missing header)");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 0;
  const count = view.getUint32(p, false);
  p += 4;
  const hunks: Hunk[] = [];
  for (let i = 0; i < count; i++) {
    if (p + 8 > bytes.length) throw new Error("decodeDelta: truncated payload (offset)");
    const offset = Number(view.getBigUint64(p, false));
    p += 8;
    if (p + 4 > bytes.length) throw new Error("decodeDelta: truncated payload (removedLen)");
    const removedLen = view.getUint32(p, false);
    p += 4;
    if (p + removedLen > bytes.length) throw new Error("decodeDelta: truncated payload (removed)");
    const removed = new Uint8Array(removedLen);
    removed.set(bytes.subarray(p, p + removedLen));
    p += removedLen;
    if (p + 4 > bytes.length) throw new Error("decodeDelta: truncated payload (insertedLen)");
    const insertedLen = view.getUint32(p, false);
    p += 4;
    if (p + insertedLen > bytes.length) throw new Error("decodeDelta: truncated payload (inserted)");
    const inserted = new Uint8Array(insertedLen);
    inserted.set(bytes.subarray(p, p + insertedLen));
    p += insertedLen;
    hunks.push({ offset, removed, inserted });
  }
  if (p !== bytes.length) throw new Error("decodeDelta: trailing bytes after last hunk");
  // decodeDelta refuses a payload that parses cleanly but decodes to hunks
  // that are not canonical (descending offsets, overlaps, or no-op hunks).
  const d: Delta = { hunks };
  if (!isCanonical(d)) throw new Error("decodeDelta: decoded content is not canonical");
  return d;
}
