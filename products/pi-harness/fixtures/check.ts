import { answer } from "./task.ts";
if (Number(answer) !== 42) throw new Error("fixture answer must be 42");
process.stdout.write("fixture-pass\n");
