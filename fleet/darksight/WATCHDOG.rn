# Darksight parity watchdog

The watchdog is the deterministic, fifteen-minute trigger for Darksight parity reconciliation. It must run from a dedicated clean Fleet authority checkout, never from a developer's working tree.

Render the launchd property list with `render-watchdog.ts`, supplying absolute paths for the authority checkout and Bun plus a JSON argv array for the configured AI runner. Inspect the rendered file, copy it to the user's LaunchAgents directory, and bootstrap it with launchd in a human-owned session.

The installed job sets `DARKSIGHT_FLEET_AUTHORITY=1` and invokes `fleet darksight repair --execute`. Fleet creates no AI job for protected-boundary debt. Repair work is limited to Darksight presentation adapters, web UI, and tests, and is merged only from a clean authority checkout after path and acceptance gates pass.

The repository policy prevents an agent from installing the property list outside this repository. The template and renderer are complete; installation is deliberately the owner's operation.

