import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

function plain(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function canonical(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (!plain(value)) throw new Error("reading is not closed JSON");
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
}

const input = process.argv[2];
if (!input) process.exit(2);
const reading = JSON.parse(readFileSync(input, "utf8"));
const { seal, ...body } = reading;
const actual = createHash("sha256").update(canonical(body), "utf8").digest("hex");
if (actual !== seal) {
  process.stderr.write("reading seal mismatch\n");
  process.exit(1);
}
process.stdout.write("SPRINT-EVIDENCE: reading-sealed\n");
