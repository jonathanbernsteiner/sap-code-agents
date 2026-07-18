# SAP Code Agents

Answers three questions about any ingested custom ABAP codebase, with every claim
backed by verifiable evidence:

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

> TODO (Phase 2): full setup walkthrough.

```bash
npm install
cp .env.example .env.local   # fill in keys — see .env.example comments
npm run dev
```

Required env vars: `ANTHROPIC_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
(optional `LANGFUSE_*`). Never commit secrets.

## Seeding a codebase

Any abapGit-style repository or local folder of `.abap` files can be ingested as a
workspace:

```bash
npm run seed -- --workspace <name> --source <git-url-or-local-path>
```

Shipped workspaces:

- **open-source-abap** — the real [abapGit](https://github.com/abapGit/abapGit)
  repository (~1,900 files); no usage data (that state renders as
  "no usage data available").
- **example-manufacturer** — synthetic fixtures in [/fixtures](fixtures/) with a
  goods-movement narrative, dead objects, an enhancement, custom tables, and an
  RFC interface stub.

> TODO (Phase 2): seeder details, parse-failure handling, sanity queries.

## Synthetic usage model

Usage statistics for **example-manufacturer** are simulated and labeled as such on
every surface that shows them.

> TODO (Phase 2): document the deterministic generation function
> `call_count_24m = f(inbound_edge_count, object_type)` with its fixed seed;
> dead objects are forced to 0. No hand-picked numbers.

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

> TODO (Phase 1/2): current parse-failure list for the shipped workspaces and
> reasons.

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
| 1 | Parser proof (abaplint over abapGit repo, ≥80% success) | pending |
| 2 | Schema, seeding, incompatibility rules (+ source verification) | pending |
| 3 | Per-rule deterministic validators + unit tests | pending |
| 4 | Agent loop, chat UI, benchmark | pending |
| 5 | Migration report job + export | pending |
| 6 | Hold-out fixture, polish, deploy | pending |
