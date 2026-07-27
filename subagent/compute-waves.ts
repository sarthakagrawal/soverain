/**
 * Dependency wave computation for multi-task orchestration.
 *
 * Extracted from orchestrate.ts to be independently testable.
 * Groups tasks into execution waves based on their dependency graph.
 */

export interface TaskEntry {
  task: { file: string; [key: string]: unknown };
  depends_on_tasks?: string[];
}

/**
 * Compute execution waves from a dependency graph.
 *
 * Tasks are grouped into waves where all dependencies are satisfied.
 * Dependencies referencing tasks NOT in the current set are treated
 * as already resolved (they were completed in a prior run).
 *
 * @throws Error if circular dependencies exist among internal tasks
 */
export function computeWaves(tasks: TaskEntry[]): TaskEntry[][] {
  const byFile = new Map<string, TaskEntry>();
  for (const t of tasks) {
    byFile.set(t.task.file, t);
  }

  const resolved = new Set<string>();
  const waves: TaskEntry[][] = [];
  let remaining = [...tasks];

  while (remaining.length > 0) {
    const wave: TaskEntry[] = [];
    const nextRemaining: TaskEntry[] = [];

    for (const entry of remaining) {
      const deps = entry.depends_on_tasks ?? [];
      const allResolved = deps.every((d) => resolved.has(d) || !byFile.has(d));

      if (allResolved) {
        wave.push(entry);
      } else {
        nextRemaining.push(entry);
      }
    }

    if (wave.length === 0) {
      const files = nextRemaining.map((e) => e.task.file);
      throw new Error(`Unresolvable dependencies detected: ${files.join(", ")}`);
    }

    waves.push(wave);
    for (const entry of wave) {
      resolved.add(entry.task.file);
    }
    remaining = nextRemaining;
  }

  return waves;
}
