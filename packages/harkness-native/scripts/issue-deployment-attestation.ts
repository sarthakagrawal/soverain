import { createPrivateKey, sign } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmodSync, lstatSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { release } from "node:os";

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`${name} is required`);
  return value;
}

function positive(value: string, name: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number <= 0) throw new Error(`${name} must be a positive integer`);
  return number;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>)
    .sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`).join(",")}}`;
  return JSON.stringify(value);
}

async function sha256(value: Buffer | string): Promise<string> {
  const bytes = typeof value === "string" ? Buffer.from(value, "utf8") : value;
  return new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
}

if (process.platform !== "linux" || typeof process.getuid !== "function" || process.getuid() !== 0) {
  throw new Error("native deployment attestation must run as root on the exact Linux deployment host");
}
const binary = required("RENOWN_NATIVE_BINARY");
const privateKeyPath = required("RENOWN_NATIVE_ATTESTATION_PRIVATE_KEY_FILE");
const output = required("RENOWN_NATIVE_ATTESTATION_OUTPUT");
const deploymentId = required("RENOWN_NATIVE_DEPLOYMENT_ID");
const workerUid = positive(required("RENOWN_NATIVE_TEST_UID"), "RENOWN_NATIVE_TEST_UID");
const workerGid = positive(required("RENOWN_NATIVE_TEST_GID"), "RENOWN_NATIVE_TEST_GID");
const days = positive(process.env["RENOWN_NATIVE_ATTESTATION_DAYS"] ?? "30", "RENOWN_NATIVE_ATTESTATION_DAYS");
if (days > 90 || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(deploymentId)) throw new Error("attestation lifetime or deployment identity exceeds the certified bound");
const binaryInfo = lstatSync(binary); const keyInfo = lstatSync(privateKeyPath);
if (!binaryInfo.isFile() || binaryInfo.isSymbolicLink() || binaryInfo.uid !== 0 || (binaryInfo.mode & 0o022) !== 0
  || !keyInfo.isFile() || keyInfo.isSymbolicLink() || keyInfo.uid !== 0 || (keyInfo.mode & 0o077) !== 0) {
  throw new Error("native binary must be root-owned/non-writable and signing key root-owned/owner-only");
}
const suite = spawnSync("bash", [new URL("../test/linux-certified.sh", import.meta.url).pathname, binary], {
  encoding: "utf8", timeout: 180_000, maxBuffer: 1024 * 1024,
  env: { PATH: "/usr/sbin:/usr/bin:/sbin:/bin", LANG: "C", LC_ALL: "C",
    RENOWN_NATIVE_TEST_UID: String(workerUid), RENOWN_NATIVE_TEST_GID: String(workerGid) },
});
if (suite.status !== 0 || !suite.stdout.includes("PASS: namespaces")) throw new Error("root-run native escape/revocation suite did not pass");
const probeRun = spawnSync(binary, ["probe"], { encoding: "utf8", env: {}, timeout: 10_000, maxBuffer: 64 * 1024 });
if (probeRun.status !== 0 || probeRun.stderr !== "") throw new Error("native capability probe failed after the root-run suite");
const probe = JSON.parse(probeRun.stdout) as Record<string, unknown>;
if (probe["protocol"] !== "renown-harkness-native/1" || probe["platform"] !== "linux"
  || !Number.isSafeInteger(probe["landlockAbi"]) || Number(probe["landlockAbi"]) < 10
  || probe["cgroupV2"] !== true || probe["pidfd"] !== true) throw new Error("native probe lacks a certified capability");
const issuedAt = new Date();
const body = {
  schemaVersion: "renown/native-deployment-attestation@1",
  deploymentId, protocol: "renown-harkness-native/1", platform: "linux",
  binarySha256: await sha256(readFileSync(binary)), kernelRelease: release(), workerUid,
  landlockAbi: probe["landlockAbi"],
  suiteDigest: await sha256(`${await sha256(readFileSync(new URL("../test/linux-certified.sh", import.meta.url)))}\0${suite.stdout}`),
  issuedAt: issuedAt.toISOString(), expiresAt: new Date(issuedAt.getTime() + days * 86_400_000).toISOString(),
  capabilities: { nativeNamespaces: true, landlock: true, seccomp: true, cgroupV2: true, pidfd: true, sessionRevocation: true },
};
const key = createPrivateKey(readFileSync(privateKeyPath));
const envelope = { body, signature: sign(null, Buffer.from(canonicalJson(body), "utf8"), key).toString("base64") };
const temporary = `${output}.tmp-${String(process.pid)}`;
writeFileSync(temporary, `${canonicalJson(envelope)}\n`, { mode: 0o600, flag: "wx" });
chmodSync(temporary, 0o600);
renameSync(temporary, output);
process.stdout.write(`${await sha256(canonicalJson(envelope))}\n`);
