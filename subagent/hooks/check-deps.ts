#!/usr/bin/env bun
/**
 * Dependency governance check.
 * Validates that any newly added dependencies in package.json have a matching
 * entry in dependency-registry.json, and that no two production deps share
 * a capability class.
 *
 * Called from pre-commit hook when package.json is staged.
 */

import { type } from "arktype";
import { DependencyRegistry, type CapabilityEntry } from "./dep-registry-schema";

// Typed view of the registry after ArkType validation (the schema's narrow()
// validates entries but infers them as unknown)
interface RegistryShape {
  capabilities: Record<string, CapabilityEntry>;
}

interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Pure function: validates dependency changes against registry.
 * Exported for testability.
 */
export function validateDependencyChanges(
  headPkg: PackageJson,
  stagedPkg: PackageJson,
  registry: RegistryShape,
): ValidationResult {
  const errors: string[] = [];

  const headDeps = { ...(headPkg.dependencies ?? {}), ...(headPkg.devDependencies ?? {}) };
  const stagedDeps = { ...(stagedPkg.dependencies ?? {}), ...(stagedPkg.devDependencies ?? {}) };
  const stagedProdDeps = stagedPkg.dependencies ?? {};
  const stagedDevDeps = stagedPkg.devDependencies ?? {};

  // Find newly added dependencies
  const newDeps: string[] = [];
  for (const dep of Object.keys(stagedDeps)) {
    if (!(dep in headDeps)) {
      newDeps.push(dep);
    }
  }

  if (newDeps.length === 0) {
    return { valid: true, errors: [] };
  }

  // Build reverse map: dep name → capability classes
  const registeredDeps = new Map<string, string[]>();
  for (const [capability, entry] of Object.entries(registry.capabilities)) {
    if (entry.production) {
      const existing = registeredDeps.get(entry.production) ?? [];
      existing.push(capability);
      registeredDeps.set(entry.production, existing);
    }
    if (entry.dev) {
      const existing = registeredDeps.get(entry.dev) ?? [];
      existing.push(capability);
      registeredDeps.set(entry.dev, existing);
    }
  }

  // Check 1: Every new dep must be in the registry
  for (const dep of newDeps) {
    if (!registeredDeps.has(dep)) {
      errors.push(
        `New dependency "${dep}" has no entry in dependency-registry.json. ` +
        `Add it to a capability class before committing.`,
      );
    }
  }

  // Check 2: a new production dep must not duplicate a capability that already
  // has a different installed production dep. The registry has one production
  // slot per capability, so the realizable conflict is: the new dep is listed
  // in a capability's alternatives_considered while that capability's
  // registered production dep is also installed.
  for (const dep of newDeps) {
    if (!(dep in stagedProdDeps)) continue;
    for (const [capability, entry] of Object.entries(registry.capabilities)) {
      if (
        entry.production &&
        entry.production !== dep &&
        entry.production in stagedProdDeps &&
        entry.alternatives_considered.includes(dep)
      ) {
        errors.push(
          `New dependency "${dep}" duplicates capability "${capability}" ` +
          `already provided by "${entry.production}".`,
        );
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

// ─── CLI entry point ─────────────────────────────────────────────────────────

if (import.meta.main) {
  const repoRoot = new TextDecoder().decode(
    Bun.spawnSync(["git", "rev-parse", "--show-toplevel"]).stdout,
  ).trim();

  // Load registry
  const registryPath = `${repoRoot}/dependency-registry.json`;
  const registryFile = Bun.file(registryPath);
  if (!(await registryFile.exists())) {
    console.error("dependency-registry.json not found at project root.");
    process.exit(1);
  }

  let registry: RegistryShape;
  try {
    const raw = await registryFile.json();
    const validated = DependencyRegistry(raw);
    if (validated instanceof type.errors) {
      console.error(`Invalid dependency-registry.json: ${validated.summary}`);
      process.exit(1);
    }
    registry = validated as unknown as RegistryShape;
  } catch {
    console.error("Failed to parse dependency-registry.json");
    process.exit(1);
  }

  // Get HEAD version of package.json
  let headPkg: PackageJson = {};
  try {
    const headContent = new TextDecoder().decode(
      Bun.spawnSync(["git", "show", "HEAD:package.json"]).stdout,
    );
    headPkg = JSON.parse(headContent);
  } catch {
    // No HEAD package.json (first commit) — treat as empty
  }

  // Get staged version of package.json
  let stagedPkg: PackageJson;
  try {
    const stagedContent = new TextDecoder().decode(
      Bun.spawnSync(["git", "show", ":package.json"]).stdout,
    );
    stagedPkg = JSON.parse(stagedContent);
  } catch {
    console.error("Failed to read staged package.json");
    process.exit(1);
  }

  const result = validateDependencyChanges(headPkg, stagedPkg, registry);

  if (!result.valid) {
    console.error("══════════════════════════════════════════════════════");
    console.error("  DEPENDENCY GOVERNANCE CHECK FAILED");
    console.error("");
    for (const error of result.errors) {
      console.error(`  • ${error}`);
    }
    console.error("");
    console.error("  Update dependency-registry.json before committing.");
    console.error("══════════════════════════════════════════════════════");
    process.exit(1);
  }
}
