import { defineConfig } from "vitest/config";

// A7 — golden-report regression gate: runs the real report job (LLM included)
// against the example-manufacturer workspace in the configured database.
// Slower and costs a few LLM calls, hence separate from `npm test`:
// run with `npm run golden`.
export default defineConfig({
  test: {
    include: ["tests-golden/**/*.test.ts"],
    setupFiles: ["tests-golden/setup-env.ts"],
    testTimeout: 600_000,
    hookTimeout: 600_000,
  },
});
