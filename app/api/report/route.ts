/**
 * Migration report data: GET /api/report?workspace=<name>
 * Reads findings written by the Phase 5 batch job (scripts/report.ts) plus
 * the retirement list, which is pure SQL over usage_stats + call_edges.
 */
import { NextRequest } from "next/server";
import { query } from "../../../lib/db/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const workspace = req.nextUrl.searchParams.get("workspace");
  if (!workspace) return Response.json({ error: "workspace required" }, { status: 400 });
  const ws = await query<{ id: string; simulated_usage: boolean }>(
    `select id, simulated_usage from workspaces where name = $1`,
    [workspace]
  );
  if (ws.length === 0) return Response.json({ error: "workspace not found" }, { status: 404 });
  const wsId = ws[0].id;

  // headline numbers — SQL only, Tier 3 never included in headlines
  const [headline] = await query(
    `select
       (select count(*) from findings f where f.workspace_id = $1 and f.tier = 1) as tier1,
       (select count(*) from findings f where f.workspace_id = $1 and f.tier = 2) as tier2,
       (select count(*) from findings f where f.workspace_id = $1 and f.tier = 3) as tier3,
       (select count(distinct f.object_id) from findings f where f.workspace_id = $1 and f.tier in (1,2)) as affected_objects,
       (select count(*) from objects o where o.workspace_id = $1) as total_objects,
       (select max(f.created_at) from findings f where f.workspace_id = $1) as generated_at`,
    [wsId]
  );

  const findings = await query(
    `select o.name as object_name, o.object_type, f.rule_id, f.tier, f.title, f.detail,
            f.evidence_file, f.evidence_line, f.evidence, f.validator, f.validator_passed,
            r.sap_note, r.simplification_item, r.source_url, r.replacement
     from findings f
     join objects o on o.id = f.object_id
     left join incompatibility_rules r on r.id = f.rule_id
     where f.workspace_id = $1
     order by f.tier, f.rule_id nulls last, o.name`,
    [wsId]
  );

  // retirement list — pure SQL: zero usage in 24 months AND no inbound
  // resolved call edges from outside the object itself
  const retirement = await query(
    `select o.name, o.object_type, u.call_count_24m, u.last_executed, u.simulated,
            (select count(*) from call_edges e
             where e.workspace_id = $1 and e.callee_id = o.id and e.caller_id <> o.id) as inbound_refs
     from usage_stats u join objects o on o.id = u.object_id
     where u.workspace_id = $1 and u.call_count_24m = 0
       and not exists (select 1 from call_edges e
                       where e.workspace_id = $1 and e.callee_id = o.id and e.caller_id <> o.id)
     order by o.name`,
    [wsId]
  );

  const [usageInfo] = await query<{ n: string }>(
    `select count(*) as n from usage_stats where workspace_id = $1`,
    [wsId]
  );

  return Response.json({
    workspace,
    simulated_usage: ws[0].simulated_usage,
    has_usage_data: Number(usageInfo.n) > 0,
    headline,
    findings,
    retirement,
  });
}
