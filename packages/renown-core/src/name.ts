/** Shared ASCII Renown name scanner. Every grammar consumer uses this module. [ADR-0021] */
import type { RenownGrammarVersion } from "./version.js";
import type { RagName } from "./types.js";

const CH_HYPHEN = 0x2d;
const CH_UNDERSCORE = 0x5f;

export type NameCodeReader = (index: number) => number;

export type RagNameScan =
  | { readonly ok: true; readonly start: number; readonly end: number }
  | { readonly ok: false; readonly start: number; readonly end: number };

export function isAsciiDigitCode(code: number): boolean {
  return code >= 0x30 && code <= 0x39;
}

export function isAsciiLowerCode(code: number): boolean {
  return code >= 0x61 && code <= 0x7a;
}

export function isAsciiUpperCode(code: number): boolean {
  return code >= 0x41 && code <= 0x5a;
}

export function isRagNameLetterCode(code: number, version: RenownGrammarVersion): boolean {
  return isAsciiLowerCode(code) || (version === "renown/1.1" && isAsciiUpperCode(code));
}

export function isRagNameRunCode(code: number, version: RenownGrammarVersion): boolean {
  return isRagNameLetterCode(code, version) || isAsciiDigitCode(code) || code === CH_HYPHEN || code === CH_UNDERSCORE;
}

/** Maximal scanner with the separator-commit behavior shared by parse and strip. */
export function scanRagName(reader: NameCodeReader, start: number, version: RenownGrammarVersion): RagNameScan {
  if (!isRagNameLetterCode(reader(start), version)) return { ok: false, start, end: start + 1 };
  let index = start;
  while (isRagNameLetterCode(reader(index), version)) index += 1;
  for (;;) {
    const separator = reader(index);
    if (separator !== CH_HYPHEN && separator !== CH_UNDERSCORE) break;
    const next = reader(index + 1);
    if (isRagNameLetterCode(next, version)) {
      index += 2;
      while (isRagNameLetterCode(reader(index), version)) index += 1;
    } else if (isAsciiDigitCode(next)) {
      index += 2;
      while (isAsciiDigitCode(reader(index))) index += 1;
    } else {
      return { ok: false, start, end: index + 1 };
    }
  }
  return { ok: true, start, end: index };
}

export function scanRagNameText(value: string, start = 0, version: RenownGrammarVersion = "renown/1.0"): RagNameScan {
  return scanRagName((index) => index < 0 || index >= value.length ? -1 : value.charCodeAt(index), start, version);
}

export function isRagNameForVersion(value: string, version: RenownGrammarVersion): value is RagName {
  const scan = scanRagNameText(value, 0, version);
  return scan.ok && scan.end === value.length;
}

export function ragNamePrefixEnd(value: string, version: RenownGrammarVersion): number | null {
  const scan = scanRagNameText(value, 0, version);
  return scan.ok ? scan.end : null;
}
