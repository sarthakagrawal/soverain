import { AuditLog } from "@soverain/renown-audit";
import { readPublicKey, readSecret } from "./keys.js";
import { remoteWitness } from "./remote-witness.js";
import { AuditService, startAuditServer } from "./server.js";

const values = {
  socket: process.env["RENOWN_AUDIT_SOCKET"] ?? "",
  log: process.env["RENOWN_AUDIT_LOG"] ?? "",
  key: process.env["RENOWN_AUDIT_KEY_FILE"] ?? "",
  witnessSocket: process.env["RENOWN_WITNESS_SOCKET"] ?? "",
  witnessAuth: process.env["RENOWN_WITNESS_AUTH_KEY_FILE"] ?? "",
  witnessPublic: process.env["RENOWN_WITNESS_PUBLIC_KEY_FILE"] ?? "",
  logId: process.env["RENOWN_AUDIT_LOG_ID"] ?? "",
};
if (Object.values(values).some((value) => value === "")) { process.stderr.write("renown-auditd: all socket, log, key, witness, and log-id settings are required\n"); process.exit(78); }
const witness = remoteWitness({ socketPath: values.witnessSocket, authKey: readSecret(values.witnessAuth), publicKey: readPublicKey(values.witnessPublic) });
const log = new AuditLog({ path: values.log, logId: values.logId, key: readSecret(values.key), witness });
const running = await startAuditServer({ path: values.socket, service: new AuditService(log) });
process.stdout.write(`renown-auditd: ready ${running.path}\n`);
const stop = (): void => { void running.close().finally(() => process.exit(0)); };
process.once("SIGINT", stop); process.once("SIGTERM", stop);
