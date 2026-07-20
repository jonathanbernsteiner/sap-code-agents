# /.claude

Project-level configuration for [Claude Code](https://claude.com/claude-code), the
CLI assistant used while building this repository. It has no effect on the
application at runtime, on the build, or on deployment.

## Contents

- `settings.json` — tool permissions for this project: an `allow` list (Bash,
  Edit, Write, NotebookEdit, WebFetch, WebSearch), a `deny` list of destructive
  commands (recursive deletes, `git push --force`, `git reset --hard origin`,
  `vercel remove`, `gh repo delete`, `supabase projects delete`), and
  `defaultMode: "acceptEdits"`.

Instructions for the assistant itself live outside this folder, at the
repository root: `CLAUDE.md` (project conventions), `AUTOPILOT.md` (build
protocol and per-phase acceptance gates), and `PROGRESS.md` (build log).

Local, machine-specific overrides would go in `settings.local.json`, which is
not present here.
