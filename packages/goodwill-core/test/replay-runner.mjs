import { readFileSync } from "node:fs";
import { canonicalJson, evaluateGoodwill } from "../dist/index.js";

const input = JSON.parse(readFileSync(process.argv[2], "utf8"));
process.stdout.write(`${canonicalJson(evaluateGoodwill(input))}\n`);
