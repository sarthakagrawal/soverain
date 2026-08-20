export interface InlineDiagnosticLike {
  readonly range: { readonly start: { readonly line: number } };
  readonly severity: number;
  readonly source?: string;
  readonly code?: string | number | { readonly value: string | number };
  readonly message: string;
}

export interface InlineDiagnosticLine {
  readonly line: number;
  readonly severity: number;
  readonly text: string;
}

function boundedLength(value: number): number {
  if (!Number.isFinite(value)) return 120;
  return Math.max(40, Math.min(240, Math.trunc(value)));
}

function truncate(message: string, maxLength: number): string {
  if (message.length <= maxLength) return message;
  if (maxLength <= 1) return "…";
  return `${message.slice(0, maxLength - 1).trimEnd()}…`;
}

function severityLabel(severity: number): string {
  return ["Error", "Warning", "Info", "Hint"][severity] ?? "Diagnostic";
}

/** Pure aggregation: one highest-severity Renown message per physical line. */
export function inlineDiagnosticLines(
  diagnostics: readonly InlineDiagnosticLike[],
  maxLength: number,
): readonly InlineDiagnosticLine[] {
  const grouped = new Map<number, InlineDiagnosticLike[]>();
  for (const diagnostic of diagnostics) {
    if (diagnostic.source !== "renown") continue;
    const line = diagnostic.range.start.line;
    const values = grouped.get(line) ?? [];
    values.push(diagnostic);
    grouped.set(line, values);
  }

  const limit = boundedLength(maxLength);
  return [...grouped.entries()].sort(([left], [right]) => left - right).map(([line, values]) => {
    const sorted = [...values].sort((left, right) => left.severity - right.severity);
    const first = sorted[0]!;
    const rawCode = typeof first.code === "object" && first.code !== null ? first.code.value : first.code;
    const code = typeof rawCode === "string" || typeof rawCode === "number" ? `${String(rawCode)} ` : "";
    const extra = sorted.length > 1 ? ` (+${String(sorted.length - 1)} more)` : "";
    return {
      line,
      severity: first.severity,
      text: truncate(`${severityLabel(first.severity)} · ${code}${first.message}${extra}`, limit),
    };
  });
}
