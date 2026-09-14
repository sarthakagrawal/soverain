/**
 * {<One record parser for both research programs. process-integrity wrote it first;
 * re-exporting it here is the whole point — a second `parseRecords` in this tree
 * would be the convergent-duplication defect this program exists to measure.
 * ^decision ^reuse ^why>}
 */
export { parseRecords, recordsInFile, rnFilesUnder, type RenownRecord } from "../../process-integrity/harness/records.ts";
