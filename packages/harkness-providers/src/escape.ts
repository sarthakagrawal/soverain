/**
 * {<The one point untrusted text enters a renown document. A model reply is
 * untrusted text, and this package's whole job is carrying model replies into
 * `.rn` files. ^module ^escape>}
 *
 * {<Four active tokens, escaped in this order: the backslash first, because
 * escaping it last would escape the escapes; then both sequence delimiters; then
 * the caret. The precedent is `desk/server.ts`, and the corruption class it
 * prevents has been found and fixed here repeatedly.
 * ^order-matters ^source(desk-server-ts)>}
 */

export function escapeRenownReply(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\{</g, "\\{<").replace(/>\}/g, "\\>}").replace(/\^/g, "\\^");
}

/** {<True when a reply would be read as this file's own syntax if written raw. ^function>} */
export function needsEscaping(text: string): boolean {
  return /\\|\{<|>\}|\^/.test(text);
}
