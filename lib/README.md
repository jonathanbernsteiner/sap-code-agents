# /lib

Shared server-side logic:

- `agent/` — Anthropic tool-use loop, the four workspace-scoped tools, system prompt (Phase 4)
- `validators/` — one deterministic validator per Tier-1-eligible incompatibility rule (Phase 3)
- `diagram/` — deterministic edges → Mermaid conversion; the LLM never writes Mermaid (Phase 4)
- `db/` — Supabase client, schema SQL, query helpers (Phase 2)
- `parser/` — abaplint-based object/call/table-access extraction, shared by seeder (Phase 1)
