import { describe, expect, test } from "bun:test";

import { hostWorkspaceOpenParams } from "../src/host/workspace-policy.js";

describe("Darksight VS Code workspace policy envelope", () => {
  test("trusted hosts forward only the requested path and host trust", () => {
    expect(hostWorkspaceOpenParams({ path: "~/corpus", trusted: false, allowedRoots: ["/forged"] }, { trusted: true, workspaceRoots: ["/ignored"] })).toEqual({
      path: "~/corpus",
      trusted: true,
    });
  });

  test("untrusted hosts supply an immutable snapshot of every workspace root", () => {
    const workspaceRoots = ["/workspace/one", "/workspace/..notes"];
    const params = hostWorkspaceOpenParams(
      { path: "/workspace/..notes/corpus", trusted: true, allowedRoots: ["/forged"] },
      { trusted: false, workspaceRoots },
    );
    workspaceRoots.push("/forged");

    expect(params).toEqual({
      path: "/workspace/..notes/corpus",
      trusted: false,
      allowedRoots: ["/workspace/one", "/workspace/..notes"],
    });
  });
});
