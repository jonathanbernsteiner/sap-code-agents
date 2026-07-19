/**
 * Report renderers (MD/CSV) — shared between the export API and the golden
 * test, so the exported structure is regression-gated. Pure formatting over
 * lib/report/data.ts: no LLM anywhere near the numbers.
 *
 * Section order (report restructure, identical on-screen and in MD):
 *   metadata → executive summary → run snapshot → retirement candidates →
 *   Tier 1 grouped by rule → Tier 2 grouped by object → Tier 3.
 * CSV: columns unchanged; rows follow the same order (data.findings is
 * already sorted Tier 1 by rule, Tier 2/3 by object).
 */
import { PRODUCT_NAME } from "../config";
import { isRepoUrl } from "../source-links";
import {
  DISPOSITION_LABELS,
  gradeDistributionLine,
  retirementStatement,
  type ReportData,
  type ReportFindingRow,
} from "./data";
import { computeQuadrants, QUADRANT_LABELS } from "./prioritization";

const CATEGORY_LABELS: Record<string, string> = {
  abap: "ABAP programs & classes",
  enhancement: "Enhancements",
  custom_table: "Custom tables",
  interface: "Interfaces",
};

export function categoryLabel(category: string | null): string {
  return CATEGORY_LABELS[category ?? ""] ?? category ?? "Uncategorized";
}

export { methodologyParagraphs, SIMPL_LIST_URL } from "./methodology";
import { methodologyParagraphs } from "./methodology";

function usageStatus(data: ReportData): string {
  if (!data.has_usage_data) return "none available";
  return data.simulated_usage ? "present — SIMULATED (synthetic usage data, deterministic model)" : "present";
}

function metadataPairs(data: ReportData, opts: { mdLinks?: boolean } = {}): [string, string][] {
  // provenance: repo URLs become links in Markdown (plain URLs elsewhere);
  // fixture markers ("fixtures", "abapgit-cache") stay plain text
  const source = opts.mdLinks && isRepoUrl(data.source) ? `<${data.source}>` : data.source;
  return [
    ["System", data.workspace],
    ["Source", source],
    ["Generated at", data.run ? new Date(data.run.finished_at).toISOString() : "no report run recorded"],
    ["Report run ID", data.run?.id ?? "n/a"],
    ["Objects analyzed", String(data.run?.objects_analyzed ?? data.headline.total_objects)],
    ["Parse success rate", data.headline.parse_rate],
    ["Usage data", usageStatus(data)],
    ["Risk grades", gradeDistributionLine(data)],
  ];
}

/** Stable grouping helper that preserves the incoming (already sorted) order. */
function groupBy<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const list = groups.get(k) ?? [];
    list.push(row);
    groups.set(k, list);
  }
  return groups;
}

function evidenceBlock(f: ReportFindingRow): string {
  if (!f.evidence) return "";
  const one = (file: string | null, line: number | null, evidence: string) => {
    const loc = `${file ?? "quote not located"}${line ? `:${line}` : ""}`;
    const quoted = evidence
      .split("\n")
      .map((l) => `> ${l}`)
      .join("\n");
    return `> \`${loc}\`\n>\n> \`\`\`abap\n${quoted}\n> \`\`\`\n\n`;
  };
  let out = one(f.evidence_file, f.evidence_line, f.evidence);
  // CO-08: merged root-cause findings list every citation
  for (const e of f.extra_evidence ?? []) {
    if (e.evidence) out += one(e.file, e.line, e.evidence);
  }
  return out;
}

function instanceLine(f: ReportFindingRow): string {
  const chips = [categoryLabel(f.category), ...(f.process_areas ?? [])].join(" · ");
  const loc = f.evidence_file ? ` — \`${f.evidence_file}:${f.evidence_line}\`` : "";
  return `**${f.object_name}** (${chips})${loc}\n\n${evidenceBlock(f)}`;
}

/** Tier 1 — grouped by rule: title, SAP Note, explanation and replacement
 *  stated once; beneath it the compact instances. */
function tier1Section(rows: ReportFindingRow[]): string | null {
  if (rows.length === 0) return null;
  const groups = groupBy(rows, (f) => f.rule_id ?? "(no rule)");
  const body = [...groups.entries()]
    .map(([ruleId, list]) => {
      const first = list[0];
      const note = first.sap_note
        ? ` — SAP Note ${first.sap_note} (https://me.sap.com/notes/${first.sap_note}), verified`
        : "";
      const header = `### ${first.rule_title ?? ruleId}${note} · ${list.length} finding${list.length === 1 ? "" : "s"}`;
      const simplItem = first.simplification_item
        ? `Simplification item: ${first.simplification_item}${first.verified_release ? ` (verified against the ${first.verified_release} documentation set)` : ""}\n\n`
        : "";
      const explanation = first.rule_description ? `${first.rule_description}\n\n` : "";
      // CO-07: the primary source, quoted verbatim with its page-anchored link
      const sourceQuote = first.source_excerpt
        ? `> Source (Simplification List, verbatim${first.excerpt_source_url ? `, ${first.excerpt_source_url}` : ""}):\n> "${first.source_excerpt}"\n\n`
        : "";
      // Tertiary link: SAP-authored public page only, kept as muted further reading
      const furtherReading = first.source_url ? `Further reading: ${first.source_url}\n\n` : "";
      const effort = first.remediation_effort
        ? `Remediation effort (seeded band): ${first.remediation_effort}${first.effort_rationale ? ` — ${first.effort_rationale}` : ""}\n\n`
        : "";
      const replacement = first.replacement ? `Replacement: ${first.replacement}\n\n` : "";
      return `${header}\n\n${simplItem}${explanation}${sourceQuote}${replacement}${effort}${furtherReading}${list.map(instanceLine).join("")}`;
    })
    .join("\n");
  return (
    `## Tier 1 — machine-verified by deterministic validators (${rows.length})\n\n` +
    `Grouped by incompatibility rule. Every finding below was confirmed by the rule's deterministic validator on the cited line.\n\n` +
    body
  );
}

/** Tier 2 — grouped by object: object header, findings as compact entries. */
function tier2Section(rows: ReportFindingRow[]): string | null {
  if (rows.length === 0) return null;
  const groups = groupBy(rows, (f) => f.object_name);
  const body = [...groups.entries()]
    .map(([objectName, list]) => {
      const first = list[0];
      const chips = [categoryLabel(first.category), ...(first.process_areas ?? [])].join(" · ");
      const entries = list
        .map(
          (f) =>
            `**${f.title}**${f.sap_note ? ` — SAP Note ${f.sap_note}` : ""}\n\n${f.detail}\n\n${evidenceBlock(f)}`
        )
        .join("");
      return `### ${objectName} (${chips})\n\n${entries}`;
    })
    .join("\n");
  return (
    `## Tier 2 — evidence-linked, needs expert review (${rows.length})\n\n` +
    `Grouped by object. Each citation was located verbatim in the stored source; the interpretation is not machine-verified.\n\n` +
    body
  );
}

function tier3Section(rows: ReportFindingRow[]): string | null {
  if (rows.length === 0) return null;
  const body = rows
    .map((f) => `### ${f.object_name} — ${f.title}\n\n${f.detail}\n\n${evidenceBlock(f)}`)
    .join("\n");
  return (
    `## Tier 3 — unverified observations from this run (${rows.length})\n\n` +
    `Transient by design: these citations could not be located verbatim in the stored source, so they are never counted in headline numbers and are not persisted across runs (Tiers 1–2 are stable and carried forward; Tier 3 is per-run scratch).\n\n` +
    body
  );
}

function runSnapshotSection(data: ReportData): string {
  const snap = data.snapshot;
  if (!snap) return `## Run snapshot\n\nNo report run yet — the snapshot freezes once a run finishes.`;
  const sim = snap.usage.simulated ? " — SIMULATED" : "";
  const usage =
    snap.usage.rows === 0
      ? "none available"
      : `${snap.usage.coverage_pct}% (${snap.usage.rows} of ${snap.total_objects} objects)${sim}`;
  const categories = snap.categories
    .map((c) => `${categoryLabel(c.category)}: ${c.n}`)
    .join(" · ");
  const retirement =
    snap.retirement_candidates === null ? "n/a — no usage data" : String(snap.retirement_candidates);
  return `## Run snapshot

Frozen when this run finished — every number computed by SQL, Tier 3 never counted.

| Metric | Value |
| --- | --- |
| Tier 1 findings (machine-verified) | ${snap.tiers["1"]} |
| Tier 2 findings (evidence-linked) | ${snap.tiers["2"]} |
| Affected objects (Tier 1+2) | ${snap.affected_objects} |
| Total objects | ${snap.total_objects} |
| Risk grades | ${gradeDistributionLine(data)} |
| Usage data coverage | ${usage} |
| Object categories | ${categories} |
| Retirement candidates${snap.usage.simulated ? " (simulated usage)" : ""} | ${retirement} |${
    data.findings_in_retirement && data.findings_in_retirement.tier1 + data.findings_in_retirement.tier2 > 0
      ? `\n| Findings in retirement candidates | ${data.findings_in_retirement.tier1} Tier-1 · ${data.findings_in_retirement.tier2} Tier-2 — leave scope if retired instead of fixed |`
      : ""
  }`;
}

/** CO-09 — the consultant's working table: one row per object. */
function inventorySection(data: ReportData): string | null {
  if (data.inventory.length === 0) return null;
  const sim = data.simulated_usage ? " (simulated)" : "";
  const rows = data.inventory
    .map((r) => {
      const usage =
        r.call_count_24m === null ? "—" : `${r.call_count_24m}${r.usage_simulated ? " (sim.)" : ""}`;
      const disposition = r.disposition ? DISPOSITION_LABELS[r.disposition] ?? r.disposition : "ungraded";
      return `| ${r.name} | ${r.object_type} | ${(r.process_areas ?? []).join("; ") || "—"} | ${r.grade ?? "—"} | ${r.tier1_n} | ${r.tier2_n} | ${usage} | ${r.inbound_refs} | ${disposition} |`;
    })
    .join("\n");
  return (
    `## Object inventory & disposition\n\n` +
    `One row per object. The disposition is deterministic: retirement candidates are retired regardless of grade (dead code is deleted, not fixed); otherwise grade D → Redesign, C → Adapt, B → Expert review, A → Keep. Usage${sim} and reference counts are the prioritization inputs.\n\n` +
    `| Object | Type | Process areas | Grade | Tier 1 | Tier 2 | Calls (24m) | Inbound refs | Disposition |\n` +
    `| --- | --- | --- | --- | --- | --- | --- | --- | --- |\n` +
    rows
  );
}

/** CO-09 — usage × risk quadrant. */
function prioritizationSection(data: ReportData): string | null {
  if (data.inventory.length === 0 || !data.run) return null;
  const q = computeQuadrants(data.inventory);
  const body = QUADRANT_LABELS.filter(({ key }) => q[key].length > 0)
    .map(({ key, label, hint }) => `| ${label} | ${hint} | ${q[key].join(", ")} |`)
    .join("\n");
  return (
    `## Prioritization (usage × risk)\n\n` +
    `Grade C/D = at least one machine-verified finding; usage from execution statistics${data.simulated_usage ? " (SIMULATED)" : ""}.\n\n` +
    `| Quadrant | Reading | Objects |\n| --- | --- | --- |\n${body}`
  );
}

function retirementSection(data: ReportData): string {
  const note = retirementStatement(data);
  const body = note
    ? note
    : `Objects with zero executions in 24 months and no inbound references from other objects.\n\n` +
      `| Object | Type | Calls (24m) | Last executed |\n| --- | --- | --- | --- |\n` +
      data.retirement
        .map(
          (r) =>
            `| ${r.name} | ${r.object_type} | ${r.call_count_24m}${r.simulated ? " (simulated)" : ""} | ${
              r.last_executed ? `${r.last_executed}${r.simulated ? " (simulated)" : ""}` : "—"
            } |`
        )
        .join("\n");
  return `## Retirement candidates (pure SQL)${data.retirement.length && data.simulated_usage ? " — SIMULATED usage data" : ""}\n\n${body}`;
}

export function renderMarkdown(data: ReportData): string {
  const byTier = (t: number) => data.findings.filter((f) => f.tier === t);

  const sections = [
    `## Executive summary\n\n${
      data.executive_summary ??
      "No report run yet — the executive summary is generated when a run finishes."
    }${data.recommended_actions ? `\n\n**${data.recommended_actions}**` : ""}`,
    runSnapshotSection(data),
    inventorySection(data),
    prioritizationSection(data),
    retirementSection(data),
    tier1Section(byTier(1)),
    tier2Section(byTier(2)),
    tier3Section(byTier(3)),
    `## Methodology & data provenance\n\n` +
      methodologyParagraphs(data)
        .map((p) => `**${p.heading}.** ${p.text}`)
        .join("\n\n"),
  ].filter(Boolean);

  return `# S/4HANA migration report — ${data.workspace}

Generated by ${PRODUCT_NAME}. All counts are computed by SQL; Tier 3 items are
unverified observations and are **excluded from headline numbers**.
${data.simulated_usage ? `\n> **Note:** usage statistics in this system are **SIMULATED** (synthetic usage data, deterministic model).\n` : ""}
## Report metadata

| Field | Value |
| --- | --- |
${metadataPairs(data, { mdLinks: true })
  .map(([k, v]) => `| ${k} | ${v} |`)
  .join("\n")}

${sections.join("\n\n")}
`;
}

/**
 * CO-09 — the CSV is a ready-to-use triage worklist: one header row (no
 * comment lines — imports clean into Excel/Power Query), one row per finding
 * carrying the object's grade, disposition and usage, and four empty triage
 * columns (status, assigned_to, decision, comment) for the review team to
 * fill in. System + run id are columns so multi-system workbooks stay
 * traceable.
 */
export const CSV_HEADER =
  "system,run_id,tier,object,object_type,grade,disposition,title,severity,remediation_effort," +
  "sap_note,simplification_item,process_areas,evidence_file,evidence_line,evidence,extra_locations," +
  "validator,validator_passed,replacement,detail,calls_24m,inbound_refs,status,assigned_to,decision,comment";

export function renderCsv(data: ReportData): string {
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const byObject = new Map(data.inventory.map((r) => [r.name, r]));
  const rows = data.findings.map((f) => {
    const inv = byObject.get(f.object_name);
    const extraLocations = (f.extra_evidence ?? [])
      .map((e) => `${e.file ?? "?"}:${e.line ?? "?"}`)
      .join("; ");
    return [
      data.workspace,
      data.run?.id ?? "",
      f.tier,
      f.object_name,
      f.object_type,
      inv?.grade ?? "",
      inv?.disposition ?? "",
      f.title,
      f.rule_severity ?? "",
      f.remediation_effort ?? "",
      f.sap_note,
      f.simplification_item ?? "",
      (f.process_areas ?? []).join("; "),
      f.evidence_file,
      f.evidence_line,
      f.evidence,
      extraLocations,
      f.validator,
      f.validator_passed,
      f.replacement,
      f.detail,
      inv?.call_count_24m != null ? `${inv.call_count_24m}${inv.usage_simulated ? " (simulated)" : ""}` : "",
      inv?.inbound_refs ?? "",
      "", // status — triage column, intentionally empty
      "", // assigned_to
      "", // decision
      "", // comment
    ]
      .map(esc)
      .join(",");
  });
  return [CSV_HEADER, ...rows].join("\n") + "\n";
}
