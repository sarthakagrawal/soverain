Reckon is exciting to me, but I need it to be more user friendly. In particular, I would prefer a terminal based application, that's a REPL app. I want to be able to enter a new task in at any time, and upon entering the task, if I press tab, to switch into the ability to cycle through rags to add to the task (due date, priority, context, etc.) 

I am trying to use reckon, but I get this issue when trying to commit: 

(dev) atlantic-01@Mac soverain2 % bun run reckon add "get eye appointment and photo-sensitive lens tint glasses" --due 2026-09-01
$ bun run products/reckon/src/cli.ts add "get eye appointment and photo-sensitive lens tint glasses" --due "2026-09-01"
get-eye-appointment-and-photo-sensitive-lens-tint-glasses
[ ] ---------- 0         get-eye-appointment-and-photo-sensitive-lens-tint-glasses get eye appointment and photo-sensitive lens tint glasses  due 2026-09-01
Writ refused the version: WR002 git commit failed: exit 1: /Users/atlantic-01/dev/soverain2/tasks/get-eye-appointment-and-photo-sensitive-lens-tint-glasses.rn:1: lint RNL01: sequence crosses a prose-block boundary
══════════════════════════════════════════════════════
  COMMIT MESSAGE REJECTED

  First line must match conventional commit format:
    <type>(<optional scope>): <description>

  Valid types: feat fix test refactor docs chore perf ci build style

  Examples:
    feat: add user authentication
    fix(auth): resolve token expiry

    test: add unit tests for parser

  Got: writ(track): reckon: open get-eye-appointment-and-photo-sensitive-lens-tint-glasses
══════════════════════════════════════════════════════
(dev) atlantic-01@Mac soverain2 %
