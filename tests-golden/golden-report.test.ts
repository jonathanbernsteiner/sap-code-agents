/**
 * A7 — golden-report regression gate (Change Order 01).
 *
 * Runs the REAL report job (deterministic + LLM pass) on the
 * example-manufacturer workspace against the configured database, then
 * asserts the report is correct by construction:
 *
 *  1. the exact expected set of Tier-1 findings (object + rule + line),
 *     including the A3 merge of the MKPF/MSEG JOIN line;
 *  2. the hold-out object ZCL_GM_MATNR_COMPAT is present at Tier 2
 *     (semantic 18-char MATNR assumption — no seeded rule matches it)
 *     and never at Tier 1;
 *  3. zero suppressed findings are displayed;
 *  4. no duplicate object+line+rule rows;
 *  5. the report metadata header is complete.
 *
 * Run with `npm run golden` (needs .env.local; a few Sonnet calls).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool, query } from "../lib/db/client";
import { getReportData, type ReportData } from "../lib/report/data";
import { runReport, type RunReportResult } from "../lib/report/job";

const WORKSPACE = "example-manufacturer";
const HOLD_OUT = "ZCL_GM_MATNR_COMPAT";

/** object name | rule id | file:line — the machine-verified truth for the fixtures */
const EXPECTED_TIER1 = [
  "ZCL_GM_MOVEMENT_SERVICE | mkpf-mseg-matdoc | src/zcl_gm_movement_service.clas.abap:106",
  "ZCL_GM_STOCK_READER | mkpf-mseg-matdoc | src/zcl_gm_stock_reader.clas.abap:40",
  "ZFI_OPEN_ITEMS_AGING | fi-index-aggregate-acdoca | src/zfi_open_items_aging.prog.abap:29",
  "ZFI_OPEN_ITEMS_AGING | fi-index-aggregate-acdoca | src/zfi_open_items_aging.prog.abap:37",
  "ZGM_DAILY_MOVEMENT_REPORT | mkpf-mseg-matdoc | src/zgm_daily_movement_report.prog.abap:29",
  "ZGM_LEGACY_MB01_BATCH | mb-transactions-migo | src/zgm_legacy_mb01_batch.prog.abap:36",
  "ZGM_LEGACY_MB01_BATCH | mb-transactions-migo | src/zgm_legacy_mb01_batch.prog.abap:38",
  "ZGM_PRICING_MARGIN_REPORT | konv-prcd-elements | src/zgm_pricing_margin_report.prog.abap:38",
  "ZGM_PRICING_MARGIN_REPORT | vbuk-vbup-status-tables | src/zgm_pricing_margin_report.prog.abap:48",
].sort();

let result: RunReportResult;
let data: ReportData;

beforeAll(async () => {
  result = await runReport(WORKSPACE, { log: () => {} });
  const fetched = await getReportData(WORKSPACE, { includeSuppressed: true });
  if (!fetched) throw new Error(`workspace ${WORKSPACE} not found`);
  data = fetched;
});

afterAll(async () => {
  await closePool();
});

describe("golden report — example-manufacturer", () => {
  it("every displayed Tier-1 finding re-validates on its cited evidence", () => {
    expect(result.spotcheck.reconfirmed).toBe(result.spotcheck.total);
  });

  it("produces exactly the expected Tier-1 findings (object + rule + line)", () => {
    const actual = data.findings
      .filter((f) => f.tier === 1)
      .map((f) => `${f.object_name} | ${f.rule_id} | ${f.evidence_file}:${f.evidence_line}`)
      .sort();
    expect(actual).toEqual(EXPECTED_TIER1);
  });

  it("merges same-line same-rule hits (MKPF+MSEG JOIN line) into one finding", () => {
    const merged = data.findings.filter(
      (f) => f.object_name === "ZGM_DAILY_MOVEMENT_REPORT" && f.evidence_line === 29
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].title).toContain("MKPF");
    expect(merged[0].title).toContain("MSEG");
  });

  it("classifies the hold-out object Tier 2, never Tier 1", () => {
    const holdOut = data.findings.filter((f) => f.object_name === HOLD_OUT);
    expect(holdOut.length).toBeGreaterThan(0);
    expect(holdOut.every((f) => f.tier === 2 || f.tier === 3)).toBe(true);
    expect(holdOut.some((f) => f.tier === 2)).toBe(true);
  });

  it("displays zero suppressed findings", () => {
    // data.findings is the displayed set — suppressed rows live only in the
    // debug list and never overlap
    expect(data.findings.every((f) => f.suppression_reason === null)).toBe(true);
    for (const s of data.suppressed ?? []) {
      expect(s.suppression_reason).not.toBeNull();
    }
  });

  it("contains no WERKS field-length false positives", () => {
    const werks = data.findings.filter((f) => /werks/i.test(f.title) && /length|char|size|width/i.test(f.title));
    expect(werks).toEqual([]);
  });

  it("has no duplicate object+line+rule rows", () => {
    const keys = data.findings.map(
      (f) => `${f.object_name}|${f.evidence_file}|${f.evidence_line}|${f.rule_id ?? "llm"}`
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("every Tier-2 finding passes the claim-evidence check (A1)", async () => {
    const { checkClaim } = await import("../lib/report/claims");
    for (const f of data.findings.filter((x) => x.tier === 2)) {
      expect(f.evidence_file, `${f.object_name}: ${f.title}`).toBeTruthy();
      expect(f.evidence_line).toBeGreaterThan(0);
      expect(checkClaim(f.title, f.evidence).supported, `${f.object_name}: ${f.title}`).toBe(true);
    }
  });

  it("report metadata header is complete", () => {
    expect(data.workspace).toBe(WORKSPACE);
    expect(data.source).toBeTruthy();
    expect(data.run).not.toBeNull();
    expect(data.run!.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(data.run!.finished_at).toBeTruthy();
    expect(data.run!.objects_analyzed).toBeGreaterThan(0);
    expect(data.headline.total_objects).toBeGreaterThan(0);
    expect(data.headline.parse_rate).toMatch(/%$/);
    expect(typeof data.has_usage_data).toBe("boolean");
    expect(typeof data.simulated_usage).toBe("boolean");
  });

  it("retirement condition is explicit (usage present for this workspace)", () => {
    expect(data.has_usage_data).toBe(true);
    expect(data.simulated_usage).toBe(true);
  });

  it("grade distribution matches the deterministic expectation (CO-04)", async () => {
    // D and C derive solely from the pinned Tier-1 set above: exactly one
    // object (ZGM_LEGACY_MB01_BATCH) has a severity-high Tier-1 rule hit
    // (mb-transactions-migo), five more carry medium-severity Tier-1 hits.
    // The A/B split among the remaining 7 objects depends on the LLM Tier-2
    // set, so it is asserted structurally: hold-out is B, everything graded.
    expect(data.grades).not.toBeNull();
    expect(data.grades!.D).toBe(1);
    expect(data.grades!.C).toBe(5);
    expect(data.grades!.A + data.grades!.B).toBe(7);

    const rows = await query<{ name: string; grade: string | null }>(
      `select o.name, g.grade
       from object_risk_grades g
       join objects o on o.id = g.object_id
       join workspaces w on w.id = g.workspace_id
       where w.name = $1`,
      [WORKSPACE]
    );
    expect(rows).toHaveLength(
      data.grades!.A + data.grades!.B + data.grades!.C + data.grades!.D
    );
    expect(rows.every((r) => r.grade !== null)).toBe(true); // no ungraded after a run
    expect(rows.find((r) => r.name === "ZGM_LEGACY_MB01_BATCH")?.grade).toBe("D");
    expect(rows.find((r) => r.name === HOLD_OUT)?.grade).toBe("B");
  });
});
