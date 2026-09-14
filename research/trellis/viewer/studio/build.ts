import { createHash } from "node:crypto";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { projectGraph } from "./renown";
import { scenes } from "./scenes";

export async function buildStudio() {
  const here = await realpath(import.meta.dir);
  const research = await realpath(resolve(here, "../.."));
  const bundle = await Bun.build({ entrypoints: [join(here, "app.ts")], target: "browser", format: "iife", minify: false, sourcemap: "none" });
  if (!bundle.success) throw new Error(bundle.logs.join("\n"));
  const app = await bundle.outputs[0].text();
  // {<The client entry point may depend only on the task-local interpreter.
  // Canonical Renown calls occur in this build adapter and the local server. ^constraint>}
  if (app.includes("SOVERAIN2_ROOT") || app.includes("parseDocument")) throw new Error("Canonical parser code leaked into the browser bundle.");
  const checkedScenes = scenes.map(scene => ({ ...scene, graph: projectGraph(scene.graph).graph }));
  const data = JSON.stringify({ version: 1, scenes: checkedScenes }).replace(/</g, "\\u003c");
  const [css, shell] = await Promise.all([readFile(join(here, "studio.css"), "utf8"), readFile(join(here, "shell.html"), "utf8")]);
  const parts: Record<string, string> = { "%%APP%%": app.replace(/<\/script/gi, "<\\/script"), "%%DATA%%": data, "%%CSS%%": css };
  const html = shell.replace(/%%(?:APP|DATA|CSS)%%/g, key => parts[key]);
  const path = join(research, "studio.html");
  await writeFile(path, html);
  return { path, bytes: Buffer.byteLength(html), sha256: createHash("sha256").update(html).digest("hex") };
}
if (import.meta.main) console.log(JSON.stringify(await buildStudio()));
