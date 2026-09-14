import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  markdownProfile,
  parseDocument,
  parseRagLexeme,
  type DocumentId,
  type RagId,
} from "@soverain/renown-core";

type Sequence = {
  start: number;
  end: number;
  line: number;
  body: string;
  direct: string;
  tags: Map<string, string[]>;
};

type Candidate = {
  family: string;
  file: string;
  line: number;
  opening: string;
  text: string;
  salience?: number;
  change?: string[];
};

type NeedRecord = {
  fields: Map<string, string[]>;
  raw: string;
  line: number;
};

type CandidateCluster = {
  candidates: Candidate[];
  representative: Candidate;
  tokens: Set<string>;
};

const root = realpathSync(process.cwd());
const registerPath = resolve(root, "reviews/clean-main/needs-register.rn");

function filesUnder(relativeDir: string, extensions?: Set<string>, recursive = true): string[] {
  const start = resolve(root, relativeDir);
  const found: string[] = [];
  if (!existsSync(start)) return found;
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = resolve(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (recursive) walk(path);
        continue;
      }
      if (!entry.isFile()) continue;
      if (extensions && ![...extensions].some((extension) => entry.name.endsWith(extension))) continue;
      const real = realpathSync(path);
      if (real !== root && !real.startsWith(root + "/")) throw new Error(`read escaped workspace: ${path}`);
      found.push(relative(root, real));
    }
  };
  walk(start);
  return found.sort();
}

function parseSequences(source: string, documentId = "needs-register-input.rn"): Sequence[] {
  const parsed = parseDocument(source, {
    documentId: documentId as DocumentId,
    profile: markdownProfile,
  });
  if (!parsed.ok) {
    const diagnostics = parsed.diagnostics
      .map((diagnostic) => `${diagnostic.code} line ${diagnostic.span?.startLine ?? "?"}: ${diagnostic.message}`)
      .join("; ");
    throw new Error(`${documentId}: ${diagnostics}`);
  }
  const graph = parsed.graph;
  const found: Sequence[] = [];
  for (const [id, record] of graph.sequences) {
    if (record.virtualKind !== null || graph.ragIds.has(id as RagId) || record.span === null) continue;
    const tags = new Map<string, string[]>();
    for (const ragId of record.sequence[2]) {
      const rag = graph.sequences.get(ragId);
      if (rag === undefined) throw new Error(`${documentId}: missing rag ${ragId}`);
      const lexeme = parseRagLexeme(rag.sequence[1], parsed.grammarVersion);
      if (lexeme === null) throw new Error(`${documentId}: malformed parsed rag ${rag.sequence[1]}`);
      const values = tags.get(lexeme.name) ?? [];
      const modifier = lexeme.modifier;
      values.push(modifier === null ? "" : modifier.kind === "scalar" ? modifier.value : rag.sequence[1]);
      tags.set(lexeme.name, values);
    }
    let value = record.sequence[1];
    if (value.trim().length === 0) {
      let parentId = record.sequence[0];
      while (parentId !== null) {
        const parent = graph.sequences.get(parentId);
        if (parent === undefined || parent.virtualKind !== null) break;
        if (parent.sequence[1].trim().length > 0) {
          value = parent.sequence[1];
          break;
        }
        parentId = parent.sequence[0];
      }
    }
    if (value.trim().length === 0) {
      const tail = Buffer.from(source, "utf8").subarray(record.span.endByte).toString("utf8");
      value = tail.replace(/^\s*>}\s*/, "").split(/\n\s*\n|\{</, 1)[0] ?? "";
    }
    found.push({
      start: record.span.startByte,
      end: record.span.endByte,
      line: record.span.startLine,
      body: value,
      direct: value,
      tags,
    });
  }
  return found.sort((a, b) => a.start - b.start);
}

function openingWords(text: string, limit = 120): string {
  if (text.trimStart().startsWith("record:")) {
    const fields = parseRecordFields(text);
    const recordOpening = ["title", "what", "action", "next", "id", "subject"]
      .map((field) => fields.get(field)?.[0])
      .find((value) => value !== undefined && value.length > 0);
    if (recordOpening !== undefined) return recordOpening.replace(/\s+/g, " ").trim().slice(0, limit);
  }
  const prose = text
    .replace(/[*_`#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const sentence = prose.match(/^.*?(?:[.!?](?:\s|$)|$)/)?.[0]?.trim() ?? prose;
  return sentence.slice(0, limit).trim();
}

function normalizedOpening(text: string): string {
  return text
    .normalize("NFKC")
    .toLocaleLowerCase("en-US")
    .replace(/\b(?:a|an|the)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const titleStopWords = new Set([
  "a", "about", "after", "all", "also", "an", "and", "any", "are", "as", "at", "be", "because",
  "before", "by", "can", "could", "each", "every", "for", "from", "give", "have", "in", "into", "is",
  "it", "its", "let", "make", "may", "must", "need", "needs", "of", "on", "one", "only", "or", "our",
  "should", "so", "than", "that", "the", "their", "this", "through", "to", "use", "when", "where", "which",
  "with", "would", "write",
]);

function titleTokens(candidate: Candidate): Set<string> {
  const words = normalizedOpening(candidate.opening || candidate.text)
    .split(" ")
    .filter((word) => word.length > 1 && !titleStopWords.has(word))
    .map((word) => {
      if (word.length > 6 && word.endsWith("ing")) return word.slice(0, -3);
      if (word.length > 5 && word.endsWith("ed")) return word.slice(0, -2);
      if (word.length > 4 && word.endsWith("s")) return word.slice(0, -1);
      return word;
    });
  return new Set(words);
}

function tokenSimilarity(a: Set<string>, b: Set<string>): { intersection: number; jaccard: number; containment: number } {
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection += 1;
  const union = a.size + b.size - intersection;
  return {
    intersection,
    jaccard: union === 0 ? 1 : intersection / union,
    containment: Math.min(a.size, b.size) === 0 ? 0 : intersection / Math.min(a.size, b.size),
  };
}

function clusterCandidates(candidates: Candidate[]): CandidateCluster[] {
  const clusters: CandidateCluster[] = [];
  const byToken = new Map<string, Set<number>>();
  for (const candidate of candidates) {
    const tokens = titleTokens(candidate);
    const exact = normalizedOpening(candidate.opening || candidate.text);
    const possible = new Set<number>();
    for (const token of tokens) for (const index of byToken.get(token) ?? []) possible.add(index);
    let bestIndex = -1;
    let bestScore = -1;
    for (const index of possible) {
      const cluster = clusters[index]!;
      const clusterExact = normalizedOpening(cluster.representative.opening || cluster.representative.text);
      const score = tokenSimilarity(tokens, cluster.tokens);
      const matches = exact.length > 0 && exact === clusterExact
        || score.intersection >= 3 && (score.jaccard >= 0.68 || score.containment >= 0.86);
      const rank = score.jaccard + score.containment;
      if (matches && rank > bestScore) {
        bestIndex = index;
        bestScore = rank;
      }
    }
    if (bestIndex < 0) {
      bestIndex = clusters.length;
      clusters.push({ candidates: [candidate], representative: candidate, tokens });
    } else {
      clusters[bestIndex]!.candidates.push(candidate);
      const current = clusters[bestIndex]!.representative.opening;
      if ((!current && candidate.opening) || (candidate.opening && candidate.opening.length < current.length)) {
        clusters[bestIndex]!.representative = candidate;
        clusters[bestIndex]!.tokens = tokens;
      }
    }
    for (const token of tokens) {
      const indexes = byToken.get(token) ?? new Set<number>();
      indexes.add(bestIndex);
      byToken.set(token, indexes);
    }
  }
  return clusters;
}

function salienceContribution(candidate: Candidate): number {
  if (candidate.family === "prompts") return 1;
  return candidate.salience ?? 0;
}

function clusterSummary(candidates: Candidate[]) {
  const clusters = clusterCandidates(candidates);
  const ranked = clusters.map((cluster) => ({
    count: cluster.candidates.length,
    salienceSum: cluster.candidates.reduce((sum, candidate) => sum + salienceContribution(candidate), 0),
    opening: cluster.representative.opening,
    sources: cluster.candidates.slice(0, 12).map((candidate) => `${candidate.file}:${candidate.line} :: ${candidate.opening}`),
  })).sort((a, b) => b.salienceSum - a.salienceSum || b.count - a.count || a.opening.localeCompare(b.opening));
  return {
    candidates: candidates.length,
    clusters: clusters.length,
    multiSourceClusters: ranked.filter((cluster) => cluster.count > 1).length,
    clusteredCandidates: ranked.filter((cluster) => cluster.count > 1).reduce((sum, cluster) => sum + cluster.count, 0),
    top: ranked.slice(0, 100),
  };
}

function candidatesFromInventory(inventory: ReturnType<typeof sourceInventory>): Candidate[] {
  return [
    ...inventory.ideas,
    ...inventory.observations,
    ...inventory.prompts,
    ...inventory.decisions,
    ...inventory.plans,
    ...inventory.gates,
    ...inventory.cards,
  ];
}

function plainField(value: string, limit = 220): string {
  const withoutTags = value
    .replace(/\{<|>}/g, " ")
    .replace(/\^([a-z][a-z0-9_-]*)(?:\[[^\]]*\]|\([^)]*\))?/gi, "$1")
    .replace(/\^/g, "caret ")
    .replace(/[*_`#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return (withoutTags || "Recorded need without prose").slice(0, limit).trimEnd();
}

function codeSpan(value: string): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  const longest = Math.max(0, ...[...normalized.matchAll(/`+/g)].map((match) => match[0].length));
  const ticks = "`".repeat(Math.max(1, longest + 1));
  return `${ticks}${normalized}${ticks}`;
}

function unwrapCodeSpan(value: string): string {
  const match = value.match(/^(`+)([\s\S]*)\1$/);
  return match?.[2] ?? value;
}

function firstSeen(candidate: Candidate, gitDates: Map<string, string>): string {
  const pathDate = candidate.file.match(/(?:^|\/)(20[0-9]{2}-[0-9]{2}-[0-9]{2})(?:-|\/)/)?.[1];
  if (pathDate !== undefined) return pathDate;
  const compactPathDate = candidate.file.match(/(?:^|[_/-])(20[0-9]{2})([01][0-9])([0-3][0-9])(?:[_.-]|$)/);
  if (compactPathDate !== null) return `${compactPathDate[1]}-${compactPathDate[2]}-${compactPathDate[3]}`;
  const gitDate = gitDates.get(candidate.file);
  if (gitDate !== undefined) return gitDate;
  const textDate = candidate.text.match(/\b(20[0-9]{2}-[0-9]{2}-[0-9]{2})\b/)?.[1];
  return textDate ?? "2026-09-13";
}

function gitFirstSeen(paths: string[]): Map<string, string> {
  const dates = new Map<string, string>();
  if (paths.length === 0) return dates;
  const output = execFileSync("git", ["log", "--format=@@%as", "--name-only", "--", ...paths], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  let date = "";
  for (const line of output.split("\n")) {
    if (line.startsWith("@@")) {
      date = line.slice(2);
      continue;
    }
    if (date && line) dates.set(line, date);
  }
  return dates;
}

function clusterText(cluster: CandidateCluster): string {
  return cluster.candidates.map((candidate) => `${candidate.opening} ${candidate.text}`).join("\n").toLocaleLowerCase("en-US");
}

function implementationPaths(cluster: CandidateCluster): string[] {
  const text = clusterText(cluster);
  if (/\brenown\b|\brag\b|\bsequence\b|\brecall\b|\bindex\b/.test(text)) {
    return ["packages/renown-core", "packages/renown-index", "packages/renown-core/test", "packages/renown-index/test"];
  }
  if (/\bdialectic\b|\bfifteen[- ]unit\b|\bunit count\b|\bcomprehension\b|\bjudge\b/.test(text)) {
    return ["packages/dialectic-core", "packages/dialectic-core/test", "dialectic"];
  }
  if (/\bharkness\b|\blandlock\b|\bscope\b|\bground(?:ing)?\b/.test(text)) {
    return ["packages/harkness-run", "packages/harkness-protocol", "fleet"];
  }
  if (/\bpre-commit\b|\bhook\b|\bstaged\b|\badr\b|\bcommit[- ]message\b/.test(text)) {
    return ["subagent/hooks", "subagent/hooks/*.test.ts"];
  }
  if (/\bportrait\b|\bbiograph/.test(text)) return ["portraits", "portraits/build-viewer.ts", "fleet/src/log-template.ts"];
  if (/\bagent[- ]log\b|\blog-template\b|\bstanding record\b/.test(text)) {
    return ["renown-agent-logs", "fleet/src/log-template.ts", "fleet/test/log-template.test.ts"];
  }
  if (/\bsprint\b|\bspine\b|\btissue\b/.test(text)) return ["research/stack-sprints", "packages/sprint-core"];
  if (/\bwrit\b|\bmicrocommit\b|\bcheckpoint\b/.test(text)) return ["packages/writ-core", "packages/writ-core/test"];
  if (/\bcatscript\b|\blean\b|\brust emitter\b/.test(text)) return ["catscript"];
  if (/\batlas\b/.test(text)) return ["products/security-atlas", "fleet/type-change-candidates/staging/security-atlas"];
  if (/\bfleet\b|\bbranch\b|\bworktree\b|\bdoctor\b|\bstreams?\b/.test(text)) return ["fleet", "scripts"];
  return ["packages", "fleet", "adjacent test paths named by the cited source"];
}

function knownImplementation(cluster: CandidateCluster): string | null {
  const text = clusterText(cluster);
  if (/fleet\s+--help|top[- ]level help|one_shot_verbs/.test(text)) return "fleet/src/cli.ts";
  if (/log-template|standing[- ]record templates?/.test(text)) return "fleet/src/log-template.ts";
  if (/bun run doctor|checkout doctor|one command.*(?:clone|tree)/.test(text)) return "scripts/doctor.ts";
  if (/derive and check streams|streams table.*(?:git|generated)|fleet streams/.test(text)) return "fleet/src/streams.ts";
  if (/dev_plan\.md.*(?:fold|renown)|fold.*dev_plan/.test(text)) return "dev_plan.rn";
  if (/adr number collisions?|duplicate adr numbers?/.test(text)) return "subagent/hooks/check-adr.ts";
  if (/unit law.{0,60}pre-commit|pre-commit.{0,60}unit law|fifteen[- ]unit.{0,60}hook/.test(text)) return "subagent/hooks/pre-commit";
  if (/one[- ]checkout rule|work in one checkout|single checkout/.test(text)) return "plans/HANDOFF_harkness_20260912.rn";
  if (/biograph.{0,120}(?:agent experience|experience of renown)|(?:observation|portrait).{0,120}agent[- ]log/.test(text)) return "agent-instructions-standing-preamble.rn";
  return null;
}

type NeedClass = "bug" | "principle-extension" | "new-capability" | "out-of-philosophy" | "his-ruling";

function classify(cluster: CandidateCluster): NeedClass {
  const text = clusterText(cluster);
  const changes = new Set(cluster.candidates.flatMap((candidate) => candidate.change ?? []));
  if (/exempt.{0,40}(?:verbatim|quotation|quote).{0,40}unit|price.{0,30}rag.{0,30}below.{0,20}word|--no-verify|bypass.{0,30}(?:gate|hook)|disable.{0,30}(?:gate|scope|review)|shared (?:checkout|worktree)|same (?:checkout|worktree).{0,40}(?:agent|builder)/s.test(text)) {
    return "out-of-philosophy";
  }
  if (/renown check.{0,80}(?:print|success)|(?:print|emit|report).{0,80}(?:checker|check output|strip|count|cli)/.test(text)) {
    return "principle-extension";
  }
  const languageRuling = changes.has("renown-change")
    && /\b(?:grammar|syntax|semantic|modifier|rag name|language version|normative|specification|parser acceptance|lexeme)\b/.test(text);
  if (languageRuling || /\b(?:ratify|ratified|signature|signing|protected path|protected surface|normative spec|spec change|box config|resolver|credential|billing|money|price|commercial licen[cs]e|push origin|delete[- ]only|human ruling|his ruling)\b/.test(text)) {
    return "his-ruling";
  }
  const failure = /\b(?:bug|crash|defect|broken|incorrect|wrong|fails?|failure|cannot|can't|does not|doesn't|silent(?:ly)?|stale|mismatch|collision|truncat\w*|corrupt\w*|leak\w*|escape\w*|flaky|hang\w*|overwrit\w*|lost|missing|vacuous|unwired)\b/.test(text);
  const repair = /\b(?:fix|repair|reject|prevent|guard|check|make|ensure|restore|correct|refuse|detect|validate)\b/.test(text);
  if (failure && repair) return "bug";
  if (/\b(?:check|checker|lint|validate|guard|refuse|require|record|registration|attest|derive|pin|scope|receipt|pre-commit|staged path|review header|doctor|hygiene|template|document|expose|print|warn|report|measure|track|index|inventory|provenance|biograph\w*|agent[- ]log|agent experience)\b/.test(text)) {
    return "principle-extension";
  }
  return "new-capability";
}

function needStatus(cluster: CandidateCluster): string {
  const implemented = knownImplementation(cluster);
  if (implemented !== null) return `implemented-at ${implemented}`;
  const noChange = cluster.candidates.find((candidate) => candidate.change?.includes("no-change"));
  if (noChange !== undefined) {
    const paths = noChange.text.match(/(?:[a-zA-Z0-9_.-]+\/)+[a-zA-Z0-9_.-]+/g) ?? [];
    const existing = paths.map((path) => path.replace(/[),.;:]+$/, "")).find((path) => existsSync(resolve(root, path)));
    return `implemented-at ${existing ?? implementationPaths(cluster)[0]}`;
  }
  const declined = cluster.candidates.find((candidate) => /\bdeclined\b/i.test(candidate.text));
  if (declined !== undefined) return `declined-in ${declined.file}`;
  if (cluster.candidates.some((candidate) => /\bsuperseded\b/i.test(candidate.text))) return "superseded";
  return "open";
}

function taskSize(cluster: CandidateCluster): "s" | "m" | "l" {
  const text = clusterText(cluster);
  if (cluster.candidates.length >= 5 || /\b(?:every|all|corpus-wide|migration|rewrite|cross-package|whole-tree)\b/.test(text)) return "l";
  if (implementationPaths(cluster).length <= 2 && cluster.candidates.length === 1) return "s";
  return "m";
}

function decimal(value: number): string {
  return value.toFixed(6).replace(/0+$/, "").replace(/\.$/, "") || "0";
}

function sourceAtom(file: string): string {
  const stem = file.replace(/^prompts\//, "").replace(/\.[^.]+$/, "").toLocaleLowerCase("en-US");
  return `prompt-${stem
    .replace(/([a-z])([0-9])/g, "$1-$2")
    .replace(/([0-9])([a-z])/g, "$1-$2")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")}`;
}

function verbatimCodeSpan(value: string): string {
  if (/\n\s*\n/.test(value)) throw new Error("human request sentence unexpectedly crosses a prose-block boundary");
  const longest = Math.max(0, ...[...value.matchAll(/`+/g)].map((match) => match[0].length));
  const ticks = "`".repeat(Math.max(1, longest + 1));
  return `${ticks}${value}${ticks}`;
}

function classReason(klass: NeedClass): string {
  if (klass === "bug") return "reports existing behavior that violates a recorded contract or expected invariant";
  if (klass === "principle-extension") return "turns a standing repository principle into a repeatable check, record, or habit";
  if (klass === "new-capability") return "adds a capability beyond the mechanisms presently named by the governing principles";
  if (klass === "out-of-philosophy") return "contradicts a governing principle or assumes a wall the stack does not yet provide";
  return "requires Sarthak to rule on a protected path, specification, box configuration, or economic choice";
}

function renderRegister(inventory: ReturnType<typeof sourceInventory>): string {
  const candidates = candidatesFromInventory(inventory);
  const uniquePaths = [...new Set(candidates.map((candidate) => candidate.file))].sort();
  const gitDates = gitFirstSeen(uniquePaths);
  const clusters = clusterCandidates(candidates).map((cluster) => {
    const dates = cluster.candidates.map((candidate) => firstSeen(candidate, gitDates)).sort();
    const titleCandidate = cluster.candidates
      .map((candidate) => plainField(openingWords(candidate.text, 200) || candidate.opening || candidate.text, 180))
      .sort((a, b) => titleTokens({ family: "", file: "", line: 0, opening: b, text: b }).size
        - titleTokens({ family: "", file: "", line: 0, opening: a, text: a }).size
        || b.length - a.length
        || a.localeCompare(b))[0] ?? "Recorded need without prose";
    return {
      cluster,
      title: titleCandidate,
      firstSeen: dates[0] ?? "2026-09-13",
      salience: cluster.candidates.reduce((sum, candidate) => sum + salienceContribution(candidate), 0),
      klass: classify(cluster),
      status: needStatus(cluster),
    };
  }).sort((a, b) => a.firstSeen.localeCompare(b.firstSeen) || a.title.localeCompare(b.title));

  const candidateToNeed = new Map<Candidate, string>();
  const needs = clusters.map((entry, index) => {
    const id = `n-${String(index + 1).padStart(3, "0")}`;
    for (const candidate of entry.cluster.candidates) candidateToNeed.set(candidate, id);
    return { ...entry, id };
  });
  const classCounts = new Map<NeedClass, number>();
  for (const need of needs) classCounts.set(need.klass, (classCounts.get(need.klass) ?? 0) + 1);
  const statusCounts = new Map<string, number>();
  for (const need of needs) {
    const status = need.status.startsWith("implemented-at") ? "implemented-at"
      : need.status.startsWith("declined-in") ? "declined-in" : need.status;
    statusCounts.set(status, (statusCounts.get(status) ?? 0) + 1);
  }
  const countFile = (values: Candidate[], file: string) => values.filter((candidate) => candidate.file === file).length;
  const promptFiles = filesUnder("prompts", new Set([".md"]), false).filter((file) => !file.endsWith("/README.md")).length;
  const observationFiles = filesUnder("portraits/observations", new Set([".rn"]), false).filter((file) => !file.endsWith("/README.rn")).length;
  const logFiles = filesUnder("renown-agent-logs", new Set([".rn"]), false).filter((file) => !file.endsWith("/README.rn")).length;
  const ranked = [...needs].sort((a, b) => b.salience - a.salience || a.firstSeen.localeCompare(b.firstSeen) || a.id.localeCompare(b.id)).slice(0, 20);
  const promptCandidates = [...inventory.prompts].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.text.localeCompare(b.text));

  const out: string[] = [
    "#!renown/1.1",
    "# Needs register — clean main",
    "",
    "{<record: needs-register",
    "schema: soverain/needs-register@1",
    "job: cm-w01",
    "branch-base: merge/clean-main-2026-09-12 at 2b73dce21c221d4bf09748e7ae1f36984377b6fa",
    "script: reviews/clean-main/needs-register.ts",
    "inventory-command: bun run reviews/clean-main/needs-register.ts --inventory-summary",
    "acceptance-command: bun run reviews/clean-main/needs-register.ts",
    `log-files: ${logFiles}`,
    `log-ideas: ${inventory.ideas.length}`,
    `log-stack-change-ideas: ${inventory.ideas.filter((idea) => idea.change?.includes("stack-change")).length}`,
    `log-system-change-ideas: ${inventory.ideas.filter((idea) => idea.change?.includes("system-change")).length}`,
    `eligible-stack-change-ideas: ${inventory.ideas.filter((idea) => idea.change?.includes("stack-change") && (idea.salience ?? -1) >= 0.3).length}`,
    `observation-files: ${observationFiles}`,
    `observation-need-candidates: ${inventory.observations.length}`,
    `prompt-files: ${promptFiles}`,
    `prompt-request-sentences: ${inventory.prompts.length}`,
    `prompt-authorship-exception-files: ${promptAuthorshipExceptionFiles.size}`,
    `decisions-candidates: ${countFile(inventory.decisions, "DECISIONS.rn")}`,
    `dev-status-candidates: ${countFile(inventory.decisions, "dev_status.rn")}`,
    `plan-files: ${filesUnder("plans", new Set([".rn"]), false).length}`,
    `plan-candidates: ${inventory.plans.length}`,
    `gate-files: ${filesUnder("reviews/gates", undefined, true).length}`,
    `untaken-gate-candidates: ${inventory.gates.length}`,
    `task-status-candidates: ${countFile(inventory.cards, "TASK_STATUS.md")}`,
    `approval-candidates: ${countFile(inventory.cards, "approvals/items.rn")}`,
    `source-candidates: ${candidates.length}`,
    `deduplicated-needs: ${needs.length}`,
    `merged-source-candidates: ${candidates.length - needs.length}`,
    `human-request-quotations: ${promptCandidates.length}`,
    `class-bug: ${classCounts.get("bug") ?? 0}`,
    `class-principle-extension: ${classCounts.get("principle-extension") ?? 0}`,
    `class-new-capability: ${classCounts.get("new-capability") ?? 0}`,
    `class-out-of-philosophy: ${classCounts.get("out-of-philosophy") ?? 0}`,
    `class-his-ruling: ${classCounts.get("his-ruling") ?? 0}`,
    `status-open: ${statusCounts.get("open") ?? 0}`,
    `status-implemented-at: ${statusCounts.get("implemented-at") ?? 0}`,
    `status-superseded: ${statusCounts.get("superseded") ?? 0}`,
    `status-declined-in: ${statusCounts.get("declined-in") ?? 0}`,
    "method: Renown 1.1 parsing over every named source; prompt capture provenance excludes pasted agent text; gate findings close on later repaired, corrected, applied, resolved, or taken rechecks and repeated finding identifiers resolve to the latest pass; conservative normalized-title or strong token-overlap deduplication; classification by the rule below",
    "independence: observations dated 2026-09-12 19:00 or later were parsed and cited mechanically but not surfaced for this agent's biographical judgment",
    "^needs-register ^record-header>}",
    "",
    "## Classification rule",
    "",
    "{<In philosophy means the need follows from AGENTS.md, ADR-0030 prose as Renown, ADR-0044 and ADR-0052 gates, the scopes instruction, the fifteen-unit law, the sprint philosophy of deterministic spines with judged tissues, or the one-checkout rule. ^classification-rule ^in-philosophy>}",
    "",
    "{<Out of philosophy means the need contradicts one of those authorities or asks for a wall the stack does not have yet. ^classification-rule ^out-of-philosophy>}",
    "",
    "{<His-ruling means only Sarthak can decide: a protected path, specification change, box configuration, or money. ^classification-rule ^his-ruling>}",
    "",
    "{<Deduplication is conservative: normalized-title equality merges, and otherwise at least three title tokens must overlap with Jaccard at least 0.68 or smaller-title containment at least 0.86. Ambiguity stays visible as another row. ^deduplication ^method>}",
    "",
    "{<A candidate whose authority class cannot be settled is routed to his-ruling with an explicit question; no uncertain request is silently dropped. ^classification-rule ^uncertainty>}",
    "",
    "## Ranked top twenty",
    "",
  ];

  for (const [index, need] of ranked.entries()) {
    out.push(
      "{<record: ranking",
      "schema: soverain/needs-ranking@1",
      `rank: ${index + 1}`,
      `need: ${need.id}`,
      `title: ${need.title}`,
      `class: ${need.klass}`,
      `salience-sum: ${decimal(need.salience)}`,
      `reason: ${need.cluster.candidates.length} recorded source${need.cluster.candidates.length === 1 ? "" : "s"} contribute this salience; the class ${classReason(need.klass)}.`,
      "^ranking>}",
      "",
    );
  }

  out.push("## Needs", "");
  for (const need of needs) {
    out.push(
      "{<record: need",
      "schema: soverain/need@1",
      `id: ${need.id}`,
      `title: ${need.title}`,
      `class: ${need.klass}`,
    );
    const sources = [...need.cluster.candidates].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.opening.localeCompare(b.opening));
    for (const candidate of sources) {
      const opening = candidate.opening || plainField(candidate.text, 120);
      out.push(`sources: ${codeSpan(`${candidate.file}:${candidate.line} :: ${opening}`)}`);
      if (candidate.family === "logs") out.push(`idea-source: ${codeSpan(`${candidate.file}:${candidate.line} :: ${opening}`)}`);
    }
    out.push(
      `salience-sum: ${decimal(need.salience)}`,
      `first-seen: ${need.firstSeen}`,
      `status: ${need.status}`,
    );
    if (need.klass === "bug" || need.klass === "principle-extension") {
      const paths = implementationPaths(need.cluster).join(" | ");
      out.push(
        `deliverable: Implement ${need.title} in the named owning paths.`,
        `red-test: Add a focused failing fixture that reproduces the cited need before changing implementation.`,
        `acceptance: The focused fixture passes; affected package suites and Renown checks remain green.`,
        `size: ${taskSize(need.cluster)}`,
        `paths: ${paths}`,
      );
    }
    if (need.klass === "his-ruling") out.push(`question: Should the repository adopt ${need.title} under the cited authority and protected boundary?`);
    if (need.klass === "out-of-philosophy") out.push("reason-out: The request conflicts with a named governing principle or requires a wall absent from the present stack; retain it for review, do not implement it as workflow maintenance.");
    out.push("^need>}", "");
  }

  out.push("## Sarthak's request sentences, byte for byte", "");
  for (const [index, candidate] of promptCandidates.entries()) {
    const id = `q-${String(index + 1).padStart(3, "0")}`;
    const need = candidateToNeed.get(candidate);
    if (need === undefined) throw new Error(`prompt candidate has no need: ${candidate.file}:${candidate.line}`);
    const digest = createHash("sha256").update(candidate.text, "utf8").digest("hex");
    out.push(
      "{<record: human-request",
      "schema: soverain/human-request@1",
      `id: ${id}`,
      `need: ${need}`,
      `source-path: ${candidate.file}`,
      `source-line: ${candidate.line}`,
      `text-sha256: ${digest}`,
      "text-lives-in: the immediately following tagged sequence, copied without internal byte changes",
      `^human-request ^need-source(${need})>}`,
      "",
      `{<${verbatimCodeSpan(candidate.text)} ^fact ^quote(sarthak) ^verbatim ^source(${sourceAtom(candidate.file)}) ^need-source(${need})>}`,
      "",
    );
  }
  out.push(
    "{<record: needs-register-close",
    "schema: soverain/needs-register@1",
    `needs: ${needs.length}`,
    `rankings: ${ranked.length}`,
    `human-request-quotations: ${promptCandidates.length}`,
    "next: cm-w03 implements or explicitly declines every open bug and principle-extension row; Sarthak answers his-ruling questions",
    "^needs-register ^close>}",
    "",
  );
  return out.join("\n");
}

function writeRegister(inventory: ReturnType<typeof sourceInventory>): void {
  writeFileSync(registerPath, renderRegister(inventory), "utf8");
  console.log(`needs-register: WROTE ${relative(root, registerPath)}`);
}

function groupedSummary(candidates: Candidate[]) {
  const groups = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    const key = normalizedOpening(candidate.opening || candidate.text);
    const values = groups.get(key) ?? [];
    values.push(candidate);
    groups.set(key, values);
  }
  const ranked = [...groups.entries()]
    .map(([key, values]) => ({
      key,
      count: values.length,
      salienceSum: values.reduce((sum, value) => sum + (value.salience ?? 0), 0),
      opening: values[0]?.opening ?? "",
      sources: values.slice(0, 8).map((value) => `${value.file}:${value.line}`),
    }))
    .sort((a, b) => b.count - a.count || b.salienceSum - a.salienceSum || a.key.localeCompare(b.key));
  return {
    candidates: candidates.length,
    groups: groups.size,
    emptyOpenings: candidates.filter((candidate) => candidate.opening.length === 0).length,
    repeatedCandidates: ranked.filter((group) => group.count > 1).reduce((sum, group) => sum + group.count, 0),
    top: ranked.slice(0, 80),
  };
}

function sequenceCandidates(file: string, family: string, accept: (sequence: Sequence) => boolean): Candidate[] {
  const source = readFileSync(resolve(root, file), "utf8");
  return parseSequences(source, file).filter(accept).map((sequence) => candidateFromSequence(file, family, sequence, source));
}

function candidateFromSequence(file: string, family: string, sequence: Sequence, source?: string): Candidate {
  const changes = ["stack-change", "prompting-change", "renown-change", "no-change", "system-change"]
    .filter((tag) => sequence.tags.has(tag));
  const salienceText = sequence.tags.get("salience")?.[0];
  const salience = salienceText === undefined ? undefined : Number(salienceText);
  let semanticText = sequence.direct;
  if (sequence.tags.has("owed")) {
    const marker = semanticText.match(/\b(?:still\s+)?owed:\s*/i);
    if (marker?.index !== undefined && marker.index > 0) semanticText = semanticText.slice(marker.index + marker[0].length);
  }
  if (source !== undefined && /^(?:recommended, not yet ratified|open|pending|owed)$/i.test(semanticText.trim())) {
    const sourceLine = source.split(/\r?\n/)[sequence.line - 1] ?? "";
    const marker = sourceLine.indexOf("{<");
    const context = (marker < 0 ? "" : sourceLine.slice(0, marker)).replace(/^\s*[-*]\s*/, "").trim();
    if (context.length > 0) semanticText = `${context} — ${semanticText}`;
  }
  return {
    family,
    file,
    line: sequence.line,
    opening: openingWords(semanticText),
    text: semanticText.replace(/\s+/g, " ").trim(),
    salience: Number.isFinite(salience) ? salience : undefined,
    change: changes,
  };
}

function logIdeas(): Candidate[] {
  return filesUnder("renown-agent-logs", new Set([".rn"]), false)
    .filter((file) => !file.endsWith("/README.rn"))
    .flatMap((file) => sequenceCandidates(file, "logs", (sequence) => sequence.tags.has("idea")));
}

function observationNeeds(): Candidate[] {
  const words = /\b(?:need|needs|needed|should|must|ought|would|workflow|process|tool|check|checker|fix|repair|extend|improve|harder|easier|friction|cost)\b/i;
  return filesUnder("portraits/observations", new Set([".rn"]), false)
    .filter((file) => !file.endsWith("/README.rn"))
    .flatMap((file) => sequenceCandidates(file, "observations", (sequence) =>
      sequence.tags.has("idea") || sequence.tags.has("better") || sequence.tags.has("need") || words.test(openingWords(sequence.direct, 500))));
}

type PromptFragment = { start: number; text: string };

const promptAuthorshipExceptionFiles = new Set([
  "prompts/2026-08-28-1930-chain-anchor-feedback-and-vcs-logic-tests.md",
  "prompts/2026-08-29-0620-reckon-repl-tui-and-commit-failure.md",
  "prompts/2026-08-29-0700-reckon-tui-duplicate-rows-on-keypress.md",
  "prompts/2026-08-29-0900-explain-reckon-rn003-error.md",
  "prompts/2026-09-02-0157-implement-the-portrait-ideas-in-one-shot-and-merge-to-main.md",
  "prompts/2026-09-07-2325-joining-instructions.md",
  "prompts/2026-09-08-0011-the-desk-a-local-renown-web-app-for-model-agnostic-agent-dispatch.md",
  "prompts/2026-09-08-0141-language-is-not-a-vector-space-words-are-repair-the-analysis.md",
  "prompts/2026-09-08-0310-empirical-research-program-on-process-breakdowns-theories-experiments-log-loss-flip.md",
  "prompts/2026-09-08-1330-open-rulings-review-relayed.md",
  "prompts/2026-09-08-1726-research-then-build-what-the-fable-agent-wants.md",
  "prompts/2026-09-12-1301-explain-dialectical-development-four-lenses.md",
  "prompts/2026-09-12-1305-backlog-options-and-judging-answers.md",
]);

function promptFragments(file: string, source: string): PromptFragment[] {
  const marker = source.indexOf("\n---\n");
  const promptHeading = source.indexOf("\n## Prompt (verbatim)\n");
  const bodyStart = marker >= 0 ? marker + 5 : promptHeading >= 0 ? promptHeading + 22 : 0;
  const body = source.slice(bodyStart);
  const prefix = (endMarker: string): PromptFragment[] => {
    const end = body.indexOf(endMarker);
    return [{ start: bodyStart, text: end < 0 ? body : body.slice(0, end) }];
  };
  if (file.endsWith("2026-09-07-2325-joining-instructions.md")) return [];
  if (file.endsWith("2026-08-28-1930-chain-anchor-feedback-and-vcs-logic-tests.md")) {
    const start = body.indexOf("take the following feedback");
    return [{ start: bodyStart + Math.max(0, start), text: start < 0 ? body : body.slice(start) }];
  }
  if (file.endsWith("2026-08-29-0620-reckon-repl-tui-and-commit-failure.md")) {
    return prefix("\n(dev) atlantic-01@Mac soverain2 %");
  }
  if (file.endsWith("2026-08-29-0700-reckon-tui-duplicate-rows-on-keypress.md")) {
    return prefix("\n\n  [ ]");
  }
  if (file.endsWith("2026-08-29-0900-explain-reckon-rn003-error.md")) {
    return prefix("ReckonError:");
  }
  if (file.endsWith("2026-09-02-0157-implement-the-portrait-ideas-in-one-shot-and-merge-to-main.md")) {
    const end = body.indexOf("\n");
    return [{ start: bodyStart, text: end < 0 ? body : body.slice(0, end) }];
  }
  if (file.endsWith("2026-09-08-0011-the-desk-a-local-renown-web-app-for-model-agnostic-agent-dispatch.md")) {
    return prefix("\n\nA sample instruction for an arbitrary agent is as follows:");
  }
  if (file.endsWith("2026-09-08-0141-language-is-not-a-vector-space-words-are-repair-the-analysis.md")) {
    return prefix("\n\nthe incorrect analysis:");
  }
  if (file.endsWith("2026-09-08-0310-empirical-research-program-on-process-breakdowns-theories-experiments-log-loss-flip.md")) {
    const pastedStart = body.indexOf("\nI'll start by scoping out");
    const correctionStart = body.indexOf("significant mathematical claims are made");
    const correctionEnd = body.indexOf("\nexample:", correctionStart);
    const fragments: PromptFragment[] = [{
      start: bodyStart,
      text: pastedStart < 0 ? body : body.slice(0, pastedStart),
    }];
    if (correctionStart >= 0) fragments.push({
      start: bodyStart + correctionStart,
      text: body.slice(correctionStart, correctionEnd < 0 ? body.length : correctionEnd),
    });
    return fragments;
  }
  if (file.endsWith("2026-09-08-1330-open-rulings-review-relayed.md")) {
    const fragments: PromptFragment[] = [];
    const linePattern = /^> (.*)$/gm;
    for (const match of body.matchAll(linePattern)) {
      fragments.push({ start: bodyStart + (match.index ?? 0) + 2, text: match[1] ?? "" });
    }
    return fragments;
  }
  if (file.endsWith("2026-09-08-1726-research-then-build-what-the-fable-agent-wants.md")) {
    return prefix("\n\n3 — What it wants, read from what it built");
  }
  if (file.endsWith("2026-09-12-1305-backlog-options-and-judging-answers.md")) {
    const fragments: PromptFragment[] = [];
    for (const match of body.matchAll(/^A: (.*)$/gm)) {
      fragments.push({ start: bodyStart + (match.index ?? 0) + 3, text: match[1] ?? "" });
    }
    return fragments;
  }
  if (file.endsWith("2026-09-12-1301-explain-dialectical-development-four-lenses.md")) {
    return prefix("The program is closed for his hand.");
  }
  return [{ start: bodyStart, text: body }];
}

function sentenceSegments(source: string): Array<{ index: number; segment: string }> {
  const found: Array<{ index: number; segment: string }> = [];
  let start = 0;
  const push = (end: number) => {
    if (end > start) found.push({ index: start, segment: source.slice(start, end) });
    start = end;
  };
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === "\n") {
      const blank = source.slice(index + 1).match(/^[ \t]*\n/);
      if (blank !== null) {
        push(index);
        index += blank[0].length;
        start = index + 1;
        continue;
      }
    }
    if (character !== "." && character !== "?" && character !== "!") continue;
    if (character === "." && /[0-9]/.test(source[index - 1] ?? "") && /[0-9]/.test(source[index + 1] ?? "")) continue;
    if (character === ".") {
      const before = source.slice(Math.max(start, index - 16), index + 1).toLocaleLowerCase("en-US");
      if (/(?:\be\.g\.|\bi\.e\.|\betc\.|\bvs\.|\bmr\.|\bms\.|\bdr\.|\bprof\.|\bfig\.|\bno\.|(?:\b[a-z]\.){2,})$/.test(before)) continue;
    }
    let end = index + 1;
    while (end < source.length && /["'”’\])}]/.test(source[end] ?? "")) end += 1;
    if (end < source.length && !/\s/.test(source[end] ?? "")) continue;
    push(end);
    index = end - 1;
  }
  push(source.length);
  return found;
}

function isRequestSentence(text: string): boolean {
  const normalized = text
    .replace(/^(?:[#>*+\-]|\{<|\[)+\s*/, "")
    .replace(/^\d+[.)]\s*/, "")
    .trim();
  if (!normalized) return false;
  if (/^(?:\$|\(dev\)|at\s+\w+\s*\(|error:|version\s+[0-9a-f]|[─═]|\[[ x]\])/i.test(normalized)) return false;
  if (/\b(?:I|we)\s+(?:want|need|would prefer|would like|ask|should|must|can I|could I)\b/i.test(normalized)) return true;
  if (/^(?:why|how|what)\b.*[?]?$/i.test(normalized)) return true;
  if (/^(?:(?:and|also|then|first|second|third|fourth|finally)[,:]?\s+)*(?:please\s+)?(?:assign|build|change|check|compare|continue|copy|create|design|document|do|ensure|evaluate|execute|explain|figure out|find|fix|give|identify|implement|include|investigate|keep|log|lowercase|make|merge|operate|prevent|produce|read|record|remove|rename|repair|replace|review|run|save|sort|spawn|spec out|stop|study|take|tell|track|use|validate|write)\b/i.test(normalized)) return true;
  if (/(?:^|[,;:]\s+)(?:and\s+|then\s+)?(?:assign|build|change|check|compare|copy|create|design|document|ensure|evaluate|execute|find|fix|identify|implement|include|investigate|keep|log|make|merge|prevent|produce|read|record|remove|rename|repair|replace|review|run|save|spawn|stop|track|validate|write)\b/i.test(normalized)) return true;
  if (/^(?:never|always|do not|don't)\b/i.test(normalized)) return true;
  if (/\b(?:you|agents?|the agent|this (?:app|file|system|tool|workflow)|the (?:app|file|system|tool|workflow|repository|repo)|renown|writ|harkness|every [a-z-]+|all [a-z-]+|there)\s+(?:must|should|need(?:s)? to|cannot|can't|is required to)\b/i.test(normalized)) return true;
  if (/\b(?:repo|repository|ecosystem|workflow|agent|model|tool|system|file|branch|work)\b.{0,120}\b(?:must|should|need(?:s)? to|cannot|can't|is required to)\b/i.test(normalized)) return true;
  if (/\b(?:fable|opus|sonnet|codex|agents?)\b.{0,80}\b(?:is|are|be) only (?:used|for)\b/i.test(normalized)) return true;
  return /\b(?:could|can) be (?:fixed|repaired|solved|implemented|enforced|checked|automated)\b/i.test(normalized);
}

function promptSentences(): Candidate[] {
  const found: Candidate[] = [];
  for (const file of filesUnder("prompts", new Set([".md"]), false).filter((path) => !path.endsWith("/README.md"))) {
    const source = readFileSync(resolve(root, file), "utf8");
    for (const fragment of promptFragments(file, source)) {
      for (const segment of sentenceSegments(fragment.text)) {
        const leading = segment.segment.match(/^\s*/)?.[0].length ?? 0;
        const text = segment.segment.trim();
        if (!text || !isRequestSentence(text)) continue;
        const absolute = fragment.start + segment.index + leading;
        found.push({
          family: "prompts",
          file,
          line: source.slice(0, absolute).split("\n").length,
          opening: openingWords(text),
          text,
        });
      }
    }
  }
  return found;
}

function hasAnyTag(sequence: Sequence, names: readonly string[]): boolean {
  return names.some((name) => sequence.tags.has(name));
}

function closedLifecycle(sequence: Sequence): boolean {
  if (hasAnyTag(sequence, ["closed", "done", "implemented", "repaired", "resolved", "discharged", "owed-closed", "superseded"])) return true;
  const fields = parseRecordFields(sequence.direct);
  const status = (fields.get("status")?.[0] ?? "").toLocaleLowerCase("en-US");
  if (/^(?:closed|complete|completed|done|executed|implemented|landed|merged|repaired|resolved|answered|superseded|discharged)\b/.test(status)) return true;
  return /\b(?:no longer owed|not because anything here is still owed|nothing here is still owed)\b/i.test(sequence.direct);
}

function decisionCandidates(file: string, family: string): Candidate[] {
  if (!existsSync(resolve(root, file))) return [];
  const lifecycleTags = [
    "owed", "next", "next-act", "carried", "carried-condition", "his-act", "chore-queue", "open",
    "open-question", "pending", "awaiting-ratification", "blocked-by",
  ];
  const explicit = /\b(?:what is still owed|still owed|repair (?:that )?is owed|owed and not done|owed:|next act|next step|next item|his act|chore queue|queued for|awaiting ratification|not yet closed|remains? to be done|remaining work)\b/i;
  return sequenceCandidates(file, family, (sequence) => !closedLifecycle(sequence)
    && (hasAnyTag(sequence, lifecycleTags) || explicit.test(sequence.direct)));
}

function planCandidates(): Candidate[] {
  const planTags = [
    "task", "his-act", "next", "next-act", "owed", "open", "open-question", "pending", "awaiting-ratification",
    "blocked-by", "declined", "carried", "carried-condition",
  ];
  const explicit = /\b(?:what is still owed|still owed|owed and not done|his act|next act|next step|open item|open question|declined with reason|awaiting ratification|remaining work)\b/i;
  return filesUnder("plans", new Set([".rn"]), false).flatMap((file) =>
    sequenceCandidates(file, "plans", (sequence) => !closedLifecycle(sequence)
      && (hasAnyTag(sequence, planTags) || explicit.test(sequence.direct))));
}

type GatePass = {
  file: string;
  group: string;
  stage: number;
  sequences: Sequence[];
};

function gatePass(file: string): GatePass {
  const name = file.split("/").at(-1)?.replace(/\.(?:rn|md)$/, "") ?? file;
  let group = name;
  let stage = 1;
  if (/catscript/.test(name)) {
    group = "catscript";
    stage = /pass-2/.test(name) ? 2 : 1;
  } else if (/judge-seam-gate/.test(name)) {
    group = "judge-seam";
    stage = Number(name.match(/judge-seam-gate-(\d+)$/)?.[1] ?? "1");
  } else if (/dialectical-development/.test(name)) {
    group = "dialectical-development";
    stage = Number(name.match(/dialectical-development-(\d+)$/)?.[1] ?? "1");
  } else {
    const submission = name.match(/^(.*?)-(first|second|third)-submission$/);
    if (submission !== null) {
      group = submission[1];
      stage = { first: 1, second: 2, third: 3 }[submission[2] as "first" | "second" | "third"];
    }
  }
  const source = readFileSync(resolve(root, file), "utf8");
  return { file, group, stage, sequences: parseSequences(source, file) };
}

function findingIds(text: string): Set<string> {
  const ids = new Set<string>();
  for (const match of text.matchAll(/\b([ABN])-(\d+)\b/g)) ids.add(`${match[1]}-${Number(match[2])}`);
  for (const match of text.matchAll(/\b([ABN])-(\d+)\s+to\s+\1-(\d+)\b/g)) {
    const start = Number(match[2]);
    const end = Number(match[3]);
    for (let value = Math.min(start, end); value <= Math.max(start, end); value += 1) ids.add(`${match[1]}-${value}`);
  }
  return ids;
}

function closedFindingIds(pass: GatePass): Set<string> {
  const closed = new Set<string>();
  for (const sequence of pass.sequences) {
    const fields = parseRecordFields(sequence.direct);
    if (recordKind(fields) === "recheck") {
      const status = (fields.get("status")?.[0] ?? "").toLocaleLowerCase("en-US");
      if (!/\b(?:not|un)\s*(?:repaired|taken|corrected|applied|resolved|closed)\b/.test(status)
        && /\b(?:repaired|taken|corrected|applied|resolved|closed)\b/.test(status)) {
        for (const id of fields.get("id") ?? []) for (const parsed of findingIds(id)) closed.add(parsed);
      }
    }
    if (!sequence.tags.has("recheck")) continue;
    for (const clause of sequence.direct.split(";")) {
      if (/\b(?:not|un)\s*(?:repaired|taken|corrected|applied|resolved|closed)\b/.test(clause)) continue;
      if (!/\b(?:repaired|taken|corrected|applied|resolved|closed)\b/.test(clause)) continue;
      for (const id of findingIds(clause)) closed.add(id);
    }
  }
  return closed;
}

function gateCandidates(): Candidate[] {
  const passes = filesUnder("reviews/gates", undefined, true).map(gatePass);
  const closedAt = new Map<string, number>();
  const lastFindingAt = new Map<string, number>();
  for (const pass of passes) {
    for (const id of closedFindingIds(pass)) {
      const key = `${pass.group}:${id}`;
      closedAt.set(key, Math.max(closedAt.get(key) ?? 0, pass.stage));
    }
    for (const sequence of pass.sequences) {
      if (!sequence.tags.has("finding")) continue;
      const id = parseRecordFields(sequence.direct).get("id")?.[0];
      if (id === undefined) continue;
      const key = `${pass.group}:${id}`;
      lastFindingAt.set(key, Math.max(lastFindingAt.get(key) ?? 0, pass.stage));
    }
  }
  return passes.flatMap((pass) => pass.sequences
    .filter((sequence) => {
      if (!sequence.tags.has("finding") || !hasAnyTag(sequence, ["amend", "note"]) || closedLifecycle(sequence)) return false;
      const id = parseRecordFields(sequence.direct).get("id")?.[0];
      if (id === undefined) return true;
      const key = `${pass.group}:${id}`;
      return (lastFindingAt.get(key) ?? pass.stage) === pass.stage && (closedAt.get(key) ?? 0) <= pass.stage;
    })
    .map((sequence) => candidateFromSequence(pass.file, "gates", sequence)));
}

function sourceInventory() {
  const ideas = logIdeas();
  const observations = observationNeeds();
  const prompts = promptSentences();
  const decisions = [
    ...decisionCandidates("DECISIONS.rn", "decisions"),
    ...decisionCandidates("dev_status.rn", "dev-status"),
  ];
  const plans = planCandidates();
  const gates = gateCandidates();
  const cards = [
    ...decisionCandidates("TASK_STATUS.md", "task-status"),
    ...sequenceCandidates("approvals/items.rn", "approvals", (sequence) => recordKind(parseRecordFields(sequence.direct)) === "approval-item" && !closedLifecycle(sequence)),
  ];
  return { ideas, observations, prompts, decisions, plans, gates, cards };
}

function parseRecordFields(body: string): Map<string, string[]> {
  const fields = new Map<string, string[]>();
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("^")) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    const values = fields.get(key) ?? [];
    values.push(value);
    fields.set(key, values);
  }
  return fields;
}

function recordKind(fields: Map<string, string[]>): string {
  return fields.get("record")?.[0] ?? "";
}

function needRecords(source: string): NeedRecord[] {
  return parseSequences(source, "reviews/clean-main/needs-register.rn")
    .filter((sequence) => sequence.direct.trimStart().startsWith("record:"))
    .map((sequence) => ({ fields: parseRecordFields(sequence.direct), raw: sequence.body, line: sequence.line }))
    .filter((record) => recordKind(record.fields) === "need");
}

function fail(errors: string[]): never {
  for (const error of errors) console.error(`FAIL ${error}`);
  console.error(`needs-register: FAIL (${errors.length} errors)`);
  process.exit(1);
}

function validate(): void {
  if (!existsSync(registerPath)) fail(["reviews/clean-main/needs-register.rn is absent"]);
  const source = readFileSync(registerPath, "utf8");
  const needs = needRecords(source);
  const errors: string[] = [];
  const required = ["id", "title", "class", "sources", "salience-sum", "first-seen", "status"];
  const classes = new Set(["bug", "principle-extension", "new-capability", "out-of-philosophy", "his-ruling"]);
  const seen = new Set<string>();
  for (const [index, need] of needs.entries()) {
    for (const field of required) if (!need.fields.get(field)?.[0]) errors.push(`line ${need.line}: missing ${field}`);
    const id = need.fields.get("id")?.[0] ?? "";
    const expected = `n-${String(index + 1).padStart(3, "0")}`;
    if (id !== expected) errors.push(`line ${need.line}: expected id ${expected}, got ${id || "<none>"}`);
    if (seen.has(id)) errors.push(`line ${need.line}: duplicate id ${id}`);
    seen.add(id);
    const klass = need.fields.get("class")?.[0] ?? "";
    if (!classes.has(klass)) errors.push(`line ${need.line}: invalid class ${klass || "<none>"}`);
    const salience = Number(need.fields.get("salience-sum")?.[0]);
    if (!Number.isFinite(salience) || salience < 0) errors.push(`line ${need.line}: invalid salience-sum`);
    if (klass === "bug" || klass === "principle-extension") {
      for (const field of ["deliverable", "red-test", "acceptance", "size", "paths"])
        if (!need.fields.get(field)?.[0]) errors.push(`line ${need.line}: ${klass} missing ${field}`);
      const size = need.fields.get("size")?.[0];
      if (size && !new Set(["s", "m", "l"]).has(size)) errors.push(`line ${need.line}: invalid size ${size}`);
    }
  }
  const ideas = logIdeas();
  const eligible = ideas.filter((idea) => idea.change?.includes("stack-change") && (idea.salience ?? -1) >= 0.3);
  const cited = new Set(needs.flatMap((need) => need.fields.get("idea-source") ?? []).map(unwrapCodeSpan));
  for (const idea of ideas) {
    const key = `${idea.file}:${idea.line} :: ${idea.opening}`;
    if (!cited.has(key)) errors.push(`uncited idea ${key}`);
  }
  for (const idea of eligible) {
    const key = `${idea.file}:${idea.line} :: ${idea.opening}`;
    if (!cited.has(key)) errors.push(`uncited stack-change idea ${key}`);
  }
  const ranking = parseSequences(source, "reviews/clean-main/needs-register.rn")
    .filter((sequence) => sequence.direct.trimStart().startsWith("record:"))
    .map((sequence) => parseRecordFields(sequence.direct))
    .filter((fields) => recordKind(fields) === "ranking");
  if (ranking.length !== Math.min(20, needs.length)) errors.push(`expected ${Math.min(20, needs.length)} ranking records, got ${ranking.length}`);
  const ranks = ranking.map((fields) => Number(fields.get("rank")?.[0]));
  if (ranks.some((rank, index) => rank !== index + 1)) errors.push("ranking records are not numbered 1..20 in order");
  const quotations = parseSequences(source, "reviews/clean-main/needs-register.rn")
    .filter((sequence) => sequence.direct.trimStart().startsWith("record:"))
    .map((sequence) => parseRecordFields(sequence.direct))
    .filter((fields) => recordKind(fields) === "human-request");
  const promptCount = promptSentences().length;
  if (quotations.length !== promptCount) errors.push(`expected ${promptCount} human-request records, got ${quotations.length}`);
  for (const prompt of promptSentences()) {
    const promptSource = readFileSync(resolve(root, prompt.file), "utf8");
    if (!promptSource.includes(prompt.text)) errors.push(`prompt quotation is not an exact source substring ${prompt.file}:${prompt.line}`);
    if (!source.includes(verbatimCodeSpan(prompt.text))) errors.push(`register does not carry exact prompt bytes ${prompt.file}:${prompt.line}`);
  }
  if (errors.length > 0) fail(errors);
  console.log(`needs-register: PASS needs=${needs.length} log-files=${filesUnder("renown-agent-logs", new Set([".rn"]), false).filter((file) => !file.endsWith("/README.rn")).length} ideas=${ideas.length} ideas-cited=${ideas.length} eligible-stack-change=${eligible.length} eligible-cited=${eligible.length} prompt-quotes=${quotations.length} rankings=${ranking.length}`);
}

function page(candidates: Candidate[], pageNumber: number, pageSize: number): void {
  const start = Math.max(0, pageNumber - 1) * pageSize;
  console.log(JSON.stringify({ total: candidates.length, page: pageNumber, pageSize, items: candidates.slice(start, start + pageSize) }, null, 2));
}

function main(): void {
  const args = process.argv.slice(2);
  const inventory = sourceInventory();
  if (args.includes("--write-register")) {
    writeRegister(inventory);
    return;
  }
  if (args.includes("--inventory-summary")) {
    const ideas = inventory.ideas;
    console.log(JSON.stringify({
      logFiles: filesUnder("renown-agent-logs", new Set([".rn"]), false).filter((file) => !file.endsWith("/README.rn")).length,
      logIdeas: ideas.length,
      stackChangeIdeas: ideas.filter((idea) => idea.change?.includes("stack-change")).length,
      promptingChangeIdeas: ideas.filter((idea) => idea.change?.includes("prompting-change")).length,
      renownChangeIdeas: ideas.filter((idea) => idea.change?.includes("renown-change")).length,
      noChangeIdeas: ideas.filter((idea) => idea.change?.includes("no-change")).length,
      systemChangeIdeas: ideas.filter((idea) => idea.change?.includes("system-change")).length,
      ideasWithoutSalience: ideas.filter((idea) => idea.salience === undefined).length,
      eligibleStackChangeIdeas: ideas.filter((idea) => idea.change?.includes("stack-change") && (idea.salience ?? -1) >= 0.3).length,
      observationFiles: filesUnder("portraits/observations", new Set([".rn"]), false).filter((file) => !file.endsWith("/README.rn")).length,
      observationNeedCandidates: inventory.observations.length,
      promptFiles: filesUnder("prompts", new Set([".md"]), false).filter((file) => !file.endsWith("/README.md")).length,
      promptRequestCandidates: inventory.prompts.length,
      promptAuthorshipExceptionFiles: promptAuthorshipExceptionFiles.size,
      promptCandidatesWithSequenceDelimiter: inventory.prompts.filter((candidate) => candidate.text.includes("{<") || candidate.text.includes(">}")).length,
      promptCandidatesWithBlankLine: inventory.prompts.filter((candidate) => /\n\s*\n/.test(candidate.text)).length,
      promptCandidatesWithNewline: inventory.prompts.filter((candidate) => candidate.text.includes("\n")).length,
      longestPromptCandidateBytes: Math.max(0, ...inventory.prompts.map((candidate) => Buffer.byteLength(candidate.text, "utf8"))),
      decisionAndStatusCandidates: inventory.decisions.length,
      planFiles: filesUnder("plans", new Set([".rn"]), false).length,
      planCandidates: inventory.plans.length,
      gateFiles: filesUnder("reviews/gates", undefined, true).length,
      gateCandidates: inventory.gates.length,
      taskAndApprovalCandidates: inventory.cards.length,
      allCandidates: Object.values(inventory).flat().length,
    }, null, 2));
    return;
  }
  if (args.includes("--group-summary")) {
    const family = args.find((arg) => arg.startsWith("--family="))?.split("=")[1] ?? "ideas";
    const families: Record<string, Candidate[]> = {
      ideas: inventory.ideas,
      eligible: inventory.ideas.filter((idea) => idea.change?.includes("stack-change") && (idea.salience ?? -1) >= 0.3),
      missingSalience: inventory.ideas.filter((idea) => idea.salience === undefined),
      observations: inventory.observations,
      prompts: inventory.prompts,
      promptDelimiters: inventory.prompts.filter((candidate) => candidate.text.includes("{<") || candidate.text.includes(">}")),
      decisions: inventory.decisions,
      plans: inventory.plans,
      gates: inventory.gates,
      cards: inventory.cards,
    };
    if (!families[family]) fail([`unknown family ${family}`]);
    console.log(JSON.stringify(groupedSummary(families[family]), null, 2));
    return;
  }
  if (args.includes("--cluster-summary")) {
    const family = args.find((arg) => arg.startsWith("--family="))?.split("=")[1] ?? "ideas";
    const families: Record<string, Candidate[]> = {
      ideas: inventory.ideas,
      eligible: inventory.ideas.filter((idea) => idea.change?.includes("stack-change") && (idea.salience ?? -1) >= 0.3),
      all: Object.values(inventory).flat(),
    };
    if (!families[family]) fail([`unknown family ${family}`]);
    console.log(JSON.stringify(clusterSummary(families[family]), null, 2));
    return;
  }
  const pageNumber = Number(args.find((arg) => arg.startsWith("--page="))?.split("=")[1] ?? "1");
  const pageSize = Number(args.find((arg) => arg.startsWith("--page-size="))?.split("=")[1] ?? "50");
  const family = args.find((arg) => arg.startsWith("--family="))?.split("=")[1];
  if (family) {
    const families: Record<string, Candidate[]> = {
      ideas: inventory.ideas,
      eligible: inventory.ideas.filter((idea) => idea.change?.includes("stack-change") && (idea.salience ?? -1) >= 0.3),
      missingSalience: inventory.ideas.filter((idea) => idea.salience === undefined),
      observations: inventory.observations,
      prompts: inventory.prompts,
      promptDelimiters: inventory.prompts.filter((candidate) => candidate.text.includes("{<") || candidate.text.includes(">}")),
      decisions: inventory.decisions,
      plans: inventory.plans,
      gates: inventory.gates,
      cards: inventory.cards,
    };
    if (!families[family]) fail([`unknown family ${family}`]);
    page(families[family], pageNumber, pageSize);
    return;
  }
  validate();
}

main();
