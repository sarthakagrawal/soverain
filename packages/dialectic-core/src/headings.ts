import { markdownHeadings } from "./chain.js";
import { FIFTEEN, words } from "./units.js";

export interface HeadingCount {
  readonly level: number;
  readonly line: number;
  readonly text: string;
  readonly words: number;
  readonly units: number;
}

export interface HeadingDiagnostic {
  readonly code: "DD028";
  readonly line: number;
  readonly message: string;
}

export interface HeadingsOutcome {
  readonly headings: readonly HeadingCount[];
  readonly headingCount: number;
  readonly headingWords: number;
  readonly notes: readonly HeadingDiagnostic[];
}

export function countHeadings(source: string): HeadingsOutcome {
  const headings = markdownHeadings(source).map((heading): HeadingCount => {
    const wordCount = words(heading.text).length;
    return { ...heading, words: wordCount, units: wordCount };
  });
  const notes = headings
    .filter((heading) => heading.units > FIFTEEN)
    .map((heading): HeadingDiagnostic => ({
      code: "DD028",
      line: heading.line,
      message: `heading at line ${heading.line} has ${heading.units} units (${heading.words} words); the fifteen-unit law does not count headings, so this is advisory`,
    }));
  return {
    headings,
    headingCount: headings.length,
    headingWords: headings.reduce((total, heading) => total + heading.words, 0),
    notes,
  };
}
