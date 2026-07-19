"use client";

/**
 * System Overview (Change Order 04) — the workspace landing view. Answers
 * "how healthy is this codebase for migration?" at a glance. Every number is
 * SQL-computed by /api/overview; grades come from the object_risk_grades view.
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Card from "../../../components/ui/Card";
import { GRADE_COLORS, GRADE_SCALE_EXPLANATION } from "../../../components/ui/GradeBadge";
import WorkspacePicker from "../../../components/WorkspacePicker";
import { useWorkspace } from "../../../components/useWorkspace";

interface Overview {
  workspace: string;
  kind: string;
  simulated_usage: boolean;
  header: {
    objects: number;
    edges: number;
    table_accesses: number;
    parse_ok: number;
    parse_rate: string;
    categories: { category: string | null; n: number }[];
  };
  run: { id: string; finished_at: string } | null;
  grades: Record<string, number>;
  usage: { rows: number; coverage_pct: number };
  findings_by_severity: { tier: number; severity: string; n: number }[];
  retirement_candidates: number | null;
  process_areas: { process_area: string; n: number }[];
}

const GRADE_ORDER = ["A", "B", "C", "D", "Ungraded"] as const;

const CATEGORY_LABELS: Record<string, string> = {
  abap: "ABAP programs & classes",
  enhancement: "Enhancements",
  custom_table: "Custom tables",
  interface: "Interfaces",
};

const num = (v: number) => Number(v).toLocaleString("en-US");

export default function OverviewPage() {
  const { workspaces, selected, setSelected } = useWorkspace();
  const router = useRouter();
  const [data, setData] = useState<Overview | null>(null);

  useEffect(() => {
    if (!selected) return;
    setData(null);
    fetch(`/api/overview?workspace=${encodeURIComponent(selected)}`)
      .then((r) => r.json())
      .then((d) => (d.error ? setData(null) : setData(d)));
  }, [selected]);

  const gotoGrade = (grade: string) => router.push(`/objects?grade=${encodeURIComponent(grade)}`);
  const sev = (tier: number, severity: string) =>
    data?.findings_by_severity.find((s) => s.tier === tier && s.severity === severity)?.n ?? 0;
  const tierTotal = (tier: number) =>
    (data?.findings_by_severity ?? []).filter((s) => s.tier === tier).reduce((a, s) => a + s.n, 0);

  return (
    <div style={{ padding: 24, maxWidth: 1000, display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <WorkspacePicker workspaces={workspaces} selected={selected} onChange={setSelected} />
        {data?.simulated_usage && (
          <span style={{ fontSize: 11, fontWeight: 600, color: "#CC420B", backgroundColor: "#FCEDE4", borderRadius: 6, padding: "2px 8px" }}>
            SIMULATED USAGE DATA
          </span>
        )}
      </div>

      {!data && <Card><p style={{ fontSize: 14, color: "#A49C95" }}>Loading…</p></Card>}

      {data && (
        <>
          {/* 1 — header stats */}
          <Card>
            <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>System overview — {data.workspace}</h2>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
              <Stat label="Objects" value={num(data.header.objects)} />
              <Stat label="Call edges" value={num(data.header.edges)} />
              <Stat label="Table accesses" value={num(data.header.table_accesses)} />
              <Stat label="Parse success" value={data.header.parse_rate} />
            </div>
          </Card>

          {/* 2 — risk grade distribution (or the empty-state CTA) */}
          {data.run ? (
            <Card>
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>Migration risk grades</h3>
              <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 12 }}>
                Computed per object from the latest report run&apos;s findings (
                {String(data.run.finished_at).slice(0, 16).replace("T", " ")}). Click a segment to see the objects.
              </p>
              <GradeBar grades={data.grades} onClick={gotoGrade} />
              <p style={{ fontSize: 11, color: "#A49C95", marginTop: 12 }}>{GRADE_SCALE_EXPLANATION}</p>
            </Card>
          ) : (
            <Card>
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>No migration report yet</h3>
              <p style={{ fontSize: 13, color: "#6E6660", marginBottom: 12 }}>
                Risk grades and the findings summary appear after the first report run analyzes this workspace.
              </p>
              <button
                onClick={() => router.push("/report")}
                style={{ fontSize: 13, fontWeight: 600, color: "#FFFFFF", backgroundColor: "#F04E0D", border: "none", borderRadius: 8, padding: "10px 18px", cursor: "pointer", fontFamily: "inherit" }}
              >
                Run migration report
              </button>
            </Card>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            {/* 3 — usage data coverage */}
            <Card>
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Usage data coverage</h3>
              {data.usage.rows === 0 ? (
                <p style={{ fontSize: 13, color: "#6E6660" }}>
                  No usage data — retirement analysis unavailable.
                </p>
              ) : (
                <>
                  <div style={{ fontSize: 22, fontWeight: 600, color: "#1B1817" }}>
                    {data.usage.coverage_pct}%
                    {data.simulated_usage && (
                      <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 600, color: "#CC420B", backgroundColor: "#FCEDE4", borderRadius: 6, padding: "2px 8px", verticalAlign: "middle" }}>
                        SIMULATED
                      </span>
                    )}
                  </div>
                  <p style={{ fontSize: 12, color: "#6E6660", marginTop: 4 }}>
                    {num(data.usage.rows)} of {num(data.header.objects)} objects have usage statistics.
                  </p>
                </>
              )}
            </Card>

            {/* 4 — categories */}
            <Card>
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Object categories</h3>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {data.header.categories.map((c) => (
                  <div key={c.category ?? "none"} style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                    <span style={{ color: "#6E6660" }}>{CATEGORY_LABELS[c.category ?? ""] ?? c.category ?? "Uncategorized"}</span>
                    <span style={{ fontWeight: 600 }}>{num(c.n)}</span>
                  </div>
                ))}
              </div>
              {data.header.categories.some((c) => c.category === "enhancement") && (
                <p style={{ fontSize: 11, color: "#A49C95", marginTop: 10 }}>
                  Enhancements hook into SAP standard code; their anchor points can change or disappear in
                  S/4HANA, so they carry elevated migration risk even without findings.
                </p>
              )}
            </Card>
          </div>

          {/* Process coverage (CO-05) — objects per business process area,
              derived from table accesses via the seeded table_process_map */}
          {data.process_areas.length > 0 && (
            <Card>
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>Process coverage</h3>
              <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 10 }}>
                Objects per business process area, derived from database table accesses. Click to see the objects.
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {data.process_areas.map((p) => (
                  <button
                    key={p.process_area}
                    onClick={() => router.push(`/objects?area=${encodeURIComponent(p.process_area)}`)}
                    style={{ display: "flex", justifyContent: "space-between", fontSize: 13, background: "none", border: "none", cursor: "pointer", padding: "3px 0", fontFamily: "inherit", textAlign: "left" }}
                  >
                    <span style={{ color: "#CC420B", fontWeight: 600 }}>{p.process_area}</span>
                    <span style={{ color: "#1B1817", fontWeight: 600 }}>{num(p.n)}</span>
                  </button>
                ))}
              </div>
            </Card>
          )}

          {/* 5 — findings summary (only once a run exists) */}
          {data.run && (
            <Card>
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>Findings summary</h3>
              <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 12 }}>
                From the latest report run. Severity is seeded per rule; Tier-2 findings without a rule are unrated.
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginBottom: 12 }}>
                <Stat label="Tier 1 — high severity" value={num(sev(1, "high"))} accent />
                <Stat label="Tier 1 — medium severity" value={num(sev(1, "medium"))} />
                <Stat label="Tier 2 (evidence-linked)" value={num(tierTotal(2))} />
                <Stat
                  label="Retirement candidates"
                  value={data.retirement_candidates === null ? "n/a" : num(data.retirement_candidates)}
                />
              </div>
              <div style={{ display: "flex", gap: 12 }}>
                <a href="/report" style={{ fontSize: 13, fontWeight: 600, color: "#CC420B" }}>
                  Open full report →
                </a>
                {data.retirement_candidates !== null && data.retirement_candidates > 0 && (
                  <a href="/report" style={{ fontSize: 13, color: "#6E6660" }}>
                    Retirement candidates ({num(data.retirement_candidates)})
                  </a>
                )}
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div>
      <div style={{ fontSize: 20, fontWeight: 600, color: accent ? "#CC420B" : "#1B1817" }}>{value}</div>
      <div style={{ fontSize: 12, color: "#6E6660" }}>{label}</div>
    </div>
  );
}

/**
 * Horizontal stacked bar of the grade distribution. Sequential orange ramp
 * (light → dark = rising risk), 2px surface gaps between segments; the legend
 * below carries letter + count so identity is never color-alone.
 */
function GradeBar({ grades, onClick }: { grades: Record<string, number>; onClick: (g: string) => void }) {
  const total = GRADE_ORDER.reduce((a, g) => a + (grades[g] ?? 0), 0);
  if (total === 0) return <p style={{ fontSize: 13, color: "#6E6660" }}>No objects.</p>;
  return (
    <>
      <div style={{ display: "flex", gap: 2, height: 28, borderRadius: 6, overflow: "hidden" }}>
        {GRADE_ORDER.filter((g) => (grades[g] ?? 0) > 0).map((g) => (
          <button
            key={g}
            onClick={() => onClick(g)}
            title={`${g}: ${grades[g].toLocaleString("en-US")} objects — show in list`}
            style={{
              flexGrow: grades[g],
              flexBasis: 0,
              minWidth: 14,
              border: "none",
              cursor: "pointer",
              backgroundColor: GRADE_COLORS[g].bg,
              padding: 0,
            }}
          />
        ))}
      </div>
      <div style={{ display: "flex", gap: 14, marginTop: 10, flexWrap: "wrap" }}>
        {GRADE_ORDER.map((g) => (
          <button
            key={g}
            onClick={() => onClick(g)}
            style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "#6E6660", background: "none", border: "none", cursor: "pointer", padding: 0, fontFamily: "inherit" }}
          >
            <span style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: GRADE_COLORS[g].bg }} />
            {g === "Ungraded" ? "Ungraded" : g} · {(grades[g] ?? 0).toLocaleString("en-US")}
          </button>
        ))}
      </div>
    </>
  );
}
