import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { renown } from "../src/renown.js";
import type { ApprovedScope } from "../src/scope.js";

/** {<This command prepares unsigned scope bytes for human review. It never signs, installs or grants them. Model IDs come from actual LM Studio discovery. ^constraint ^approval>} */
const [id, model, expiresAt, destination] = process.argv.slice(2);
if (!id || !model || !expiresAt || !destination || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(id) || !Number.isFinite(Date.parse(expiresAt))) throw new Error("usage: scope-draft ID LM_STUDIO_MODEL_ID EXPIRY OUTPUT.rn");
const root = resolve(import.meta.dir, "../../.."); const output = resolve(destination);
if (!output.startsWith(`${root}/.soverain-dev/`)) throw new Error("unsigned scope drafts stay in this worktree's ignored review directory");
const corpus = ["records/pi/record.rn", "products/pi-harness/instructions/agent.rn", "products/pi-harness/fixtures/task.ts", "products/pi-harness/fixtures/check.ts", "products/pi-harness/fixtures/memoir.rn"];
const approved: ApprovedScope = { id, principal: "soverain-pi", workspace: id, revision: "1", expiresAt, instructions: ["products/pi-harness/instructions/agent.rn"], corpus, models: [model], checks: ["native-escape", "fixture"], clauses: [
  { noun: "read-fixture", guidance: renown("Read the exact fixture corpus and this run's records.", ["scope"]), operations: ["fs.read", "fs.list"], resources: { op: "any", rules: [{ op: "any", rules: corpus.map(value => ({ op: "eq", field: "resource", value })) }, { op: "glob", field: "resource", pattern: `records/pi/${id}/**` }] } },
  { noun: "edit-fixture", guidance: renown("Edit the designated fixture only.", ["scope"]), operations: ["fs.write"], resources: { op: "eq", field: "resource", value: "products/pi-harness/fixtures/task.ts" } },
  { noun: "record-run", guidance: renown("Persist experiment records through Writ.", ["scope"]), operations: ["fs.read", "fs.write", "fs.create", "fs.delete"], resources: { op: "glob", field: "resource", pattern: "records/pi/**" } },
  { noun: "invoke-approved", guidance: renown("Invoke only the named local model and checks.", ["scope"]), operations: ["proc.exec"], resources: { op: "any", rules: [`models/${model}`, "checks/native-escape", "checks/fixture"].map(value => ({ op: "eq", field: "resource", value })) } },
] };
mkdirSync(resolve(output, ".."), { recursive: true });
writeFileSync(output, renown("This unsigned scope draft becomes an approval only when an authorized human signs its exact bytes and the controller verifies that signature.", ["scope", "approval", "draft"], approved), { flag: "wx", mode: 0o600 });
