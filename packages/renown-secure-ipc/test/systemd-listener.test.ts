import { describe, expect, test } from "bun:test";

import { ValidatedSystemdListener } from "../src/index.js";

describe("validated systemd listener", () => {
  test("ordinary processes and non-Linux hosts cannot manufacture a privileged listener", () => {
    expect(() => ValidatedSystemdListener.claim([{ name: "agent", path: "/run/renown/agentd.sock", clientUid: 501 }])).toThrow();
  });
});
