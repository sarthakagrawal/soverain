/** Explicit case-family projection; never an exact-identity replacement. [ADR-0021] */
import type { RagName } from "./types.js";

declare const baseFamilyKeyBrand: unique symbol;
export type BaseFamilyKey = string & { readonly [baseFamilyKeyBrand]: true };

export const BASE_FAMILY_ALGORITHM = "base_ascii_v1" as const;

/** Locale-independent ASCII A-Z projection. Every other UTF-16 unit is opaque. */
export function baseAsciiV1(name: RagName): BaseFamilyKey {
  let output = "";
  for (let index = 0; index < name.length; index += 1) {
    const code = name.charCodeAt(index);
    output += code >= 0x41 && code <= 0x5a ? String.fromCharCode(code + 0x20) : name[index];
  }
  return output as BaseFamilyKey;
}
