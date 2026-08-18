import { ApprovalAuthority } from "@soverain/renown-provenance";
import { AuditRpcClient } from "./audit-rpc.js";
import { readPublicKey, readSecret } from "./keys.js";
import { startApplyServer } from "./server.js";
import { ApplyService } from "./service.js";

const values = {
  socket: process.env["RENOWN_APPLY_SOCKET"] ?? "",
  ledger: process.env["RENOWN_APPROVAL_LEDGER"] ?? "",
  approvalKey: process.env["RENOWN_APPROVAL_KEY_FILE"] ?? "",
  writtenPublicKey: process.env["RENOWN_WRITTEN_PUBLIC_KEY_FILE"] ?? "",
  auditSocket: process.env["RENOWN_AUDIT_SOCKET"] ?? "",
};
if (Object.values(values).some((value) => value === "")) { process.stderr.write("renown-applyd: socket, ledger, approval key, Written public key, and audit socket are required\n"); process.exit(78); }
const service = new ApplyService(
  new ApprovalAuthority(values.ledger, readSecret(values.approvalKey)),
  readPublicKey(values.writtenPublicKey),
  new AuditRpcClient(values.auditSocket),
);
const running = await startApplyServer({ path: values.socket, service });
process.stdout.write(`renown-applyd: ready ${running.path}\n`);
const stop = (): void => { void running.close().finally(() => process.exit(0)); };
process.once("SIGINT", stop); process.once("SIGTERM", stop);
