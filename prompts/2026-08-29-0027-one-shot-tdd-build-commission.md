received: 2026-08-29, ~00:27 EDT (captured 00:27, session start)
session: Claude Code (Fable 5), soverain2 checkout, fresh session
context: follows the 2026-08-28 arc — ADR-0045 Fable verdict (proceed-with-changes,
  V1–V14) plus user rulings R1–R7, and the landing of vcs-design-logic-tests.rn
  @ 96ab995, whose stated finish line was "run ADR-0045-as-amended through the
  gate to U=0, F=0 before the build contract." "this" = the git-native writ
  redesign (w1 option D; writ-git-native-redesign.rn; ADR-0045). The prompt
  commissions the one-shot TDD build: it is the ratifying act that fills w1's
  answer field, and it fixes the orchestration shape — Opus 5 orchestrates,
  Sonnet 5 implements, Fable reviews before merge (ADR-0044's policy, restated
  by the user as the build's architecture).

---

build a plan to build this in one shot with test driven development. then spawn an opus 5 subagent that orchestrates the build through Sonnet 5 agents, and have that Opus 5 subagent spawn fable subagents to review things before merge
