#!/usr/bin/env bun
/**
 * `bun run dialectic/synthesis/rag-hegelian-dialectic/sweep-2.ts [--root hegelian-dialectic] [--dir rags] [--json]`
 *
 * The two sweeps round two of run rag-hegelian-dialectic owes, mechanised, so the
 * enumeration is a command and not a sentence.
 *
 * CLASS 1 — a unit of text a reader meets (a prose sequence's PROJECTION, or a
 * comprehension item's question and expected answer) that carries a section
 * address and names no work IN THAT SAME UNIT. "The Logic" is not a work name
 * here: two of the books quoted in this corpus are called that, which is the
 * confusion the class exists to find.
 *
 * CLASS 2 — a quoted span a reader meets, whose CHAIN from the root carries no
 * work title, or carries titles among which the quotation's own work is missing.
 * The chain is the tool's own: `chainFor` then `renderPacket`, the very bytes the
 * blind judge reads. The quotation's true work is not declared here; it is read
 * from the `work:` field of the quotation record in the same file whose `text:`
 * contains the span, so the corpus is measured against its own citation and not
 * against this script's opinion.
 *
 * CLASS 3 — a `^source(x)` token naming an identifier that no quotation record in
 * the same file declares with an `id:` field. The strip removes the token, so no
 * reader is misled by it; what is wrong is that it costs a unit and resolves to
 * nothing. This class was not one of the two the orchestration required; it is the
 * mechanical form of amendment A3, written here because a decision to declare the
 * ids is worth nothing without a check that they stay declared.
 *
 * Exit 1 when any class is non-empty, so the sweep can gate a commit.
 */
import { loadCorpus, chainFor, renderPacket, reachableFrom, type Corpus, type RagFile } from "../../../packages/dialectic-core/src/chain.js";
import type { UnitCount } from "../../../packages/dialectic-core/src/units.js";

const argv = process.argv.slice(2);
const value = (name: string, fallback: string): string => {
  const at = argv.indexOf(name);
  return at === -1 ? fallback : argv[at + 1]!;
};
const root = value("--root", "hegelian-dialectic");
const dir = value("--dir", "rags");
const json = argv.includes("--json");

/** A numbered address into a work: "section 88", "sections 79 to 82", "§ 94", "B. IV. A". */
const ADDRESS = /(?:\bsections?\s+\d+(?:\s*(?:to|-|–|and)\s*\d+)?|§+\s*\d+|\bparagraphs?\s+\d+|\bchapters?\s+\d+|\b[A-Z]\.\s?[IVXL]+\.\s?[A-Z]\b)/giu;

/** Unambiguous titles. Bare "Logic" is deliberately absent: it names two different books here. */
const WORKS: readonly { readonly key: string; readonly re: RegExp }[] = [
  { key: "encyclopaedia-logic", re: /Encyclopa?edia|Shorter Logic/iu },
  { key: "science-of-logic", re: /Science of Logic/iu },
  { key: "phenomenology", re: /Phenomenology/iu },
  { key: "philosophy-of-right", re: /Philosophy of Right/iu },
  { key: "philosophy-of-history", re: /Philosophy of History|Lectures on the Philosophy/iu },
];
const worksIn = (text: string): readonly string[] => WORKS.filter((work) => work.re.test(text)).map((work) => work.key);

const corpus: Corpus = loadCorpus(dir);
const reachable = reachableFrom(corpus, root);
const files = [...corpus.files.values()].filter((file) => reachable.has(file.name)).sort((a, b) => a.path.localeCompare(b.path));

// ---------------------------------------------------------------- class one
interface ClassOneHit { readonly file: string; readonly line: number; readonly kind: "prose" | "item"; readonly address: string; readonly works: readonly string[]; readonly text: string; }
const classOne: ClassOneHit[] = [];
/** Every unit of text the class-one predicate was applied to, so the JSON receipt IS the enumeration. */
const classOneExamined: { readonly file: string; readonly line: number; readonly kind: "prose" | "item"; readonly addresses: readonly string[]; readonly works: readonly string[] }[] = [];
const recordFields = (raw: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/u)) {
    const trimmed = line.trim();
    const colon = trimmed.indexOf(":");
    if (colon > 0) out[trimmed.slice(0, colon).trim()] = trimmed.slice(colon + 1).trim();
  }
  return out;
};
for (const file of files) {
  for (const count of file.counts) {
    let text: string;
    let kind: "prose" | "item";
    if (count.isRecord) {
      const fields = recordFields(count.value);
      if (fields["record"] !== "comprehension-item") continue;
      text = `${fields["target"] ?? ""} ${fields["question"] ?? ""} ${fields["answer"] ?? ""}`;
      kind = "item";
    } else {
      if (count.depth !== 0) continue; // a nested clause is read inside its parent; the parent's projection contains it
      text = count.value;
      kind = "prose";
    }
    const addresses = [...text.matchAll(ADDRESS)].map((match) => match[0]!.replace(/\s+/gu, " "));
    const works = worksIn(text);
    classOneExamined.push({ file: file.path, line: count.startLine, kind, addresses, works });
    if (addresses.length === 0) continue;
    if (works.length > 0) continue;
    classOne.push({ file: file.path, line: count.startLine, kind, address: addresses.join(" | "), works, text: text.replace(/\s+/gu, " ") });
  }
}

// ---------------------------------------------------------------- class two
const normalize = (text: string): string => text.replace(/[‘’“”]/gu, "'").replace(/\s+/gu, " ").trim().toLowerCase();
interface Quotation { readonly work: string; readonly translator: string; readonly text: string; }
const quotationsOf = (file: RagFile): readonly Quotation[] =>
  file.counts
    .filter((count) => count.isRecord)
    .map((count) => recordFields(count.value))
    .filter((fields) => fields["record"] === "quotation")
    .map((fields) => ({ work: fields["work"] ?? "", translator: fields["translator"] ?? "", text: normalize(fields["text"] ?? "") }));

interface ClassTwoHit { readonly file: string; readonly line: number; readonly span: string; readonly trueWork: string | null; readonly trueWorkKey: string | null; readonly packetWorks: readonly string[]; readonly verdict: "ok" | "no-work" | "wrong-work" | "unattributed" | "scholarship"; }
const classTwo: ClassTwoHit[] = [];
const SPAN = /["“]([^"”]{8,})["”]/gu;
const CITES = new Set(["quote", "verbatim", "source"]);
const sourceIds = (file: RagFile, count: UnitCount): readonly string[] => {
  const lines = file.source.split(/\r?\n/u).slice(count.startLine - 1, count.endLine).join("\n");
  return [...lines.matchAll(/\^source\(([^)]+)\)/gu)].map((match) => match[1]!);
};
/** An identifier's leading work name, when the corpus wrote one: `encyclopaedia-logic-96` -> encyclopaedia-logic. */
const ID_WORKS: readonly { readonly key: string; readonly re: RegExp }[] = [
  { key: "encyclopaedia-logic", re: /^encyclopaedia-logic/u },
  { key: "phenomenology", re: /^phenomenology/u },
  { key: "philosophy-of-right", re: /^philosophy-of-right/u },
  { key: "philosophy-of-history", re: /^philosophy-of-history/u },
  { key: "scholarship", re: /^sep-|^ndpr-/u },
];
for (const file of files) {
  const quotations = quotationsOf(file);
  for (const count of file.counts) {
    if (count.isRecord || count.depth !== 0) continue;
    const cites = count.ragNames.some((rag) => CITES.has(rag));
    const spans = [...count.value.matchAll(SPAN)].map((match) => match[1]!);
    if (spans.length === 0 && !cites) continue;
    if (spans.length === 0) spans.push(count.value.replace(/\s+/gu, " "));
    const chain = chainFor(corpus, root, file, count);
    const packetWorks = chain === null ? [] : worksIn(renderPacket(chain, "headed"));
    for (const span of spans) {
      const needle = normalize(span);
      const source = quotations.find((quotation) => quotation.text.includes(needle));
      const ids = sourceIds(file, count);
      const byId = ids.map((id) => ID_WORKS.find((work) => work.re.test(id))?.key).find((key) => key !== undefined) ?? null;
      const trueWork = source?.work ?? (ids.length > 0 ? `by source rag ${ids.join(", ")}` : null);
      const trueWorkKey = source !== undefined ? (worksIn(source.work)[0] ?? null) : byId;
      const verdict: ClassTwoHit["verdict"] =
        trueWorkKey === "scholarship" ? "scholarship"
          : trueWorkKey === null ? "unattributed"
          : packetWorks.length === 0 ? "no-work"
          : packetWorks.includes(trueWorkKey) ? "ok"
          : "wrong-work";
      classTwo.push({ file: file.path, line: count.startLine, span, trueWork, trueWorkKey, packetWorks, verdict });
    }
  }
}

// -------------------------------------------------------------- class three
interface ClassThreeHit { readonly file: string; readonly line: number; readonly id: string; }
const classThree: ClassThreeHit[] = [];
let tokensSeen = 0;
for (const file of files) {
  const declared = new Set(
    file.counts
      .filter((count) => count.isRecord)
      .map((count) => recordFields(count.value))
      .filter((fields) => fields["record"] === "quotation" && fields["id"] !== undefined)
      .map((fields) => fields["id"]!),
  );
  const inRecord = new Set<number>();
  for (const count of file.counts) if (count.isRecord) for (let line = count.startLine; line <= count.endLine; line += 1) inRecord.add(line);
  for (const [index, line] of file.source.split(/\r?\n/u).entries()) {
    if (inRecord.has(index + 1)) continue; // a record is data: a token quoted inside one is not a citation
    for (const match of line.matchAll(/\^source\(([^)]+)\)/gu)) {
      tokensSeen += 1;
      if (!declared.has(match[1]!)) classThree.push({ file: file.path, line: index + 1, id: match[1]! });
    }
  }
}

const failing = classTwo.filter((hit) => hit.verdict !== "ok" && hit.verdict !== "scholarship");
if (json) {
  process.stdout.write(`${JSON.stringify({ root, dir, files: files.length, classOneExamined, classOne, classTwo, classThree, tokensSeen }, null, 2)}\n`);
} else {
  process.stdout.write(`sweep-2 over ${dir} rooted at ${root}: ${files.length} reachable rag files\n`);
  process.stdout.write(`class 1 examined ${classOneExamined.length} units of text (${classOneExamined.filter((unit) => unit.kind === "prose").length} prose sequences, ${classOneExamined.filter((unit) => unit.kind === "item").length} comprehension items), of which ${classOneExamined.filter((unit) => unit.addresses.length > 0).length} carry an address\n\n`);
  process.stdout.write(`CLASS 1 — an address with no work named in the same unit of text: ${classOne.length}\n`);
  for (const hit of classOne) process.stdout.write(`  ${hit.file}:${hit.line} [${hit.kind}] ${hit.address}\n      ${hit.text.slice(0, 130)}\n`);
  process.stdout.write(`\nCLASS 2 — quoted spans: ${classTwo.length} examined, ${failing.length} whose chain does not carry the work\n`);
  for (const hit of classTwo) {
    const mark = hit.verdict === "ok" ? "ok        " : hit.verdict === "scholarship" ? "not a tr. " : hit.verdict === "no-work" ? "NO WORK   " : hit.verdict === "wrong-work" ? "WRONG WORK" : "UNSOURCED ";
    process.stdout.write(`  ${mark} ${hit.file}:${hit.line}  chain names [${hit.packetWorks.join(", ") || "-"}]  needs [${hit.trueWorkKey ?? "?"}]\n      "${hit.span.slice(0, 96)}"\n`);
  }
  process.stdout.write(`\nCLASS 3 — a source token naming an identifier no record in its file declares: ${classThree.length} of ${tokensSeen} tokens\n`);
  for (const hit of classThree) process.stdout.write(`  ${hit.file}:${hit.line} ^source(${hit.id}) resolves to nothing\n`);
  process.stdout.write(`\nclass 1: ${classOne.length}    class 2: ${failing.length} of ${classTwo.length}    class 3: ${classThree.length} of ${tokensSeen}\n`);
}
process.exit(classOne.length + failing.length + classThree.length === 0 ? 0 : 1);
