/** Public surface of @soverain/dialectic-core — the fifteen-unit law, the rag-file corpus, the reading chain, and the comprehension spine. [ADR-0050] */
export { FIFTEEN, countUnits, words } from "./units.js";
export type { UnitCount, UnitsDiagnostic, UnitsOutcome } from "./units.js";
export {
  META_VOCABULARY,
  readRagFile,
  loadCorpus,
  checkCorpus,
  pathBetween,
  chainFor,
  renderPacket,
} from "./chain.js";
export type { ChainCode, ChainDiagnostic, ChainHop, ComprehensionItem, Corpus, RagFile } from "./chain.js";
export {
  PROMPT_FILE_ENV,
  ANSWER_FILE_ENV,
  normalizeWords,
  answerMatches,
  findTarget,
  readingPrompt,
  runJudge,
  comprehendItem,
  comprehendCorpus,
} from "./comprehend.js";
export type { ComprehendOptions, ItemResult, JudgeCommand } from "./comprehend.js";
