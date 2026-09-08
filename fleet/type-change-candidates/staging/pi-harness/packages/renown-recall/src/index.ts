/** {<Recall is public through the canonical package; scoped callers never index a wider corpus. ^contract>} */
export { recall } from "./recall.js";
export type { RecallEnvelope, RecallHit, RecallGap } from "./recall.js";
export { recallScoped } from "./scoped.js";
export type { ScopedDocument, ScopedRecallRequest, ScopedRecallResult } from "./scoped.js";
