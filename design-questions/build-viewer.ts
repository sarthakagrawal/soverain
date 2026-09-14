#!/usr/bin/env bun
/**
 * `design-questions/build-viewer.ts` — regenerate `viewer.html` from the
 * current `design-questions/*.rn` records and `design-questions/candidates/
 * *.rn` files (ADR-0047 Track D; plans/PLAN_portrait-one-shot_20260902.rn
 * §75). Run as `bun run design-questions/build-viewer.ts`.
 *
 * {<The page keeps its brutalist look and its own hand-rolled parser — a
 * `<script type="text/renown" data-file="…">` per source file, parsed by a
 * small regex-based `key: value` reader in an inline `<script>` at the
 * bottom, with the FORMAT.rn record embedded verbatim so trust in the page
 * never depends on trusting the build. This file only makes that embedding
 * mechanical: every design-question record and every candidate-answer
 * record it can validate is embedded, in filename order, byte for byte.
 * ^decision ^keep-the-parser>}
 *
 * {<A record parses the same strict way `fleet/src/rulings-from-drafts.ts`
 * and `fleet/src/questions-lint.ts` parse it — `id` must equal the
 * filename, `kind`/`status` literal enum tokens — which is what lets a
 * directory scan skip `FORMAT.rn`'s own template block and
 * `drift-log.rn`'s empty shell without hardcoding either filename. This is
 * the parser's third copy; there is no shared module in this track's
 * ownership list to hold one. ^decision ^parser>}
 *
 * {<Embedding order is alphabetical by filename, not the curated
 * chronological order the hand-authored page happened to use — a
 * regenerated page cannot recover an ordering with no derivable rule, and
 * the client-side script already re-sorts every record by status then kind
 * before rendering, so the embedding order in the source has no visible
 * effect on the rendered queue. ^decision ^order>}
 *
 * {<"Default in effect since" needs a date this build cannot get from the
 * embedded bytes alone (git history is not part of any record's text), so
 * it travels separately as a small `<script type="application/json"
 * id="effective-since-data">` island — computed at build time from the same
 * git-first-commit-then-phase-fallback rule `questions-lint` uses — rather
 * than being spliced into the verbatim renown text, which would make the
 * page's own "embeds the record bytes verbatim" claim false. ^decision
 * ^effective-since>}
 *
 * {<Every candidate-answer record is embedded verbatim too, one `<script
 * type="text/renown" data-kind="candidate-answers" data-file="…">` per
 * `candidates/<qid>.rn` file (a file can hold more than one record; the
 * client parses all of them with a global regex). The copy button's payload
 * is built from the value the browser already parsed out of that verbatim
 * text — never re-typed — plus `new Date()` read at click time, which is
 * the one date in this page that is legitimately "now": build-time output
 * still contains no wall-clock timestamp, only the click does, and only
 * inside the user's own clipboard. ^decision ^candidates ^byte-identical>}
 *
 * {<Every embedded block is checked for a literal, case-insensitive
 * `</script` substring before being written; none of the current records or
 * candidates contain one, but embedding raw text inside a `<script>`
 * element is unsafe in general (the HTML tokenizer ends the element at that
 * byte sequence regardless of `type=`), so the build refuses to ship a page
 * that would silently truncate — see `assertEmbeddable`.
 * ^invariant ^hazard ^script-close>}
 *
 * {<Fixed while extending the parser: the hand-authored page's own
 * `parseRecord` matched a record's close as the bare literal
 * `^design-question>}`, so a record that closes with more than that one rag
 * — real ones do, e.g. w4-renown-dependency-promise-scope's `^design-question
 * ^answered ^narrow-reading ^relayed-verbatim>}` — was embedded (its bytes
 * are in the page) but silently absent from the rendered queue, with no
 * error anywhere. The regex now allows `[^>]*` before `>}`, matching the
 * permissiveness `RECORD_RE` above already had at build time; a hermetic
 * fixture with a decorated close is the regression test. ^decision ^bugfix
 * ^inherited-defect>}
 */
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";

// ─── design-question record loading (see the header's ^parser decision) ────

type QuestionStatus = "open" | "answered" | "done";
type QuestionKind = "question" | "physical-ask" | "sign-off";

interface QuestionFile {
  readonly fileName: string;
  readonly raw: string;
  readonly id: string;
  readonly kind: QuestionKind;
  readonly status: QuestionStatus;
  readonly phase: string;
  readonly defaultIfUnanswered: string;
}

const RECORD_RE = /\{<record: design-question([\s\S]*?)\^design-question[^>]*>\}/;
const KNOWN_KINDS: ReadonlySet<string> = new Set(["question", "physical-ask", "sign-off"]);
const KNOWN_STATUSES: ReadonlySet<string> = new Set(["open", "answered", "done"]);

function parseQuestionFile(fileName: string, raw: string): QuestionFile | null {
  const match = RECORD_RE.exec(raw);
  if (!match) return null;
  const body = match[1] ?? "";
  const fields = new Map<string, string>();
  for (const line of body.split("\n")) {
    const idx = line.indexOf(":");
    if (idx < 1) continue;
    const key = line.slice(0, idx).trim();
    if (key.length === 0 || fields.has(key)) continue;
    fields.set(key, line.slice(idx + 1).trim());
  }
  const id = fields.get("id") ?? "";
  const kind = fields.get("kind") ?? "";
  const status = fields.get("status") ?? "";
  if (id !== basename(fileName, ".rn")) return null;
  if (!KNOWN_KINDS.has(kind)) return null;
  if (!KNOWN_STATUSES.has(status)) return null;
  return {
    fileName,
    raw,
    id,
    kind: kind as QuestionKind,
    status: status as QuestionStatus,
    phase: fields.get("phase") ?? "",
    defaultIfUnanswered: fields.get("defaultIfUnanswered") ?? "",
  };
}

function loadQuestionFiles(dir: string): QuestionFile[] {
  const entries = readdirSync(dir)
    .filter((name) => name.endsWith(".rn"))
    .sort((a, b) => a.localeCompare(b));
  const files: QuestionFile[] = [];
  for (const entry of entries) {
    const raw = readFileSync(join(dir, entry), "utf8");
    const parsed = parseQuestionFile(entry, raw);
    if (parsed) files.push(parsed);
  }
  return files;
}

function loadCandidateFiles(dir: string): { fileName: string; raw: string }[] {
  const candidatesDir = join(dir, "candidates");
  if (!existsSync(candidatesDir)) return [];
  const entries = readdirSync(candidatesDir)
    .filter((name) => name.endsWith(".rn"))
    .sort((a, b) => a.localeCompare(b));
  return entries
    .filter((entry) => readFileSync(join(candidatesDir, entry), "utf8").includes("{<record: candidate-answer"))
    .map((entry) => ({ fileName: `candidates/${entry}`, raw: readFileSync(join(candidatesDir, entry), "utf8") }));
}

// ─── "in effect since", same rule as fleet/src/questions-lint.ts ───────────

function gitRootFor(dir: string): string | null {
  const result = spawnSync("git", ["-C", dir, "rev-parse", "--show-toplevel"], { encoding: "utf8", timeout: 10_000 });
  if (result.status !== 0) return null;
  const root = result.stdout.trim();
  return root.length > 0 ? root : null;
}

function firstCommittedDate(fileAbsPath: string, dirAbsPath: string): string | null {
  const root = gitRootFor(dirAbsPath);
  if (root === null) return null;
  let realFile: string;
  try {
    realFile = realpathSync(fileAbsPath);
  } catch {
    realFile = fileAbsPath;
  }
  const rel = relative(root, realFile).split("\\").join("/");
  const result = spawnSync("git", ["-C", root, "log", "--diff-filter=A", "--format=%as", "--", rel], {
    encoding: "utf8",
    timeout: 10_000,
  });
  if (result.status !== 0) return null;
  const lines = result.stdout
    .trim()
    .split("\n")
    .filter((line) => line.length > 0);
  return lines.length > 0 ? (lines[lines.length - 1] as string) : null;
}

const PHASE_DATE_RE = /(\d{4}-\d{2}-\d{2})/;

function effectiveSince(file: QuestionFile, dirAbsPath: string): string | null {
  const fromGit = firstCommittedDate(join(dirAbsPath, file.fileName), dirAbsPath);
  if (fromGit !== null) return fromGit;
  const match = PHASE_DATE_RE.exec(file.phase);
  return match ? (match[1] as string) : null;
}

// ─── safety: never let embedded bytes prematurely close a <script> ─────────

function assertEmbeddable(label: string, text: string): void {
  if (/<\/script/i.test(text)) {
    throw new Error(`design-questions/build-viewer: refusing to embed ${label} — it contains a literal "</script" and would truncate the page`);
  }
}

// ─── static shell (unchanged CSS/layout from the hand-authored page) ───────

const HEAD = `<title>Soverain Design Questions</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400&family=IBM+Plex+Mono:wght@400;500;600&display=swap">
<style>
  :root {
    --paper: #faf7f2;
    --ink: #1c1a17;
    --ink-soft: #5f594f;
    --line: #e4ddd1;
    --line-strong: #cfc6b6;
    --accent: #0f6b5c;
    --accent-ink: #0a4a40;
    --ask: #a15c0a;
    --signoff: #5b5a8a;
    --chip-bg: #f1ece2;
    --answered: #6b6455;
    --serif: "Newsreader", "Iowan Old Style", Georgia, serif;
    --mono: "IBM Plex Mono", "SFMono-Regular", Menlo, Consolas, monospace;
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --paper: #12141a;
      --ink: #e8e6e1;
      --ink-soft: #9a968d;
      --line: #262a33;
      --line-strong: #3a3f4c;
      --accent: #4fd1b8;
      --accent-ink: #7fe0cc;
      --ask: #e0a458;
      --signoff: #a3a2d6;
      --chip-bg: #1b1e26;
      --answered: #8a857a;
    }
  }
  :root[data-theme="dark"] {
    --paper: #12141a;
    --ink: #e8e6e1;
    --ink-soft: #9a968d;
    --line: #262a33;
    --line-strong: #3a3f4c;
    --accent: #4fd1b8;
    --accent-ink: #7fe0cc;
    --ask: #e0a458;
    --signoff: #a3a2d6;
    --chip-bg: #1b1e26;
    --answered: #8a857a;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--paper);
    color: var(--ink);
    font-family: var(--serif);
    font-size: 17px;
    line-height: 1.55;
  }
  .wrap { max-width: 46rem; margin: 0 auto; padding: 3.5rem 1.25rem 5rem; }
  header { border-bottom: 1px solid var(--line-strong); padding-bottom: 1.5rem; }
  .eyebrow {
    font-family: var(--mono);
    font-size: 0.72rem;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--ink-soft);
    margin: 0 0 0.75rem;
  }
  h1 {
    font-size: 2.4rem;
    font-weight: 500;
    margin: 0 0 0.6rem;
    letter-spacing: -0.01em;
    text-wrap: balance;
  }
  .standfirst { color: var(--ink-soft); font-size: 1.02rem; max-width: 38rem; margin: 0; }
  .standfirst strong { color: var(--ink); font-weight: 500; }
  .counts {
    display: flex; gap: 1.5rem; flex-wrap: wrap;
    font-family: var(--mono); font-size: 0.78rem;
    color: var(--ink-soft); margin-top: 1.25rem;
    font-variant-numeric: tabular-nums;
  }
  .counts b { color: var(--ink); font-weight: 600; }

  nav {
    display: flex; gap: 0.5rem; flex-wrap: wrap;
    padding: 1.1rem 0; border-bottom: 1px solid var(--line);
    position: sticky; top: 0; background: var(--paper); z-index: 2;
  }
  .chip {
    font-family: var(--mono); font-size: 0.74rem; letter-spacing: 0.04em;
    border: 1px solid var(--line-strong); border-radius: 999px;
    background: transparent; color: var(--ink-soft);
    padding: 0.3rem 0.85rem; cursor: pointer;
  }
  .chip[aria-pressed="true"] { background: var(--ink); color: var(--paper); border-color: var(--ink); }
  .chip:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

  article { padding: 2.2rem 0 2.4rem; border-bottom: 1px solid var(--line); }
  article[hidden] { display: none; }
  .rec-head { display: flex; align-items: baseline; gap: 0.9rem; flex-wrap: wrap; }
  .rec-id { font-family: var(--mono); font-size: 0.74rem; color: var(--ink-soft); letter-spacing: 0.05em; }
  .kind {
    font-family: var(--mono); font-size: 0.68rem; letter-spacing: 0.1em;
    text-transform: uppercase; padding: 0.14rem 0.55rem;
    border-radius: 999px; background: var(--chip-bg);
  }
  .kind-question   { color: var(--accent-ink); box-shadow: inset 0 0 0 1px var(--accent); }
  .kind-physical-ask { color: var(--ask); box-shadow: inset 0 0 0 1px var(--ask); }
  .kind-sign-off   { color: var(--signoff); box-shadow: inset 0 0 0 1px var(--signoff); }
  .status-answered .kind, .status-done .kind { opacity: 0.55; }
  .rec-phase { font-family: var(--mono); font-size: 0.72rem; color: var(--ink-soft); }
  h2 { font-size: 1.55rem; font-weight: 600; margin: 0.55rem 0 0.9rem; letter-spacing: -0.005em; text-wrap: balance; }
  .status-done h2, .status-answered h2 { color: var(--answered); }

  .row { display: grid; grid-template-columns: 8.2rem 1fr; gap: 0.4rem 1.1rem; margin-top: 0.85rem; }
  .row-label {
    font-family: var(--mono); font-size: 0.68rem; letter-spacing: 0.1em;
    text-transform: uppercase; color: var(--ink-soft); padding-top: 0.28rem;
  }
  .row-body { margin: 0; }
  .row-question .row-body { font-size: 1.08rem; font-weight: 500; }
  .row-why .row-body { color: var(--ink-soft); font-style: italic; }
  .row-why .row-body::before { content: "— "; }
  ul.options { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.55rem; }
  ul.options li { padding-left: 1rem; border-left: 2px solid var(--line-strong); }
  ul.options b { font-weight: 600; }
  .row-rec .row-body { color: var(--accent-ink); }
  .row-rec .row-label { color: var(--accent-ink); }
  .row-default .row-body, .row-unblocks .row-body { font-size: 0.95rem; color: var(--ink-soft); }
  .row-answer .row-body { font-weight: 500; border-left: 2px solid var(--accent); padding-left: 1rem; }
  .row-effective .row-body { font-size: 0.92rem; color: var(--ink-soft); }
  .row-effective .row-label { color: var(--ink-soft); }

  .actions { margin-top: 1.2rem; display: flex; gap: 0.6rem; flex-wrap: wrap; }
  .copy {
    font-family: var(--mono); font-size: 0.72rem; letter-spacing: 0.04em;
    background: transparent; border: 1px solid var(--line-strong);
    color: var(--ink-soft); padding: 0.32rem 0.8rem; border-radius: 999px; cursor: pointer;
  }
  .copy:hover { color: var(--ink); border-color: var(--ink-soft); }
  .copy:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

  .candidates { margin-top: 1.3rem; padding-top: 1rem; border-top: 1px dashed var(--line-strong); display: grid; gap: 1rem; }
  .candidates-label {
    font-family: var(--mono); font-size: 0.68rem; letter-spacing: 0.1em;
    text-transform: uppercase; color: var(--ink-soft);
  }
  .candidate { font-size: 0.94rem; min-width: 0; }
  .candidate-meta {
    font-family: var(--mono); font-size: 0.68rem; color: var(--ink-soft);
    letter-spacing: 0.03em; display: flex; gap: 0.7rem; flex-wrap: wrap; margin-bottom: 0.4rem;
  }
  .candidate-relation { text-transform: uppercase; padding: 0.05rem 0.5rem; border-radius: 999px; background: var(--chip-bg); }
  .candidate-relation.answers { color: var(--accent-ink); }
  .candidate-relation.corroborates { color: var(--ink-soft); }
  .candidate-quote {
    margin: 0 0 0.55rem; padding-left: 1rem; border-left: 2px solid var(--line-strong);
    overflow-wrap: break-word; font-style: italic;
  }

  footer { padding-top: 1.6rem; font-size: 0.88rem; color: var(--ink-soft); }
  footer code { font-family: var(--mono); font-size: 0.8em; }
  .empty { padding: 3rem 0; color: var(--ink-soft); font-style: italic; }
  @media (max-width: 560px) { .row { grid-template-columns: 1fr; gap: 0.15rem 0; } .row-label { padding-top: 0.6rem; } }
  @media (prefers-reduced-motion: no-preference) { article { transition: opacity 120ms ease; } }
</style>

<div class="wrap">
  <header>
    <p class="eyebrow">Soverain · PLAN v2 · ADR-0024</p>
    <h1>Design Questions</h1>
    <p class="standfirst">Everything below passed the triage bar: <strong>fundamental constraints, physical asks, and sign-offs</strong> — nothing an L5 could decide. Answer in chat, or fill a record's <span style="font-family:var(--mono);font-size:0.85em">answer:</span> line; Fable folds rulings back and republishes this page.</p>
    <div class="counts" id="counts"></div>
  </header>
  <nav id="filters" aria-label="Filter records"></nav>
  <main id="queue"></main>
  <footer>
    Canonical records: <code>design-questions/*.rn</code> (<code>soverain/design-question@1</code>, spec in <code>FORMAT.rn</code>). Candidate answers, when present on a card, come from <code>fleet rulings-from-drafts</code> (<code>soverain/candidate-answer@1</code>, spec in <code>README-candidates.rn</code>) — a candidate is evidence, never a ruling. Sub-L6 rulings live as ADRs — latest: ADR-0025 (R3 workbench Q1–Q6), ADR-0026 (drift channel, parameter posture). This page embeds every record's bytes verbatim and parses them in place.
  </footer>
</div>
`;

const PARSER_SCRIPT = `<script>
(function () {
  "use strict";
  var KEYS = ["schema","id","kind","status","phase","title","question","whyFundamental","options","whyOptionsMatter","recommendation","defaultIfUnanswered","unblocks","answer"];
  var KIND_LABEL = { "question": "question", "physical-ask": "physical ask", "sign-off": "sign-off" };
  var CAND_KEYS = ["schema","id","question","question-status","relation","draft","quote","score"];

  function parseRecord(text) {
    // [^>]* after the rag (not a bare >}) because several real records close
    // with more than the one rag, e.g. "^design-question ^answered
    // ^narrow-reading ^relayed-verbatim>}" (w4-renown-dependency-promise-scope)
    // — a stricter match here would embed the record's bytes but silently
    // drop it from the rendered queue.
    var m = text.match(/\\{<record: design-question([\\s\\S]*?)\\^design-question[^>]*>\\}/);
    if (!m) return null;
    var rec = {};
    m[1].split("\\n").forEach(function (line) {
      var idx = line.indexOf(":");
      if (idx < 1) return;
      var key = line.slice(0, idx).trim();
      if (KEYS.indexOf(key) === -1) return;
      rec[key] = line.slice(idx + 1).trim();
    });
    return rec.id ? rec : null;
  }

  function parseCandidateBlocks(text) {
    var re = /\\{<record: candidate-answer([\\s\\S]*?)\\^candidate-answer[^>]*>\\}/g;
    var out = [];
    var m;
    while ((m = re.exec(text))) {
      var rec = {};
      m[1].split("\\n").forEach(function (line) {
        var idx = line.indexOf(":");
        if (idx < 1) return;
        var key = line.slice(0, idx).trim();
        if (CAND_KEYS.indexOf(key) === -1) return;
        rec[key] = line.slice(idx + 1).trim();
      });
      if (rec.id) out.push(rec);
    }
    return out;
  }

  function todayStr() {
    var d = new Date();
    function pad(n) { return n < 10 ? "0" + n : "" + n; }
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  var records = [];
  var blocks = document.querySelectorAll('script[type="text/renown"]');
  for (var i = 0; i < blocks.length; i++) {
    var rec = parseRecord(blocks[i].textContent);
    if (rec) { rec.file = blocks[i].getAttribute("data-file") || ""; records.push(rec); }
  }
  var kindOrder = { "question": 0, "physical-ask": 1, "sign-off": 2 };
  var statusOrder = { "open": 0, "answered": 1, "done": 2 };
  records.sort(function (a, b) {
    return (statusOrder[a.status] - statusOrder[b.status]) || (kindOrder[a.kind] - kindOrder[b.kind]);
  });

  var candidatesByQid = {};
  var candBlocks = document.querySelectorAll('script[data-kind="candidate-answers"]');
  for (var ci = 0; ci < candBlocks.length; ci++) {
    parseCandidateBlocks(candBlocks[ci].textContent).forEach(function (c) {
      var qid = c["question"];
      if (!qid) return;
      (candidatesByQid[qid] = candidatesByQid[qid] || []).push(c);
    });
  }
  Object.keys(candidatesByQid).forEach(function (qid) {
    candidatesByQid[qid].sort(function (a, b) { return Number(b.score || 0) - Number(a.score || 0); });
  });

  var effectiveSinceData = {};
  var effEl = document.getElementById("effective-since-data");
  if (effEl) {
    try { effectiveSinceData = JSON.parse(effEl.textContent || "{}"); } catch (e) { effectiveSinceData = {}; }
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function row(cls, label, bodyNode) {
    var r = el("div", "row " + cls);
    r.appendChild(el("div", "row-label", label));
    bodyNode.classList.add("row-body");
    r.appendChild(bodyNode);
    return r;
  }
  function prose(text) { var p = el("p"); p.textContent = text; return p; }

  var queue = document.getElementById("queue");
  records.forEach(function (rec) {
    var art = el("article", "status-" + rec.status);
    art.dataset.kind = rec.kind;
    art.dataset.status = rec.status;

    var head = el("div", "rec-head");
    head.appendChild(el("span", "rec-id", rec.file || rec.id));
    head.appendChild(el("span", "kind kind-" + rec.kind, KIND_LABEL[rec.kind] || rec.kind));
    if (rec.status !== "open") head.appendChild(el("span", "kind", rec.status));
    head.appendChild(el("span", "rec-phase", rec.phase || ""));
    art.appendChild(head);
    art.appendChild(el("h2", null, rec.title || rec.id));

    if (rec.question) art.appendChild(row("row-question", "Question", prose(rec.question)));
    if (rec.whyFundamental) art.appendChild(row("row-why", "Why yours", prose(rec.whyFundamental)));
    if (rec.options && rec.options.indexOf("none") !== 0) {
      var list = document.createElement("ul");
      list.className = "options";
      rec.options.split("||").forEach(function (opt) {
        var li = document.createElement("li");
        var split = opt.split("—");
        if (split.length > 1) {
          var b = el("b", null, split[0].trim() + " — ");
          li.appendChild(b);
          li.appendChild(document.createTextNode(split.slice(1).join("—").trim()));
        } else li.textContent = opt.trim();
        list.appendChild(li);
      });
      art.appendChild(row("row-options", "Options", list));
    } else if (rec.options) {
      art.appendChild(row("row-options", "Options", prose(rec.options)));
    }
    if (rec.whyOptionsMatter) art.appendChild(row("row-why", "Note", prose(rec.whyOptionsMatter)));
    if (rec.recommendation) art.appendChild(row("row-rec", "Fable recommends", prose(rec.recommendation)));
    if (rec.defaultIfUnanswered) art.appendChild(row("row-default", "If unanswered", prose(rec.defaultIfUnanswered)));
    if (rec.unblocks) art.appendChild(row("row-unblocks", "Unblocks", prose(rec.unblocks)));
    if (rec.answer) art.appendChild(row("row-answer", /^recorded\s+—/.test(rec.answer) ? "Recorded — not a ruling" : "Answer", prose(rec.answer)));
    if (rec.status === "open" && rec.defaultIfUnanswered && effectiveSinceData[rec.id]) {
      var sinceLine = "default in effect since " + effectiveSinceData[rec.id] + ": " + rec.defaultIfUnanswered;
      art.appendChild(row("row-effective", "In effect", prose(sinceLine)));
    }

    var actions = el("div", "actions");
    var btn = el("button", "copy", "Copy answer template");
    btn.addEventListener("click", function () {
      var t = "answer " + rec.id + ": ";
      if (navigator.clipboard) navigator.clipboard.writeText(t);
      btn.textContent = "Copied “answer " + rec.id + ": …”";
      setTimeout(function () { btn.textContent = "Copy answer template"; }, 2200);
    });
    actions.appendChild(btn);
    art.appendChild(actions);

    var cands = candidatesByQid[rec.id] || [];
    if (cands.length) {
      var candWrap = el("div", "candidates");
      candWrap.appendChild(el("div", "candidates-label", cands.length + " candidate answer" + (cands.length === 1 ? "" : "s") + " mined from drafts"));
      cands.forEach(function (c) {
        var card = el("div", "candidate");
        var meta = el("div", "candidate-meta");
        meta.appendChild(el("span", "candidate-relation " + (c.relation || ""), c.relation || ""));
        meta.appendChild(el("span", null, c.draft || ""));
        meta.appendChild(el("span", null, "score " + (c.score || "")));
        card.appendChild(meta);
        card.appendChild(el("blockquote", "candidate-quote", c.quote || ""));
        var copyBtn = el("button", "copy", "Copy ruling");
        copyBtn.addEventListener("click", function () {
          var payload = "answer: yes — (Sarthak, " + todayStr() + ") " + (c.quote || "") + "\\nstatus: answered";
          if (navigator.clipboard) navigator.clipboard.writeText(payload);
          copyBtn.textContent = "Copied ruling";
          setTimeout(function () { copyBtn.textContent = "Copy ruling"; }, 2200);
        });
        card.appendChild(copyBtn);
        candWrap.appendChild(card);
      });
      art.appendChild(candWrap);
    }

    queue.appendChild(art);
  });

  var open = records.filter(function (r) { return r.status === "open"; });
  function n(kind) { return open.filter(function (r) { return r.kind === kind; }).length; }
  var counts = document.getElementById("counts");
  [["open questions", n("question")], ["physical asks", n("physical-ask")], ["sign-offs", n("sign-off")], ["answered", records.length - open.length]].forEach(function (pair) {
    var s = el("span");
    var b = el("b", null, String(pair[1]));
    s.appendChild(b);
    s.appendChild(document.createTextNode(" " + pair[0]));
    counts.appendChild(s);
  });

  var FILTERS = [["all", "All"], ["question", "Questions"], ["physical-ask", "Physical asks"], ["sign-off", "Sign-offs"]];
  var nav = document.getElementById("filters");
  var active = "all";
  FILTERS.forEach(function (pair) {
    var b = el("button", "chip", pair[1]);
    b.setAttribute("aria-pressed", pair[0] === active ? "true" : "false");
    b.addEventListener("click", function () {
      active = pair[0];
      var chips = nav.querySelectorAll(".chip");
      for (var j = 0; j < chips.length; j++) chips[j].setAttribute("aria-pressed", "false");
      b.setAttribute("aria-pressed", "true");
      var arts = queue.querySelectorAll("article");
      for (var k = 0; k < arts.length; k++) {
        arts[k].hidden = active !== "all" && arts[k].dataset.kind !== active;
      }
    });
    nav.appendChild(b);
  });
})();
</script>
`;

// ─── build ──────────────────────────────────────────────────────────────────

export interface BuildResult {
  readonly html: string;
  readonly recordCount: number;
  readonly candidateFileCount: number;
}

export function buildViewer(questionsDir: string): BuildResult {
  const dir = resolve(questionsDir);
  const files = loadQuestionFiles(dir);
  const candidateFiles = loadCandidateFiles(dir);

  const recordBlocks = files
    .map((file) => {
      assertEmbeddable(file.fileName, file.raw);
      return `<script type="text/renown" data-file="${file.fileName}">\n${file.raw}</script>`;
    })
    .join("\n");

  const candidateBlocks = candidateFiles
    .map(({ fileName, raw }) => {
      assertEmbeddable(fileName, raw);
      return `<script type="text/renown" data-kind="candidate-answers" data-file="${fileName}">\n${raw}</script>`;
    })
    .join("\n");

  const effectiveSinceData: Record<string, string> = {};
  for (const file of files) {
    if (file.status !== "open") continue;
    const since = effectiveSince(file, dir);
    if (since !== null) effectiveSinceData[file.id] = since;
  }
  const effectiveSinceJson = JSON.stringify(effectiveSinceData);
  assertEmbeddable("effective-since-data", effectiveSinceJson);
  const effectiveSinceBlock = `<script type="application/json" id="effective-since-data">${effectiveSinceJson}</script>`;

  const html =
    HEAD +
    "\n" +
    recordBlocks +
    (recordBlocks && candidateBlocks ? "\n" : "") +
    candidateBlocks +
    "\n" +
    effectiveSinceBlock +
    "\n\n" +
    PARSER_SCRIPT;

  return { html, recordCount: files.length, candidateFileCount: candidateFiles.length };
}

if (import.meta.main) {
  const questionsDir = resolve(import.meta.dir);
  const result = buildViewer(questionsDir);
  writeFileSync(join(questionsDir, "viewer.html"), result.html, "utf8");
  process.stdout.write(
    `design-questions/build-viewer: wrote viewer.html — ${String(result.recordCount)} record(s), ${String(result.candidateFileCount)} candidate file(s).\n`,
  );
}
