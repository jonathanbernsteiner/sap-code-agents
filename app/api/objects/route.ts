/**
 * Object list for a workspace: GET /api/objects?workspace=<name>&q=<filter>
 * Usage numbers come straight from SQL joins; simulated flag included.
 */
import { NextRequest } from "next/server";
import { query } from "../../../lib/db/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const workspace = req.nextUrl.searchParams.get("workspace");
  const q = req.nextUrl.searchParams.get("q") ?? "";
  if (!workspace) return Response.json({ error: "workspace required" }, { status: 400 });

  const rows = await query(
    `select o.name, o.object_type, o.category, o.parse_status,
            left(coalesce(o.summary, ''), 200) as summary_snippet,
            u.call_count_24m, u.last_executed, u.simulated,
            (select count(*) from call_edges e where e.workspace_id = o.workspace_id and (e.callee_id = o.id or e.callee_name = o.name)) as inbound_refs
     from objects o
     join workspaces w on w.id = o.workspace_id
     left join usage_stats u on u.object_id = o.id
     where w.name = $1 and ($2 = '' or o.name ilike '%' || $2 || '%')
     order by o.name
     limit 800`,
    [workspace, q]
  );
  return Response.json({ objects: rows });
}
