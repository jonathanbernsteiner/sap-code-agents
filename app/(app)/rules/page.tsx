"use client";

/**
 * S/4HANA rule catalog (CO-07) — the inspectable knowledge base. One block
 * per seeded rule: what changes in S/4HANA, the deterministic detection
 * spec, severity + effort band, and the primary source quoted verbatim from
 * the public Simplification List with a page-anchored link. Read-only;
 * findings counts are company-scoped (own systems + examples) server-side.
 */
import { useEffect, useState } from "react";
import Card from "../../../components/ui/Card";

interface CatalogRule {
  id: string;
  title: string;
  description: string;
  severity: string;
  remediation_effort: string | null;
  effort_rationale: string | null;
  replacement: string | null;
  detection: { type: string; tables?: string[]; ops?: string[]; transactions?: string[]; functions?: string[] };
  tier1_eligible: boolean;
  verified_release: string | null;
  sap_note: string | null;
  simplification_item: string | null;
  source_url: string | null;
  source_status: string;
  source_excerpt: string | null;
  excerpt_source_url: string | null;
  findings_count: number;
  findings_count_example: number;
}

const SIMPL_LIST_URL =
  "https://help.sap.com/doc/c34b5ef72430484cb4d8895d5edd12af/2023/en-US/SIMPL_OP2023.pdf";

const SEVERITY_STYLES: Record<string, { color: string; backgroundColor: string; label: string }> = {
  high: { color: "#CC420B", backgroundColor: "#FCEDE4", label: "high — removed outright" },
  medium: { color: "#6E6660", backgroundColor: "#F0EDE8", label: "medium — compatibility views" },
};

const EFFORT_LABELS: Record<string, string> = {
  low: "low effort",
  medium: "medium effort",
  high: "high effort — redesign",
};

function Chip({ text, color, bg }: { text: string; color: string; bg: string }) {
  return (
    <span style={{ fontSize: 11, fontWeight: 600, color, backgroundColor: bg, borderRadius: 6, padding: "2px 8px", whiteSpace: "nowrap" }}>
      {text}
    </span>
  );
}

/** The detection spec rendered as data — the proof the matching is code, not vibes. */
function DetectionSpec({ d }: { d: CatalogRule["detection"] }) {
  const tokens =
    d.type === "table_access"
      ? `${(d.ops ?? []).map((o) => o.toUpperCase()).join("/")} on ${(d.tables ?? []).join(", ")}`
      : d.type === "call_transaction"
        ? `CALL TRANSACTION ${(d.transactions ?? []).join(", ")}`
        : `CALL FUNCTION ${(d.functions ?? []).join(", ")}`;
  return (
    <div style={{ fontSize: 12, fontFamily: "JetBrains Mono, monospace", color: "#6E6660", backgroundColor: "#FAF8F5", border: "1px solid #E8E2DB", borderRadius: 6, padding: "6px 10px", overflowWrap: "anywhere" }}>
      {d.type} · {tokens}
    </div>
  );
}

export default function RuleCatalogPage() {
  const [rules, setRules] = useState<CatalogRule[] | null>(null);

  useEffect(() => {
    fetch("/api/rules")
      .then((r) => r.json())
      .then((body) => setRules(body.rules ?? []));
  }, []);

  // deep links (/rules#<rule-id>) — scroll once the data has rendered
  useEffect(() => {
    if (!rules || !window.location.hash) return;
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [rules]);

  return (
    <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 16, maxWidth: 1040 }}>
      <Card>
        <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>S/4HANA rule catalog</h2>
        <p style={{ fontSize: 13, color: "#6E6660", lineHeight: 1.6, margin: 0 }}>
          Every S/4HANA incompatibility this tool checks for, as inspectable data: each rule cites its
          SAP Note, quotes the official{" "}
          <a href={SIMPL_LIST_URL} target="_blank" rel="noreferrer" style={{ color: "#CC420B", fontWeight: 600, textDecoration: "none" }}>
            Simplification List for SAP S/4HANA 2023 ↗
          </a>{" "}
          verbatim with a page link (public document, no login), and states the deterministic detection
          spec its Tier-1 validator executes. This rule set covers the most frequent custom-code
          simplification items; SAP&apos;s full catalog contains hundreds — rules are seeded reference
          data, and new rules of the supported detection types require no code. It complements, not
          replaces, a full ATC / SAP Readiness Check run.
        </p>
      </Card>

      {!rules && (
        <Card>
          <p style={{ fontSize: 14, color: "#A49C95" }}>Loading…</p>
        </Card>
      )}

      {rules?.map((r) => {
        const sev = SEVERITY_STYLES[r.severity] ?? SEVERITY_STYLES.medium;
        return (
          <div key={r.id} id={r.id} style={{ scrollMarginTop: 72 }}>
            <Card>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
                <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>{r.title}</h3>
                <Chip text={sev.label} color={sev.color} bg={sev.backgroundColor} />
                {r.remediation_effort && (
                  <Chip text={EFFORT_LABELS[r.remediation_effort] ?? r.remediation_effort} color="#6E6660" bg="#F0EDE8" />
                )}
                <span style={{ fontSize: 11, color: "#A49C95", fontFamily: "JetBrains Mono, monospace", marginLeft: "auto" }}>
                  {r.id}
                </span>
              </div>

              {r.simplification_item && (
                <div style={{ fontSize: 12, color: "#6E6660", marginBottom: 8 }}>
                  Simplification item: <span style={{ fontWeight: 600 }}>{r.simplification_item}</span>
                  {r.verified_release && (
                    <span style={{ color: "#A49C95" }}> · verified against the {r.verified_release} documentation set</span>
                  )}
                </div>
              )}

              <p style={{ fontSize: 13, color: "#1B1817", lineHeight: 1.6, marginBottom: 10 }}>{r.description}</p>

              {r.source_excerpt && (
                <blockquote style={{ borderLeft: "3px solid #E8E2DB", margin: "0 0 10px 0", padding: "2px 0 2px 12px" }}>
                  <p style={{ fontSize: 12.5, color: "#6E6660", fontStyle: "italic", lineHeight: 1.6, margin: 0 }}>
                    “{r.source_excerpt}”
                  </p>
                  <div style={{ fontSize: 11, color: "#A49C95", marginTop: 4 }}>
                    — Simplification List for SAP S/4HANA 2023, quoted verbatim
                    {r.excerpt_source_url && (
                      <>
                        {" · "}
                        <a href={r.excerpt_source_url} target="_blank" rel="noreferrer" style={{ color: "#CC420B", fontWeight: 600, textDecoration: "none" }}>
                          p.{r.excerpt_source_url.split("#page=")[1]} ↗
                        </a>
                      </>
                    )}
                  </div>
                </blockquote>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <DetectionSpec d={r.detection} />
                {r.replacement && (
                  <div style={{ fontSize: 12, color: "#1B1817", backgroundColor: "#FCEDE4", borderRadius: 6, padding: "6px 10px" }}>
                    <span style={{ fontWeight: 600, color: "#CC420B" }}>Replacement: </span>
                    {r.replacement}
                  </div>
                )}
                {r.effort_rationale && (
                  <div style={{ fontSize: 12, color: "#6E6660" }}>Effort rationale: {r.effort_rationale}</div>
                )}
                <div style={{ fontSize: 12, color: "#6E6660", display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
                  {r.sap_note && (
                    <a href={`https://me.sap.com/notes/${r.sap_note}`} target="_blank" rel="noreferrer" style={{ color: "#CC420B", fontWeight: 600, textDecoration: "none" }}>
                      SAP Note {r.sap_note} ↗
                    </a>
                  )}
                  {r.source_url && (
                    <a href={r.source_url} target="_blank" rel="noreferrer" style={{ color: "#6E6660", textDecoration: "none", borderBottom: "1px dotted #A49C95" }}>
                      public documentation ↗
                    </a>
                  )}
                  <span style={{ marginLeft: "auto", color: "#A49C95" }}>
                    {r.findings_count} finding{r.findings_count === 1 ? "" : "s"} across your systems
                    {r.findings_count > 0 && r.findings_count === r.findings_count_example ? " (examples)" : ""}
                  </span>
                </div>
              </div>
            </Card>
          </div>
        );
      })}

      {rules && (
        <p style={{ fontSize: 12, color: "#A49C95", lineHeight: 1.6 }}>
          SAP Notes open on me.sap.com (S-user login required — that is expected); the Simplification
          List links are public. At a customer deployment, the licensed Simplification Item Catalog or
          an ATC export can be ingested the same way — as seeded rule data.
        </p>
      )}
    </div>
  );
}
