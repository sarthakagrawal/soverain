# SVRN user guide

SVRN works beside Renown in a workspace that contains `svrn/config.rn`. Renown remains the language editor; SVRN turns declared action rags into decisions and target updates.

## Decisions

The Decisions view lists open `soverain/design-question@1` records from the workspace and registered projects. Choose **Yes**, **No**, or **Propose Alternative**. SVRN changes only the record's `status` and `answer` lines. Set `decisions.format: free` to replace the three actions with **Answer…**. (claim SVRN-1)

## Propagation

Use **SVRN: Show Propagation Plan** to inspect changes without writing. Use **SVRN: Propagate Now** to apply them, or **SVRN: Save and Propagate** to save the active document first. Settled guidance becomes ordinary Markdown; guidance assessed below one stays Renown in a linked brief. (claim SVRN-2)

## Continuous assessment

Use **SVRN: Upgrade Registry** to add the confidence, salience, probability, enjoyment, and excitement dimensions on the unit probability scale. The upgrade only adds or safely widens declarations; it refuses an unsafe retype with the source span. (claim SVRN-3)

The explicit `svrn registry upgrade` command still runs when `registry.continuousAssessment: off`; the setting controls automatic activation upgrades only.

## Rollback controls

Every behavior is in `svrn/config.rn`. Set `propagation.mode: verbatim` for raw Renown regions, `decisions.format: free` for one Answer action, or `registry.continuousAssessment: off` to leave the registry untouched. (claim SVRN-4)

## Views

| View | What it shows |
| --- | --- |
| `svrn.decisions` | Decisions |
| `svrn.propagation` | Propagation |

## Commands

| Command id | Command |
| --- | --- |
| `svrn.decide.yes` | SVRN: Decide Yes |
| `svrn.decide.no` | SVRN: Decide No |
| `svrn.decide.alternative` | SVRN: Propose Alternative |
| `svrn.openDecision` | SVRN: Open Decision |
| `svrn.propagateNow` | SVRN: Propagate Now |
| `svrn.saveAndPropagate` | SVRN: Save and Propagate |
| `svrn.showPropagationPlan` | SVRN: Show Propagation Plan |
| `svrn.initializeConfig` | SVRN: Initialize Config |
| `svrn.upgradeRegistry` | SVRN: Upgrade Registry |
| `svrn.refresh` | SVRN: Refresh |

## VS Code setting

| Setting | Default | Meaning |
| --- | --- | --- |
| `svrn.workspace` | `""` | Explicit workspace folder; empty uses config, folder name, then registry discovery |
