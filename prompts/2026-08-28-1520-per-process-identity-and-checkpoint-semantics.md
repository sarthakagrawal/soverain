received: 2026-08-28, ~15:18–15:20 EDT (captured 15:20)
session: Claude Code, soverain2 checkout, ADR-0045 Fable design review
  (same session as 2026-08-28-1450)
context: responded to the filed verdict reviews/adr-0045-fable-verdict.rn;
  carries four rulings (per-process edit identity; checkpoints minted on the git
  tree; checkpoint-as-deliverable semantics; solo work needs no checkpoint), one
  named untested hypothesis (soverain for thousands of human employees), and the
  directive that created this prompts/ dataset

---

Review the measurement we have. What if we define identity for edits as per process, not by the  particular AI agent — and if you use harkness scopes, then the scope is contained in the process, eg a compiler run by an “TS-builder” scope would look like “TS-builder-bun”, while humans can also have defined scopes — could be everything, or could be subsets of files for eg your employee Paula or mentee John. this generalizes an important principle — the soverain software stack does not start by reasoning about “AI agents”, it reasons about knowledge work from the perspective of individual agents and massive swarms of agents. My hypothesis, untested, is that soverain primitives and systems could also be used to improve the management of thousands of human employees. 

To clarify, checkpoints should be minted on the git tree, and versions track the progress of an individual agent working on something. If no one else ever needs the work of that agent, the git checkpoint isn’t necessary anyways — git version control is designed for team collaboration, and versions are an individually native way to see work — a writer has an undo and redo button, and we are generalizing that to knowledge work. 

So work checkpoints are git commits under the hood, but unlike git commits, they are not intended as “this checkpoint is marking progress of what I’ve accomplished”. Work checkpoints are explicitly created by an agent that is looking at a set of work, or implictly requested when one agent (human or AI) asks another agent (human or AI) to complete something and return a deliverable. In the latter case, a checkpoint means “I have completed this task or set of tasks, and I am sending them back for review”

Also, save all my prompts in the soverain2 repo as separate files, timestamped, and have a readme that explains this is a dataset on user intent.
