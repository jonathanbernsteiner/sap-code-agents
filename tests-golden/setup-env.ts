/**
 * Golden-report test env: loads .env.local (ANTHROPIC_API_KEY, DATABASE_URL)
 * into process.env before the test module is evaluated. Fails loudly rather
 * than skipping — this suite is the regression gate.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const envPath = join(__dirname, "..", ".env.local");
for (const line of readFileSync(envPath, "utf8").split("\n")) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
  if (!m) continue;
  const [, key, raw] = m;
  if (process.env[key] === undefined) {
    process.env[key] = raw.replace(/^"(.*)"$/, "$1");
  }
}

if (!process.env.DATABASE_URL) throw new Error("golden test: DATABASE_URL missing (.env.local)");
if (!process.env.ANTHROPIC_API_KEY) throw new Error("golden test: ANTHROPIC_API_KEY missing (.env.local)");
