/**
 * PDF renderer for the report export — same data and section order as the
 * MD/CSV renderers (lib/report/render.ts): metadata → executive summary →
 * run snapshot → retirement candidates → Tier 1 by rule → Tier 2 by object
 * → Tier 3. Pure formatting over lib/report/data.ts; no LLM near numbers.
 * Built-in Helvetica/Courier only, so no font assets to bundle.
 */
import PDFDocument from "pdfkit";
import { PRODUCT_NAME } from "../config";
import {
  DISPOSITION_LABELS,
  gradeDistributionLine,
  retirementStatement,
  type ReportData,
  type ReportFindingRow,
} from "./data";
import { categoryLabel, methodologyParagraphs } from "./render";
import { computeQuadrants, QUADRANT_LABELS } from "./prioritization";

const INK = "#1B1817";
const MUTED = "#6E6660";
const FAINT = "#A49C95";
const ACCENT = "#CC420B";
const LINE = "#E8E2DB";

const MARGIN = 48;

type Doc = InstanceType<typeof PDFDocument>;

function pageWidth(doc: Doc): number {
  return doc.page.width - MARGIN * 2;
}

/** Manual page-break guard for content drawn outside the flowing-text APIs. */
function ensureRoom(doc: Doc, height: number) {
  if (doc.y + height > doc.page.height - MARGIN) doc.addPage();
}

function h2(doc: Doc, text: string) {
  ensureRoom(doc, 60);
  doc.moveDown(1.2);
  doc.font("Helvetica-Bold").fontSize(13).fillColor(INK).text(text);
  const y = doc.y + 3;
  doc.moveTo(MARGIN, y).lineTo(MARGIN + pageWidth(doc), y).lineWidth(0.7).strokeColor(LINE).stroke();
  doc.y = y + 8;
}

function h3(doc: Doc, text: string, note?: string) {
  ensureRoom(doc, 48);
  doc.moveDown(0.8);
  doc.font("Helvetica-Bold").fontSize(10.5).fillColor(INK).text(text);
  if (note) doc.font("Helvetica").fontSize(8.5).fillColor(FAINT).text(note);
  doc.moveDown(0.3);
}

function para(doc: Doc, text: string, opts: { color?: string; size?: number; indent?: number } = {}) {
  doc
    .font("Helvetica")
    .fontSize(opts.size ?? 9.5)
    .fillColor(opts.color ?? INK)
    .text(text, MARGIN + (opts.indent ?? 0), doc.y, { width: pageWidth(doc) - (opts.indent ?? 0) });
}

function keyValueRows(doc: Doc, pairs: [string, string][]) {
  const labelW = 150;
  for (const [k, v] of pairs) {
    ensureRoom(doc, 16);
    const y = doc.y;
    doc.font("Helvetica").fontSize(9).fillColor(MUTED).text(k, MARGIN, y, { width: labelW });
    doc.font("Helvetica").fontSize(9).fillColor(INK).text(v, MARGIN + labelW + 8, y, { width: pageWidth(doc) - labelW - 8 });
    doc.y = doc.y + 3;
    doc.x = MARGIN;
  }
}

/** Evidence citation + monospace quote, indented; wraps and paginates. */
function evidence(doc: Doc, f: ReportFindingRow) {
  if (!f.evidence) return;
  const one = (file: string | null, line: number | null, text: string) => {
    const loc = `${file ?? "quote not located"}${line ? `:${line}` : ""}`;
    ensureRoom(doc, 30);
    doc.font("Courier").fontSize(7.5).fillColor(FAINT).text(loc, MARGIN + 14, doc.y, { width: pageWidth(doc) - 14 });
    doc.moveDown(0.2);
    doc.font("Courier").fontSize(7.5).fillColor(MUTED).text(text, MARGIN + 14, doc.y, { width: pageWidth(doc) - 14 });
    doc.x = MARGIN;
    doc.moveDown(0.6);
  };
  one(f.evidence_file, f.evidence_line, f.evidence);
  // CO-08: merged root-cause findings list every citation
  for (const e of f.extra_evidence ?? []) {
    if (e.evidence) one(e.file, e.line, e.evidence);
  }
}

function simpleTable(doc: Doc, headers: string[], widths: number[], rows: string[][]) {
  const xs = widths.reduce<number[]>((acc, w, i) => [...acc, (acc[i] ?? MARGIN) + w], [MARGIN]);
  const drawRow = (cells: string[], bold: boolean) => {
    ensureRoom(doc, 18);
    const y = doc.y;
    cells.forEach((c, i) => {
      doc
        .font(bold ? "Helvetica-Bold" : "Helvetica")
        .fontSize(8.5)
        .fillColor(bold ? MUTED : INK)
        .text(c, xs[i], y, { width: widths[i] - 8 });
    });
    doc.y = doc.y + 4;
    doc.x = MARGIN;
    doc.moveTo(MARGIN, doc.y - 2).lineTo(MARGIN + widths.reduce((a, b) => a + b, 0), doc.y - 2).lineWidth(0.4).strokeColor(LINE).stroke();
  };
  drawRow(headers, true);
  rows.forEach((r) => drawRow(r, false));
}

function usageStatus(data: ReportData): string {
  if (!data.has_usage_data) return "none available";
  return data.simulated_usage ? "present — SIMULATED (synthetic usage data, deterministic model)" : "present";
}

export function renderPdf(data: ReportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
      bufferPages: true,
      info: { Title: `S/4HANA migration report — ${data.workspace}`, Author: PRODUCT_NAME },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const byTier = (t: number) => data.findings.filter((f) => f.tier === t);

    // ---- title ----
    doc.font("Helvetica-Bold").fontSize(19).fillColor(INK).text("S/4HANA migration report");
    doc.font("Courier-Bold").fontSize(12).fillColor(ACCENT).text(data.workspace);
    doc.moveDown(0.4);
    para(
      doc,
      `Generated by ${PRODUCT_NAME}. All counts are computed by SQL; Tier 3 items are unverified observations and are excluded from headline numbers.`,
      { color: MUTED, size: 8.5 }
    );
    if (data.simulated_usage) {
      doc.moveDown(0.3);
      para(doc, "Note: usage statistics in this system are SIMULATED (synthetic usage data, deterministic model).", {
        color: ACCENT,
        size: 8.5,
      });
    }

    // ---- metadata ----
    h2(doc, "Report metadata");
    keyValueRows(doc, [
      ["System", data.workspace],
      ["Source", data.source],
      ["Generated at", data.run ? new Date(data.run.finished_at).toISOString() : "no report run recorded"],
      ["Report run ID", data.run?.id ?? "n/a"],
      ["Objects analyzed", String(data.run?.objects_analyzed ?? data.headline.total_objects)],
      ["Parse success rate", data.headline.parse_rate],
      ["Usage data", usageStatus(data)],
      ["Risk grades", gradeDistributionLine(data)],
    ]);

    // ---- executive summary ----
    h2(doc, "Executive summary");
    para(doc, data.executive_summary ?? "No report run yet — the executive summary is generated when a run finishes.");
    if (data.recommended_actions) {
      doc.moveDown(0.4);
      doc.font("Helvetica-Bold").fontSize(9.5).fillColor(INK).text(data.recommended_actions, MARGIN, doc.y, { width: pageWidth(doc) });
    }

    // ---- run snapshot ----
    h2(doc, "Run snapshot");
    const snap = data.snapshot;
    if (!snap) {
      para(doc, "No report run yet — the snapshot freezes once a run finishes.", { color: MUTED });
    } else {
      para(doc, "Frozen when this run finished — every number computed by SQL, Tier 3 never counted.", {
        color: MUTED,
        size: 8.5,
      });
      doc.moveDown(0.5);
      const sim = snap.usage.simulated ? " — SIMULATED" : "";
      keyValueRows(doc, [
        ["Tier 1 findings (machine-verified)", String(snap.tiers["1"])],
        ["Tier 2 findings (evidence-linked)", String(snap.tiers["2"])],
        ["Affected objects (Tier 1+2)", String(snap.affected_objects)],
        ["Total objects", String(snap.total_objects)],
        ["Risk grades", gradeDistributionLine(data)],
        [
          "Usage data coverage",
          snap.usage.rows === 0
            ? "none available"
            : `${snap.usage.coverage_pct}% (${snap.usage.rows} of ${snap.total_objects} objects)${sim}`,
        ],
        ["Object categories", snap.categories.map((c) => `${categoryLabel(c.category)}: ${c.n}`).join(" · ")],
        [
          `Retirement candidates${snap.usage.simulated ? " (simulated usage)" : ""}`,
          snap.retirement_candidates === null ? "n/a — no usage data" : String(snap.retirement_candidates),
        ],
        ...(data.findings_in_retirement && data.findings_in_retirement.tier1 + data.findings_in_retirement.tier2 > 0
          ? ([[
              "Findings in retirement candidates",
              `${data.findings_in_retirement.tier1} Tier-1 · ${data.findings_in_retirement.tier2} Tier-2 — leave scope if retired instead of fixed`,
            ]] as [string, string][])
          : []),
      ]);
    }

    // ---- CO-09: object inventory & disposition ----
    if (data.inventory.length > 0) {
      h2(doc, "Object inventory & disposition");
      para(
        doc,
        "One row per object. The disposition is deterministic: retirement candidates are retired regardless of grade (dead code is deleted, not fixed); otherwise grade D → Redesign, C → Adapt, B → Expert review, A → Keep.",
        { color: MUTED, size: 8.5 }
      );
      doc.moveDown(0.5);
      simpleTable(
        doc,
        ["Object", "Type", "Grade", "T1", "T2", "Calls (24m)", "Refs", "Disposition"],
        [150, 36, 34, 24, 24, 66, 30, 135],
        data.inventory.map((r) => [
          r.name,
          r.object_type,
          r.grade ?? "—",
          String(r.tier1_n),
          String(r.tier2_n),
          r.call_count_24m === null ? "—" : `${r.call_count_24m}${r.usage_simulated ? " (sim.)" : ""}`,
          String(r.inbound_refs),
          r.disposition ? DISPOSITION_LABELS[r.disposition] ?? r.disposition : "ungraded",
        ])
      );
    }

    // ---- CO-09: prioritization quadrant ----
    if (data.inventory.length > 0 && data.run) {
      h2(doc, `Prioritization (usage × risk)${data.simulated_usage ? " — usage is SIMULATED" : ""}`);
      const q = computeQuadrants(data.inventory);
      for (const { key, label, hint } of QUADRANT_LABELS) {
        if (q[key].length === 0) continue;
        ensureRoom(doc, 26);
        doc.font("Helvetica-Bold").fontSize(9).fillColor(INK).text(`${label} `, { continued: true });
        doc.font("Helvetica").fontSize(8.5).fillColor(MUTED).text(`(${hint})`);
        doc.font("Courier").fontSize(8).fillColor(INK).text(q[key].join(", "), MARGIN + 14, doc.y, { width: pageWidth(doc) - 14 });
        doc.x = MARGIN;
        doc.moveDown(0.4);
      }
    }

    // ---- retirement candidates ----
    h2(doc, `Retirement candidates (pure SQL)${data.retirement.length && data.simulated_usage ? " — SIMULATED usage data" : ""}`);
    const note = retirementStatement(data);
    if (note) {
      para(doc, note, { color: MUTED });
    } else {
      para(doc, "Objects with zero executions in 24 months and no inbound references from other objects.", {
        color: MUTED,
        size: 8.5,
      });
      doc.moveDown(0.5);
      simpleTable(
        doc,
        ["Object", "Type", "Calls (24m)", "Last executed"],
        [200, 80, 100, 119],
        data.retirement.map((r) => [
          r.name,
          r.object_type,
          `${r.call_count_24m}${r.simulated ? " (sim.)" : ""}`,
          r.last_executed ? `${r.last_executed}${r.simulated ? " (sim.)" : ""}` : "—",
        ])
      );
    }

    // ---- Tier 1 grouped by rule ----
    const t1 = byTier(1);
    if (t1.length > 0) {
      h2(doc, `Tier 1 — machine-verified by deterministic validators (${t1.length})`);
      para(
        doc,
        "Grouped by incompatibility rule. Every finding below was confirmed by the rule's deterministic validator on the cited line.",
        { color: MUTED, size: 8.5 }
      );
      const groups = new Map<string, ReportFindingRow[]>();
      for (const f of t1) {
        const k = f.rule_id ?? "(no rule)";
        groups.set(k, [...(groups.get(k) ?? []), f]);
      }
      for (const [ruleId, list] of groups) {
        const first = list[0];
        const noteLine = [
          first.sap_note ? `SAP Note ${first.sap_note} (https://me.sap.com/notes/${first.sap_note}), verified` : null,
          first.simplification_item ?? null,
        ]
          .filter(Boolean)
          .join(" · ");
        h3(
          doc,
          `${first.rule_title ?? ruleId} · ${list.length} finding${list.length === 1 ? "" : "s"}`,
          noteLine || undefined
        );
        if (first.rule_description) para(doc, first.rule_description, { size: 9 });
        // CO-07: primary source, quoted verbatim with the page-anchored link
        if (first.source_excerpt) {
          doc.moveDown(0.3);
          para(doc, `"${first.source_excerpt}"`, { size: 8.5, color: MUTED, indent: 14 });
          para(
            doc,
            `— Simplification List for SAP S/4HANA 2023, verbatim${first.excerpt_source_url ? ` · ${first.excerpt_source_url}` : ""}`,
            { size: 7.5, color: FAINT, indent: 14 }
          );
        }
        if (first.replacement) {
          doc.moveDown(0.2);
          para(doc, `Replacement: ${first.replacement}`, { size: 9, color: ACCENT });
        }
        if (first.remediation_effort) {
          doc.moveDown(0.15);
          para(doc, `Remediation effort (seeded band): ${first.remediation_effort}${first.effort_rationale ? ` — ${first.effort_rationale}` : ""}`, {
            size: 8.5,
            color: MUTED,
          });
        }
        if (first.source_url) {
          doc.moveDown(0.15);
          para(doc, `Further reading: ${first.source_url}`, { size: 7.5, color: FAINT });
        }
        doc.moveDown(0.4);
        for (const f of list) {
          ensureRoom(doc, 30);
          const chips = [categoryLabel(f.category), ...(f.process_areas ?? [])].join(" · ");
          doc.font("Helvetica-Bold").fontSize(9).fillColor(INK).text(f.object_name, { continued: true });
          doc.font("Helvetica").fontSize(8.5).fillColor(MUTED).text(`  (${chips})`);
          doc.moveDown(0.15);
          evidence(doc, f);
        }
      }
    }

    // ---- Tier 2 grouped by object ----
    const t2 = byTier(2);
    if (t2.length > 0) {
      h2(doc, `Tier 2 — evidence-linked, needs expert review (${t2.length})`);
      para(
        doc,
        "Grouped by object. Each citation was located verbatim in the stored source; the interpretation is not machine-verified.",
        { color: MUTED, size: 8.5 }
      );
      const groups = new Map<string, ReportFindingRow[]>();
      for (const f of t2) groups.set(f.object_name, [...(groups.get(f.object_name) ?? []), f]);
      for (const [objectName, list] of groups) {
        const first = list[0];
        const chips = [categoryLabel(first.category), ...(first.process_areas ?? [])].join(" · ");
        h3(doc, `${objectName} (${chips})`);
        for (const f of list) {
          ensureRoom(doc, 30);
          doc
            .font("Helvetica-Bold")
            .fontSize(9)
            .fillColor(INK)
            .text(`${f.title}${f.sap_note ? ` — SAP Note ${f.sap_note}` : ""}`);
          doc.moveDown(0.15);
          para(doc, f.detail, { size: 9 });
          doc.moveDown(0.2);
          evidence(doc, f);
        }
      }
    }

    // ---- Tier 3 ----
    const t3 = byTier(3);
    if (t3.length > 0) {
      h2(doc, `Tier 3 — unverified observations from this run (${t3.length})`);
      para(
        doc,
        "Transient by design: these citations could not be located verbatim in the stored source, so they are never counted in headline numbers and are not persisted across runs (Tiers 1–2 are stable and carried forward; Tier 3 is per-run scratch).",
        { color: MUTED, size: 8.5 }
      );
      for (const f of t3) {
        h3(doc, `${f.object_name} — ${f.title}`);
        para(doc, f.detail, { size: 9 });
        doc.moveDown(0.2);
        evidence(doc, f);
      }
    }

    // ---- methodology & data provenance ----
    h2(doc, "Methodology & data provenance");
    for (const p of methodologyParagraphs(data)) {
      ensureRoom(doc, 40);
      doc.font("Helvetica-Bold").fontSize(9).fillColor(INK).text(`${p.heading}. `, { continued: true });
      doc.font("Helvetica").fontSize(9).fillColor(INK).text(p.text);
      doc.moveDown(0.4);
    }

    // ---- footer: page numbers ----
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc
        .font("Helvetica")
        .fontSize(7.5)
        .fillColor(FAINT)
        .text(`${PRODUCT_NAME} · ${data.workspace} · page ${i + 1} of ${range.count}`, MARGIN, doc.page.height - 34, {
          width: pageWidth(doc),
          align: "center",
        });
    }

    doc.end();
  });
}
