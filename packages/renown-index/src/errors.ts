/**
 * `@soverain/renown-index` — the package's error vocabulary.
 *
 * Contract: specs/contracts/m2-interfaces.md §4.2 (the RX code table and
 * `RxIssue = { code, path, message }`) with §0's error style: hostile-input
 * boundaries return discriminated outcomes carrying `RxIssue`s, programmer
 * misuse (and a fail-closed environment, §1.3/§4.2 RX002) throws
 * `RenownIndexError` with a stable code. No `neverthrow`. Extended by
 * specs/contracts/r1-interfaces.md §4.1 [ADR-0007]: RX009 (export output
 * location invalid or unwritable) and RX010 (unsupported export format).
 *
 * This module exists so that the codes are declared once for the whole package
 * rather than re-declared by each module that raises one; it is pure — nothing
 * here touches the filesystem, the environment, or a database.
 */

/** §4.2, extended by r1-interfaces §4.1. The full code set — no other code is ever raised by this package. */
export type RxCode =
  | "RX001"
  | "RX002"
  | "RX003"
  | "RX004"
  | "RX005"
  | "RX006"
  | "RX007"
  | "RX008"
  | "RX009"
  | "RX010"
  /** Cross-package bridge diagnostic: recognized document grammar is unsupported. */
  | "RN103";

/**
 * §4.2. A recorded (not thrown) problem: `path` locates it — a file path, a
 * registry pointer, a document id — and `message` is free-form.
 */
export interface RxIssue {
  readonly code: RxCode;
  readonly path: string;
  readonly message: string;
}

/**
 * The package's only error class (§0, §4.2). `code` is the stable identity;
 * `message` is free-form and may change without a contract change. The
 * underlying failure (e.g. the `SqliteError` carrying SQ004 behind RX002) is
 * preserved as `cause` rather than flattened into the message.
 */
export class RenownIndexError extends Error {
  readonly code: RxCode;

  constructor(code: RxCode, message: string, options?: { readonly cause?: unknown }) {
    super(message, options === undefined ? undefined : { cause: options.cause });
    this.name = "RenownIndexError";
    this.code = code;
  }
}
