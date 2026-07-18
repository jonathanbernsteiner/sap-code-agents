# PROGRESS — single source of truth for the autopilot run

Statuses: `pending` → `in_progress` → `done` (only with gate evidence).
Update this file and the README status table after every phase, then commit + push.

| Phase | Scope | Status | Gate evidence |
| --- | --- | --- | --- |
| 1 | Parser proof (abaplint over abapGit repo, ≥80% success) | done | `npm run parse-proof`: 750/750 .abap files parsed OK (100.00%, gate ≥80%), 588 objects, 0 failures; `docs/parse-failures.md` written; sample shows function/perform/class calls + table accesses with evidence lines (e.g. `E070`/`E071` select in `zcl_abapgit_cts_api.clas.abap:160`, dynamic `('DD02L')` flagged) |
| 2 | Schema, seeding, incompatibility rules | done | `npm run migrate`: 001_core_schema applied. `npm run seed` open-source-abap: 628 objects (0 parse-failed), 5270 edges (3628 resolved), 587 table accesses, 628 Haiku summaries + 628 traces, 0 usage rows (renders "no usage data"). example-manufacturer: 12 objects, 32 edges, 19 accesses, 9 usage rows (SIMULATED, from deterministic `npm run gen-usage`, dead objects=0), 12 summaries + traces. `npm run seed-rules`: 12 rules, every one cites a web-verified SAP Note (2220005, 2206980, 2270333, 2210569, 2265093, 2267306, 2226380, 2270544, 2270404, 2270387, 2267310) |
| 3 | Per-rule validators + unit tests | done | `npm test`: 37/37 green (2 files) — per-rule positive + near-miss negative for all 12 Tier-1-eligible rules, statement-splitter tests (multi-line/comments/literals), fixture seeder smoke test incl. MB01 validator trip + deterministic usage.csv checks |
| 4 | Agent loop, chat UI, benchmark | done | `npm run build` green (11 routes). `npm run benchmark`: 9/9 passed through the real agent (claude-sonnet-5, 4 tools, ≤10 calls — observed 1–7 per question). Manual curl against dev server (:3100) streamed NDJSON: tool_use read_object → grounded answer citing file + tables, MKPF compat-view note relayed. UI: Overview/Chat/Objects/Report pages from design-guidance scaffold; diagrams computed by lib/diagram (edges→Mermaid), never LLM-written |
| 5 | Migration report job + export | done | `npm run report`: example-manufacturer 10 Tier-1 (validator spot-check 10/10 re-confirmed on cited evidence) + 11 Tier-2 + 0 Tier-3; open-source-abap 0 Tier-1 (honest: abapGit touches no simplification-item tables) + 2 Tier-2 (verbatim-located quotes: WWWDATA_IMPORT, BANK_OBJ_WORKL_RELEASE_LOCKS), LLM sweep 181/628 prefiltered objects, all LLM calls traced. Headline numbers verified identical between direct SQL and /api/report for both workspaces. Retirement list pure SQL. Exports: /api/report/export md+csv both tested via curl |
| 6 | Hold-out fixture, polish, deploy | in_progress | Done: rules/validators frozen (commit 6d58c7f) BEFORE hold-out; hold-out ZCL_GM_MATNR_COMPAT authored (semantic 18-char MATNR assumption, matches no frozen rule — deterministic pass on re-seeded B still exactly 10 Tier-1, hold-out not among them = not Tier 1 ✓); README TODOs filled; lint clean; deployed to production https://sap-code-agents.vercel.app (Vercel Authentication disabled for public access; DATABASE_URL switched to Supabase IPv4 pooler after ENOTFOUND on direct host) — /overview 200, /api/workspaces + /api/report + md/csv export live against prod DB. BLOCKED on API credits: hold-out Tier-2 classification (report LLM pass), B summaries re-seed, prod chat smoke test, final benchmark — see Blockers |

## Blockers

- **Anthropic API credit balance exhausted** (hit 2026-07-19 ~02:20 during the
  Phase 6 re-seed/report of example-manufacturer; error: "Your credit balance
  is too low to access the Anthropic API"). Tried: direct retry (same 400),
  verified no alternate key in `.env.local`, confirmed via minimal curl.
  Only the account owner can top up (console.anthropic.com → Plans & Billing).
  **Blocked items:** (a) re-seed example-manufacturer summaries+traces
  (currently 0/13 after the failed pass), (b) report LLM pass for B → hold-out
  Tier-2 classification, (c) production chat smoke test, (d) final benchmark
  run. A watcher polls the API and work resumes automatically once credits
  exist. Everything else (deploy, non-LLM sweep items) continues below.

## Log

- 2026-07-19 ~03:00 — UI review + polish pass (user-requested, verified in the
  browser): top-bar search wired (workspace-scoped, ⌘K, keyboard nav, deep-link
  to /objects?focus=…), Settings page (name+company, local), avatar initial +
  click menu, markdown rendering for summaries/chat (react-markdown+gfm),
  markdown-stripped snippets, deep-link vs workspace-reset bug fixed, Next dev
  "N" badge disabled. Tests 37/37, lint clean, build green, redeployed to
  https://sap-code-agents.vercel.app and smoke-tested. Still blocked on API
  credits for the 4 items above (user will top up later; watcher armed).

- 2026-07-19 — Phase 6 step 1: **rules and validators are hereby FROZEN**
  (lib/rules/rules.json @ 12 rules, lib/validators/ as committed at this
  point). The hold-out fixture is authored only after this commit; no rule or
  validator change is permitted in response to it.

- 2026-07-19 — Phases 2+3 done. Schema (8 tables) + full seeder (traced Haiku
  pass, simulated-usage labeling, ZABAPGIT type/name collision handled) + 12
  fixture objects (goods-movement narrative, 2 dead, enhancement, RFC stub,
  2 custom TABL) + deterministic gen-usage + 12 web-verified rules. Validators:
  statement splitter (comment/literal-aware) + 3 detection engines; 37 tests
  green. Extractor improvement: NEW ...( ) instantiations recorded as class
  references (found via failing smoke test).

- 2026-07-19 — Phase 1 done. `lib/parser/extract.ts` (shared extraction: objects,
  function/perform/class/interface call refs, table accesses with evidence lines,
  dynamic-table flagging, Unknown-statement failure detection) +
  `scripts/parse-proof.ts`. Gate: 750/750 files (100%) in 1.7s, 588 objects.

- 2026-07-19 ~01:30 — Pre-flight complete (interactive session): Supabase REST + direct
  Postgres + CLI verified, `npm run migrate` runner built and tested, GitHub pushes
  verified, Vercel project linked with env vars set on all three environments,
  project permissions configured for unattended run. Ready for autopilot.
