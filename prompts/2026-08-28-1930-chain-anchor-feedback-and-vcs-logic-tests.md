received: 2026-08-28, ~19:30 EDT (captured 19:32)
session: Claude Code, soverain2 checkout, ADR-0045 Fable design review
  (same session as 2026-08-28-1450 and 2026-08-28-1520)
context: responded to the verdict with an attached quote of V3 (verdict lines
  100–101); commissioned an Opus 5 subagent to catalog git/writ/VCS failures
  and design implementation-free logic tests, to be reviewed and committed;
  carries three feedback items on verdict findings V2, V4, V13 (per-chain
  commit anchors; commits anchor chains with bidirectional reconstruction;
  working-tree checkpoint minting question)

---

<!-- attach: reviews/adr-0045-fable-verdict.rn:L100-L101 -->
> Writ is
> a recorder in every other sentence of this design; decision 8 quietly makes

take the following feedback, and spawn a separate opus 5 subagent to evaluate the issues that have come up with git and previous writ versions and version control in general in soverain2 repo. have that subagent analyze what the current failures of git have been, and to create tests that can be applied to the logic of a system, without needing actual implementation, that can provide a basis to compare a new version control system with the things that have been tried.

Review those proposed tests, version control that as a test for evaluating alternatives to git, then critically evaluate the current writ redesign with my following ideas below in mind along with your own ideas on how to best improve the proposed writ redesign to improve the actual issues in developmetn we've been having.

my feedback:

for the v2 the pending ref anchor — I want the anchor for each chain of deltas to be a commit. does this work or not work?

for v4 I would think that the ref anchor would be the git commits, not vice versa, since chains of deltas are far harder to reconstruct/a chain of deltas will actually never have the whole file except before the first commit -- every other chain is going to be between two commits. you should be able to reproduce the file using sequential chains, but it is designed so you can start at a commit and work backwards or forwards


I don't understand why checkpoint trees would not be minted from the working
tree
