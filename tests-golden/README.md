# /tests-golden

The golden-report regression gate. It runs the real report job — deterministic
validators plus the LLM pass — against the `example-manufacturer` workspace in
the configured database, and asserts the resulting report is correct by
construction. Kept separate from `npm test` because it needs a live database
and an Anthropic key, and costs a few LLM calls.

## Contents

- `golden-report.test.ts` — the gate. It asserts:
  1. the exact expected set of Tier-1 findings (object + rule + line),
     including the merge of the MKPF/MSEG JOIN line;
  2. the hold-out object `ZCL_GM_MATNR_COMPAT` appears at Tier 2 and never at
     Tier 1;
  3. zero suppressed findings are displayed;
  4. no duplicate object+line+rule rows;
  5. the report metadata header is complete;
  6. the run freezes a snapshot and executive summary whose prose passes the
     numeric guard, findings are ordered (Tier 1 by rule, Tier 2 by object),
     and the Markdown/CSV renderers follow the restructured section order with
     unchanged CSV columns.
- `setup-env.ts` — loads `.env.local` into `process.env` before the test module
  is evaluated, and throws if `DATABASE_URL` or `ANTHROPIC_API_KEY` is missing
  rather than skipping.

Configuration lives in `vitest.golden.config.ts` at the repository root
(600s test and hook timeouts).

## Commands

```bash
npm run golden      # vitest run --config vitest.golden.config.ts
```
