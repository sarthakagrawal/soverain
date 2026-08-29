#!/usr/bin/env bun
/**
 * ADR enforcement check.
 *
 * Three validations:
 * 1. Guarded files require [ADR-NNNN] in commit message (handled by commit-msg hook)
 * 2. Existing ADR files are append-only (only Status line may change), EXCEPT
 *    while the ADR is still Proposed — see `adrStatusIsProposed`
 * 3. New ADRs must follow naming convention and contain required sections
 *
 * Called from pre-commit hook.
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
  const opened = content.search(/^## Status\s*$/m);
  if (opened === -1) return false;
  const rest = content.slice(opened + "## Status".length);
  const closed = rest.search(/^## /m);
  const section = closed === -1 ? rest : rest.slice(0, closed);
  const verdict = STATUS_VERDICT.exec(section);
  return verdict !== null && verdict[1]?.toLowerCase() === "proposed";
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
  const repoRoot = new TextDecoder().decode(
    Bun.spawnSync(["git", "rev-parse", "--show-toplevel"]).stdout,
  ).trim();

  const stagedFiles = new TextDecoder()
    .decode(Bun.spawnSync(["git", "diff", "--cached", "--name-only"]).stdout)
    .trim()
    .split("\n")
    .filter(Boolean);

  const errors: string[] = [];

  for (const file of stagedFiles) {
    if (!file.startsWith("adr/") || !(file.endsWith(".rn") || file.endsWith(".md"))) continue;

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
