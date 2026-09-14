#!/usr/bin/env node
import { readFileSync, readSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { canonical, demand, keyId, parseCanonical, record, text } from "./protocol-codec.js";
import { initializeTrust, TrustService, type ApplicationSession, type ServiceOperation } from "./standalone-service.js";
import { publicError, serveTrustIPC } from "./standalone-ipc.js";
import { fileBytes, openSelectedFile } from "./standalone-storage.js";
import { verifyRelease, type SignedRelease } from "./protocol-release.js";
import { verifyRenownClaims } from "./standalone-renown.js";

function argumentsOf(args: readonly string[]): { command: string; positional: string[]; flags: Map<string, string[]> } {
  const command = args[0] ?? "help", positional: string[] = [], flags = new Map<string, string[]>();
  const allowed = new Set(["profile", "application", "password-fd", "recovery-password-fd", "recovery", "output", "recipient", "fingerprint", "expires", "claims", "subject", "predecessor", "proof", "issuer", "file", "allow-file", "allow-output", "allow-recipient", "allow-operation", "mode"]);
  for (let index = 1; index < args.length; index++) { const item = args[index]!; if (item === "--") { positional.push(...args.slice(index + 1)); break; } if (!item.startsWith("--")) { positional.push(item); continue; } const name = item.slice(2); demand(allowed.has(name) && args[index + 1] !== undefined, "TRUST_CLI_ARGUMENT"); const values = flags.get(name) ?? []; values.push(args[++index]!); flags.set(name, values); }
  return { command, positional, flags };
}
function secret(fd: string | undefined): string {
  demand(fd !== undefined && /^[0-9]+$/.test(fd) && Number.isSafeInteger(Number(fd)) && Number(fd) >= 3, "TRUST_SECRET_FD_REQUIRED");
  const value = Buffer.alloc(1026); let length = 0;
  while (length < value.length) { const count = readSync(Number(fd), value, length, value.length - length, null); if (!count) break; length += count; }
  demand(length <= 1025, "TRUST_SECRET_LENGTH"); const result = value.subarray(0, length).toString("utf8").replace(/\r?\n$/, ""); value.fill(0); return result;
}
async function readControl(path: string): Promise<unknown> { const absolute = resolve(path), file = await openSelectedFile(absolute, [absolute]); try { demand((await file.stat()).size <= 1_048_576, "TRUST_CONTROL_LIMIT"); return parseCanonical(await file.readFile()); } finally { await file.close(); } }
const output = (value: unknown) => { process.stdout.write(`${canonical(value)}\n`); };

export async function runTrustCLI(args: readonly string[]): Promise<void> {
  const { command, positional, flags } = argumentsOf(args), get = (name: string): string | undefined => { const values = flags.get(name); demand(!values || values.length === 1, "TRUST_CLI_DUPLICATE"); return values?.[0]; }, need = (name: string): string => { const value = get(name); demand(value, "TRUST_CLI_ARGUMENT"); return value; };
  if (command === "help" || command === "--help") { process.stdout.write("soverain-trust init|contact|accept-contact|release|verify|share|receive|export-file|export-proof|revoke|import-revocation|query-request|query-answer|query-receive|publish|rotate|list|serve\nUse --profile DIR --application APP --password-fd 3. Init also requires --recovery FILE --recovery-password-fd 4 with a different password. Secrets are read only from inherited descriptors. Serve permissions are explicit --allow-operation, --allow-file, --allow-output, and --allow-recipient arguments.\n"); return; }
  if (command === "verify" && get("proof")) {
    const artifact = await readControl(need("proof")) as SignedRelease, issuer = get("issuer"), context = { now: new Date().toISOString(), ...(issuer ? { expectedIssuer: issuer, pinnedRoots: new Map([[issuer, artifact.proof.root]]) } : {}) };
    const checked = verifyRelease(artifact, context, verifyRenownClaims), inputs = flags.get("file") ?? [];
    if (inputs.length) {
      demand(inputs.length === checked.artifact.manifest.files.length, "TRUST_VERIFY_FILES");
      const mapping = new Map(inputs.map(value => { const split = value.indexOf("="); demand(split > 0, "TRUST_VERIFY_FILES"); return [value.slice(0, split), resolve(value.slice(split + 1))]; }));
      for (const descriptor of checked.artifact.manifest.files) { const path = mapping.get(descriptor.id); demand(path, "TRUST_VERIFY_FILES"); const file = await openSelectedFile(path, [path]), hashState = createHash("sha256"); let size = 0; for await (const bytes of fileBytes(file)) { hashState.update(bytes); size += bytes.length; } demand(size === descriptor.size && hashState.digest("hex") === descriptor.digest, "TRUST_FILE_DIGEST"); }
    }
    output({ ...checked.verification, content: inputs.length ? "verified" : "not-checked" }); return;
  }
  const profile = resolve(need("profile")), application = need("application"), password = secret(get("password-fd"));
  if (command === "init") { output(await initializeTrust({ profile, application, password, recoveryPassword: secret(get("recovery-password-fd")), recoveryFile: resolve(need("recovery")) })); return; }
  const permissions: Record<string, ServiceOperation[]> = { contact: [], "accept-contact": ["contact"], release: ["release"], verify: ["verify"], share: ["share"], receive: ["receive"], "export-file": ["export"], "export-proof": ["export"], revoke: ["revoke"], "import-revocation": ["revoke"], rotate: ["rotate"], "query-request": ["query"], "query-answer": ["query"], "query-receive": ["query"], publish: ["publish"], list: ["list"] };
  const session: ApplicationSession = {
    application, operations: command === "serve" ? (flags.get("allow-operation") ?? []) as ServiceOperation[] : permissions[command] ?? [],
    approvedFiles: command === "serve" ? (flags.get("allow-file") ?? []).map(path => resolve(path)) : (command === "release" ? positional : (command === "receive" || command === "query-receive") ? positional.slice(0, 1) : []).map(path => resolve(path)),
    approvedOutputs: command === "serve" ? (flags.get("allow-output") ?? []).map(path => resolve(path)) : get("output") ? [resolve(need("output"))] : [],
    recipients: command === "serve" ? flags.get("allow-recipient") ?? [] : get("recipient") ? [need("recipient")] : get("fingerprint") ? [need("fingerprint")] : [],
  };
  const service = await TrustService.open(profile, password, session);
  try {
    switch (command) {
      case "contact": output(service.contact); break;
      case "accept-contact": demand(positional.length === 1, "TRUST_CLI_ARGUMENT"); output(await service.approveContact(await readControl(positional[0]!), need("fingerprint"))); break;
      case "release": { let claims: string | undefined; if (get("claims")) { const path = resolve(need("claims")), file = await openSelectedFile(path, [path]); try { demand((await file.stat()).size <= 131072, "TRUST_CONTROL_LIMIT"); claims = await file.readFile("utf8"); } finally { await file.close(); } } output(await service.release(positional.map(path => resolve(path)), { ...(claims !== undefined ? { claims } : {}), ...(get("subject") ? { subject: need("subject") } : {}), ...(get("predecessor") ? { predecessor: need("predecessor") } : {}) })); break; }
      case "verify": demand(positional.length === 1, "TRUST_CLI_ARGUMENT"); output(await service.verify(positional[0]!)); break;
      case "share": demand(positional.length === 1, "TRUST_CLI_ARGUMENT"); demand(!get("mode") || ["snapshot", "owner-query"].includes(need("mode")), "TRUST_SHARE_MODE"); output(await service.share(positional[0]!, need("recipient"), get("output") ? resolve(need("output")) : null, { expiresAt: need("expires"), mode: (get("mode") ?? "snapshot") as "snapshot" | "owner-query" })); break;
      case "query-request": demand(positional.length === 1, "TRUST_CLI_ARGUMENT"); output(await service.createQuery(await readControl(positional[0]!) as import("./protocol-query.js").QueryOffer)); break;
      case "query-answer": demand(positional.length === 1, "TRUST_CLI_ARGUMENT"); await service.answerQuery(await readControl(positional[0]!) as import("./protocol-query.js").QueryRequest, resolve(need("output"))); output({ answered: true }); break;
      case "query-receive": demand(positional.length === 3, "TRUST_CLI_ARGUMENT"); output(await service.receiveQuery(resolve(positional[0]!), positional[1]!, positional[2]!, resolve(need("output")))); break;
      case "publish": demand(positional.length === 1, "TRUST_CLI_ARGUMENT"); output(await service.publish(positional[0]!, resolve(need("output")))); break;
      case "receive": demand(positional.length === 1, "TRUST_CLI_ARGUMENT"); output(await service.receive(resolve(positional[0]!))); break;
      case "export-file": demand(positional.length === 2, "TRUST_CLI_ARGUMENT"); await service.exportFile(positional[0]!, positional[1]!, resolve(need("output"))); output({ exported: true }); break;
      case "export-proof": demand(positional.length === 1, "TRUST_CLI_ARGUMENT"); await service.exportProof(positional[0]!, resolve(need("output"))); output({ exported: true }); break;
      case "revoke": demand(positional.length === 1, "TRUST_CLI_ARGUMENT"); output(await service.revoke(positional[0]!)); break;
      case "import-revocation": demand(positional.length === 2, "TRUST_CLI_ARGUMENT"); await service.importRevocation(await readControl(positional[1]!), positional[0]!); output({ imported: true }); break;
      case "rotate": { const path = resolve(need("recovery")), file = await openSelectedFile(path, [path]); let encoded: string; try { demand((await file.stat()).size <= 16384, "TRUST_CONTROL_LIMIT"); encoded = await file.readFile("utf8"); } finally { await file.close(); } output(await service.rotateDevice(password, encoded, secret(get("recovery-password-fd")))); break; }
      case "list": output(await service.list()); break;
      case "serve": await serveTrustIPC(service, process.stdin, line => new Promise<void>((resolve, reject) => { process.stdout.write(line, error => error ? reject(error) : resolve()); })); break;
      default: throw new Error("TRUST_CLI_COMMAND");
    }
  } finally { service.close(); }
}
if (import.meta.main) runTrustCLI(process.argv.slice(2)).catch(error => { process.stderr.write(`${publicError(error)}\n`); process.exitCode = 1; });
