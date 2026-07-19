/**
 * Workspace list with headline counts — every number computed by SQL.
 */
import { query } from "../../../lib/db/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const rows = await query(
    `select w.name, w.source, w.kind, w.simulated_usage, w.seeded_at,
            (select count(*) from objects o where o.workspace_id = w.id) as objects,
            (select count(*) from objects o where o.workspace_id = w.id and o.parse_status = 'failed') as parse_failed,
            (select count(*) from call_edges e where e.workspace_id = w.id) as call_edges,
            (select count(*) from table_accesses t where t.workspace_id = w.id) as table_accesses,
            (select count(*) from usage_stats u where u.workspace_id = w.id) as usage_rows,
            (select count(*) from objects o where o.workspace_id = w.id and o.summary is not null) as summaries,
            (select count(*) from findings f where f.workspace_id = w.id and f.tier = 1) as tier1_findings,
            (select count(*) from findings f where f.workspace_id = w.id and f.tier = 2) as tier2_findings,
            (select count(*) from findings f where f.workspace_id = w.id and f.tier = 3) as tier3_findings
     from workspaces w order by w.name`
  );
  return Response.json({ workspaces: rows });
}
