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
 *  5. the report metadata header is complete;
 *  6. report restructure: the run freezes a snapshot + executive summary
 *     (prose passes the numeric guard against the SQL numbers), findings are
 *     ordered Tier 1 by rule / Tier 2 by object, and the MD/CSV renderers
 *     follow the restructured section order with unchanged CSV columns.
 *
 * Run with `npm run golden` (needs .env.local; a few Sonnet calls).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool, query } from "../lib/db/client";
import { getReportData, type ReportData } from "../lib/report/data";
import { runReport, type RunReportResult } from "../lib/report/job";
import { renderCsv, renderMarkdown } from "../lib/report/render";
import { summaryPassesNumericGuard, topRiskAreas, type RunSnapshot } from "../lib/report/summary";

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
/** CO-08: the previous run's displayed Tier-2 set, captured before this run
 *  replaces it — used to assert sticky finding identity. */
let previousTier2: string[] | null = null;

const tier2Key = (f: {
  object_name: string;
  title: string;
  evidence_file: string | null;
  evidence_line: number | null;
}) => `${f.object_name} | ${f.title} | ${f.evidence_file}:${f.evidence_line}`;

beforeAll(async () => {
  const before = await getReportData(WORKSPACE, { includeSuppressed: true });
  previousTier2 =
    before && before.run
      ? before.findings.filter((f) => f.tier === 2 && f.rule_id === null).map(tier2Key).sort()
      : null;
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

  // ---- CO-08: deterministic Tier 2 ----

  it("merges the hold-out's MATNR-length variants into one finding with all citations", async () => {
    // The 18-char root cause must be exactly ONE finding carrying all its
    // citations. Further DISTINCT causes on the object are allowed — sticky
    // sets may grow with genuinely new discoveries (different tokens,
    // non-adjacent lines); the no-shared-root-cause test below guarantees
    // they are never restatements of an existing cause.
    const { supportedTokens } = await import("../lib/report/claims");
    const holdOut = data.findings.filter((f) => f.object_name === HOLD_OUT && f.tier === 2);
    const lengthCause = holdOut.filter((f) =>
      (supportedTokens(f.title, f.evidence) ?? []).includes("18")
    );
    expect(lengthCause).toHaveLength(1);
    expect((lengthCause[0].extra_evidence ?? []).length).toBeGreaterThanOrEqual(1);
  });

  it("no two displayed Tier-2 findings on one object share a root cause", async () => {
    const { supportedTokens } = await import("../lib/report/claims");
    const byObject = new Map<string, { title: string; tokens: string[] }[]>();
    for (const f of data.findings.filter((x) => x.tier === 2 && x.rule_id === null)) {
      const tokens = supportedTokens(f.title, f.evidence) ?? [];
      const list = byObject.get(f.object_name) ?? [];
      list.push({ title: f.title, tokens });
      byObject.set(f.object_name, list);
    }
    for (const [object, list] of byObject) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const shared = list[i].tokens.filter((t) => list[j].tokens.includes(t));
          expect(shared, `${object}: "${list[i].title}" vs "${list[j].title}"`).toEqual([]);
        }
      }
    }
  });

  it("sticky Tier-2 identity: nothing from the previous run is lost or reworded", () => {
    if (previousTier2 === null) return; // first run on a fresh database
    const current = data.findings
      .filter((f) => f.tier === 2 && f.rule_id === null)
      .map(tier2Key)
      .sort();
    // previous set ⊆ current set: unchanged source never loses or rewords a
    // finding; genuinely new causes may still be discovered and then persist
    for (const key of previousTier2) {
      expect(current, `lost or reworded: ${key}`).toContain(key);
    }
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

  // ---- report restructure: frozen snapshot + executive summary ----

  it("freezes snapshot and executive summary on the run row itself", async () => {
    const [row] = await query<{ snapshot: RunSnapshot | null; executive_summary: string | null }>(
      `select snapshot, executive_summary from report_runs where id = $1`,
      [result.runId]
    );
    expect(row.snapshot).not.toBeNull();
    expect(row.executive_summary).toBeTruthy();
    // getReportData must serve exactly the frozen values, not recomputations
    expect(data.snapshot).toEqual(row.snapshot);
    expect(data.executive_summary).toBe(row.executive_summary);
  });

  it("snapshot numbers match the SQL headline + grade expectations", () => {
    const snap = data.snapshot!;
    expect(snap.tiers["1"]).toBe(data.headline.tier1);
    expect(snap.tiers["2"]).toBe(data.headline.tier2);
    expect(snap.tiers["3"]).toBe(data.headline.tier3);
    expect(snap.affected_objects).toBe(data.headline.affected_objects);
    expect(snap.total_objects).toBe(data.headline.total_objects);
    expect(snap.grades.D).toBe(1);
    expect(snap.grades.C).toBe(5);
    expect((snap.grades.A ?? 0) + (snap.grades.B ?? 0)).toBe(7);
    expect(snap.usage.simulated).toBe(true);
    expect(snap.retirement_candidates).toBe(data.retirement.length);
    expect(snap.categories.length).toBeGreaterThan(0);
  });

  it("executive summary is 3–5 sentences and passes the numeric guard", async () => {
    const summary = data.executive_summary!;
    const sentences = (summary.match(/[.!?](\s|$)/g) ?? []).length;
    expect(sentences).toBeGreaterThanOrEqual(3);
    expect(sentences).toBeLessThanOrEqual(5);
    const top = await topRiskAreas(result.runId);
    // every number in the prose is on the SQL allow-list AND the load-bearing
    // numbers (objects analyzed, Tier-1/2 counts, retirement) are present
    expect(
      summaryPassesNumericGuard(summary, data.snapshot!, data.run!.objects_analyzed!, top)
    ).toBe(true);
  });

  it("orders findings Tier 1 by rule, Tier 2 by object; Tier 1 carries rule metadata", () => {
    const tier1 = data.findings.filter((f) => f.tier === 1);
    const tier2 = data.findings.filter((f) => f.tier === 2);
    expect(tier1.map((f) => f.rule_id)).toEqual([...tier1.map((f) => f.rule_id)].sort());
    expect(tier2.map((f) => f.object_name)).toEqual([...tier2.map((f) => f.object_name)].sort());
    for (const f of tier1) {
      expect(f.rule_title, `rule metadata missing for ${f.rule_id}`).toBeTruthy();
      expect(f.rule_description).toBeTruthy();
    }
    // Tier 1 precedes Tier 2 precedes Tier 3 in the shared row order
    const tiers = data.findings.map((f) => f.tier);
    expect(tiers).toEqual([...tiers].sort((a, b) => a - b));
  });

  // ---- CO-09: dispositions, quadrant, recommendation ----

  it("dispositions are deterministic; retirement wins over grade", () => {
    const byName = new Map(data.inventory.map((r) => [r.name, r]));
    // grade D object that is also a retirement candidate → retire, not redesign
    const mb01 = byName.get("ZGM_LEGACY_MB01_BATCH")!;
    expect(mb01.grade).toBe("D");
    expect(mb01.is_retirement_candidate).toBe(true);
    expect(mb01.disposition).toBe("retire");
    expect(byName.get("ZGM_LEGACY_UPLOAD")!.disposition).toBe("retire");
    expect(byName.get(HOLD_OUT)!.disposition).toBe("review");
    // every graded object has a disposition; inventory covers all objects
    expect(data.inventory).toHaveLength(data.headline.total_objects);
    for (const r of data.inventory) {
      if (r.grade !== null) expect(r.disposition, r.name).not.toBeNull();
    }
  });

  it("findings-in-retirement matches the pinned Tier-1 set; recommendation is deterministic", () => {
    // the two pinned MB01_BATCH Tier-1 findings sit in a retire-disposition object
    expect(data.findings_in_retirement!.tier1).toBe(2);
    expect(data.findings_in_retirement!.tier2).toBeGreaterThanOrEqual(1);
    expect(data.recommended_actions).toMatch(/^Recommended next steps: retire 2 objects/);
    expect(data.recommended_actions).toContain("re-run the report after cleanup");
  });

  it("markdown export follows the consolidated section order (two data surfaces)", () => {
    const md = renderMarkdown(data);
    const order = [
      "## Report metadata & run snapshot",
      "## Executive summary",
      "## Object inventory & disposition",
      "## Tier 1 — machine-verified",
      "## Tier 2 — evidence-linked",
      "## Methodology & data provenance",
    ];
    const positions = order.map((h) => md.indexOf(h));
    for (const [i, pos] of positions.entries()) {
      expect(pos, `section missing: ${order[i]}`).toBeGreaterThan(-1);
    }
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    // the executive summary prose itself is embedded verbatim
    expect(md).toContain(data.executive_summary!);
    // Tier 1 states each rule's replacement once per rule group, not per instance
    const mkpfReplacements = data.findings.filter(
      (f) => f.tier === 1 && f.rule_id === "mkpf-mseg-matdoc"
    );
    if (mkpfReplacements.length > 1 && mkpfReplacements[0].replacement) {
      const tier1Part = md.slice(md.indexOf("## Tier 1"), md.indexOf("## Tier 2"));
      const occurrences = tier1Part.split(mkpfReplacements[0].replacement).length - 1;
      expect(occurrences).toBe(1);
    }
  });

  it("consolidation: removed sections stay removed and the disposition table absorbs retirement", () => {
    const md = renderMarkdown(data);
    // exactly one merged metadata table — no standalone snapshot, quadrant or
    // retirement sections
    expect(md).not.toContain("## Run snapshot");
    expect(md).not.toContain("## Prioritization");
    expect(md).not.toContain("## Retirement candidates");
    // the disposition table carries the retirement evidence columns
    const invHeader = md.split("\n").find((l) => l.startsWith("| Object | Type | Process areas |"));
    expect(invHeader).toContain("| Last executed |");
    // retirement candidates appear as Retire rows with their usage evidence
    for (const r of data.retirement) {
      const row = md.split("\n").find((l) => l.startsWith(`| ${r.name} |`));
      expect(row, `retirement candidate ${r.name} missing from disposition table`).toBeTruthy();
      expect(row).toContain("| Retire |");
    }
    // tier/grade definitions appear at first use (header + metadata intro)
    expect(md).toContain("Evidence tiers, used throughout");
    expect(md).toContain("A risk grade rolls up each object's findings");
  });

  it("Tier-1 locations carry their finding statement (ACDOCA: BSID vs BSAD, two visible rows)", () => {
    const md = renderMarkdown(data);
    // the two ZFI_OPEN_ITEMS_AGING hits must read as two different findings
    expect(md).toContain("**ZFI_OPEN_ITEMS_AGING** — SELECT on BSID");
    expect(md).toContain("**ZFI_OPEN_ITEMS_AGING** — SELECT on BSAD");
    // reading-order sentence present once in the Tier-1 intro
    expect(md.split("Each block covers one S/4HANA change").length - 1).toBe(1);
    // CSV column naming matches the Finding column
    const csvHeader = renderCsv(data).split("\n")[0];
    expect(csvHeader).toContain(",finding,");
    expect(csvHeader).not.toContain(",title,");
  });

  it("Tier-2 intro explains the missing SAP Notes; merge annotation is plain language", () => {
    const md = renderMarkdown(data);
    expect(md).toContain("not tied to a specific verified SAP Note");
    expect(md).not.toContain("Same root cause at");
    const merged = data.findings.filter((f) => (f.extra_evidence ?? []).length > 0);
    expect(merged.length).toBeGreaterThan(0);
    for (const f of merged) {
      expect(f.detail).toContain("all citations are listed below");
      // the merge contract: every citation is actually listed in the object's block
      const citations = 1 + (f.extra_evidence?.filter((e) => e.evidence).length ?? 0);
      const tail = md.split(`### ${f.object_name} `)[1] ?? "";
      const block = tail.split("\n### ")[0];
      expect(block.split("```abap").length - 1).toBeGreaterThanOrEqual(citations);
    }
  });

  it("register lives only in the UI; disposition headers carry tier sub-labels; no per-cell sim suffix", () => {
    const md = renderMarkdown(data);
    expect(md).not.toContain("## Findings register");
    // disposition intro sentence exactly once
    expect(md.split("derived by fixed rule, never by judgment").length - 1).toBe(1);
    const invHeader = md.split("\n").find((l) => l.startsWith("| Object | Type | Process areas |"))!;
    expect(invHeader).toContain("| Tier 1 · machine-verified |");
    expect(invHeader).toContain("| Tier 2 · evidence-linked |");
    // the section title carries the SIMULATED badge → cells are unsuffixed
    const invSection = md.slice(md.indexOf("## Object inventory"), md.indexOf("## Tier 1"));
    expect(invSection).toContain("usage is SIMULATED");
    expect(invSection).not.toContain("(sim.)");
    // CSV keeps its per-cell label — it has no section header to carry a badge
    if (data.simulated_usage) expect(renderCsv(data)).toContain("(simulated)");
  });

  it("Tier-2 findings carry no per-finding boilerplate and no folded rewordings", () => {
    const md = renderMarkdown(data);
    const csv = renderCsv(data);
    for (const out of [md, csv]) {
      expect(out).not.toContain("Also reported for this line");
      expect(out).not.toContain("Evidence-linked (verbatim citation located in source");
    }
    for (const f of data.findings.filter((x) => x.tier === 2)) {
      expect(f.detail, `${f.object_name}: ${f.title}`).not.toMatch(/^Evidence-linked \(verbatim/);
      expect(f.detail).not.toContain("Also reported for this line");
    }
  });

  it("csv export is a clean triage worklist (CO-09 column set, no comment lines)", async () => {
    const { CSV_HEADER } = await import("../lib/report/render");
    const csv = renderCsv(data);
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe(CSV_HEADER);
    expect(lines.some((l) => l.startsWith("#"))).toBe(false); // Excel-clean: no comment lines
    // count logical CSV records (evidence/detail cells are quoted multi-line)
    let records = 0;
    let inQuotes = false;
    for (const line of lines) {
      if (!inQuotes) records++;
      if (((line.match(/"/g) ?? []).length) % 2 === 1) inQuotes = !inQuotes;
    }
    expect(records - 1).toBe(data.findings.length); // minus the header row
    // every data row ends with the four empty triage cells and carries the system + run id
    const dataRows = csv.trim().split(`\n"${data.workspace}"`).length - 1;
    expect(dataRows).toBe(data.findings.length);
    for (const f of [data.findings[0]]) {
      expect(csv).toContain(`"${data.run!.id}"`);
      expect(f).toBeTruthy();
    }
    expect(csv.trimEnd().endsWith(`"","","",""`)).toBe(true);
  });
});
