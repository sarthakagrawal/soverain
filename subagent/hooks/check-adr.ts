#!/usr/bin/env bun
/**
 * ADR enforcement check.
 *
 * Three validations:
 * 1. Guarded files require [ADR-NNNN] in commit message (handled by commit-msg hook)
 * 2. Existing ADR files are append-only (only Status line may change)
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

/**
 * Validate that an existing ADR is append-only (only Status line may change in existing content).
 * Parses a unified diff to check that only Status-related lines were modified.
 */
export function validateAdrDiff(diff: string): AdrValidationResult {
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
      `ADR body modification detected. ADRs are append-only except for Status. Changed: "${content}"`,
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
      // Validate append-only constraint
      const diff = new TextDecoder().decode(
        Bun.spawnSync(["git", "diff", "--cached", file]).stdout,
      );
      const result = validateAdrDiff(diff);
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
