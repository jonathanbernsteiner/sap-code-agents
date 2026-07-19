"use client";

/**
 * Migration Report tab (report restructure). Section order:
 *   executive summary → run snapshot (frozen per run) → retirement
 *   candidates → Tier 1 grouped by rule → Tier 2 grouped by object →
 *   Tier 3 collapsed → findings register (flat, mirrors the CSV export) →
 *   run history.
 * The MD/CSV exports (lib/report/render.ts) follow the same order.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import Card from "../../../../../components/ui/Card";
import DataTable from "../../../../../components/ui/DataTable";
import GradeBar from "../../../../../components/ui/GradeBar";
import PipelineStages, { type StageView } from "../../../../../components/PipelineStages";
import { buildRepoFileUrl, isRepoUrl, repoBaseUrl, repoDisplayName } from "../../../../../lib/source-links";
import { methodologyParagraphs } from "../../../../../lib/report/methodology";
import { computeQuadrants, QUADRANT_LABELS } from "../../../../../lib/report/prioritization";

interface Finding {
  object_name: string;
  object_type: string;
  category: string | null;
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
  rule_title: string | null;
  rule_description: string | null;
  rule_severity: string | null;
  remediation_effort: string | null;
  effort_rationale: string | null;
  verified_release: string | null;
  source_excerpt: string | null;
  excerpt_source_url: string | null;
  process_areas: string[] | null;
  extra_evidence: { file: string | null; line: number | null; evidence: string | null }[] | null;
}

interface RunSnapshot {
  total_objects: number;
  parse_ok: number;
  tiers: { "1": number; "2": number; "3": number };
  affected_objects: number;
  grades: Record<string, number>;
  usage: { rows: number; coverage_pct: number; simulated: boolean };
  categories: { category: string | null; n: number }[];
  retirement_candidates: number | null;
}

interface HistoryEntry {
  id: string;
  stage: string;
  started_at: string;
  finished_at: string | null;
  objects_analyzed: number | null;
  error: string | null;
  tier1: number | null;
  tier2: number | null;
  retirement: number | null;
}

interface RunStatus {
  run: {
    id: string;
    stage: "queued" | "analyzing" | "validating" | "rendering" | "done" | "failed";
    failed_stage: string | null;
    objects_analyzed: number | null;
    objects_done: number;
    analyze_total: number | null;
    error: string | null;
  } | null;
  tiers?: Record<string, number>;
  history?: HistoryEntry[];
}

interface ReportData {
  workspace: string;
  source: string;
  source_branch: string | null;
  kind: string;
  simulated_usage: boolean;
  has_usage_data: boolean;
  run: { id: string; finished_at: string; objects_analyzed: number | null } | null;
  executive_summary: string | null;
  snapshot: RunSnapshot | null;
  grades: { A: number; B: number; C: number; D: number } | null;
  headline: {
    tier1: number;
    tier2: number;
    tier3: number;
    affected_objects: number;
    total_objects: number;
    parse_rate: string;
  };
  findings: Finding[];
  retirement: { name: string; object_type: string; call_count_24m: string; last_executed: string | null; simulated: boolean }[];
  inventory: InventoryRow[];
  findings_in_retirement: { tier1: number; tier2: number } | null;
  recommended_actions: string | null;
  suppressed?: Finding[];
}

interface InventoryRow {
  name: string;
  object_type: string;
  category: string | null;
  process_areas: string[] | null;
  grade: string | null;
  disposition: string | null;
  is_retirement_candidate: boolean;
  tier1_n: number;
  tier2_n: number;
  call_count_24m: string | null;
  usage_simulated: boolean | null;
  inbound_refs: number;
}

const DISPOSITION_STYLES: Record<string, { label: string; color: string; backgroundColor: string }> = {
  retire: { label: "Retire", color: "#CC420B", backgroundColor: "#FCEDE4" },
  redesign: { label: "Redesign", color: "#CC420B", backgroundColor: "#FCEDE4" },
  adapt: { label: "Adapt", color: "#6E6660", backgroundColor: "#F0EDE8" },
  review: { label: "Expert review", color: "#6E6660", backgroundColor: "#F0EDE8" },
  keep: { label: "Keep", color: "#A49C95", backgroundColor: "#FAF8F5" },
};

const ACTIVE_STAGES = ["queued", "analyzing", "validating", "rendering"];

const CATEGORY_LABELS: Record<string, string> = {
  abap: "ABAP programs & classes",
  enhancement: "Enhancements",
  custom_table: "Custom tables",
  interface: "Interfaces",
};
const categoryLabel = (c: string | null) => CATEGORY_LABELS[c ?? ""] ?? c ?? "Uncategorized";

export default function ReportTab() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const selected = decodeURIComponent(params.id);
  const [data, setData] = useState<ReportData | null>(null);
  const [runStatus, setRunStatus] = useState<RunStatus | null>(null);
  const [showTier3, setShowTier3] = useState(false);
  const [showSuppressed, setShowSuppressed] = useState(false);
  const [debug, setDebug] = useState(false);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const wsPath = (tab: string, qs = "") => `/w/${encodeURIComponent(selected)}/${tab}${qs}`;

  useEffect(() => {
    setDebug(new URLSearchParams(window.location.search).get("debug") === "1");
  }, []);

  // Guards against a slow response for a previously selected system painting
  // over the current one (fast switches), and swallows network errors.
  const loadSeq = useRef(0);
  const loadReport = useCallback(() => {
    if (!selected) return;
    const seq = ++loadSeq.current;
    fetch(`/api/report?workspace=${encodeURIComponent(selected)}${debug ? "&debug=1" : ""}`)
      .then((r) => r.json())
      .then((d) => {
        if (seq === loadSeq.current) setData(d);
      })
      .catch(() => {});
  }, [selected, debug]);

  const [pollNonce, setPollNonce] = useState(0);
  const [runError, setRunError] = useState<string | null>(null);

  // CO-06 — poll the latest run's pipeline stage while it is active; when it
  // finishes, reload the report below it. startRun() bumps pollNonce to
  // restart this effect after triggering a run.
  useEffect(() => {
    if (!selected) return;
    let stopped = false;
    let wasActive = false;
    async function poll() {
      if (stopped) return;
      try {
        const res = await fetch(`/api/report/run?workspace=${encodeURIComponent(selected)}`);
        const status: RunStatus = await res.json();
        if (stopped) return;
        setRunStatus(status);
        const active = !!status.run && ACTIVE_STAGES.includes(status.run.stage);
        if (wasActive && status.run?.stage === "done") loadReport();
        wasActive = active;
        if (active) pollTimer.current = setTimeout(poll, 1500);
      } catch {
        pollTimer.current = setTimeout(poll, 3000);
      }
    }
    poll();
    return () => {
      stopped = true;
      if (pollTimer.current) clearTimeout(pollTimer.current);
    };
  }, [selected, loadReport, pollNonce]);

  useEffect(() => {
    if (!selected) return;
    setData(null);
    setRunStatus(null);
    setRunError(null);
    loadReport();
  }, [selected, debug, loadReport]);

  const startRun = async () => {
    if (!selected) return;
    setRunError(null);
    const res = await fetch("/api/report/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workspace: selected }),
    });
    if (res.status === 202 || res.status === 409) {
      setPollNonce((n) => n + 1); // restart the polling effect
    } else {
      const body = await res.json().catch(() => ({}));
      setRunError(body.error ?? "could not start the report run");
    }
  };

  const tiered = (t: number) => (data?.findings ?? []).filter((f) => f.tier === t);
  const runActive = !!runStatus?.run && ACTIVE_STAGES.includes(runStatus.run.stage);
  const showPipeline = !!runStatus?.run && (runActive || runStatus.run.stage === "failed");
  const snap = data?.snapshot ?? null;
  // file:line citations deep-link into the repo for ingested systems only —
  // fixture systems have no public file URLs
  const fileUrl = useCallback(
    (path: string | null, line?: number | null): string | null =>
      data?.kind === "ingested" && path ? buildRepoFileUrl(data.source, data.source_branch, path, line) : null,
    [data?.kind, data?.source, data?.source_branch]
  );

  return (
    <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
      {/* actions */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>S/4HANA migration report</h2>
        <div className="print:hidden" style={{ display: "flex", gap: 8 }}>
          {data && data.kind !== "example" && (
            <button
              onClick={startRun}
              disabled={runActive}
              style={{ fontSize: 13, fontWeight: 600, color: "#FFFFFF", backgroundColor: runActive ? "#A49C95" : "#F04E0D", border: "none", borderRadius: 8, padding: "8px 14px", cursor: runActive ? "default" : "pointer", fontFamily: "inherit" }}
            >
              {runActive ? "Report running…" : data.run ? "Re-run report" : "Run migration report"}
            </button>
          )}
          {/* CO-09 button hierarchy: PDF (steering committee) primary, CSV
              (the triage worklist) secondary, Markdown last. Server-rendered
              PDF (lib/report/pdf.ts) downloads directly, no print dialog. */}
          <a
            href={`/api/report/export?workspace=${encodeURIComponent(selected)}&format=pdf`}
            style={{ fontSize: 13, fontWeight: 600, color: "#FFFFFF", backgroundColor: "#F04E0D", borderRadius: 8, padding: "8px 14px", textDecoration: "none" }}
          >
            Export PDF
          </a>
          <a
            href={`/api/report/export?workspace=${encodeURIComponent(selected)}&format=csv`}
            style={{ fontSize: 13, fontWeight: 600, color: "#1B1817", backgroundColor: "#FFFFFF", border: "1px solid #E8E2DB", borderRadius: 8, padding: "8px 14px", textDecoration: "none" }}
          >
            Export CSV
          </a>
          <a
            href={`/api/report/export?workspace=${encodeURIComponent(selected)}&format=md`}
            style={{ fontSize: 13, fontWeight: 600, color: "#1B1817", backgroundColor: "#FFFFFF", border: "1px solid #E8E2DB", borderRadius: 8, padding: "8px 14px", textDecoration: "none" }}
          >
            Export Markdown
          </a>
        </div>
      </div>

      {runError && (
        <div className="print:hidden" style={{ fontSize: 13, color: "#CC420B", backgroundColor: "#FCEDE4", border: "1px solid #F6D9CB", borderRadius: 8, padding: "10px 12px" }}>
          {runError}
        </div>
      )}

      {/* CO-06 — live pipeline while a run is active; a failed run keeps its
          failing stage + error visible */}
      {showPipeline && runStatus?.run && (
        <Card className="print:hidden">
          <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>Report pipeline</h3>
          <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 12 }}>
            {runStatus.run.stage === "queued"
              ? "Starting…"
              : runStatus.run.stage === "failed"
                ? "The last report run failed."
                : "Generating the migration report — this page updates live."}
          </p>
          <PipelineStages stages={reportStages(runStatus)} />
        </Card>
      )}

      {!data && <Card><p style={{ fontSize: 14, color: "#A49C95" }}>Loading…</p></Card>}

      {data && !data.run && (
        <Card>
          <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>No report run yet</h3>
          <p style={{ fontSize: 13, color: "#6E6660" }}>
            {data.kind === "example"
              ? "Example systems are refreshed by the operator via `npm run report`."
              : "Use “Run migration report” to analyze this system."}
          </p>
        </Card>
      )}

      {data && (
        <>
          {/* 1 — executive summary */}
          {data.run && (
            <Card>
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Executive summary</h3>
              <p style={{ fontSize: 14, color: "#1B1817", lineHeight: 1.6, margin: 0 }}>
                {data.executive_summary}
              </p>
              {data.recommended_actions && (
                <p style={{ fontSize: 13.5, fontWeight: 600, color: "#1B1817", lineHeight: 1.6, marginTop: 10, marginBottom: 0 }}>
                  {data.recommended_actions}
                </p>
              )}
              <p style={{ fontSize: 11, color: "#A49C95", marginTop: 10, marginBottom: 0 }}>
                Generated prose (traced LLM call) — every number is injected from SQL and checked against
                the run snapshot; a summary that invents numbers is rejected and replaced deterministically.
                The recommended next steps line is a deterministic template over the disposition counts.
              </p>
            </Card>
          )}

          {/* 2 — run snapshot (frozen per run) */}
          {data.run && snap && (
            <Card>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 2 }}>
                <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>Run snapshot</h3>
                <span style={{ fontSize: 11, color: "#A49C95", fontFamily: "JetBrains Mono, monospace" }}>
                  run {data.run.id.slice(0, 8)} · {String(data.run.finished_at).slice(0, 16).replace("T", " ")}
                </span>
              </div>
              <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 14 }}>
                The headline numbers of this analysis run, frozen when it finished. Every number is
                computed directly from the database; unverified observations (Tier 3) are never counted.
                Source:{" "}
                {isRepoUrl(data.source) ? (
                  <a
                    href={repoBaseUrl(data.source)}
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: "#6E6660", textDecoration: "none", borderBottom: "1px dotted #A49C95" }}
                  >
                    {repoDisplayName(data.source)} ↗
                  </a>
                ) : (
                  <span style={{ fontFamily: "JetBrains Mono, monospace" }}>{data.source}</span>
                )}{" "}
                · {data.run.objects_analyzed ?? snap.total_objects} objects analyzed · parse success {data.headline.parse_rate}
              </p>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginBottom: 16 }}>
                <Stat label="Tier 1 (machine-verified)" value={snap.tiers["1"]} accent hint="Incompatibilities confirmed by deterministic checks — these will break in S/4HANA." />
                <Stat label="Tier 2 (evidence-linked)" value={snap.tiers["2"]} hint="Suspected issues with cited code evidence; an expert should confirm them." />
                <Stat label="Affected objects" value={snap.affected_objects} hint="Objects with at least one Tier-1 or Tier-2 finding." />
                <Stat
                  label="Retirement candidates"
                  value={snap.retirement_candidates === null ? "n/a" : snap.retirement_candidates}
                  hint="Unused objects you could delete instead of migrating."
                />
              </div>

              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: "#6E6660", marginBottom: 8 }}>
                  Migration risk grades
                </div>
                <GradeBar
                  grades={{ ...snap.grades, Ungraded: snap.grades.Ungraded ?? 0 }}
                  onClick={(g) => router.push(wsPath("objects", `?grade=${encodeURIComponent(g)}`))}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: "#6E6660", marginBottom: 6 }}>
                    Usage data coverage
                  </div>
                  {snap.usage.rows === 0 ? (
                    <p style={{ fontSize: 13, color: "#6E6660", margin: 0 }}>No usage data available.</p>
                  ) : (
                    <div style={{ fontSize: 18, fontWeight: 600, color: "#1B1817" }}>
                      {snap.usage.coverage_pct}%
                      <span style={{ fontSize: 12, fontWeight: 400, color: "#6E6660", marginLeft: 8 }}>
                        {snap.usage.rows} of {snap.total_objects} objects
                      </span>
                      {snap.usage.simulated && (
                        <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 600, color: "#CC420B", backgroundColor: "#FCEDE4", borderRadius: 6, padding: "2px 8px", verticalAlign: "middle" }}>
                          SIMULATED
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: "#6E6660", marginBottom: 6 }}>
                    Object categories
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    {snap.categories.map((c) => (
                      <div key={c.category ?? "none"} style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                        <span style={{ color: "#6E6660" }}>{categoryLabel(c.category)}</span>
                        <span style={{ fontWeight: 600 }}>{Number(c.n).toLocaleString("en-US")}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* CO-09 — object inventory & disposition: the working table */}
          {data.run && data.inventory.length > 0 && (
            <Card>
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>Object inventory &amp; disposition</h3>
              <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 12 }}>
                One row per object. The disposition is deterministic: retirement
                candidates are retired regardless of grade (dead code is deleted, not fixed); otherwise
                grade D → Redesign, C → Adapt, B → Expert review, A → Keep.
                {data.findings_in_retirement && data.findings_in_retirement.tier1 + data.findings_in_retirement.tier2 > 0 && (
                  <>
                    {" "}
                    <span style={{ color: "#CC420B", fontWeight: 600 }}>
                      {data.findings_in_retirement.tier1} Tier-1 and {data.findings_in_retirement.tier2} Tier-2 findings sit in
                      retirement candidates — they leave the scope by deletion, not by fixing.
                    </span>
                  </>
                )}
              </p>
              <DataTable
                rows={data.inventory}
                rowKey={(r) => r.name}
                columns={[
                  {
                    header: "Object",
                    render: (r) => (
                      <span style={{ fontFamily: "JetBrains Mono, monospace", fontWeight: 600 }}>
                        <ObjectLink name={r.name} wsPath={wsPath} />
                      </span>
                    ),
                  },
                  { header: "Type", render: (r) => r.object_type, nowrap: true },
                  { header: "Grade", render: (r) => r.grade ?? "—", nowrap: true },
                  { header: "Tier 1", render: (r) => String(r.tier1_n), nowrap: true },
                  { header: "Tier 2", render: (r) => String(r.tier2_n), nowrap: true },
                  {
                    header: "Calls (24m)",
                    render: (r) =>
                      r.call_count_24m === null ? "—" : `${Number(r.call_count_24m).toLocaleString("en-US")}${r.usage_simulated ? " (sim.)" : ""}`,
                    nowrap: true,
                  },
                  { header: "Inbound refs", render: (r) => String(r.inbound_refs), nowrap: true },
                  {
                    header: "Disposition",
                    render: (r) => {
                      const s = r.disposition ? DISPOSITION_STYLES[r.disposition] : null;
                      return s ? (
                        <span style={{ fontSize: 11, fontWeight: 600, color: s.color, backgroundColor: s.backgroundColor, borderRadius: 6, padding: "2px 8px", whiteSpace: "nowrap" }}>
                          {s.label}
                        </span>
                      ) : (
                        <span style={{ color: "#A49C95" }}>ungraded</span>
                      );
                    },
                    nowrap: true,
                  },
                ]}
              />
            </Card>
          )}

          {/* CO-09 — prioritization quadrant */}
          {data.run && data.inventory.length > 0 && (
            <Card>
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>
                Prioritization (usage × risk)
                {data.simulated_usage && (
                  <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 600, color: "#CC420B", backgroundColor: "#FCEDE4", borderRadius: 6, padding: "2px 8px" }}>
                    SIMULATED USAGE DATA
                  </span>
                )}
              </h3>
              <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 12 }}>
                Usage × risk: grade C/D = at least one machine-verified finding; usage from execution
                statistics.
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                {(() => {
                  const q = computeQuadrants(data.inventory);
                  return QUADRANT_LABELS.filter(({ key }) => q[key].length > 0).map(({ key, label, hint }) => (
                    <div
                      key={key}
                      style={{
                        border: `1px solid ${key === "fixFirst" ? "#F04E0D" : "#E8E2DB"}`,
                        backgroundColor: key === "fixFirst" ? "#FCEDE4" : "#FFFFFF",
                        borderRadius: 8,
                        padding: "10px 12px",
                      }}
                    >
                      <div style={{ fontSize: 12.5, fontWeight: 600, color: key === "fixFirst" ? "#CC420B" : "#1B1817" }}>{label}</div>
                      <div style={{ fontSize: 11, color: "#A49C95", marginBottom: 6 }}>{hint}</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                        {q[key].map((name) => (
                          <span key={name} style={{ fontSize: 11.5, fontFamily: "JetBrains Mono, monospace" }}>
                            <ObjectLink name={name} wsPath={wsPath} />
                          </span>
                        ))}
                      </div>
                    </div>
                  ));
                })()}
              </div>
            </Card>
          )}

          {/* 3 — retirement candidates */}
          <Card>
            <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>
              Retirement candidates
              {data.simulated_usage && (
                <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 600, color: "#CC420B", backgroundColor: "#FCEDE4", borderRadius: 6, padding: "2px 8px" }}>
                  SIMULATED USAGE DATA
                </span>
              )}
            </h3>
            <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 12 }}>
              Objects nothing calls and that never ran in the last 24 months — likely safe to retire
              instead of migrating. Determined purely from usage statistics and reference counts.
            </p>
            {!data.has_usage_data ? (
              <p style={{ fontSize: 13, color: "#6E6660" }}>
                No usage data is available for this system — retirement analysis requires execution statistics.
              </p>
            ) : data.retirement.length === 0 ? (
              <p style={{ fontSize: 13, color: "#6E6660" }}>Usage data present; no objects met the retirement criteria.</p>
            ) : (
              <DataTable
                rows={data.retirement}
                rowKey={(r) => r.name}
                columns={[
                  {
                    header: "Object",
                    render: (r) => (
                      <span style={{ fontFamily: "JetBrains Mono, monospace" }}>
                        <ObjectLink name={r.name} wsPath={wsPath} />
                      </span>
                    ),
                  },
                  { header: "Type", render: (r) => r.object_type },
                  { header: "Calls (24m)", render: (r) => `${r.call_count_24m}${r.simulated ? " (simulated)" : ""}`, nowrap: true },
                  {
                    header: "Last executed",
                    render: (r) => (r.last_executed ? `${String(r.last_executed).slice(0, 10)}${r.simulated ? " (simulated)" : ""}` : "—"),
                    nowrap: true,
                  },
                ]}
              />
            )}
          </Card>

          {/* 4 — Tier 1 grouped by rule */}
          <Card>
            <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>
              Tier 1 — machine-verified by deterministic validators
            </h3>
            <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 12 }}>
              Code that will not work in S/4HANA, confirmed by automated checks on the cited line —
              {" "}{tiered(1).length} findings, grouped by incompatibility rule with its explanation and
              suggested replacement stated once per rule.
            </p>
            <Tier1Groups findings={tiered(1)} wsPath={wsPath} fileUrl={fileUrl} />
          </Card>

          {/* 5 — Tier 2 grouped by object */}
          <Card>
            <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>
              Tier 2 — evidence-linked, needs expert review
            </h3>
            <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 12 }}>
              Suspected issues a consultant should confirm — {tiered(2).length} findings, grouped by
              object. Each cites a real line from the stored source, but the interpretation is not
              machine-verified.
            </p>
            <Tier2Groups findings={tiered(2)} wsPath={wsPath} fileUrl={fileUrl} />
          </Card>

          {/* 6 — Tier 3 collapsed */}
          <Card>
            <button
              onClick={() => setShowTier3((s) => !s)}
              style={{ fontSize: 14, fontWeight: 600, background: "none", border: "none", cursor: "pointer", color: "#6E6660", padding: 0, fontFamily: "inherit" }}
            >
              {showTier3 ? "▾" : "▸"} Tier 3 — unverified observations from this run ({tiered(3).length}) — transient by design: not persisted across runs, never counted
            </button>
            {showTier3 && <div style={{ marginTop: 12 }}><FlatFindingList findings={tiered(3)} fileUrl={fileUrl} /></div>}
          </Card>

          {/* 7 — findings register: the flat export table, one row per finding */}
          {data.run && data.findings.length > 0 && (
            <FindingsRegister findings={data.findings} wsPath={wsPath} fileUrl={fileUrl} />
          )}

          {debug && data.suppressed && (
            <Card>
              <button
                onClick={() => setShowSuppressed((s) => !s)}
                style={{ fontSize: 14, fontWeight: 600, background: "none", border: "none", cursor: "pointer", color: "#CC420B", padding: 0, fontFamily: "inherit" }}
              >
                {showSuppressed ? "▾" : "▸"} Suppressed findings ({data.suppressed.length}) — DEBUG VIEW, never in reports or exports
              </button>
              {showSuppressed && (
                <div style={{ marginTop: 12 }}>
                  <FlatFindingList findings={data.suppressed} showSuppression fileUrl={fileUrl} />
                </div>
              )}
            </Card>
          )}

          {/* methodology & data provenance — same text as the MD/PDF exports */}
          <Card>
            <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Methodology &amp; data provenance</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {methodologyParagraphs(data).map((p) => (
                <p key={p.heading} style={{ fontSize: 12.5, color: "#6E6660", lineHeight: 1.6, margin: 0 }}>
                  <span style={{ fontWeight: 600, color: "#1B1817" }}>{p.heading}.</span> {p.text}
                </p>
              ))}
            </div>
            <p style={{ fontSize: 12, color: "#A49C95", marginTop: 10, marginBottom: 0 }}>
              The full rule set is inspectable in the{" "}
              <Link href="/rules" style={{ color: "#CC420B", fontWeight: 600, textDecoration: "none" }}>
                S/4HANA rule catalog
              </Link>
              .
            </p>
          </Card>

          {/* 8 — run history */}
          {(runStatus?.history?.length ?? 0) > 0 && (
            <Card>
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>Run history</h3>
              <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 12 }}>
                Numbers per run come from its frozen snapshot; findings are persisted for the latest run only.
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {runStatus!.history!.map((h, i) => (
                  <RunHistoryRow key={h.id} entry={h} latest={i === 0} currentRunId={data.run?.id ?? null} />
                ))}
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

/** Map the persisted run stage + counters onto the 3 pipeline cards. */
function reportStages(status: RunStatus): StageView[] {
  const run = status.run!;
  const tiers = status.tiers ?? {};
  const tierTotal = (tiers["1"] ?? 0) + (tiers["2"] ?? 0) + (tiers["3"] ?? 0);
  const pos = { queued: 0, analyzing: 1, validating: 2, rendering: 3, done: 4, failed: -1 }[run.stage];
  const failedPos =
    run.stage === "failed"
      ? ({ queued: 1, analyzing: 1, validating: 2, rendering: 3 } as Record<string, number>)[run.failed_stage ?? "analyzing"] ?? 1
      : null;

  const mk = (key: string, title: string, stagePos: number, runningDetail: string, doneDetail: string): StageView => {
    if (failedPos !== null) {
      if (stagePos === failedPos) return { key, title, status: "failed", error: run.error ?? "unknown error" };
      return stagePos < failedPos ? { key, title, status: "done", detail: doneDetail } : { key, title, status: "pending" };
    }
    if (pos > stagePos) return { key, title, status: "done", detail: doneDetail };
    if (pos === stagePos) return { key, title, status: "running", detail: runningDetail };
    return { key, title, status: "pending" };
  };

  return [
    mk(
      "analyze",
      "Analyze",
      1,
      run.analyze_total != null ? `Analyzing objects… ${run.objects_done} of ${run.analyze_total}` : "Analyzing objects…",
      run.analyze_total != null ? `${run.analyze_total} objects analyzed` : "analysis complete"
    ),
    mk(
      "validate",
      "Validate",
      2,
      "Running deterministic validators…",
      tierTotal > 0 ? `Tier 1: ${tiers["1"] ?? 0} · Tier 2: ${tiers["2"] ?? 0}` : "validators complete"
    ),
    mk("deliver", "Deliver", 3, "Rendering report + executive summary…", "report ready below"),
  ];
}

type FileUrlFn = (path: string | null, line?: number | null) => string | null;

function Stat({ label, value, accent, hint }: { label: string; value: number | string; accent?: boolean; hint?: string }) {
  return (
    <div>
      <div style={{ fontSize: 22, fontWeight: 600, color: accent ? "#CC420B" : "#1B1817" }}>
        {typeof value === "number" ? Number(value).toLocaleString("en-US") : value}
      </div>
      <div style={{ fontSize: 12, color: "#6E6660" }}>{label}</div>
      {hint && <div style={{ fontSize: 11, color: "#A49C95", marginTop: 3, lineHeight: 1.45 }}>{hint}</div>}
    </div>
  );
}

function ObjectLink({ name, wsPath }: { name: string; wsPath: (tab: string, qs?: string) => string }) {
  return (
    <Link
      href={wsPath("objects", `?focus=${encodeURIComponent(name)}`)}
      style={{ color: "#1B1817", textDecoration: "none", borderBottom: "1px dotted #A49C95" }}
    >
      {name}
    </Link>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ fontSize: 11, fontWeight: 600, fontFamily: "DM Sans, sans-serif", color: "#6E6660", backgroundColor: "#F0EDE8", borderRadius: 6, padding: "1px 7px", whiteSpace: "nowrap" }}>
      {children}
    </span>
  );
}

/** file:line citation — a quiet link into the repo when one exists (ingested
 *  systems), plain text otherwise. Never competes with primary actions. */
function FileRef({ file, line, url }: { file: string | null; line: number | null; url: string | null }) {
  if (!file) return null;
  const label = `${file}${line ? `:${line}` : ""}`;
  if (!url) {
    return <span style={{ fontSize: 11, fontWeight: 400, fontFamily: "JetBrains Mono, monospace", color: "#A49C95" }}>{label}</span>;
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      style={{ fontSize: 11, fontWeight: 400, fontFamily: "JetBrains Mono, monospace", color: "#6E6660", textDecoration: "none", borderBottom: "1px dotted #A49C95" }}
    >
      {label}
    </a>
  );
}

function EvidenceSnippet({ f, fileUrl }: { f: Finding; fileUrl: FileUrlFn }) {
  if (!f.evidence) return null;
  const citations: { file: string | null; line: number | null; evidence: string | null }[] = [
    { file: f.evidence_file, line: f.evidence_line, evidence: f.evidence },
    ...(f.extra_evidence ?? []),
  ];
  return (
    <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 6 }}>
      {citations.map(
        (c, i) =>
          c.evidence && (
            <div key={i}>
              {c.file && (
                <div style={{ marginBottom: 2 }}>
                  <FileRef file={c.file} line={c.line} url={fileUrl(c.file, c.line)} />
                </div>
              )}
              <pre style={{ fontSize: 12, fontFamily: "JetBrains Mono, monospace", backgroundColor: "#FAF8F5", border: "1px solid #E8E2DB", borderRadius: 6, padding: 8, margin: 0, whiteSpace: "pre-wrap" }}>
                {c.evidence}
              </pre>
            </div>
          )
      )}
    </div>
  );
}

/** Preserve the incoming (already sorted) order while grouping. */
function groupBy<T>(rows: T[], key: (r: T) => string): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const list = groups.get(k) ?? [];
    list.push(row);
    groups.set(k, list);
  }
  return [...groups.entries()];
}

/** Tier 1 — one block per rule: title, SAP Note, explanation, replacement
 *  stated once; compact instances beneath. */
function Tier1Groups({ findings, wsPath, fileUrl }: { findings: Finding[]; wsPath: (tab: string, qs?: string) => string; fileUrl: FileUrlFn }) {
  if (findings.length === 0) return <p style={{ fontSize: 13, color: "#6E6660" }}>None.</p>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {groupBy(findings, (f) => f.rule_id ?? "(no rule)").map(([ruleId, list]) => {
        const first = list[0];
        return (
          <div key={ruleId} style={{ borderLeft: "3px solid #F04E0D", paddingLeft: 12 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600, color: "#1B1817" }}>
              {first.rule_title ?? ruleId}
              <span style={{ fontWeight: 400, color: "#6E6660" }}> · {list.length} finding{list.length === 1 ? "" : "s"}</span>
              {first.sap_note && (
                <>
                  {" · "}
                  <a href={`https://me.sap.com/notes/${first.sap_note}`} target="_blank" rel="noreferrer" style={{ color: "#CC420B", fontWeight: 600 }}>
                    SAP Note {first.sap_note}
                  </a>
                </>
              )}
              {first.source_url && (
                <>
                  {" · "}
                  <a href={first.source_url} target="_blank" rel="noreferrer" style={{ fontSize: 12, fontWeight: 400, color: "#6E6660", textDecoration: "none", borderBottom: "1px dotted #A49C95" }}>
                    further reading
                  </a>
                </>
              )}
              {" · "}
              <Link href={`/rules#${encodeURIComponent(ruleId)}`} style={{ fontSize: 12, fontWeight: 400, color: "#6E6660", textDecoration: "none", borderBottom: "1px dotted #A49C95" }}>
                view rule
              </Link>
              {first.rule_severity === "high" && (
                <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 600, color: "#CC420B", backgroundColor: "#FCEDE4", borderRadius: 6, padding: "1px 7px", verticalAlign: "middle" }}>
                  severity high
                </span>
              )}
              {first.remediation_effort && (
                <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 600, color: "#6E6660", backgroundColor: "#F0EDE8", borderRadius: 6, padding: "1px 7px", verticalAlign: "middle" }}>
                  effort {first.remediation_effort}
                </span>
              )}
            </div>
            {first.simplification_item && (
              <div style={{ fontSize: 11.5, color: "#A49C95", marginTop: 2 }}>
                Simplification item: {first.simplification_item}
                {first.verified_release ? ` · verified against the ${first.verified_release} documentation set` : ""}
              </div>
            )}
            {first.rule_description && (
              <p style={{ fontSize: 12.5, color: "#6E6660", marginTop: 4, marginBottom: 0 }}>{first.rule_description}</p>
            )}
            {/* CO-07: primary source, quoted verbatim, page-anchored public link */}
            {first.source_excerpt && (
              <blockquote style={{ borderLeft: "3px solid #E8E2DB", margin: "8px 0 0 0", padding: "2px 0 2px 12px" }}>
                <p style={{ fontSize: 12, color: "#6E6660", fontStyle: "italic", lineHeight: 1.55, margin: 0 }}>
                  “{first.source_excerpt}”
                </p>
                <div style={{ fontSize: 11, color: "#A49C95", marginTop: 3 }}>
                  — Simplification List for SAP S/4HANA 2023, quoted verbatim
                  {first.excerpt_source_url && (
                    <>
                      {" · "}
                      <a href={first.excerpt_source_url} target="_blank" rel="noreferrer" style={{ color: "#CC420B", fontWeight: 600, textDecoration: "none" }}>
                        p.{first.excerpt_source_url.split("#page=")[1]} ↗
                      </a>
                    </>
                  )}
                </div>
              </blockquote>
            )}
            {first.replacement && (
              <div style={{ fontSize: 12, color: "#1B1817", backgroundColor: "#FCEDE4", borderRadius: 6, padding: "6px 10px", marginTop: 6, display: "inline-block" }}>
                <span style={{ fontWeight: 600, color: "#CC420B" }}>Replacement: </span>
                {first.replacement}
              </div>
            )}
            <div style={{ marginTop: 10 }}>
              <DataTable
                rows={list}
                rowKey={(f, i) => `${f.object_name}:${f.evidence_line ?? i}`}
                columns={[
                  {
                    header: "Object",
                    render: (f) => (
                      <span style={{ fontFamily: "JetBrains Mono, monospace", fontWeight: 600 }}>
                        <ObjectLink name={f.object_name} wsPath={wsPath} />
                      </span>
                    ),
                  },
                  { header: "Category", render: (f) => categoryLabel(f.category), nowrap: true },
                  {
                    header: "Process areas",
                    render: (f) => ((f.process_areas ?? []).length > 0 ? (f.process_areas ?? []).join(" · ") : "—"),
                  },
                  {
                    header: "Location",
                    render: (f) =>
                      f.evidence_file ? (
                        <FileRef file={f.evidence_file} line={f.evidence_line} url={fileUrl(f.evidence_file, f.evidence_line)} />
                      ) : (
                        "—"
                      ),
                    nowrap: true,
                  },
                ]}
                expandContent={(f) =>
                  f.evidence ? (
                    <pre style={{ fontSize: 12, fontFamily: "JetBrains Mono, monospace", backgroundColor: "#FAF8F5", border: "1px solid #E8E2DB", borderRadius: 6, padding: 8, margin: 0, whiteSpace: "pre-wrap" }}>
                      {f.evidence}
                    </pre>
                  ) : null
                }
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Tier 2 — one block per object: header with chips, compact finding entries. */
function Tier2Groups({ findings, wsPath, fileUrl }: { findings: Finding[]; wsPath: (tab: string, qs?: string) => string; fileUrl: FileUrlFn }) {
  if (findings.length === 0) return <p style={{ fontSize: 13, color: "#6E6660" }}>None.</p>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {groupBy(findings, (f) => f.object_name).map(([objectName, list]) => {
        const first = list[0];
        return (
          <div key={objectName} style={{ borderLeft: "3px solid #A49C95", paddingLeft: 12 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600, fontFamily: "JetBrains Mono, monospace", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <ObjectLink name={objectName} wsPath={wsPath} />
              <Chip>{categoryLabel(first.category)}</Chip>
              {(first.process_areas ?? []).map((a) => (
                <Chip key={a}>{a}</Chip>
              ))}
              <span style={{ fontSize: 12, fontWeight: 400, fontFamily: "DM Sans, sans-serif", color: "#6E6660" }}>
                {list.length} finding{list.length === 1 ? "" : "s"}
              </span>
            </div>
            <div style={{ marginTop: 8 }}>
              <DataTable
                rows={list}
                rowKey={(f, i) => `${f.object_name}:${f.title}:${i}`}
                columns={[
                  {
                    header: "Finding",
                    render: (f) => <span style={{ fontWeight: 600, color: "#1B1817" }}>{f.title}</span>,
                  },
                  {
                    header: "SAP Note",
                    render: (f) =>
                      f.sap_note ? (
                        <a href={`https://me.sap.com/notes/${f.sap_note}`} target="_blank" rel="noreferrer" style={{ color: "#CC420B", fontWeight: 600, textDecoration: "none" }}>
                          {f.sap_note}
                        </a>
                      ) : (
                        "—"
                      ),
                    nowrap: true,
                  },
                  {
                    header: "Location",
                    render: (f) =>
                      f.evidence_file ? (
                        <>
                          <FileRef file={f.evidence_file} line={f.evidence_line} url={fileUrl(f.evidence_file, f.evidence_line)} />
                          {(f.extra_evidence?.length ?? 0) > 0 && (
                            <span style={{ fontSize: 11, color: "#A49C95", marginLeft: 6 }}>
                              +{f.extra_evidence!.length} more
                            </span>
                          )}
                        </>
                      ) : (
                        "—"
                      ),
                    nowrap: true,
                  },
                ]}
                expandContent={(f) => (
                  <div>
                    <div style={{ fontSize: 12, color: "#6E6660", whiteSpace: "pre-wrap" }}>{f.detail}</div>
                    <EvidenceSnippet f={f} fileUrl={fileUrl} />
                  </div>
                )}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

const TIER_BADGE_STYLES: Record<number, { color: string; backgroundColor: string }> = {
  1: { color: "#CC420B", backgroundColor: "#FCEDE4" },
  2: { color: "#6E6660", backgroundColor: "#F0EDE8" },
  3: { color: "#A49C95", backgroundColor: "#FAF8F5" },
};

function TierBadge({ tier }: { tier: number }) {
  const s = TIER_BADGE_STYLES[tier] ?? TIER_BADGE_STYLES[3];
  return (
    <span style={{ fontSize: 11, fontWeight: 600, borderRadius: 6, padding: "1px 7px", whiteSpace: "nowrap", ...s }}>
      Tier {tier}
    </span>
  );
}

/** Round filter pill — same visual as the objects tab's grade pills. */
function FilterPill({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      style={{
        fontSize: 12,
        fontWeight: 600,
        color: active ? "#FFFFFF" : "#6E6660",
        backgroundColor: active ? "#F04E0D" : "#FFFFFF",
        border: `1px solid ${active ? "#F04E0D" : "#E8E2DB"}`,
        borderRadius: 999,
        padding: "4px 11px",
        cursor: "pointer",
        fontFamily: "inherit",
      }}
    >
      {label}
    </button>
  );
}

/** Findings register — the same flat table the CSV export produces, one row
 *  per finding in export order, with evidence and detail behind row expand. */
function FindingsRegister({ findings, wsPath, fileUrl }: { findings: Finding[]; wsPath: (tab: string, qs?: string) => string; fileUrl: FileUrlFn }) {
  const [tierFilter, setTierFilter] = useState<number | null>(null);
  const counts = useMemo(() => {
    const c: Record<number, number> = { 1: 0, 2: 0, 3: 0 };
    for (const f of findings) c[f.tier] = (c[f.tier] ?? 0) + 1;
    return c;
  }, [findings]);
  const rows = tierFilter === null ? findings : findings.filter((f) => f.tier === tierFilter);

  return (
    <Card>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 2 }}>
        <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>Findings register</h3>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <FilterPill label={`All · ${findings.length}`} active={tierFilter === null} onClick={() => setTierFilter(null)} />
          {[1, 2, 3].map((t) => (
            <FilterPill
              key={t}
              label={`Tier ${t} · ${counts[t] ?? 0}`}
              active={tierFilter === t}
              onClick={() => setTierFilter(t)}
            />
          ))}
        </div>
      </div>
      <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 12 }}>
        Every finding as one row — the same rows, in the same order, as the CSV export. Click a row
        for the full detail, code evidence, and suggested replacement.
      </p>
      <DataTable
        rows={rows}
        rowKey={(f, i) => `${f.tier}:${f.object_name}:${f.evidence_line ?? "x"}:${i}`}
        columns={[
          { header: "Tier", render: (f) => <TierBadge tier={f.tier} />, nowrap: true },
          {
            header: "Object",
            render: (f) => (
              <span style={{ fontFamily: "JetBrains Mono, monospace", fontWeight: 600 }}>
                <ObjectLink name={f.object_name} wsPath={wsPath} />
              </span>
            ),
          },
          { header: "Type", render: (f) => f.object_type, nowrap: true },
          { header: "Finding", render: (f) => <span style={{ color: "#1B1817" }}>{f.title}</span>, width: "34%" },
          {
            header: "SAP Note",
            render: (f) =>
              f.sap_note ? (
                <a href={`https://me.sap.com/notes/${f.sap_note}`} target="_blank" rel="noreferrer" style={{ color: "#CC420B", fontWeight: 600, textDecoration: "none" }}>
                  {f.sap_note}
                </a>
              ) : (
                "—"
              ),
            nowrap: true,
          },
          {
            header: "Location",
            render: (f) =>
              f.evidence_file ? (
                <FileRef file={f.evidence_file} line={f.evidence_line} url={fileUrl(f.evidence_file, f.evidence_line)} />
              ) : (
                "—"
              ),
            nowrap: true,
          },
        ]}
        expandContent={(f) => (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {f.detail && <div style={{ fontSize: 12, color: "#6E6660", whiteSpace: "pre-wrap" }}>{f.detail}</div>}
            <EvidenceSnippet f={f} fileUrl={fileUrl} />
            {f.replacement && (
              <div style={{ fontSize: 12, color: "#1B1817", backgroundColor: "#FCEDE4", borderRadius: 6, padding: "6px 10px", alignSelf: "flex-start" }}>
                <span style={{ fontWeight: 600, color: "#CC420B" }}>Replacement: </span>
                {f.replacement}
              </div>
            )}
            {f.validator && (
              <div style={{ fontSize: 11, color: "#A49C95" }}>
                Validator <span style={{ fontFamily: "JetBrains Mono, monospace" }}>{f.validator}</span>
                {f.validator_passed != null && ` — ${f.validator_passed ? "passed" : "failed"}`}
              </div>
            )}
          </div>
        )}
        emptyText="No findings in this tier."
      />
    </Card>
  );
}

/** Flat list — Tier 3 + the suppressed debug view. */
function FlatFindingList({ findings, showSuppression, fileUrl }: { findings: Finding[]; showSuppression?: boolean; fileUrl: FileUrlFn }) {
  if (findings.length === 0) return <p style={{ fontSize: 13, color: "#6E6660" }}>None.</p>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {findings.map((f, i) => (
        <div key={i} style={{ borderLeft: `3px solid ${f.tier === 1 ? "#F04E0D" : f.tier === 2 ? "#A49C95" : "#E8E2DB"}`, paddingLeft: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 600, fontFamily: "JetBrains Mono, monospace" }}>{f.object_name}</div>
          <div style={{ fontSize: 13, color: "#1B1817", marginTop: 2 }}>{f.title}</div>
          {showSuppression && f.suppression_reason && (
            <div style={{ fontSize: 12, color: "#CC420B", marginTop: 2 }}>Suppressed: {f.suppression_reason}</div>
          )}
          <div style={{ fontSize: 12, color: "#6E6660", marginTop: 2, whiteSpace: "pre-wrap" }}>{f.detail}</div>
          <EvidenceSnippet f={f} fileUrl={fileUrl} />
        </div>
      ))}
    </div>
  );
}

function RunHistoryRow({ entry, latest, currentRunId }: { entry: HistoryEntry; latest: boolean; currentRunId: string | null }) {
  const when = String(entry.finished_at ?? entry.started_at).slice(0, 16).replace("T", " ");
  const status =
    entry.stage === "done" ? "done" : entry.stage === "failed" ? "failed" : "running";
  const statusColor = status === "done" ? "#6E6660" : status === "failed" ? "#CC420B" : "#F04E0D";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 13, padding: "8px 10px", border: "1px solid #E8E2DB", borderRadius: 8, backgroundColor: "#FFFFFF" }}>
      <span style={{ fontFamily: "JetBrains Mono, monospace", color: "#6E6660", whiteSpace: "nowrap" }}>{when}</span>
      <span style={{ fontSize: 11, fontWeight: 600, color: statusColor, backgroundColor: status === "failed" ? "#FCEDE4" : "#F0EDE8", borderRadius: 6, padding: "1px 7px" }}>
        {status.toUpperCase()}
      </span>
      {(latest || entry.id === currentRunId) && entry.stage === "done" && (
        <span style={{ fontSize: 11, fontWeight: 600, color: "#CC420B", backgroundColor: "#FCEDE4", borderRadius: 6, padding: "1px 7px" }}>
          LATEST
        </span>
      )}
      <span style={{ flex: 1, minWidth: 0, color: "#6E6660", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {entry.stage === "failed"
          ? entry.error ?? "failed"
          : [
              entry.objects_analyzed != null ? `${entry.objects_analyzed} objects analyzed` : null,
              entry.tier1 != null ? `Tier 1: ${entry.tier1}` : null,
              entry.tier2 != null ? `Tier 2: ${entry.tier2}` : null,
              entry.retirement != null ? `retirement: ${entry.retirement}` : null,
            ]
              .filter(Boolean)
              .join(" · ") || "no snapshot recorded (pre-restructure run)"}
      </span>
      <span style={{ fontSize: 11, color: "#A49C95", fontFamily: "JetBrains Mono, monospace" }}>{entry.id.slice(0, 8)}</span>
    </div>
  );
}
