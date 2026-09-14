import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { fail, WinnowError } from "./model";

export function publicAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a,b,c] = address.split(".").map(Number);
    return !(a === 0 || a === 10 || a === 127 || a! >= 224 ||
      (a === 100 && b! >= 64 && b! <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
  }
  if (isIP(address) === 6) {
    const [first,second]=new URL("http://["+address+"]").hostname.slice(1,-1).split(":").map(s=>parseInt(s||"0",16));
    return first!>=0x2000&&first!<0x4000&&first!==0x2002&&
      !(first===0x2001&&(second!<0x200||second===0xdb8))&&!(first===0x3fff&&second!<0x1000);
  }
  return false;
}
export function publicUrl(input: string): URL {
  let url: URL;
  try { url = new URL(input); } catch { return fail("FETCH_REJECTED", "Enter a complete public HTTP or HTTPS URL."); }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      (url.port && !["80","443"].includes(url.port)) || host === "localhost" || host.endsWith(".localhost") ||
      host.endsWith(".local") || (isIP(host) && !publicAddress(host)))
    return fail("FETCH_REJECTED", "Only public web destinations without credentials are supported.");
  url.hash = "";
  return url;
}
export interface Capture { url: string; bytes: Uint8Array; contentType: string; redirects: string[]; }
export interface FetchIO { lookup:typeof lookup; httpRequest:typeof httpRequest; httpsRequest:typeof httpsRequest; }
// {<Every redirect receives a fresh public-address check; the connection uses the vetted DNS answer. ^invariant>}
export async function fetchPublic(input: string, maxBytes = 16 * 1024 * 1024,
  io:FetchIO={lookup,httpRequest,httpsRequest}): Promise<Capture> {
  let url = publicUrl(input);
  const redirects: string[] = [];
  for (let turn = 0; turn <= 4; turn++) {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const addresses = await io.lookup(host, { all: true }).catch(() => fail("FETCH_FAILED", "The source hostname could not be resolved."));
    if (!addresses.length || addresses.some(a => !publicAddress(a.address)))
      return fail("FETCH_REJECTED", "The source resolves to a non-public destination.");
    const pinned = [...addresses].sort((a,b)=>a.family-b.family)[0]!;
    const result = await new Promise<Capture | { location: string }>((resolveResult, reject) => {
      const request = url.protocol === "https:" ? io.httpsRequest : io.httpRequest;
      const req = request(url, {
        family: pinned.family,
        servername: host,
        rejectUnauthorized: true,
        lookup: ((_name: string, options: {all?:boolean}, cb: (...args:unknown[]) => void) =>
          options?.all?cb(null,[pinned]):cb(null,pinned.address,pinned.family)) as never,
        headers: { Host:url.host,"User-Agent": "Winnow/1.0 (source-provenance-workbench)", "Accept-Encoding": "identity",
          Accept: "text/html,application/xml,text/plain,application/pdf,application/json;q=0.9,*/*;q=0.5" }
      }, res => {
        if ([301,302,303,307,308].includes(res.statusCode || 0) && res.headers.location) {
          const location = res.headers.location; res.destroy(); resolveResult({ location }); return;
        }
        if ((res.statusCode || 500) < 200 || (res.statusCode || 500) >= 300) {
          res.destroy(); reject(new WinnowError("FETCH_FAILED", "Source returned HTTP " + res.statusCode + ".")); return;
        }
        if (res.headers["content-encoding"] && res.headers["content-encoding"] !== "identity") {
          res.destroy(); reject(new WinnowError("UNSUPPORTED", "The source requires an unsupported compressed transfer.")); return;
        }
        if (Number(res.headers["content-length"]) > maxBytes) {
          res.destroy(); reject(new WinnowError("TOO_LARGE", "The source exceeds the capture limit.")); return;
        }
        const chunks: Buffer[] = []; let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) { res.destroy(); reject(new WinnowError("TOO_LARGE", "The source exceeds the capture limit.")); }
          else chunks.push(chunk);
        });
        res.on("end", () => resolveResult({ url: url.href, bytes: Buffer.concat(chunks),
          contentType: String(res.headers["content-type"] || ""), redirects: [...redirects] }));
        res.on("error", reject);
      });
      const deadline = setTimeout(() => req.destroy(new Error("Source request timed out.")), 20000);
      req.on("close", () => clearTimeout(deadline));
      req.on("error", error => reject(new WinnowError("FETCH_FAILED", error.message)));
      req.end();
    });
    if ("location" in result) { redirects.push(url.href); url = publicUrl(new URL(result.location, url).href); continue; }
    return result;
  }
  return fail("FETCH_REJECTED", "The source redirected too many times.");
}
