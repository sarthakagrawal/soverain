import { readFileSync } from "node:fs";
import { createConnection } from "node:net";

const socketPath = process.argv[2] ?? "";
const request = readFileSync(0);
if (socketPath === "" || request.length === 0 || request.length > 64 * 1024) process.exit(64);
const socket = createConnection(socketPath);
let output = Buffer.alloc(0);
socket.on("connect", () => socket.write(request));
socket.on("data", (chunk: Buffer) => {
  output = Buffer.concat([output, chunk]);
  if (output.length > 64 * 1024) socket.destroy(new Error("response too large"));
});
socket.on("end", () => { process.stdout.write(output); });
socket.on("error", () => { process.exitCode = 69; });
