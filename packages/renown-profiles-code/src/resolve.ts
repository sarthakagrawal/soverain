/**
 * `@soverain/renown-profiles-code` — dispatch and the package surface.
 *
 * Contract: specs/contracts/r1-interfaces.rn §3.3 (the whole surface,
 * re-exported flat by `src/index.ts`), §3.4.4 (the `hostParserFor` seam —
 * structurally identical to `renown-index`'s `DocumentParser`, neither
 * package importing the other's type). Normative: renown-spec-1.0.md §2.2
 * H10.
 *
 * `codeProfileByName` and `profileForPathExtended` are total, throw-free
 * dispatch: an unrecognized name or path is `null`, never an exception.
 * `hostParserFor` is the single seam that both code and M1-native hosts
 * flow through — code paths wrap `parseHostDocument` (host.ts's §3.0
 * engine), M1-native paths wrap the frozen `profileForPath` +
 * `parseDocument` directly, and everything else is `null`.
 *
 * Pure module: no IO of any kind.
 */
import {
  parseDocument,
  profileForPath,
  stripDocument,
  type DocumentId,
  type HostProfile,
  type ParseOutcome,
  type StripOutcome,
} from "@soverain/renown-core";
import { pythonProfile } from "./python.js";
import { rustProfile } from "./rust.js";
import { shellProfile } from "./shell.js";
import { tsJsProfile } from "./ts-js.js";
import type { CodeProfile, CodeProfileName } from "./ts-js.js";
import { parseHostDocument, stripHostDocument } from "./host.js";

// ─── Re-exports (§3.3 surface, owned by their source modules) ───────────────

export type { CodeProfile, CodeProfileName, ProseBlock, ProseLine, ScanOutcome } from "./ts-js.js";
export { tsJsProfile } from "./ts-js.js";
export { pythonProfile } from "./python.js";
// Track M3/M4 (plans/dogfooding-closure_20260828.rn): exported from this free
// module; the flat re-export in src/index.ts is protected-surface and its
// one-line addition is an owed ceremony for both. `codeProfileByName`/
// `hostParserFor` already reach both through the existing surface.
export { rustProfile } from "./rust.js";
export { shellProfile } from "./shell.js";
export { parseHostDocument, RenownProfilesError, stripHostDocument } from "./host.js";
export type { RpCode } from "./host.js";

// ─── `codeProfileByName` (§3.3) ──────────────────────────────────────────────

const CODE_PROFILES_BY_NAME: ReadonlyMap<CodeProfileName, CodeProfile> = new Map([
  ["ts-js", tsJsProfile],
  ["python", pythonProfile],
  ["rust", rustProfile],
  ["shell", shellProfile],
]);

/** Total: an unrecognized name is `null`, never RP002 (§4.2 — that code is reserved for stricter internal callers). */
export function codeProfileByName(name: string): CodeProfile | null {
  return CODE_PROFILES_BY_NAME.get(name as CodeProfileName) ?? null;
}

// ─── `profileForPathExtended` (§3.3, H10) ────────────────────────────────────

/** §3.1's registered extensions. */
const TS_JS_EXTENSIONS: ReadonlySet<string> = new Set([
  "ts",
  "tsx",
  "js",
  "jsx",
  "mts",
  "cts",
  "mjs",
  "cjs",
]);

/** §3.2's registered extensions. */
const PYTHON_EXTENSIONS: ReadonlySet<string> = new Set(["py", "pyi"]);

/** Track M3's registered extension. */
const RUST_EXTENSIONS: ReadonlySet<string> = new Set(["rs"]);

/** Track M4's registered extension. */
const SHELL_EXTENSIONS: ReadonlySet<string> = new Set(["sh"]);

function codeProfileForExtension(extension: string): CodeProfile | null {
  if (TS_JS_EXTENSIONS.has(extension)) return tsJsProfile;
  if (PYTHON_EXTENSIONS.has(extension)) return pythonProfile;
  if (RUST_EXTENSIONS.has(extension)) return rustProfile;
  if (SHELL_EXTENSIONS.has(extension)) return shellProfile;
  return null;
}

function basenameOf(path: string): string {
  const separator = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return path.slice(separator + 1);
}

/**
 * H10: a compound `.x.rn` name selects by its penultimate extension; a plain
 * registered code extension selects directly; everything else falls through
 * to M1's `profileForPath` (so a bare `.rn` stays markdown, `.txt` stays
 * text, and an unregistered extension stays `null`).
 */
export function profileForPathExtended(path: string): CodeProfile | HostProfile | null {
  const basename = basenameOf(path);
  const dot = basename.lastIndexOf(".");

  if (dot > 0) {
    const extension = basename.slice(dot + 1);
    if (extension === "rn") {
      const withoutRn = basename.slice(0, dot);
      const penultimateDot = withoutRn.lastIndexOf(".");
      if (penultimateDot > 0) {
        const penultimate = codeProfileForExtension(withoutRn.slice(penultimateDot + 1));
        if (penultimate !== null) return penultimate;
      }
    } else {
      const direct = codeProfileForExtension(extension);
      if (direct !== null) return direct;
    }
  }

  return profileForPath(path);
}

// ─── `hostParserFor` (§3.4.4 seam) ───────────────────────────────────────────

/**
 * Structurally identical to `renown-index`'s `DocumentParser` (§3.4) by
 * construction — this package never imports that one, and vice versa.
 */
export interface DocumentParser {
  readonly profileName: string;
  parse(source: string, documentId: DocumentId): ParseOutcome;
  strip(source: string, documentId: DocumentId): StripOutcome;
}

function isCodeProfile(profile: CodeProfile | HostProfile): profile is CodeProfile {
  return typeof (profile as CodeProfile).scan === "function";
}

/**
 * Total dispatch including the M1 fall-through: code paths wrap
 * `parseHostDocument`, M1-native paths wrap `parseDocument` directly, and a
 * path nothing recognizes is `null`.
 */
export function hostParserFor(path: string): DocumentParser | null {
  const profile = profileForPathExtended(path);
  if (profile === null) return null;

  if (isCodeProfile(profile)) {
    return {
      profileName: profile.name,
      parse: (source: string, documentId: DocumentId): ParseOutcome =>
        parseHostDocument(source, documentId, profile),
      strip: (source: string, documentId: DocumentId): StripOutcome =>
        stripHostDocument(source, documentId, profile),
    };
  }

  return {
    profileName: profile.name,
    parse: (source: string, documentId: DocumentId): ParseOutcome =>
      parseDocument(source, { documentId, profile }),
    strip: (source: string, documentId: DocumentId): StripOutcome =>
      stripDocument(source, { documentId, profile }),
  };
}
