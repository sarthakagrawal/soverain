export interface JsonRpcRequest {
  readonly jsonrpc: "2.0";
  readonly id: string | number;
  readonly method: string;
  readonly params?: unknown;
}

export interface JsonRpcSuccess {
  readonly jsonrpc: "2.0";
  readonly id: string | number;
  readonly result: unknown;
}

export interface JsonRpcFailure {
  readonly jsonrpc: "2.0";
  readonly id: string | number | null;
  readonly error: {
    readonly code: number;
    readonly message: string;
    readonly data?: unknown;
  };
}

export type JsonRpcResponse = JsonRpcSuccess | JsonRpcFailure;

export class DarksightRequestError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = "DarksightRequestError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseRequest(source: string): JsonRpcRequest {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new DarksightRequestError(-32700, "Parse error");
  }
  if (!isRecord(value) || value.jsonrpc !== "2.0" || (typeof value.id !== "string" && typeof value.id !== "number") || typeof value.method !== "string") {
    throw new DarksightRequestError(-32600, "Invalid Request");
  }
  return value as unknown as JsonRpcRequest;
}

export function success(id: JsonRpcRequest["id"], result: unknown): JsonRpcSuccess {
  return { jsonrpc: "2.0", id, result };
}

export function failure(id: JsonRpcFailure["id"], error: unknown): JsonRpcFailure {
  if (error instanceof DarksightRequestError) {
    return {
      jsonrpc: "2.0",
      id,
      error: {
        code: error.code,
        message: error.message,
        ...(error.data === undefined ? {} : { data: error.data }),
      },
    };
  }
  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32603, message: error instanceof Error ? error.message : "Internal error" },
  };
}

export function paramsRecord(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new DarksightRequestError(-32602, "Parameters must be an object");
  return value;
}

export function requiredString(params: Record<string, unknown>, key: string): string {
  const value = params[key];
  if (typeof value !== "string" || value.length === 0) throw new DarksightRequestError(-32602, `${key} must be a non-empty string`);
  return value;
}

export function optionalString(params: Record<string, unknown>, key: string): string | undefined {
  const value = params[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new DarksightRequestError(-32602, `${key} must be a string`);
  return value;
}

