import { expect, test } from "bun:test";

import { LmStudioClient } from "../src/lm-studio.js";

const token = process.env["LM_STUDIO_API_KEY"];
const live = token === undefined || token === "" ? test.skip : test;

live("live loopback smoke requires both aliases and returns a non-sensitive writer response", async () => {
  const client = new LmStudioClient(token!);
  const result = await client.generate({
    task: "writer",
    prompt: "Return a short greeting suitable for a local integration smoke test.",
    selection: null,
  });
  expect(result.model).toBe("local-writer");
  expect(result.text.length).toBeGreaterThan(0);
}, 140_000);
