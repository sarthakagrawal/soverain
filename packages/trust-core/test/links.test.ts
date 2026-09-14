import { expect, test } from "bun:test";
import { authoredLinks, readingLinks } from "../src/links.ts";
import { createIdentity } from "../src/identity.ts";

test("authored links exclude code and unsafe or remote-to-local navigation", () => {
  const house = createIdentity().house;
  const source = `[A house](trust://${house}/library)\n[Executable](javascript:alert)\n[Local](trust://local/library)\n\x60[example](https://example.com/)\x60\n\x60\x60\x60\n[code](https://code.example/)\n\x60\x60\x60\n`;
  expect(authoredLinks(source)).toHaveLength(3);
  const remote = readingLinks(source, null, null);
  expect(remote[0]?.address).toBe(`trust://${house}/library`);
  expect(remote[1]?.address).toBeNull(); expect(remote[2]?.address).toBeNull();
  expect(readingLinks("[Neighbor](../other.rn)", "/library/a/note.rn", null)[0]?.address).toBeNull();
});
