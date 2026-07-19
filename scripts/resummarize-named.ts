/**
 * One-off: re-generate summaries for objects whose summary starts with their
 * own name (old prompt let the model echo the name / add "… Summary" prefixes).
 *
 *   npx tsx --env-file=.env.local scripts/resummarize-named.ts [--dry-run]
 */
import { closePool, query } from "../lib/db/client";
import { summarizeStoredObjects } from "../lib/ingest/pipeline";

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const rows = await query<{ workspace_id: string; workspace: string; id: string; name: string; snippet: string }>(
    `select o.workspace_id, w.name as workspace, o.id, o.name, left(o.summary, 90) as snippet
     from objects o join workspaces w on w.id = o.workspace_id
     where o.summary is not null
       and upper(ltrim(o.summary, '#*\`_ ')) like upper(o.name) || '%'
     order by w.name, o.name`
  );
  console.log(`${rows.length} objects whose summary starts with their own name`);
  for (const r of rows) console.log(`  ${r.workspace} | ${r.name} | ${r.snippet.replace(/\n/g, " ")}`);
  if (dryRun || rows.length === 0) {
    await closePool();
    return;
  }
  const byWorkspace = new Map<string, string[]>();
  for (const r of rows) {
    const list = byWorkspace.get(r.workspace_id) ?? [];
    list.push(r.id);
    byWorkspace.set(r.workspace_id, list);
  }
  for (const [workspaceId, ids] of byWorkspace) {
    await query(`update objects set summary = null, summary_model = null where id = any($1)`, [ids]);
    const res = await summarizeStoredObjects(workspaceId, ids, { log: console.log });
    console.log(`workspace ${workspaceId}: ${res.done} regenerated, ${res.failed} failed`);
  }
  await closePool();
}
main();
