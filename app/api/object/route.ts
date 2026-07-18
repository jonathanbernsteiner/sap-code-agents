/**
 * Object detail: GET /api/object?workspace=<name>&name=<object>
 * Includes source, summary, edges, table accesses, usage, findings and the
 * computed dependency diagram (Mermaid text — computed, never LLM-written).
 */
import { NextRequest } from "next/server";
import { query } from "../../../lib/db/client";
import { diagramForObject } from "../../../lib/diagram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const workspace = req.nextUrl.searchParams.get("workspace");
  const name = (req.nextUrl.searchParams.get("name") ?? "").toUpperCase();
  if (!workspace || !name) return Response.json({ error: "workspace and name required" }, { status: 400 });

  const ws = await query<{ id: string; simulated_usage: boolean }>(
    `select id, simulated_usage from workspaces where name = $1`,
    [workspace]
  );
  if (ws.length === 0) return Response.json({ error: "workspace not found" }, { status: 404 });
  const wsId = ws[0].id;

  const objects = await query<{ id: string; [k: string]: unknown }>(
    `select id, name, object_type, category, files, parse_status, parse_errors,
            summary, summary_model, source
     from objects where workspace_id = $1 and name = $2
     order by case object_type when 'CLAS' then 0 when 'INTF' then 1 when 'PROG' then 2 else 3 end
     limit 1`,
    [wsId, name]
  );
  if (objects.length === 0) return Response.json({ error: "object not found" }, { status: 404 });
  const obj = objects[0];

  const [usage] = await query(
    `select call_count_24m, last_executed, simulated from usage_stats where workspace_id = $1 and object_id = $2`,
    [wsId, obj.id]
  );
  const findings = await query(
    `select f.tier, f.title, f.detail, f.evidence_file, f.evidence_line, f.evidence,
            f.validator, f.validator_passed, r.sap_note, r.source_url
     from findings f left join incompatibility_rules r on r.id = f.rule_id
     where f.workspace_id = $1 and f.object_id = $2
     order by f.tier, f.title`,
    [wsId, obj.id]
  );
  const mermaid = await diagramForObject(wsId, name);

  return Response.json({
    object: obj,
    usage: usage ?? null,
    simulated_usage: ws[0].simulated_usage,
    findings,
    mermaid,
  });
}
