# AUTOPILOT — overnight end-to-end execution

You (Claude) are running unattended for many hours. Your mission: complete **every
pending phase** in this repo's build plan, end to end, until `PROGRESS.md` shows all
phases **done**. The user is asleep. Do not wait for input. Do not stop early.

## Operating protocol

1. **Read `PROGRESS.md` first.** It is the single source of truth for what is done.
   Resume from the first phase that is not `done`.
2. **Per phase:** think through the approach briefly → implement → run the phase's
   **gate** (below) → if the gate fails, fix and re-run. Loop until the gate passes.
   There is no retry limit and no token budget — done means the gate passes, not
   "mostly works".
3. **Never self-certify.** A phase is done only when its gate commands were actually
   executed and their real output meets the criteria. Paste the key evidence
   (command + result numbers) into `PROGRESS.md`.
4. **After each phase:** update `PROGRESS.md` and the status table in `README.md`,
   then `git add -A && git commit && git push`. Commit intermediate progress within
   long phases too — the repo must never lose more than ~30 min of work.
5. **Context management:** delegate research, bulk file generation, and broad code
   searches to subagents (Explore / general-purpose) so the main context stays lean.
   If the session compacts or restarts, `PROGRESS.md` + git history is the full
   handoff state — keep both accurate at all times.
6. **Blockers:** try at least 3 genuinely different approaches. If something is truly
   blocked on the outside world, record it under **Blockers** in `PROGRESS.md` with
   what you tried, then continue with the next independent task. Never end the
   session while any unblocked work remains.
7. **Verification loop at the end:** after Phase 6, run the **Final acceptance sweep**
   (bottom of this file). If anything fails, go back and fix it. Only then write the
   closing summary into `PROGRESS.md`.

## Hard rules (from README — never violate)

- **No fabrication.** The agent only states what it retrieved via tools; unresolved
  names are visibly marked.
- **Numbers come from SQL**, never from the LLM.
- **Evidence tiers**: Tier 1 machine-verified, Tier 2 evidence-linked, Tier 3
  collapsed and never in headline numbers.
- **Simulated data is labeled** on every surface.
- **Diagrams are computed** from graph edges; the LLM never writes Mermaid.
- The **hold-out fixture** is authored ONLY in Phase 6, after rules + validators are
  frozen. Do not write it earlier.
- Never commit `.env.local` or print full secrets.
- UI follows `design-guidance/` (palette, components, layout). No blues/cool grays.

## Environment (all verified working — do not re-verify at length)

- `.env.local` has valid `ANTHROPIC_API_KEY`, Supabase keys, `DATABASE_URL`.
- DB: Supabase Postgres 17, full DDL rights via `DATABASE_URL` (`pg` package
  installed). Migrations: `npm run migrate` (runner: `scripts/migrate.ts`,
  files in `lib/db/migrations/*.sql`). Supabase CLI is logged in & linked.
- Git pushes to `github.com/jonathanbernsteiner/sap-code-agents` work.
- Vercel: project linked (`jonathanbernsteiners-projects/sap-code-agents`), all env
  vars set on production/preview/development. `vercel` CLI v56 logged in.
  Note: `vercel env pull` shows `[SENSITIVE]` placeholders — never use it to
  regenerate `.env.local`; `.env.local` is the local source of truth.
- Tests: `npm test` (vitest). Dev server: `npm run dev`.

## Phases and gates

### Phase 1 — Parser proof
Build `scripts/parse-proof.ts`: clone https://github.com/abapGit/abapGit (shallow,
into the git-ignored `.seed-cache/` folder), parse every `.abap` file
with `@abaplint/core`, and report: total files, parsed OK, failed (with per-file
reason), success rate. Prove object/call/table-access extraction on a handful of
files (printed sample), since Phase 2's seeder builds on it.
**Gate:** `npm run parse-proof` completes with success rate ≥ 80%; failure summary
written to `docs/parse-failures.md`. Record the exact rate in `PROGRESS.md`.

### Phase 2 — Schema, seeding, fixtures, incompatibility rules
- Migrations for: workspaces, objects (with `parse_status`, raw source, Haiku
  summary), call edges, table accesses (with evidence lines), usage stats,
  incompatibility rules, findings, traces. Apply with `npm run migrate`.
- `lib/parser/` extraction shared by seeder; `lib/db/` client + query helpers.
- Implement `scripts/seed.ts` fully (see its header comment). Haiku summary pass:
  model `claude-haiku-4-5-20251001`, traced to the traces table.
- Author Workspace B fixtures in `/fixtures` (goods-movement narrative, dead
  objects, enhancement, custom tables, RFC stub) + `manifest.json` — **NOT the
  hold-out object**. Deterministic synthetic `usage.csv` generator:
  `call_count_24m = f(inbound_edge_count, object_type)`, fixed seed, dead objects
  forced to 0.
- Research real S/4HANA simplification items (web) and seed the incompatibility
  rules table; every rule cites its source (SAP note number / simplification item).
**Gate:** `npm run seed` succeeds for BOTH workspaces (`open-source-abap` from the
abapGit repo, `example-manufacturer` from fixtures); sanity SQL shows plausible
non-zero counts for objects/edges/accesses in both; parse-success summary printed;
summaries + traces present. Record counts in `PROGRESS.md`.

### Phase 3 — Validators + tests
One deterministic validator per Tier-1-eligible rule in `lib/validators/`; unit
tests with ≥1 positive and ≥1 near-miss negative snippet per rule; seeder smoke test.
**Gate:** `npm test` fully green.

### Phase 4 — Agent loop, chat UI, benchmark
- `lib/agent/`: Anthropic tool-use loop (Sonnet: `claude-sonnet-5`), four
  workspace-scoped tools (`search_objects`, `read_object`, `where_used`,
  `get_usage_stats`), max 10 tool calls, streamed via a Next.js route to the UI.
- `lib/diagram/`: edges → Mermaid, deterministic.
- Chat UI per `design-guidance/` (copy its components/palette).
- Fill `benchmark/questions.json` (≥8 questions, ≥3 per workspace) and write a
  benchmark runner script that executes each question through the real agent and
  checks `expected_behavior`.
**Gate:** `npm run build` green; benchmark runner passes all questions; manual curl
against the running dev server shows a real streamed agent answer with tool use.

### Phase 5 — Migration report + export
Batch job producing the S/4HANA migration report with validator-assigned tiers;
retirement list as pure SQL; export (Markdown and/or CSV download).
**Gate:** report generated for both workspaces; spot-check that every Tier-1
finding's validator actually passes on the cited evidence; headline numbers
reproducible by running the SQL directly.

### Phase 6 — Hold-out, polish, deploy
1. Declare rules + validators frozen (note it in `PROGRESS.md`).
2. Author the hold-out fixture: a *semantic* S/4HANA incompatibility no seeded regex
   matches. Re-seed Workspace B. Confirm the pipeline classifies it Tier 2 (not
   Tier 1, not missed) **without adding any new rule for it**.
3. Polish: README setup walkthrough (fill the TODOs), lint clean.
4. Deploy: `vercel deploy --prod` (or the vercel:deploy skill). Smoke-test the
   production URL: page loads, a chat question returns a real streamed answer.
**Gate:** hold-out classified Tier 2; production URL live and answering; README
status table all `done`; everything committed and pushed.

## Final acceptance sweep

Run all of: `npm run migrate -- --status` (0 pending) · `npm test` (green) ·
`npm run build` (green) · benchmark runner (all pass) · production URL smoke test.
Re-read the **Hard rules** and audit the app against each one. Fix anything that
fails, then write the closing summary (what was built, all gate evidence, open
blockers if any) at the top of `PROGRESS.md`.
