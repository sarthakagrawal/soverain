#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { canonicalJson } from "./canonical.ts";
import { evaluateWill, type WillEvaluationInput } from "./evaluator.ts";

const input = process.argv[2];
if (!input) throw new Error("usage: replay.ts <evaluation.json>");
process.stdout.write(`${canonicalJson(evaluateWill(JSON.parse(readFileSync(resolve(input), "utf8")) as WillEvaluationInput))}\n`);
