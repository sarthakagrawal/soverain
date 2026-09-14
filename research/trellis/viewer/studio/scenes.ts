import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fromRenown } from "./renown";

// {<Executable examples are authored in Renown. This registry adds product
// navigation text; it does not duplicate the example programs. ^authority>}
const registry = [
  { id: "focus", summary: "A small program that protects a block of uninterrupted time." },
  { id: "seats", summary: "See a reservation succeed, then watch the next request wait." },
  { id: "signal", summary: "Either a visual cue or a direct invitation can open the next step." },
];
export const scenes = await Promise.all(registry.map(async entry => {
  const { graph } = fromRenown(await readFile(join(import.meta.dir, "examples", `${entry.id}.rn`), "utf8"));
  return { ...entry, title: graph.title, graph };
}));
