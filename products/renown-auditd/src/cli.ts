import { AccessReceiptStore, AuditLog } from "@soverain/renown-audit";
import { readPublicKey, readSecret } from "./keys.js";
import { remoteWitness } from "./remote-witness.js";
import { AuditService, startAuditServer } from "./server.js";
import { ValidatedSystemdListener } from "@soverain/renown-secure-ipc";

function uid(name: string): number {
  const value = Number(process.env[name] ?? "");
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} must be a positive numeric UID`);
  return value;
}

const values = {
  agentSocket: process.env["RENOWN_AUDIT_AGENT_SOCKET"] ?? "",
  applySocket: process.env["RENOWN_AUDIT_APPLY_SOCKET"] ?? "",
  log: process.env["RENOWN_AUDIT_LOG"] ?? "",
  receipts: process.env["RENOWN_AUDIT_RECEIPT_ROOT"] ?? "",
  key: process.env["RENOWN_AUDIT_KEY_FILE"] ?? "",
  witnessSocket: process.env["RENOWN_WITNESS_SOCKET"] ?? "",
  witnessAuth: process.env["RENOWN_WITNESS_AUTH_KEY_FILE"] ?? "",
  witnessPublic: process.env["RENOWN_WITNESS_PUBLIC_KEY_FILE"] ?? "",
  logId: process.env["RENOWN_AUDIT_LOG_ID"] ?? "",
};
if (Object.values(values).some((value) => value === "")) { process.stderr.write("renown-auditd: all socket, log, key, witness, and log-id settings are required\n"); process.exit(78); }
const witness = remoteWitness({ socketPath: values.witnessSocket, authKey: readSecret(values.witnessAuth), publicKey: readPublicKey(values.witnessPublic) });
const log = new AuditLog({ path: values.log, logId: values.logId, key: readSecret(values.key), witness });
const receipts = new AccessReceiptStore(values.receipts);
const listeners = ValidatedSystemdListener.claim([
  { name: "audit-agent", path: values.agentSocket, clientUid: uid("RENOWN_AGENT_UID") },
  { name: "audit-apply", path: values.applySocket, clientUid: uid("RENOWN_APPLY_UID") },
]);
const running = await Promise.all(listeners.map(async (listener) => await startAuditServer({
  path: listener.path,
  service: new AuditService(log, () => witness.health(), listener.name === "audit-agent" ? "agent" : "apply", receipts),
  listener,
})));
process.stdout.write(`renown-auditd: ready ${running.map((entry) => entry.path).join(",")}\n`);
const stop = (): void => { void Promise.all(running.map(async (entry) => await entry.close())).finally(() => process.exit(0)); };
process.once("SIGINT", stop); process.once("SIGTERM", stop);
