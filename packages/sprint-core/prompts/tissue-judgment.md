# Sprint tissue judgment

Judge whether the deterministic step result satisfies the authored tissue. Judgment may reject or abstain; it cannot override the deterministic gate.

## Tissue

{{TISSUE}}

## Evidence

{{EVIDENCE}}

## Process result

- Exit code: {{EXIT_CODE}}
- Signal: {{SIGNAL}}
- Timed out: {{TIMED_OUT}}

Emit exactly one JSON object with keys verdict and rationale, and nothing else. The verdict must be pass, fail, or abstain. Emit verdict abstain when the evidence does not settle the question.

To suggest a spine improvement, begin a line of the rationale with `SPRINT-PROPOSAL: `.
