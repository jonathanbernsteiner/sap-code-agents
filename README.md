# SAP Code Agents

Codebase analysis for SAP ABAP: answers three questions about any ingested custom
ABAP codebase, with every claim backed by verifiable evidence. (The product name
is a single constant in `lib/config.ts`.)

1. **What does our custom code actually do?** — auto-generated documentation per object
2. **What is still in use?** — usage stats + dependency graph → retirement list
3. **What breaks on S/4HANA?** — evidence-tiered incompatibility findings

Stack: Next.js (App Router, TypeScript) · Supabase (Postgres) · Anthropic API ·
[@abaplint/core](https://github.com/abaplint/abaplint) · deployed on Vercel.

## Core principles

- **No fabrication.** The agent only states what it retrieved via tools; unresolved
  object names are visibly marked.
- **Numbers come from SQL.** Every count/percentage is computed by the database,
  never by the LLM.
- **Evidence tiers.** Tier 1 = machine-verified by a deterministic validator,
  Tier 2 = evidence-linked (verbatim citation, interpretation needs expert review),
  Tier 3 = unverified observation (collapsed, never in headline numbers).
- **Simulated data is labeled** everywhere it appears.
- **Diagrams are computed** from graph edges, never narrated by the LLM.

## Setup

```bash
npm install
cp .env.example .env.local     # fill in keys — see .env.example comments
npm run migrate                # apply lib/db/migrations/*.sql (tracked in schema_migrations)
npm run seed-rules             # upsert the S/4HANA incompatibility rules (lib/rules/rules.json)
npm run seed -- --workspace abapGit --source https://github.com/abapGit/abapGit
npm run gen-usage              # regenerate fixtures/usage.csv (deterministic, fixed seed)
npm run seed -- --workspace example-manufacturer --source fixtures
npm run report                 # migration report batch job (both workspaces)
npm run dev                    # http://localhost:3000
```

Required env vars (see `.env.example`): `ANTHROPIC_API_KEY`, `DATABASE_URL`
(Postgres, full DDL rights), plus the Supabase keys for hosted deployments.
Never commit secrets. Verify with `npm test` (validators + seeder smoke test +
report-quality units), `npm run golden` (golden-report regression gate: runs
the real report job on example-manufacturer and asserts the exact Tier-1 set,
the hold-out at Tier 2, zero suppressed findings displayed, no duplicates and
a complete metadata header — needs DB + Anthropic key), `npm run parse-proof`
(parser gate), and `npm run benchmark` (agent acceptance questions).

## Public release

This repository is public and has been cleaned for release: no API keys,
credentials, or connection strings exist in any tracked file or anywhere in the
git history, and `.env.local` was never committed (`.gitignore` blocks all env
files except `.env.example`, which contains placeholders only). It is a
portfolio/demonstration project released as-is under the MIT License (see
`LICENSE`). It ships two example workspaces (the public abapGit repo and a
synthetic `example-manufacturer` fixture set) and needs no proprietary SAP data
to run — copy `.env.example` to `.env.local`, supply your own Anthropic API key
and a Postgres/Supabase database, then follow the Setup steps above. All example
usage statistics are synthetic and labeled as such wherever they appear; no real
customer or SAP system data is included.

## Authentication & multi-tenancy (Change Order 03)

Every account belongs to exactly one **company**; all workspaces, chats,
reports and traces are company-scoped. Example workspaces are globally
readable (read-only, badged "example"); user-ingested workspaces are
company-private. There is **no self-registration** — accounts exist only
through invitations. Enforcement is two-layered: every API route checks
company membership server-side, and Row Level Security is ON for every table
(verified by `npm run test-tenancy`, which hits the API with two test users
and queries Postgres through the anon key as each of them).

### Operator: create a company

```bash
npm run create-company -- --name "ACME" --admin-email a@acme.com
```

Prints an admin invite link (and attempts to send it via Supabase's mailer).
The invitee sets a password on the invite page and lands in the app; from
there, **Company settings** (sidebar footer → avatar menu, admins only) lets
them invite further members, revoke pending invitations, and remove members
(removal revokes access but keeps past chats). Roles: `admin` (invite/remove
members, delete workspaces), `member` (everything else).

### Supabase dashboard settings (already applied via Management API)

- Email auth **enabled**, self-signup **disabled** (`disable_signup: true`).
- Site URL `https://sap-code-agents.vercel.app`; redirect allowlist covers
  `/auth/callback`, `/invite/*`, `/reset-password` on production and
  `http://localhost:3000`.
- SMTP: not configured — Supabase's default mailer is heavily rate-limited,
  so invite emails may not arrive; the invite flow therefore always surfaces
  a **copyable invite link** in Company settings (and `create-company`
  prints it). Configure SMTP in Supabase → Auth → SMTP for real email
  delivery.
- The service-role key stays server-side only (seeder, background jobs,
  invitation acceptance); the browser only ever sees the anon key.

Password flows use Supabase Auth built-ins: forgot-password (neutral
confirmation, never reveals account existence), reset via emailed link, and
change-password in Profile settings (requires the current password).

## Ingesting a codebase

Two entrypoints share one pipeline (`lib/ingest/pipeline.ts`):

- **In-app** (Change Order 01, Goal B): Workspaces → "Connect a repository" →
  paste a public HTTPS git URL. Ingestion runs as a chunked background job
  (`ingestion_jobs` table; clone → parse → graph → summaries) with a live
  progress screen; the clone uses isomorphic-git (no git binary needed on
  serverless). Guardrails: public HTTPS URLs only (no credentials), max
  3,000 ABAP files / 25 MB source (enforced before parsing), fewer than 5
  parseable ABAP files fails with "no ABAP sources found", one concurrent
  ingestion (further jobs queue), and a failed job persists nothing.
  Summaries are generated at ingestion time only for the first 800 objects
  by inbound-edge count; the rest are generated lazily on first access
  (search falls back to name matching meanwhile). User-ingested workspaces
  are badged with source URL + date and can be deleted (admin only).
- **CLI**:

```bash
npm run seed -- --workspace <name> --source <git-url-or-local-path>
```

Shipped workspaces:

- **abapGit** — the real [abapGit](https://github.com/abapGit/abapGit)
  repository (~1,900 files); no usage data (that state renders as
  "no usage data available").
- **example-manufacturer** — synthetic fixtures in [/fixtures](fixtures/) with a
  goods-movement narrative, dead objects, an enhancement, custom tables, and an
  RFC interface stub.

The seeder (`scripts/seed.ts`) parses every `.abap`/`.tabl.xml` file with
abaplint, extracts objects, call references (function / perform / class /
interface) and table accesses with verbatim evidence lines, then writes
everything to Postgres. Call targets that resolve to a workspace object get a
`callee_id`; unresolved targets keep `callee_id = NULL` and stay visibly
marked. A traced Haiku pass (`claude-haiku-4-5-20251001`) writes one summary
per object into `objects.summary`, with token counts in `traces`.
Re-seeding a workspace name replaces it (cascade delete + fresh insert). The
seeder prints a parse summary and this sanity block after every run:

```sql
select count(*) from objects       where workspace_id = :ws;   -- objects
select count(*) from call_edges    where workspace_id = :ws;   -- edges (+ resolved)
select count(*) from table_accesses where workspace_id = :ws;  -- accesses
select count(*) from traces        where workspace_id = :ws and kind = 'summary';
```

## Synthetic usage model

Usage statistics for **example-manufacturer** are simulated and labeled as such on
every surface that shows them.

`npm run gen-usage` (`scripts/gen-usage.ts`) writes `fixtures/usage.csv`
deterministically — no hand-picked numbers:

```
call_count_24m = round( base(object_type) × (1 + 2 × inbound_edge_count) × (0.75 + 0.5 × rand) )
```

with `base(PROG) = 180`, `base(CLAS) = 900`, `rand` from a mulberry32 PRNG
seeded with `20260719 ⊕ hash(object_name)`, and `last_executed` a fixed-anchor
date (2026-07-18) minus a seeded 0–13 days. Objects marked `dead: true` in
`fixtures/manifest.json` are forced to `0` with no last-executed date;
non-executable types (INTF, TABL) get no row. Identical output on every run.

## Migration Risk Grade

Every object carries a deterministic **Migration Risk Grade** (Change Order 04),
derived exclusively from the persisted findings of the workspace's latest
finished report run by the SQL view `object_risk_grades` — recomputed
automatically per run, never stored, never LLM-assigned:

- **D** — at least one Tier-1 finding from a *severity-high* rule
- **C** — at least one Tier-1 finding, but none severity-high
- **B** — at least one Tier-2 finding and zero Tier-1 findings
- **A** — zero Tier-1 and Tier-2 findings
- **Ungraded** — the workspace has no finished report run yet (rendered as a
  muted "–", never as A)

Rule severity is seeded reference data in `lib/rules/rules.json`: **high** means
the construct is removed outright in S/4HANA (transaction, function module, or
functionality no longer available/filled — hard runtime failure or silently
wrong results); **medium** means the data model is replaced but compatibility
views cover transitional reads. This is not SAP's "Clean Core Level" or ATC —
it is a grade over this tool's own evidence-tiered findings.

## Hold-out sequencing note

Exactly one fixture object contains a *semantic* S/4HANA incompatibility that no
seeded regex validator matches (expected classification: Tier 2). To keep this an
honest test of whether the analysis generalizes beyond planted rule matches, that
fixture is authored **only after the rules table and validators are frozen**
(Phase 6). The rest of the fixtures are written in Phase 2.

## Parse failures

Parser failures never block a seed run: the object is stored with
`parse_status='failed'` plus raw source, and the seeder prints a
parse-success-rate summary.

Current state for the shipped workspaces (see `docs/parse-failures.md`,
regenerated by `npm run parse-proof`): **abapGit 750/750 `.abap` files parse
(100%)**, and all 12 `example-manufacturer` fixture objects parse — so both
shipped workspaces currently have zero failed objects. The failure path is
still exercised by unit tests.

## Architecture

Three layers per workspace:

1. **Ingestion & graph** (build-time, deterministic) — abaplint parse → objects,
   call edges, table accesses with evidence lines → Postgres; one traced Haiku
   summary pass per object.
2. **Agent** (runtime, selective) — Anthropic tool-use loop with four
   workspace-scoped tools (`search_objects`, `read_object`, `where_used`,
   `get_usage_stats`); max 10 tool calls per query; streamed to the UI.
3. **Deliverables** (runtime, exhaustive) — migration report batch job with a
   validator pass assigning evidence tiers; retirement list is pure SQL.

### Where live SAP extraction would plug in

Ingestion is file-based (git URL or local folder) by design. In a production
deployment, Layer 1 is where a live extraction path from an SAP system — e.g.,
RFC-based code retrieval — would replace the file-based source. Nothing else in
the system would change.

## Repository layout

```
/app          Next.js App Router pages & API routes
/lib          agent loop, validators, diagram generation, db, parser
/scripts      seed.ts (workspace seeder CLI)
/fixtures     Workspace B fixture objects + manifest.json + usage.csv
/benchmark    questions.json — Phase 4 acceptance benchmark
/tests        validator unit tests + seeder smoke test (vitest)
```

## Build status

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Parser proof (abaplint over abapGit repo, ≥80% success) | done |
| 2 | Schema, seeding, incompatibility rules (+ source verification) | done |
| 3 | Per-rule deterministic validators + unit tests | done |
| 4 | Agent loop, chat UI, benchmark | done |
| 5 | Migration report job + export | done |
| 6 | Hold-out fixture, polish, deploy | done |
