"use client";

/**
 * System Overview (Change Order 04) — the workspace landing tab. Answers
 * "how healthy is this codebase for migration?" at a glance. Every number is
 * SQL-computed by /api/overview; grades come from the object_risk_grades view.
 * The workspace comes from the /w/[id] route — no picker here.
 */
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Card from "../../../../../components/ui/Card";
import GradeBar from "../../../../../components/ui/GradeBar";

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
  /** the report's deterministic disposition sentence — the overview's answer
   *  to "what do we actually do?" (null before the first run) */
  recommended_actions: string | null;
  process_areas: { process_area: string; n: number }[];
}

const CATEGORY_LABELS: Record<string, string> = {
  abap: "ABAP programs & classes",
  enhancement: "Enhancements",
  custom_table: "Custom tables",
  interface: "Interfaces",
};

const num = (v: number) => Number(v).toLocaleString("en-US");

export default function OverviewTab() {
  const params = useParams<{ id: string }>();
  const workspace = decodeURIComponent(params.id);
  const router = useRouter();
  const [data, setData] = useState<Overview | null>(null);
  const [loadError, setLoadError] = useState(false);

  const wsPath = (tab: string, qs = "") => `/w/${encodeURIComponent(workspace)}/${tab}${qs}`;

  useEffect(() => {
    if (!workspace) return;
    // cancelled-guard: fast workspace switches must not paint a stale
    // response; a network failure shows an error instead of loading forever
    let cancelled = false;
    setData(null);
    setLoadError(false);
    fetch(`/api/overview?workspace=${encodeURIComponent(workspace)}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        if (d.error) setLoadError(true);
        else setData(d);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [workspace]);

  const gotoGrade = (grade: string) => router.push(wsPath("objects", `?grade=${encodeURIComponent(grade)}`));
  const sev = (tier: number, severity: string) =>
    data?.findings_by_severity.find((s) => s.tier === tier && s.severity === severity)?.n ?? 0;
  const tierTotal = (tier: number) =>
    (data?.findings_by_severity ?? []).filter((s) => s.tier === tier).reduce((a, s) => a + s.n, 0);

  return (
    <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
      {!data && !loadError && <Card><p style={{ fontSize: 14, color: "#A49C95" }}>Loading…</p></Card>}
      {!data && loadError && (
        <Card>
          <p style={{ fontSize: 14, color: "#6E6660" }}>
            The overview could not be loaded. Check your connection and reload the page.
          </p>
        </Card>
      )}

      {data && (
        <>
          {/* 1 — header stats */}
          <Card>
            <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 2 }}>System overview</h2>
            <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 12 }}>
              What was ingested from this system&apos;s custom code and how completely it could be analyzed.
            </p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
              <Stat label="Objects" value={num(data.header.objects)} hint="Custom code objects ingested: programs, classes, tables, enhancements, interfaces." />
              <Stat label="Call edges" value={num(data.header.edges)} hint="Detected calls between objects — who uses whom." />
              <Stat label="Table accesses" value={num(data.header.table_accesses)} hint="Places where code reads or writes a database table." />
              <Stat label="Parse success" value={data.header.parse_rate} hint="Share of objects the ABAP parser understood fully." />
            </div>
          </Card>

          {/* 2 — risk grade distribution (or the empty-state CTA) */}
          {data.run ? (
            <Card>
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>Migration risk grades</h3>
              <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 12 }}>
                Each object gets a grade rolled up from the findings the latest report run (
                {String(data.run.finished_at).slice(0, 16).replace("T", " ")}) made in it — worst finding
                wins: D = uses a construct removed outright (redesign), C = machine-verified but adaptable
                findings, B = evidence-linked findings only, A = clean. Click a grade to see its objects.
              </p>
              <GradeBar grades={data.grades} onClick={gotoGrade} detailed />
            </Card>
          ) : (
            <Card>
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>No migration report yet</h3>
              <p style={{ fontSize: 13, color: "#6E6660", marginBottom: 12 }}>
                Risk grades and the findings summary appear after the first report run analyzes this system.
              </p>
              <button
                onClick={() => router.push(wsPath("report"))}
                style={{ fontSize: 13, fontWeight: 600, color: "#FFFFFF", backgroundColor: "#F04E0D", border: "none", borderRadius: 8, padding: "10px 18px", cursor: "pointer", fontFamily: "inherit" }}
              >
                Run migration report
              </button>
            </Card>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            {/* 3 — usage data coverage */}
            <Card>
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>Usage data coverage</h3>
              <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 10 }}>
                How many objects have production usage statistics (how often they actually run). This is
                what identifies dead code you can retire instead of migrating.
              </p>
              {data.usage.rows === 0 ? (
                <>
                  <p style={{ fontSize: 13, color: "#6E6660", marginBottom: 6 }}>
                    No usage data — retirement analysis unavailable.
                  </p>
                  <p style={{ fontSize: 12, color: "#A49C95", margin: 0, lineHeight: 1.5 }}>
                    Execution statistics come from the SAP system itself (ST03N / SCMON / UPL); a source
                    repository carries none. Nothing is estimated in their absence.
                  </p>
                </>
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
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>Object categories</h3>
              <p style={{ fontSize: 12, color: "#A49C95", marginBottom: 10 }}>
                What kinds of custom objects make up this system.
              </p>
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
                    onClick={() => router.push(wsPath("objects", `?area=${encodeURIComponent(p.process_area)}`))}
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
                The findings behind the grades above — a grade rolls them up per object. Tier 1 ·
                machine-verified: a rule-specific deterministic validator (a static check over the parsed
                stored source — code, not a language model) confirmed each finding on its cited line.
                Tier 2 · evidence-linked: the cited line is real; an expert must confirm the interpretation.
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginBottom: 12 }}>
                <Stat label="Tier 1 — high severity" value={num(sev(1, "high"))} accent hint="Machine-verified, blocks migration: the construct is removed outright in S/4HANA." />
                <Stat label="Tier 1 — medium severity" value={num(sev(1, "medium"))} hint="Machine-verified but adaptable — behavior changes rather than removal." />
                <Stat label="Tier 2 — evidence-linked" value={num(tierTotal(2))} hint="Cited code evidence located verbatim; needs expert review to confirm." />
                <Stat
                  label="Retirement candidates"
                  value={data.retirement_candidates === null ? "n/a" : num(data.retirement_candidates)}
                  hint="Objects with zero recorded production usage — candidates to delete instead of migrate."
                />
              </div>
              {data.recommended_actions && (
                <p style={{ fontSize: 13.5, fontWeight: 600, color: "#1B1817", lineHeight: 1.6, marginTop: 0, marginBottom: 12 }}>
                  {data.recommended_actions}
                </p>
              )}
              <div style={{ display: "flex", gap: 12 }}>
                <a href={wsPath("report")} style={{ fontSize: 13, fontWeight: 600, color: "#CC420B" }}>
                  Open full report →
                </a>
                {data.retirement_candidates !== null && data.retirement_candidates > 0 && (
                  <a href={wsPath("report")} style={{ fontSize: 13, color: "#6E6660" }}>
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

function Stat({ label, value, accent, hint }: { label: string; value: string; accent?: boolean; hint?: string }) {
  return (
    <div>
      <div style={{ fontSize: 20, fontWeight: 600, color: accent ? "#CC420B" : "#1B1817" }}>{value}</div>
      <div style={{ fontSize: 12, color: "#6E6660" }}>{label}</div>
      {hint && <div style={{ fontSize: 11, color: "#A49C95", marginTop: 3, lineHeight: 1.45 }}>{hint}</div>}
    </div>
  );
}
