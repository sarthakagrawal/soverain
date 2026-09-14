import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import type { HumanRuling } from "./agent-state.js";
import type { ActionProposal, DecisionCard, ProcessPatch } from "./agent-records.js";
import type { DecisionService } from "./control-plane.js";
import type { RunGraph } from "./run-graph.js";

export interface InboxServer {
  readonly server: Server;
  readonly url: string;
  close(): Promise<void>;
}

export interface InboxOptions {
  readonly graph: RunGraph;
  readonly decisions: Pick<DecisionService, "respond">;
  readonly port?: number;
  readonly host?: "127.0.0.1" | "::1";
}

function common(response: ServerResponse): void {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Pragma", "no-cache");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
}

function send(response: ServerResponse, status: number, contentType: string, body: string): void {
  common(response);
  response.writeHead(status, { "Content-Type": contentType, "Content-Length": Buffer.byteLength(body) });
  response.end(body);
}

/**
 * Renders an effect ceiling's amount as an unambiguous, alarming default when
 * no ceiling is set at all — a blank or "0.00" reads as safe, and an absent
 * ceiling is the opposite of safe. Plain JS only (no TS-only syntax survives
 * past compilation, but keep it that way on purpose): this function's source
 * is embedded verbatim into the browser-served app.js via `.toString()` below,
 * so the loopback web inbox and the terminal render the exact same bound
 * amount from the exact same code, never from agent-authored prose.
 *
 * {<An absent amount ceiling renders as an alarm, not as a blank: a missing
 * limit is the most dangerous state a card can be in, and it is the state that
 * reads as least dangerous if it is rendered as empty or as zero. ^invariant
 * ^human-boundary>}
 */
export function formatMinorAmount(maxAmountMinor: number | null, currency: string | null): string {
  if (maxAmountMinor === null) return "NO AMOUNT LIMIT SET";
  const magnitude = Math.abs(maxAmountMinor);
  const whole = String(Math.trunc(magnitude / 100));
  const cents = String(magnitude % 100).padStart(2, "0");
  const sign = maxAmountMinor < 0 ? "-" : "";
  return `${currency ?? "(no currency)"} ${sign}${whole}.${cents}`;
}

/**
 * The material, cryptographically bound terms of a proposal, as label/value
 * rows — derived only from `card.proposal`, never from `card.bullets` or
 * `evidence.items[].claim`, which are unconstrained agent prose grounded in
 * attacker-controlled web content. Shared (via `.toString()`) between the
 * terminal renderer and the browser app so both surfaces show identical
 * values next to the ruling controls.
 *
 * {<What the human rules on is the bound proposal, so the bound proposal is
 * what the ruling controls sit beside. The card's bullets and evidence claims
 * are agent prose written out of attacker-controlled web pages; rendering them
 * alone beside a Yes button lets a page describe one action while the machine
 * commits another. ^invariant ^human-boundary ^prompt-injection>}
 *
 * {<One function serves both surfaces so the terminal and the browser cannot
 * drift into disagreeing about what will happen. ^decision ^single-source>}
 *
 * {<Not every bound field is enforced the same way. `effectCeiling.maxAmountMinor`
 * is never compared against a price observed on the page — no code in this
 * package does that comparison — so it is labelled as an agent-declared ceiling,
 * not as an enforced one. What `GuardedBrowserAdapter#commit` actually re-checks
 * before submitting is `expectedTerms`, the agent-chosen selectors re-observed
 * against the live page; those rows are labelled "Re-checked before submit" so
 * a human can tell an enforced re-check from a declared, unverified limit.
 * ^invariant ^human-boundary ^enforcement-labelled>}
 */
export function boundTermRows(proposal: ActionProposal | ProcessPatch): readonly (readonly [string, string])[] {
  if (proposal.schema === "soverain/reckon-action-proposal@1") {
    const ceiling = proposal.effectCeiling;
    return [
      ["Adapter", proposal.adapter],
      ["Declared amount ceiling (agent-declared, not enforced by the browser adapter)", formatMinorAmount(ceiling.maxAmountMinor, ceiling.currency)],
      ["Allowed origins", ceiling.allowedOrigins.join(", ")],
      ["Request ceiling", String(ceiling.maxRequests)],
      ["Connector scopes", proposal.connectorScopes.length > 0 ? proposal.connectorScopes.join(", ") : "(none)"],
      ...Object.entries(proposal.expectedTerms).map(([key, value]): readonly [string, string] => [`Re-checked before submit — ${key}`, value]),
    ];
  }
  return [
    ["Kind", "process patch (no effect ceiling)"],
    ["Process", proposal.processId],
    ["Operations", String(proposal.operations.length)],
    ["Base process digest", proposal.baseProcessDigest],
  ];
}

function indexHtml(csrf: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="reckon-csrf" content="${csrf}"><title>Reckon inbox</title><link rel="stylesheet" href="/style.css"></head><body><main><h1>Reckon inbox</h1><p id="status">Loading pending decisions…</p><section id="cards" aria-live="polite"></section></main><script src="/app.js" defer></script></body></html>`;
}

const STYLE = `:root{color-scheme:light dark;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}body{margin:0;background:#111;color:#eee}main{max-width:52rem;margin:4rem auto;padding:0 1rem}h1{font-size:1rem;text-transform:uppercase;letter-spacing:.14em}.card{border-top:1px solid #666;padding:1.5rem 0}.card h3{font-size:.8rem;text-transform:uppercase;letter-spacing:.08em;margin:1rem 0 .4rem}.card ul{font-family:system-ui,sans-serif;font-size:1.1rem;line-height:1.5}.bound dl{display:grid;grid-template-columns:max-content 1fr;gap:.2rem .75rem;margin:0}.bound dt{opacity:.7}.bound dd{margin:0}.actions{display:flex;gap:.6rem}button{font:inherit;padding:.5rem .8rem}details{margin-top:1rem;color:#bbb;white-space:pre-wrap;overflow-wrap:anywhere}`;

const APP = `${formatMinorAmount.toString()}
${boundTermRows.toString()}
const token=document.querySelector('meta[name="reckon-csrf"]').content;const cards=document.getElementById('cards');const status=document.getElementById('status');const el=(name,text)=>{const n=document.createElement(name);if(text!==undefined)n.textContent=text;return n};async function respond(cardId,ruling,feedback=null){const response=await fetch('/api/respond',{method:'POST',headers:{'content-type':'application/json','x-reckon-csrf':token},body:JSON.stringify({cardId,ruling,feedback})});if(!response.ok)throw new Error(await response.text());await load()}async function load(){const response=await fetch('/api/cards',{cache:'no-store'});const list=await response.json();cards.replaceChildren();status.textContent=list.length===0?'No decisions are waiting.':list.length+' decision'+(list.length===1?'':'s')+' waiting.';for(const card of list){const article=el('article');article.className='card';article.append(el('h2',card.cardId));const bound=el('div');bound.className='bound';bound.append(el('h3','Bound terms — see each row for what is enforced'));const dl=el('dl');for(const [label,value] of boundTermRows(card.proposal)){dl.append(el('dt',label),el('dd',value))}bound.append(dl);article.append(bound);const description=el('div');description.append(el('h3',"Agent's description (not verified)"));const bullets=el('ul');for(const text of card.bullets)bullets.append(el('li',text));description.append(bullets);article.append(description);const actions=el('div');actions.className='actions';for(const ruling of ['yes','no','feedback']){const button=el('button',ruling[0].toUpperCase()+ruling.slice(1));button.addEventListener('click',async()=>{const feedback=ruling==='feedback'?prompt('What should the agents change?'):null;if(ruling==='feedback'&&!feedback)return;button.disabled=true;try{await respond(card.cardId,ruling,feedback)}catch(error){status.textContent=String(error)}finally{button.disabled=false}});actions.append(button)}article.append(actions);const details=el('details');details.append(el('summary','Inspect exact proposal and evidence'),el('pre',JSON.stringify({proposal:card.proposal,evidence:card.evidence},null,2)));article.append(details);cards.append(article)}}load().catch(error=>{status.textContent=String(error)});`;

function loopback(address: string | undefined): boolean {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

async function bodyOf(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += bytes.length;
    if (length > 64 * 1024) throw new Error("Inbox request body is too large");
    chunks.push(bytes);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export async function startInboxServer(options: InboxOptions): Promise<InboxServer> {
  const host = options.host ?? "127.0.0.1";
  const csrf = randomBytes(32).toString("base64url");
  let origin = "";
  let expectedHost = "";
  const server = createServer(async (request, response) => {
    try {
      if (!loopback(request.socket.remoteAddress)) {
        send(response, 403, "text/plain; charset=utf-8", "Loopback access only.");
        return;
      }
      // A DNS-rebinding attacker's page resolves this loopback-bound origin's
      // name to 127.0.0.1 from a browser that still believes it is talking to
      // the attacker's own origin, so the loopback remote-address check above
      // (true for every request that ever reaches this port) does not stop it.
      // The GET routes serve the CSRF token embedded in the HTML and the
      // pending cards, both readable cross-origin unless the Host header is
      // also pinned — so this check applies to every route, not only the
      // CSRF/Origin-guarded POST.
      // {<A loopback bind is not an origin: a rebound DNS name still resolves
      // to 127.0.0.1 and still passes the remote-address check, so the only
      // thing left to pin the request to this server's own name is the Host
      // header itself, checked on every route including the GETs that leak
      // the CSRF token. ^invariant ^human-boundary ^dns-rebinding>}
      if (request.headers.host !== expectedHost) {
        send(response, 403, "text/plain; charset=utf-8", "Host header mismatch.");
        return;
      }
      const url = new URL(request.url ?? "/", origin);
      if (request.method === "GET" && url.pathname === "/") {
        response.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
        send(response, 200, "text/html; charset=utf-8", indexHtml(csrf));
        return;
      }
      if (request.method === "GET" && url.pathname === "/style.css") {
        send(response, 200, "text/css; charset=utf-8", STYLE);
        return;
      }
      if (request.method === "GET" && url.pathname === "/app.js") {
        send(response, 200, "text/javascript; charset=utf-8", APP);
        return;
      }
      if (request.method === "GET" && url.pathname === "/api/cards") {
        send(response, 200, "application/json; charset=utf-8", JSON.stringify(options.graph.awaitingDecision()));
        return;
      }
      if (request.method === "POST" && url.pathname === "/api/respond") {
        if (request.headers.origin !== origin || request.headers["x-reckon-csrf"] !== csrf) {
          send(response, 403, "text/plain; charset=utf-8", "Origin or CSRF validation failed.");
          return;
        }
        const input = await bodyOf(request);
        if (typeof input !== "object" || input === null || Array.isArray(input)) throw new Error("Inbox ruling must be an object");
        const value = input as Record<string, unknown>;
        if (typeof value.cardId !== "string" || (value.ruling !== "yes" && value.ruling !== "no" && value.ruling !== "feedback") ||
          !(value.feedback === null || value.feedback === undefined || typeof value.feedback === "string")) throw new Error("Inbox ruling is invalid");
        const result = await options.decisions.respond(value.cardId, value.ruling as HumanRuling, typeof value.feedback === "string" ? value.feedback : null);
        send(response, 200, "application/json; charset=utf-8", JSON.stringify(result));
        return;
      }
      send(response, 404, "text/plain; charset=utf-8", "Not found.");
    } catch (error) {
      send(response, 400, "text/plain; charset=utf-8", error instanceof Error ? error.message : String(error));
    }
  });
  await new Promise<void>((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, host, () => {
      server.off("error", reject);
      resolvePromise();
    });
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Reckon inbox did not bind a TCP loopback address");
  origin = `http://${host === "::1" ? `[${host}]` : host}:${String(address.port)}`;
  expectedHost = new URL(origin).host;
  return {
    server,
    url: origin,
    close: () => new Promise<void>((resolvePromise, reject) => server.close((error) => error ? reject(error) : resolvePromise())),
  };
}

export function renderDecisionCard(card: DecisionCard): string {
  return [
    card.cardId,
    "  Bound terms — see each row for what is enforced:",
    ...boundTermRows(card.proposal).map(([label, value]) => `    ${label}: ${value}`),
    "  Agent's description (not verified):",
    ...card.bullets.map((bullet) => `    • ${bullet}`),
    `  proposal ${card.proposal.digest}`,
    `  expires  ${card.expiresAt}`,
    `  inspect  ${JSON.stringify({ proposal: card.proposal, evidence: card.evidence })}`,
  ].join("\n");
}

export function renderInbox(graph: RunGraph): string {
  const cards = graph.awaitingDecision();
  return cards.length === 0 ? "(no decisions are waiting)" : cards.map(renderDecisionCard).join("\n\n");
}
