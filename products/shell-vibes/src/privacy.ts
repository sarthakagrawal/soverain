import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface DoctorReport {
  readonly schema: "shell-vibes/doctor@1";
  readonly checkedAt: string;
  readonly platform: string;
  readonly architecture: string;
  readonly provenanceIsolation: "git-worktrees" | "unavailable";
  readonly harkness: "advisory";
  readonly privateCell: "privacy-not-certified" | "native-candidate-unratified" | "native-certified-linux";
  readonly privateModeAvailable: boolean;
  readonly closeout: "local-git-files-only";
  readonly facts: readonly string[];
}

export function doctor(repoRoot: string, now = new Date().toISOString()): DoctorReport {
  const nativeCandidate = resolve(repoRoot, ".worktrees/renown-local-ai/packages/harkness-native");
  const onLinux = process.platform === "linux";
  const candidatePresent = existsSync(nativeCandidate);
  // Certification is a closed, signed record. File presence or a version probe
  // can never manufacture it.
  const certificatePath = resolve(repoRoot, "fleet/reports/shell-vibes-private-cell-certificate.json");
  let certified = false;
  if (onLinux && existsSync(certificatePath)) {
    try {
      const certificate = JSON.parse(readFileSync(certificatePath, "utf8")) as Record<string, unknown>;
      certified = certificate.schema === "shell-vibes/private-cell-certificate@1" && certificate.status === "passed" && certificate.humanApproved === true;
    } catch { certified = false; }
  }
  return Object.freeze({
    schema: "shell-vibes/doctor@1",
    checkedAt: now,
    platform: process.platform,
    architecture: process.arch,
    provenanceIsolation: existsSync(resolve(repoRoot, ".git")) ? "git-worktrees" : "unavailable",
    harkness: "advisory",
    privateCell: certified ? "native-certified-linux" : candidatePresent ? "native-candidate-unratified" : "privacy-not-certified",
    privateModeAvailable: certified,
    closeout: "local-git-files-only",
    facts: Object.freeze([
      "Git worktrees separate branch provenance, not Unix read authority.",
      "Canonical Harkness policy is advisory in this repository.",
      "Private mode requires a human-approved Linux certificate bound to the exact runtime evidence.",
      "The macOS dogfood run uses only explicitly public, digest-bound design evidence.",
    ]),
  });
}

export function requirePrivacy(report: DoctorReport, mode: "public-evidence" | "private"): void {
  if (mode === "private" && !report.privateModeAvailable) {
    throw new Error(`private mode refused: ${report.privateCell}; a certified Linux cell is required before corpus content or model dispatch`);
  }
}
