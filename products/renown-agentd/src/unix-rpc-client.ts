import { createConnection } from "node:net";

const socketPath = process.argv[2] ?? "";
const timeoutMs = Number(process.argv[3] ?? "10000");
const chunks: Buffer[] = [];
let bytes = 0;
process.stdin.on("data", (chunk: Buffer) => {
  bytes += chunk.length;
  if (bytes > 24 * 1024 * 1024) process.exit(64);
  chunks.push(chunk);
});
process.stdin.on("end", () => {
  if (socketPath === "" || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) process.exit(64);
  const request = Buffer.concat(chunks);
  if (request.length === 0) process.exit(64);
  const socket = createConnection({ path: socketPath });
  let output = Buffer.alloc(0);
  const timer = setTimeout(() => socket.destroy(new Error("timeout")), timeoutMs);
  socket.on("connect", () => socket.write(request));
  socket.on("data", (chunk: Buffer) => {
    output = Buffer.concat([output, chunk]);
    if (output.length > 24 * 1024 * 1024) socket.destroy(new Error("response too large"));
  });
  socket.on("end", () => { clearTimeout(timer); process.stdout.write(output); });
  socket.on("error", () => { clearTimeout(timer); process.exitCode = 69; });
});
