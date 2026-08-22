import { describe, test } from "bun:test";

function pending(name: string): never { throw new Error(`not implemented: ${name}`); }

describe("SVRN documentation claims", () => {
  test("command table is a closed manifest bijection", () => pending("docs commands"));
  test("setting table is a closed manifest bijection", () => pending("docs settings"));
  test("view table is a closed manifest bijection", () => pending("docs views"));
  test("claim markers are a closed checker bijection", () => pending("docs claims"));
});
