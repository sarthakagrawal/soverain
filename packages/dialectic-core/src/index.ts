/** {<The public surface of @soverain/dialectic-core carries the fifteen-unit law, rag-file corpus, reading chain, comprehension spine, citation resolver, and staged-test boundary under ADR-0050. ^contract ^public-surface>} */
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
export { DEFAULT_PACKET_MODE } from "./chain.js";
export type { HeadingHop, PacketMode } from "./chain.js";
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
export { comprehendCorpusRuns, summarizeCorrectness } from "./runs.js";
export type {
  ComprehendRunsOptions,
  ComprehensionRunRecord,
  FlipSummary,
  RunItemOutcome,
  RunOutcome,
  RunRange,
  RunStatistics,
} from "./runs.js";
export { checkComprehensionRecord, checkComprehensionRecordValue, DEFAULT_MINIMUM_RUNS } from "./approval.js";
export type { ComprehensionGateResult } from "./approval.js";
export {
  rational,
  add,
  mul,
  less,
  lessOrEqual,
  parseRational,
  toDecimal,
  choose,
  fisherExact,
  binomialUpperTail,
  decide,
} from "./experiment.js";
export type { Rational, FisherResult, BinomialResult, Decision } from "./experiment.js";
export { ABSOLUTE_WORDS, PERSON_WORDS, findingsIn, lintSource, lintPaths } from "./absolutes.js";
export type { AbsoluteFinding, LintOutcome } from "./absolutes.js";
export { parseAssignments, readX1, readX2 } from "./readings.js";
export type { Assignment, Compliance, UnreadRecord, X1Reading, X2Reading } from "./readings.js";
export { SHARED_PREFIXES, touchedPaths, readGrounding, separationReceipt, renderReceipt } from "./separation.js";
export type { SeparationInput, SeparationReceipt, Grounding } from "./separation.js";
export { CITATION_RAGS, QUOTATION_RAGS, checkCitations, citationsOf } from "./citations.js";
export type { CitationCode, CitationDiagnostic, CitationRecord, CitationReport, CitationResolution, CitationUse } from "./citations.js";
export {
  checkEngineeringTestDiscovery,
  isRunnerDiscoverableTestFile,
  landEngineeringTest,
  landingTestPath,
  LANDED_TEST_SUFFIX,
  RUNNER_TEST_FILE,
  RUNNER_TEST_PATTERN,
  STAGED_TEST_SUFFIX,
} from "./engineering-test-discovery.js";
export type { EngineeringTestGuardRecord, EngineeringTestLandingRecord } from "./engineering-test-discovery.js";
