/**
 * Workspace seeder CLI (Phase 2).
 *
 * Usage:
 *   npm run seed -- --workspace <name> --source <git-url-or-local-path>
 *
 * Pipeline per source: clone/read → parse each file with abaplint → extract
 * objects, calls, table accesses (with evidence lines) → write to Postgres →
 * Haiku summary pass (traced). Parser failures are logged with
 * parse_status='failed' and never block the run.
 */

function main() {
  console.error(
    "Seeder not implemented yet (Phase 2). Parser proof (Phase 1) comes first: scripts/parse-proof.ts"
  );
  process.exit(1);
}

main();
