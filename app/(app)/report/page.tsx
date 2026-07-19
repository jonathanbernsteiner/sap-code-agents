"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Card from "../../../components/ui/Card";
import PipelineStages, { type StageView } from "../../../components/PipelineStages";
import WorkspacePicker from "../../../components/WorkspacePicker";
import { useWorkspace } from "../../../components/useWorkspace";

interface Finding {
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
  process_areas: string[] | null;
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
}

interface ReportData {
  workspace: string;
  source: string;
  kind: string;
  simulated_usage: boolean;
  has_usage_data: boolean;
  run: { id: string; finished_at: string; objects_analyzed: number | null } | null;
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
  suppressed?: Finding[];
}

const ACTIVE_STAGES = ["queued", "analyzing", "validating", "rendering"];

export default function ReportPage() {
  const { workspaces, selected, setSelected } = useWorkspace();
  const [data, setData] = useState<ReportData | null>(null);
  const [runStatus, setRunStatus] = useState<RunStatus | null>(null);
  const [showTier3, setShowTier3] = useState(false);
  const [showSuppressed, setShowSuppressed] = useState(false);
  const [debug, setDebug] = useState(false);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setDebug(new URLSearchParams(window.location.search).get("debug") === "1");
  }, []);

  const loadReport = useCallback(() => {
    if (!selected) return;
    fetch(`/api/report?workspace=${encodeURIComponent(selected)}${debug ? "&debug=1" : ""}`)
      .then((r) => r.json())
      .then(setData);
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

  return (
    <div style={{ padding: 24, maxWidth: 1000, display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <WorkspacePicker workspaces={workspaces} selected={selected} onChange={setSelected} />
        <div style={{ display: "flex", gap: 8 }}>
          {data && data.kind !== "example" && (
            <button
              onClick={startRun}
              disabled={runActive}
              style={{ fontSize: 13, fontWeight: 600, color: "#FFFFFF", backgroundColor: runActive ? "#A49C95" : "#F04E0D", border: "none", borderRadius: 8, padding: "8px 14px", cursor: runActive ? "default" : "pointer", fontFamily: "inherit" }}
            >
              {runActive ? "Report running…" : data.run ? "Re-run report" : "Run migration report"}
            </button>
          )}
          <a
            href={`/api/report/export?workspace=${encodeURIComponent(selected)}&format=md`}
            style={{ fontSize: 13, fontWeight: 600, color: "#FFFFFF", backgroundColor: "#F04E0D", borderRadius: 8, padding: "8px 14px", textDecoration: "none" }}
          >
            Export Markdown
          </a>
          <a
            href={`/api/report/export?workspace=${encodeURIComponent(selected)}&format=csv`}
            style={{ fontSize: 13, fontWeight: 600, color: "#1B1817", backgroundColor: "#FFFFFF", border: "1px solid #E8E2DB", borderRadius: 8, padding: "8px 14px", textDecoration: "none" }}
          >
            Export CSV
          </a>
        </div>
      </div>

      {runError && (
        <div style={{ fontSize: 13, color: "#CC420B", backgroundColor: "#FCEDE4", border: "1px solid #F6D9CB", borderRadius: 8, padding: "10px 12px" }}>
          {runError}
        </div>
      )}

      {/* CO-06 — live pipeline while a run is active; a failed run keeps its
          failing stage + error visible */}
      {showPipeline && runStatus?.run && (
        <Card>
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

      {data && (
        <>
          <Card>
            <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>S/4HANA migration report — {data.workspace}</h2>
            <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 12 }}>
              Headline numbers are Tier 1 + Tier 2 only; Tier 3 observations are collapsed and never counted.
            </p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginBottom: 16 }}>
              <Stat label="Tier 1 (machine-verified)" value={data.headline.tier1} accent />
              <Stat label="Tier 2 (evidence-linked)" value={data.headline.tier2} />
              <Stat label="Affected objects" value={data.headline.affected_objects} />
              <Stat label="Total objects" value={data.headline.total_objects} />
            </div>
            <div style={{ fontSize: 12, color: "#6E6660", backgroundColor: "#FAF8F5", border: "1px solid #E8E2DB", borderRadius: 6, padding: "8px 12px", display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "2px 16px" }}>
              <span>Source: <span style={{ fontFamily: "JetBrains Mono, monospace" }}>{data.source}</span></span>
              <span>
                Generated:{" "}
                {data.run
                  ? String(data.run.finished_at).slice(0, 16).replace("T", " ")
                  : data.kind === "example"
                    ? "no report run yet — run `npm run report`"
                    : "no report run yet — use “Run migration report”"}
              </span>
              <span>Report run ID: <span style={{ fontFamily: "JetBrains Mono, monospace" }}>{data.run?.id ?? "n/a"}</span></span>
              <span>Objects analyzed: {data.run?.objects_analyzed ?? data.headline.total_objects} · Parse success: {data.headline.parse_rate}</span>
              <span>
                Usage data: {!data.has_usage_data ? "none available" : data.simulated_usage ? "present — SIMULATED" : "present"}
              </span>
              <span>
                Risk grades:{" "}
                {data.grades
                  ? (["A", "B", "C", "D"] as const).map((g) => `${g}: ${data.grades![g]}`).join(" · ")
                  : "not graded — no report run yet"}
              </span>
            </div>
          </Card>

          {[1, 2].map((tier) => (
            <Card key={tier}>
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>
                Tier {tier} — {tier === 1 ? "machine-verified by deterministic validators" : "evidence-linked (verbatim citation; interpretation needs expert review)"}
              </h3>
              <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 12 }}>{tiered(tier).length} findings</p>
              <FindingList findings={tiered(tier)} />
            </Card>
          ))}

          <Card>
            <button
              onClick={() => setShowTier3((s) => !s)}
              style={{ fontSize: 14, fontWeight: 600, background: "none", border: "none", cursor: "pointer", color: "#6E6660", padding: 0, fontFamily: "inherit" }}
            >
              {showTier3 ? "▾" : "▸"} Tier 3 — unverified observations ({tiered(3).length}) — collapsed, never in headline numbers
            </button>
            {showTier3 && <div style={{ marginTop: 12 }}><FindingList findings={tiered(3)} /></div>}
          </Card>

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
                  <FindingList findings={data.suppressed} showSuppression />
                </div>
              )}
            </Card>
          )}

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
              Pure SQL: zero calls in 24 months and no inbound references from other objects.
            </p>
            {!data.has_usage_data ? (
              <p style={{ fontSize: 13, color: "#6E6660" }}>
                No usage data is available for this workspace — retirement analysis requires execution statistics.
              </p>
            ) : data.retirement.length === 0 ? (
              <p style={{ fontSize: 13, color: "#6E6660" }}>Usage data present; no objects met the retirement criteria.</p>
            ) : (
              <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ textAlign: "left", color: "#6E6660" }}>
                    <th style={{ padding: "6px 8px", borderBottom: "1px solid #E8E2DB" }}>Object</th>
                    <th style={{ padding: "6px 8px", borderBottom: "1px solid #E8E2DB" }}>Type</th>
                    <th style={{ padding: "6px 8px", borderBottom: "1px solid #E8E2DB" }}>Calls (24m)</th>
                    <th style={{ padding: "6px 8px", borderBottom: "1px solid #E8E2DB" }}>Last executed</th>
                  </tr>
                </thead>
                <tbody>
                  {data.retirement.map((r) => (
                    <tr key={r.name}>
                      <td style={{ padding: "6px 8px", fontFamily: "JetBrains Mono, monospace" }}>{r.name}</td>
                      <td style={{ padding: "6px 8px" }}>{r.object_type}</td>
                      <td style={{ padding: "6px 8px" }}>{r.call_count_24m}{r.simulated ? " (simulated)" : ""}</td>
                      <td style={{ padding: "6px 8px" }}>{r.last_executed ? `${String(r.last_executed).slice(0, 10)}${r.simulated ? " (simulated)" : ""}` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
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
    mk("deliver", "Deliver", 3, "Rendering report…", "report ready below"),
  ];
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div>
      <div style={{ fontSize: 22, fontWeight: 600, color: accent ? "#CC420B" : "#1B1817" }}>{Number(value).toLocaleString("en-US")}</div>
      <div style={{ fontSize: 12, color: "#6E6660" }}>{label}</div>
    </div>
  );
}

function FindingList({ findings, showSuppression }: { findings: Finding[]; showSuppression?: boolean }) {
  if (findings.length === 0) return <p style={{ fontSize: 13, color: "#6E6660" }}>None.</p>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {findings.map((f, i) => (
        <div key={i} style={{ borderLeft: `3px solid ${f.tier === 1 ? "#F04E0D" : f.tier === 2 ? "#A49C95" : "#E8E2DB"}`, paddingLeft: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 600, fontFamily: "JetBrains Mono, monospace", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {f.object_name}
            {(f.process_areas ?? []).map((a) => (
              <span key={a} style={{ fontSize: 11, fontWeight: 600, fontFamily: "DM Sans, sans-serif", color: "#6E6660", backgroundColor: "#F0EDE8", borderRadius: 6, padding: "1px 7px" }}>
                {a}
              </span>
            ))}
          </div>
          <div style={{ fontSize: 13, color: "#1B1817", marginTop: 2 }}>
            {f.title}
            {f.sap_note && (
              <>
                {" · "}
                {f.source_url ? (
                  <a href={f.source_url} target="_blank" rel="noreferrer" style={{ color: "#CC420B" }}>
                    SAP Note {f.sap_note}
                  </a>
                ) : (
                  <span style={{ color: "#6E6660" }}>SAP Note {f.sap_note}</span>
                )}
              </>
            )}
          </div>
          {showSuppression && f.suppression_reason && (
            <div style={{ fontSize: 12, color: "#CC420B", marginTop: 2 }}>Suppressed: {f.suppression_reason}</div>
          )}
          <div style={{ fontSize: 12, color: "#6E6660", marginTop: 2, whiteSpace: "pre-wrap" }}>{f.detail}</div>
          {f.evidence && (
            <pre style={{ fontSize: 12, fontFamily: "JetBrains Mono, monospace", backgroundColor: "#FAF8F5", border: "1px solid #E8E2DB", borderRadius: 6, padding: 8, marginTop: 6, whiteSpace: "pre-wrap" }}>
              {f.evidence_file ? `${f.evidence_file}:${f.evidence_line}\n` : ""}{f.evidence}
            </pre>
          )}
          {f.tier === 1 && (
            <div style={{ fontSize: 11, color: "#A49C95", marginTop: 4 }}>
              validator {f.validator} — {f.validator_passed ? "confirmed on cited evidence" : "NOT confirmed"}
            </div>
          )}
          {f.replacement && <div style={{ fontSize: 12, color: "#6E6660", marginTop: 4 }}>Replacement: {f.replacement}</div>}
        </div>
      ))}
    </div>
  );
}
