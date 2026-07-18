# SAP Code Agents

ABAP codebase analysis tool: auto-docs per object, usage/retirement analysis, and
evidence-tiered S/4HANA incompatibility findings. Next.js (App Router, TS) ·
Supabase Postgres · Anthropic API · @abaplint/core · Vercel.

**Read `README.md` for the product spec and core principles (no fabrication,
numbers from SQL, evidence tiers, labeled simulated data, computed diagrams).
These are hard requirements, not suggestions.**

## Autonomous execution

If asked to execute, continue, or finish the build: read `AUTOPILOT.md` (protocol +
per-phase acceptance gates) and `PROGRESS.md` (current state), then proceed. A phase
is done only when its gate commands actually pass; record evidence in `PROGRESS.md`.

## Commands

- `npm run dev` / `npm run build` / `npm test` (vitest) / `npm run lint`
- `npm run migrate` — apply `lib/db/migrations/*.sql` (tracked in `schema_migrations`)
- `npm run seed -- --workspace <name> --source <git-url-or-path>`

## Environment

- `.env.local` is the local source of truth (Anthropic + Supabase keys,
  `DATABASE_URL`). Never commit it. Scripts load it via tsx `--env-file`.
- DB access: `pg` over `DATABASE_URL` (full DDL rights). Supabase CLI is linked but
  prefer direct SQL. `vercel env pull` returns `[SENSITIVE]` placeholders — never
  overwrite `.env.local` with it.
- Deploy: Vercel project `jonathanbernsteiners-projects/sap-code-agents`; env vars
  already set for production/preview/development.

## UI

All frontend follows `design-guidance/` (self-contained scaffold + palette:
warm minimal, orange #F04E0D accent only for active/primary, no blues/cool grays).
Copy its components; don't invent new styles.
