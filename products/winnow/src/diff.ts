import { hash, utf8 } from "./model";
export interface Chunk { kind: "same" | "added" | "removed"; text: string; beforeStart: number; afterStart: number; }
// {<Every display chunk reconstructs the exact input. A bounded coarse fallback changes granularity, never source bytes. ^invariant>}
export function compareText(before: string, after: string) {
  const tokens = (s: string) => s.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) || [];
  const a = tokens(before), b = tokens(after);
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < a.length-prefix && suffix < b.length-prefix && a[a.length-1-suffix] === b[b.length-1-suffix]) suffix++;
  const left = a.slice(prefix, a.length-suffix), right = b.slice(prefix, b.length-suffix);
  const pieces: Array<{kind: Chunk["kind"]; text: string}> = [];
  const push = (kind: Chunk["kind"], value: string) => {
    if (!value) return;
    const last = pieces.at(-1);
    if (last?.kind === kind) last.text += value; else pieces.push({kind, text: value});
  };
  push("same", a.slice(0,prefix).join(""));
  let coarse = left.length * right.length > 2_000_000;
  if (coarse) { push("removed", left.join("")); push("added", right.join("")); }
  else {
    const cols = right.length + 1;
    const table = new Uint32Array((left.length + 1) * cols);
    for (let i = left.length-1; i >= 0; i--) for (let j = right.length-1; j >= 0; j--)
      table[i*cols+j] = left[i] === right[j] ? 1+table[(i+1)*cols+j+1]! : Math.max(table[(i+1)*cols+j]!,table[i*cols+j+1]!);
    let i = 0, j = 0;
    while (i < left.length || j < right.length) {
      if (i < left.length && j < right.length && left[i] === right[j]) { push("same", left[i++]!); j++; }
      else if (i < left.length && (j === right.length || table[(i+1)*cols+j]! >= table[i*cols+j+1]!)) push("removed", left[i++]!);
      else push("added", right[j++]!);
    }
  }
  push("same", suffix ? a.slice(a.length-suffix).join("") : "");
  let beforeStart = 0, afterStart = 0;
  const chunks: Chunk[] = pieces.map(p => {
    const chunk = {...p, beforeStart, afterStart};
    if (p.kind !== "added") beforeStart += utf8(p.text).length;
    if (p.kind !== "removed") afterStart += utf8(p.text).length;
    return chunk;
  });
  return { beforeHash: hash(before), afterHash: hash(after), coarse, chunks,
    addedBytes: chunks.filter(c=>c.kind==="added").reduce((n,c)=>n+utf8(c.text).length,0),
    removedBytes: chunks.filter(c=>c.kind==="removed").reduce((n,c)=>n+utf8(c.text).length,0) };
}
