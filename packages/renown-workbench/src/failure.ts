/**
 * {<House split from fleet/type-change-proposals/renown-workbench-boundary.rn §1.3:
 * RW0xx names validation/pure failures, RW1xx names IO failures. This package's
 * adapters are pure — hostile-JSON validators, not filesystem or network callers —
 * so every code minted here stays in the RW0xx band; RW1xx is reserved for a later
 * impl file that touches IO. ^decision ^why>}
 */

export type RwCode =
  | "RW001"
  | "RW002"
  | "RW003"
  | "RW004";

export class RenownWorkbenchError extends Error {
  readonly code: RwCode;

  constructor(code: RwCode, message: string) {
    super(message);
    this.name = "RenownWorkbenchError";
    this.code = code;
  }
}
