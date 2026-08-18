import { FileWitness } from "@soverain/renown-audit";
import { readPrivateKey, readSecret, publicKeyFor } from "./keys.js";
import { startWitnessServer } from "./server.js";

const socketPath = process.env["RENOWN_WITNESS_SOCKET"] ?? "";
const logPath = process.env["RENOWN_WITNESS_LOG"] ?? "";
const privateKeyPath = process.env["RENOWN_WITNESS_PRIVATE_KEY_FILE"] ?? "";
const authKeyPath = process.env["RENOWN_WITNESS_AUTH_KEY_FILE"] ?? "";
if ([socketPath, logPath, privateKeyPath, authKeyPath].some((value) => value === "")) {
  process.stderr.write("renown-witnessd: socket, log, private key, and auth key files are required\n");
  process.exit(78);
}
const privateKey = readPrivateKey(privateKeyPath);
const running = await startWitnessServer({
  path: socketPath, authKey: readSecret(authKeyPath),
  witness: new FileWitness({ path: logPath, witnessId: "mac-witness", privateKey, publicKey: publicKeyFor(privateKey) }),
});
process.stdout.write(`renown-witnessd: ready ${running.path}\n`);
const stop = (): void => { void running.close().finally(() => process.exit(0)); };
process.once("SIGINT", stop); process.once("SIGTERM", stop);
