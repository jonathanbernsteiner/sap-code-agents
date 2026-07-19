/**
 * Shared report data assembly (A4/A6) — one query layer for the on-screen
 * report API and the MD/CSV exports, so surfaces cannot diverge.
 *
 * Systemic guarantees enforced here:
 *  - suppressed findings never appear (debug view requests them explicitly)
 *  - SAP Note numbers render only for rules with source_status = 'verified'
 *  - headline numbers are SQL over the findings table; Tier 3 never counted
 */
import { query } from "../db/client";

export interface ReportFindingRow {
  object_name: string;
  object_type: string;
  rule_id: string | null;
  tier: number;
  title: string;
  detail: string;
  evidence_file: string | null;
  evidence_line: number | null;
  evidence: string | null;
  validator: string | null;
  validator_passed: boolean | null;
  suppression_reason: string | null;
  sap_note: string | null;
  simplification_item: string | null;
  source_url: string | null;
  replacement: string | null;
  /** CO-05: the finding's object's process areas (derived, may be empty) */
  process_areas: string[] | null;
}

export interface RetirementRow {
  name: string;
  object_type: string;
  call_count_24m: string;
  last_executed: string | null;
  simulated: boolean;
}

export interface ReportData {
  workspace: string;
  source: string;
  kind: string;
  simulated_usage: boolean;
  has_usage_data: boolean;
  run: { id: string; finished_at: string; objects_analyzed: number | null } | null;
  /** CO-04: Migration Risk Grade distribution from the object_risk_grades
   *  view (null until a report run exists — objects are then ungraded) */
  grades: { A: number; B: number; C: number; D: number } | null;
  headline: {
    tier1: number;
    tier2: number;
    tier3: number;
    affected_objects: number;
    total_objects: number;
    parse_ok: number;
    parse_rate: string; // "99.83%"
  };
  findings: ReportFindingRow[];
  retirement: RetirementRow[];
  /** only present when requested (debug view) */
  suppressed?: ReportFindingRow[];
}

export async function getReportData(
  workspaceName: string,
  opts: { includeSuppressed?: boolean } = {}
): Promise<ReportData | null> {
  const [ws] = await query<{ id: string; source: string; kind: string; simulated_usage: boolean }>(
    `select id, source, kind, simulated_usage from workspaces where name = $1`,
    [workspaceName]
  );
  if (!ws) return null;

  const [run] = await query<{ id: string; finished_at: string; objects_analyzed: number | null }>(
    `select id, finished_at, objects_analyzed from report_runs
     where workspace_id = $1 and finished_at is not null
     order by finished_at desc limit 1`,
    [ws.id]
  );

  const [headline] = await query<{
    tier1: string; tier2: string; tier3: string; affected: string;
    total: string; parse_ok: string; usage_rows: string;
  }>(
    `select
       (select count(*) from findings where workspace_id = $1 and tier = 1 and not suppressed) as tier1,
       (select count(*) from findings where workspace_id = $1 and tier = 2 and not suppressed) as tier2,
       (select count(*) from findings where workspace_id = $1 and tier = 3 and not suppressed) as tier3,
       (select count(distinct object_id) from findings where workspace_id = $1 and tier in (1,2) and not suppressed) as affected,
       (select count(*) from objects where workspace_id = $1) as total,
       (select count(*) from objects where workspace_id = $1 and parse_status = 'ok') as parse_ok,
       (select count(*) from usage_stats where workspace_id = $1) as usage_rows`,
    [ws.id]
  );

  const findingColumns = `
     select o.name as object_name, o.object_type, f.rule_id, f.tier, f.title, f.detail,
            f.evidence_file, f.evidence_line, f.evidence, f.validator, f.validator_passed,
            f.suppression_reason,
            case when r.source_status = 'verified' then r.sap_note else null end as sap_note,
            case when r.source_status = 'verified' then r.simplification_item else null end as simplification_item,
            case when r.source_status = 'verified' then r.source_url else null end as source_url,
            r.replacement,
            (select array_agg(pa.process_area order by pa.process_area)
             from object_process_areas pa where pa.object_id = o.id) as process_areas
     from findings f
     join objects o on o.id = f.object_id
     left join incompatibility_rules r on r.id = f.rule_id`;

  const findings = await query<ReportFindingRow>(
    `${findingColumns}
     where f.workspace_id = $1 and not f.suppressed
     order by f.tier, f.rule_id nulls last, o.name, f.evidence_line`,
    [ws.id]
  );

  const retirement = await query<RetirementRow>(
    `select o.name, o.object_type, u.call_count_24m, u.last_executed, u.simulated
     from usage_stats u join objects o on o.id = u.object_id
     where u.workspace_id = $1 and u.call_count_24m = 0
       and not exists (select 1 from call_edges e
                       where e.workspace_id = $1 and e.callee_id = o.id and e.caller_id <> o.id)
     order by o.name`,
    [ws.id]
  );

  let grades: ReportData["grades"] = null;
  if (run) {
    grades = { A: 0, B: 0, C: 0, D: 0 };
    const gradeRows = await query<{ grade: string | null; n: string }>(
      `select grade, count(*) as n from object_risk_grades
       where workspace_id = $1 and grade is not null group by grade`,
      [ws.id]
    );
    for (const g of gradeRows) grades[g.grade as keyof typeof grades] = Number(g.n);
  }

  const total = Number(headline.total);
  const parseOk = Number(headline.parse_ok);
  const data: ReportData = {
    workspace: workspaceName,
    source: ws.source,
    kind: ws.kind,
    simulated_usage: ws.simulated_usage,
    has_usage_data: Number(headline.usage_rows) > 0,
    run: run ?? null,
    grades,
    headline: {
      tier1: Number(headline.tier1),
      tier2: Number(headline.tier2),
      tier3: Number(headline.tier3),
      affected_objects: Number(headline.affected),
      total_objects: total,
      parse_ok: parseOk,
      parse_rate: total > 0 ? `${((100 * parseOk) / total).toFixed(2)}%` : "n/a",
    },
    findings,
    retirement,
  };

  if (opts.includeSuppressed) {
    data.suppressed = await query<ReportFindingRow>(
      `${findingColumns}
       where f.workspace_id = $1 and f.suppressed
       order by o.name, f.evidence_line`,
      [ws.id]
    );
  }
  return data;
}

/** CO-04 — one shared rendering of the run's grade distribution. */
export function gradeDistributionLine(data: ReportData): string {
  if (!data.grades) return "not graded — no report run yet";
  return (["A", "B", "C", "D"] as const).map((g) => `${g}: ${data.grades![g]}`).join(" · ");
}

/**
 * A4 — the retirement section always states the actual condition explicitly.
 */
export function retirementStatement(data: ReportData): string | null {
  if (!data.has_usage_data) {
    return "No usage data is available for this workspace — retirement analysis requires execution statistics.";
  }
  if (data.retirement.length === 0) {
    return "Usage data present; no objects met the retirement criteria.";
  }
  return null; // candidates exist → render the table
}
