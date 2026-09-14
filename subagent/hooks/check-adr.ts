#!/usr/bin/env bun
/**
 * {<The ADR hook enforces the guarded-reference contract, post-ratification
 * append-only bodies, new-record structure, and one file per four-digit number
 * in the Git index. `ADR_COLLISION_ALLOW=1` suspends only the last rule so the
 * collision-repair commit can exist. ^contract ^hook ^invariant>}
 */

export interface AdrConfig {
  guarded_patterns: string[];
}

export interface AdrValidationResult {
  valid: boolean;
  errors: string[];
}

const REQUIRED_SECTIONS = [
  "## Status",
  "## Context",
  "## Decision",
  "## Consequences",
];

// {<ADRs are authored as renown (.rn) per ADR-0035. Two remain .md because
//  specs/normative/renown-authority.json names them by path and that record is
//  protected — moving them is a ceremony, not a sweep. ^constraint ^why>}
const ADR_FILENAME_PATTERN = /^[0-9]{4}-.+\.(rn|md)$/;

export interface AdrNumberCollision {
  readonly number: string;
  readonly files: readonly string[];
}

export function findAdrNumberCollisions(files: readonly string[]): readonly AdrNumberCollision[] {
  const byNumber = new Map<string, Set<string>>();
  for (const file of files) {
    const basename = file.split("/").pop() ?? file;
    const match = /^(\d{4})-.+\.(?:rn|md)$/.exec(basename);
    if (match === null) continue;
    const number = match[1]!;
    const paths = byNumber.get(number) ?? new Set<string>();
    paths.add(file);
    byNumber.set(number, paths);
  }
  return [...byNumber.entries()]
    .filter(([, paths]) => paths.size > 1)
    .map(([number, paths]) => ({ number, files: [...paths].sort((left, right) => left.localeCompare(right)) }))
    .sort((left, right) => left.number.localeCompare(right.number));
}

/**
 * Validate that a new ADR file has the required sections.
 */
export function validateNewAdr(content: string, filename: string): AdrValidationResult {
  const errors: string[] = [];

  // Check filename convention
  const basename = filename.split("/").pop() ?? filename;
  if (!ADR_FILENAME_PATTERN.test(basename)) {
    errors.push(
      `ADR filename "${basename}" must match NNNN-title.rn (e.g., 0035-rn-is-the-file-extension-of-developer-prose.rn)`,
    );
  }

  // Check required sections
  for (const section of REQUIRED_SECTIONS) {
    if (!content.includes(section)) {
      errors.push(`ADR "${basename}" missing required section: ${section}`);
    }
  }

  return { valid: errors.length === 0, errors };
}

// {<The append-only rule exists to keep a RATIFIED decision from being rewritten
//  under a reader's feet. It was never meant to reach a document that is still
//  Proposed: under ADR-0044 §2 a Proposed ADR is a DESIGN under a gate, and a
//  design is amended IN PLACE by construction — the alternative, corrections
//  appended below while the superseded sentences still stand, is the exact
//  defect shape the ADR-0045 gate spent three passes finding. So the rule is
//  NARROWED, not lifted: it binds from ratification onward.
//  ^decision ^append-only-binds-from-ratification>}
const STATUS_VERDICT = /\b(Proposed|Accepted|Superseded|Deprecated|Rejected)\b/i;

/**
 * The verdict in an ADR's `## Status` section, or `null` when it has no Status
 * section or names no verdict.
 *
 * {<ONE reader, because there are two questions and they must never disagree.
 * "May this body be amended" (Proposed) and "may this be referenced" (Accepted)
 * are the same lookup asked twice, and two implementations of it would drift
 * into a state that is amendable AND referenceable — a document that can be
 * rewritten under the commits that cite it. ^decision ^one-reader-two-questions>}
 */
export function adrStatusVerdict(content: string): string | null {
  const opened = content.search(/^## Status\s*$/m);
  if (opened === -1) return null;
  const rest = content.slice(opened + "## Status".length);
  const closed = rest.search(/^## /m);
  const section = closed === -1 ? rest : rest.slice(0, closed);
  const verdict = STATUS_VERDICT.exec(section);
  return verdict === null ? null : (verdict[1] ?? "").toLowerCase();
}

/**
 * Whether an ADR may be REFERENCED by a commit touching a guarded surface.
 *
 * {<This replaces a `grep -qi accepted` over the WHOLE FILE, which any ADR
 * whose prose merely contains the word satisfied. ADR-0046 would have passed it
 * while still marked Proposed, because its Context says "an accepted ADR
 * reference" — a document citing the rule it was written to answer would have
 * unlocked itself by describing it. Same defect as the amendability read, one
 * check over. ^regression ^the-verdict-is-the-first-word>}
 */
export function adrStatusIsAccepted(content: string): boolean {
  return adrStatusVerdict(content) === "accepted";
}

/**
 * Whether an ADR's `## Status` section VERDICT is Proposed — the one state in
 * which its body may still be amended in place.
 */
// {<Two things this must not do, both of which a naive `content.includes(
//  "Proposed")` does. It must not read the whole document: a ratified ADR whose
//  Context says "an earlier draft was Proposed for a while" would unlock itself
//  by describing its own history. And it must not read the whole Status section
//  loosely: "Accepted. It was Proposed on the 3rd and gated on the 5th" is a
//  ratification that mentions its past, so the FIRST status word in the section
//  is the verdict and the rest is prose about it.
//  ^invariant ^the-verdict-is-the-first-word>}
export function adrStatusIsProposed(content: string): boolean {
  return adrStatusVerdict(content) === "proposed";
}

export interface AdrDiffOptions {
  /**
   * Whether the ADR may be amended in place. Decided from the COMMITTED status,
   * never the staged one — see the CLI below.
   */
  amendable?: boolean;
}

/**
 * Validate that an existing ADR is append-only (only Status line may change in existing content).
 * Parses a unified diff to check that only Status-related lines were modified.
 */
export function validateAdrDiff(diff: string, options: AdrDiffOptions = {}): AdrValidationResult {
  // {<The default is the STRICT rule. A caller that forgets to say `amendable`
  //  gets the guarantee, not the exception — an opt-in that defaulted open
  //  would silently unlock every ADR the day someone added a second call site.
  //  ^invariant ^strict-by-default>}
  if (options.amendable === true) return { valid: true, errors: [] };

  const errors: string[] = [];
  const lines = diff.split("\n");

  for (const line of lines) {
    // Only look at removed lines (modifications show as remove + add)
    if (!line.startsWith("-") || line.startsWith("---")) continue;

    const content = line.slice(1).trim();
    // Allow removal of status-related lines
    if (content.startsWith("## Status") || content.match(/^(Status:|Accepted|Proposed|Deprecated|Superseded)/i)) {
      continue;
    }
    // Allow empty lines being removed
    if (content === "") continue;

    // Any other removed line = non-append-only change
    errors.push(
      `ADR body modification detected. An ADR is append-only once its Status is no ` +
        `longer Proposed; only the Status may change. Changed: "${content}"`,
    );
    break; // One error is enough
  }

  return { valid: errors.length === 0, errors };
}

// ─── CLI entry point ─────────────────────────────────────────────────────────

if (import.meta.main) {
  // {<`--verdict <file>` exists so `commit-msg` can ask THIS module rather than
  //  grep for a word. A shell hook cannot import TypeScript, and the answer has
  //  to come from the one reader or the two questions drift apart.
  //  ^decision ^one-reader-two-questions>}
  const asked = process.argv.indexOf("--verdict");
  if (asked !== -1) {
    const file = process.argv[asked + 1];
    if (file === undefined) {
      console.error("check-adr: --verdict needs a path");
      process.exit(2);
    }
    const content = await Bun.file(file).text().catch(() => "");
    console.log(adrStatusVerdict(content) ?? "none");
    process.exit(0);
  }

  const repoRoot = new TextDecoder().decode(
    Bun.spawnSync(["git", "rev-parse", "--show-toplevel"]).stdout,
  ).trim();

  const stagedFiles = new TextDecoder()
    .decode(Bun.spawnSync(["git", "diff", "--cached", "--name-only"]).stdout)
    .trim()
    .split("\n")
    .filter(Boolean);

  const errors: string[] = [];

  if (process.env.ADR_COLLISION_ALLOW !== "1") {
    const stagedTreeFiles = new TextDecoder()
      .decode(Bun.spawnSync(["git", "ls-files", "--cached", "-z", "--", "adr"]).stdout)
      .split("\0")
      .filter(Boolean);
    for (const collision of findAdrNumberCollisions(stagedTreeFiles)) {
      errors.push(`ADR number ${collision.number} is shared by files in the staged tree: ${collision.files.join(", ")}`);
    }
  }

  for (const file of stagedFiles) {
    if (!file.startsWith("adr/") || !(file.endsWith(".rn") || file.endsWith(".md"))) continue;
    if (file === "adr/INDEX.rn") continue;

    // Check if this is a new file or modified
    const isNew = Bun.spawnSync(["git", "cat-file", "-e", `HEAD:${file}`]).exitCode !== 0;

    if (isNew) {
      // Validate new ADR structure
      const content = new TextDecoder().decode(
        Bun.spawnSync(["git", "show", `:${file}`]).stdout,
      );
      const result = validateNewAdr(content, file);
      errors.push(...result.errors);
    } else {
      // {<Amendability is read from `git show HEAD:<file>` — the COMMITTED
      //  status — and never from the staged copy. Reading the staged copy would
      //  make the rule self-unlocking: one commit that flips its own Status from
      //  Accepted back to Proposed and rewrites the body in the same breath
      //  would pass, which is precisely the guarantee the append-only rule
      //  exists to give. ^invariant ^amendability-is-decided-at-head>}
      const committed = new TextDecoder().decode(
        Bun.spawnSync(["git", "show", `HEAD:${file}`]).stdout,
      );
      const diff = new TextDecoder().decode(
        Bun.spawnSync(["git", "diff", "--cached", file]).stdout,
      );
      const result = validateAdrDiff(diff, { amendable: adrStatusIsProposed(committed) });
      errors.push(...result.errors);
    }
  }

  if (errors.length > 0) {
    console.error("══════════════════════════════════════════════════════");
    console.error("  ADR VALIDATION FAILED");
    console.error("");
    for (const error of errors) {
      console.error(`  • ${error}`);
    }
    console.error("══════════════════════════════════════════════════════");
    process.exit(1);
  }
}
