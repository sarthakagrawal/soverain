import { describe, expect, test } from "bun:test";

import { DarksightRequestError, failure, parseRequest, success } from "../src/service/protocol.js";

describe("Darksight JSON-RPC protocol", () => {
  test("accepts a versioned request and preserves its id", () => {
    const request = parseRequest('{"jsonrpc":"2.0","id":"a","method":"system.hello","params":{}}');
    expect(request.method).toBe("system.hello");
    expect(success(request.id, { ok: true })).toEqual({ jsonrpc: "2.0", id: "a", result: { ok: true } });
  });

  test("fails malformed JSON without echoing attacker-controlled data", () => {
    expect(() => parseRequest("not json")).toThrow(DarksightRequestError);
    expect(failure(null, new DarksightRequestError(-32600, "Invalid Request"))).toEqual({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32600, message: "Invalid Request" },
    });
  });
});

