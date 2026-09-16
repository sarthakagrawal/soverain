/** {<The package exposes the canonical document engine and its legacy facade. ^contract>} */
export * from "./engine.js";
export type { ReknownPackageOutcome } from "./compatibility.js";
export type { ReknownProjection } from "./compatibility.js";
export type { ReknownSaveResult } from "./compatibility.js";
export { parseReknownPackageManifest } from "./compatibility.js";
export { parseReknownGenerationManifest } from "./compatibility.js";
export { readReknownPackage } from "./compatibility.js";
export { projectionForPackage } from "./compatibility.js";
export { sequencesFromProjection } from "./compatibility.js";
export { saveReknownProjection } from "./compatibility.js";
export { createReknownPackage } from "./compatibility.js";
export { adoptReknownPackage } from "./compatibility.js";
