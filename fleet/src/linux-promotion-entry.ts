#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { promote } from "./promotion.ts";
import { scanFleet } from "./scanner.ts";

interface Request {
  readonly schemaVersion: 1;
  readonly candidatePath: string;
  readonly candidateRef: string;
  readonly base: string;
  readonly submitter: "agent" | "human";
  readonly receiptPaths: readonly string[];
  readonly dryRun: boolean;
}

const requestPath = Bun.argv[2];
if (!requestPath) throw new Error("promotion request path is required");
const request = JSON.parse(readFileSync(resolve(requestPath), "utf8")) as Partial<Request>;
if (
  request.schemaVersion !== 1 ||
  typeof request.candidatePath !== "string" ||
  !/^[0-9a-f]{40,64}$/.test(request.candidateRef ?? "") ||
  !/^[0-9a-f]{40,64}$/.test(request.base ?? "") ||
  (request.submitter !== "agent" && request.submitter !== "human") ||
  !Array.isArray(request.receiptPaths) ||
  request.receiptPaths.some((path) => typeof path !== "string") ||
  typeof request.dryRun !== "boolean"
) {
  throw new Error("promotion request is invalid");
}
const valid = request as Request;

const controlRoot = "/srv/soverain2";
const snapshot = scanFleet({ devRoot: "/srv/soverain-consumers", authorityRoot: controlRoot });
const result = promote({
  root: controlRoot,
  candidatePath: valid.candidatePath,
  candidateRef: valid.candidateRef,
  base: valid.base,
  submitter: valid.submitter,
  snapshot,
  receiptPaths: valid.receiptPaths,
  dryRun: valid.dryRun,
});
process.stdout.write(`${result.ok ? "PASS" : "FAIL"} ${result.message}\n`);
if (!result.ok) process.exitCode = 1;
