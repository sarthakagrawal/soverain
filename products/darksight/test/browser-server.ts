import { existsSync, readFileSync, realpathSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";

const root = realpathSync(resolve(import.meta.dir, ".."));
const configuredPort = Number(process.env.DARKSIGHT_BROWSER_PORT ?? "43192");
if (!Number.isInteger(configuredPort) || configuredPort < 0 || configuredPort > 65_535) throw new Error("DARKSIGHT_BROWSER_PORT must be a valid TCP port");
const contentTypes: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function contained(path: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith("../") && rel !== "..");
}

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: configuredPort,
  fetch(request) {
    const url = new URL(request.url);
    const logical = url.pathname === "/" ? "web/index.html" : url.pathname.slice(1);
    const path = resolve(root, logical);
    if (!contained(path) || !existsSync(path)) return new Response("Not found", { status: 404 });
    let body = readFileSync(path);
    if (logical === "web/index.html") {
      const html = body.toString("utf8")
        .replace('href="./styles.css"', 'href="/web/styles.css"')
        .replace(
          '<script type="module" src="./app.js?v=13"></script>',
          '<script src="/test/browser-bridge.js"></script><script type="module" src="/web/app.js?v=13"></script>',
        );
      body = Buffer.from(html);
    }
    return new Response(body, { headers: { "content-type": contentTypes[extname(path)] ?? "application/octet-stream", "cache-control": "no-store" } });
  },
});

process.stdout.write(`Darksight browser story: ${server.url.href}\n`);
