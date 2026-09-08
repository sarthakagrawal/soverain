import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { indexCorpus, openIndex } from "@soverain/renown-index";
import { recall, type RecallEnvelope } from "./recall.js";

export interface ScopedDocument { readonly path: string; readonly renown: string; readonly sourceDigest: string }
export interface ScopedRecallRequest {
  readonly documents: readonly ScopedDocument[];
  readonly question: string;
  readonly temporaryDirectory: string;
  readonly authorizeRead: (path: string) => void;
}
export interface ScopedRecallResult {
  readonly recall: RecallEnvelope;
  readonly text: readonly { path: string; lines: readonly number[] }[];
  readonly debt: readonly { path: string; question: string; missingRags: readonly string[]; lines: readonly number[] }[];
  readonly corpusDigest: string;
}

/** {<Only explicitly authorized projected documents enter this short-lived index. Registry discovery cannot read the wider workspace, and lexical search sees exactly the same corpus. ^contract ^scope ^retrieval>} */
export function recallScoped(request: ScopedRecallRequest): ScopedRecallResult {
  const temporary = mkdtempSync(join(request.temporaryDirectory, "renown-scope-"));
  const corpus = join(temporary, "corpus"); mkdirSync(corpus);
  const handle = openIndex({ db: join(temporary, "index.sqlite"), env: {} });
  try {
    const mapping = new Map<string, string>();
    request.documents.forEach((document, i) => {
      request.authorizeRead(document.path);
      const projected = `${i}.rn`; mapping.set(projected, document.path);
      writeFileSync(join(corpus, projected), document.renown);
    });
    const indexed = indexCorpus(handle, corpus, {});
    if (!indexed.ok || indexed.report.failed !== 0) throw new Error("scoped Renown corpus validation failed");
    const result = recall(handle, corpus, request.question);
    const translate = <T extends { path: string }>(span: T): T => ({ ...span, path: mapping.get(span.path) ?? span.path });
    const translated = { ...result, corpus: { ...result.corpus, root: "scope:readable-corpus" }, hits: result.hits.map(hit => ({ ...hit, span: translate(hit.span) })), gaps: result.gaps.map(gap => ({ ...gap, spans: gap.spans.map(translate) })) };
    const terms = request.question.toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length > 2);
    const text = request.documents.flatMap(document => {
      request.authorizeRead(document.path);
      const lines = document.renown.split("\n").flatMap((line, index) => terms.some(term => line.toLowerCase().includes(term)) ? [index + 1] : []);
      return lines.length ? [{ path: document.path, lines }] : [];
    });
    const structured = new Set(translated.hits.map(hit => hit.span.path));
    const debt = text.filter(hit => !structured.has(hit.path)).map(hit => ({ ...hit, question: request.question, missingRags: result.gaps.map(gap => gap.lexeme) }));
    const corpusDigest = createHash("sha256").update(JSON.stringify(request.documents.map(d => [d.path, d.sourceDigest]))).digest("hex");
    return { recall: translated, text, debt, corpusDigest };
  } finally { handle.close(); rmSync(temporary, { recursive: true, force: true }); }
}
