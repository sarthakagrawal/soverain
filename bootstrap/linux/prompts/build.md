Build and verify the Soverain2 candidate in this working directory.

This is a Linux build job, not a type-design task. Read and obey AGENTS.md before doing anything else. You are the sole AI agent for this job: do not spawn subagents, invoke another agent, use another model, enable an MCP server, or call an external AI service.

The dependency tree was installed from the committed lockfile with lifecycle scripts disabled. Do not reinstall, upgrade, fetch, vendor, fork, pin, or copy Soverain. Do not modify any protected canonical type surface. If success would require a protected change, stop and explain the exact human decision required.

First inspect the repository and build instructions. Then run the complete Bun test suite, TypeScript composite build, and every `conformance/node-smoke*.mjs` check with the already-installed local tools. Diagnose failures from primary evidence. You may repair unprotected implementation, test-support, or build-infrastructure code when needed, but preserve unrelated work and keep the change reusable. Re-run the relevant focused tests, then the complete suite, TypeScript build, and Node source–`dist` smoke checks. Do not commit, deploy, promote, or touch the active authority.

Finish with a compact report containing: commands run, pass/fail counts, files changed, unresolved blockers, and whether the candidate is ready for the deterministic post-agent verifier. A claim of success is not sufficient; the host verifier will rerun the acceptance commands after you exit.
