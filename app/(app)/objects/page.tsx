"use client";

import { useEffect, useRef, useState } from "react";
import Card from "../../../components/ui/Card";
import GradeBadge, { type Grade } from "../../../components/ui/GradeBadge";
import Markdown, { stripMarkdown } from "../../../components/Markdown";
import MermaidDiagram from "../../../components/MermaidDiagram";
import WorkspacePicker from "../../../components/WorkspacePicker";
import { useWorkspace } from "../../../components/useWorkspace";

interface ObjectRow {
  name: string;
  object_type: string;
  category: string | null;
  parse_status: string;
  summary_snippet: string;
  call_count_24m: string | null;
  last_executed: string | null;
  simulated: boolean | null;
  inbound_refs: string;
  grade: Grade;
  process_areas: string[] | null;
}

interface Finding {
  tier: number;
  title: string;
  detail: string;
  evidence_file: string | null;
  evidence_line: number | null;
  evidence: string | null;
  validator: string | null;
  validator_passed: boolean | null;
  severity: string | null;
  replacement: string | null;
  sap_note: string | null;
  source_url: string | null;
}

interface Detail {
  object: {
    name: string;
    object_type: string;
    category: string | null;
    files: string[];
    parse_status: string;
    summary: string | null;
    summary_model: string | null;
    source: string;
  };
  grade: Grade;
  process_areas: string[];
  usage: { call_count_24m: string; last_executed: string | null; simulated: boolean } | null;
  simulated_usage: boolean;
  findings: Finding[];
  mermaid: string | null;
}

export default function ObjectsPage() {
  const { workspaces, selected, setSelected } = useWorkspace();
  const [rows, setRows] = useState<ObjectRow[]>([]);
  const [filter, setFilter] = useState("");
  const [gradeFilter, setGradeFilter] = useState("");
  const [areaFilter, setAreaFilter] = useState("");
  const [active, setActive] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [focusConsumed, setFocusConsumed] = useState(false);

  // reset selection when the user switches to a DIFFERENT workspace (not on
  // the initial load, which must keep a ?focus= deep-link selection alive)
  const prevWorkspace = useRef<string>("");
  useEffect(() => {
    if (prevWorkspace.current && prevWorkspace.current !== selected) {
      setActive(null);
      setDetail(null);
    }
    if (selected) prevWorkspace.current = selected;
  }, [selected]);

  // deep links: /objects?focus=NAME (top-bar search), ?grade=D (overview
  // grade segment), ?area=Purchasing (process chips / overview panel)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const focus = params.get("focus");
    if (focus) {
      setFilter(focus.toUpperCase());
      setActive(focus.toUpperCase());
    }
    setGradeFilter(params.get("grade") ?? "");
    setAreaFilter(params.get("area") ?? "");
    setFocusConsumed(true);
  }, []);

  useEffect(() => {
    if (!selected || !focusConsumed) return;
    const qs = new URLSearchParams({ workspace: selected, q: filter });
    if (gradeFilter) qs.set("grade", gradeFilter);
    if (areaFilter) qs.set("process_area", areaFilter);
    fetch(`/api/objects?${qs}`)
      .then((r) => r.json())
      .then((d) => setRows(d.objects ?? []));
  }, [selected, filter, gradeFilter, areaFilter, focusConsumed]);

  useEffect(() => {
    if (!selected || !active) return;
    setDetail(null);
    fetch(`/api/object?workspace=${encodeURIComponent(selected)}&name=${encodeURIComponent(active)}`)
      .then((r) => r.json())
      .then(setDetail);
  }, [selected, active]);

  return (
    <div style={{ padding: 24, display: "flex", gap: 16, height: "calc(100vh - 56px)" }}>
      <div style={{ width: 420, display: "flex", flexDirection: "column", gap: 12 }}>
        <WorkspacePicker workspaces={workspaces} selected={selected} onChange={setSelected} />
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter by name…"
          style={{
            fontSize: 13,
            padding: "8px 12px",
            borderRadius: 8,
            border: "1px solid #E8E2DB",
            backgroundColor: "#FAF8F5",
            outline: "none",
            fontFamily: "inherit",
          }}
        />
        {(gradeFilter || areaFilter) && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {gradeFilter && (
              <FilterChip label={`Grade: ${gradeFilter}`} onClear={() => setGradeFilter("")} />
            )}
            {areaFilter && (
              <FilterChip label={`Process: ${areaFilter}`} onClear={() => setAreaFilter("")} />
            )}
          </div>
        )}
        <div style={{ overflowY: "auto", flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
          {rows.map((o) => (
            <button
              key={`${o.object_type}|${o.name}`}
              onClick={() => setActive(o.name)}
              style={{
                textAlign: "left",
                backgroundColor: active === o.name ? "#FCEDE4" : "#FFFFFF",
                border: `1px solid ${active === o.name ? "#F04E0D" : "#E8E2DB"}`,
                borderRadius: 10,
                padding: "10px 12px",
                cursor: "pointer",
                fontFamily: "inherit",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                  <GradeBadge grade={o.grade} size={16} />
                  <span style={{ fontSize: 13, fontWeight: 600, color: "#1B1817", fontFamily: "JetBrains Mono, monospace", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {o.name}
                  </span>
                </span>
                <span style={{ fontSize: 11, color: "#A49C95", flexShrink: 0 }}>{o.object_type}</span>
              </div>
              <div style={{ fontSize: 12, color: "#6E6660", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {stripMarkdown(o.summary_snippet || "") || (o.parse_status === "failed" ? "parse failed — raw source stored" : "")}
              </div>
              <div style={{ fontSize: 11, color: "#A49C95", marginTop: 4, display: "flex", gap: 10, flexWrap: "wrap" }}>
                <span>{o.inbound_refs} inbound refs</span>
                {o.call_count_24m !== null && (
                  <span>
                    {Number(o.call_count_24m).toLocaleString("en-US")} calls/24m
                    {o.simulated ? " (simulated)" : ""}
                  </span>
                )}
                {o.category && <span>{o.category}</span>}
                {(o.process_areas ?? []).map((a) => (
                  <ProcessChip key={a} area={a} onClick={() => setAreaFilter(a)} />
                ))}
              </div>
            </button>
          ))}
          {rows.length === 0 && <div style={{ fontSize: 13, color: "#A49C95", padding: 12 }}>No objects.</div>}
        </div>
      </div>

      <div style={{ flex: 1, overflowY: "auto" }}>
        {!active && (
          <Card>
            <p style={{ fontSize: 14, color: "#6E6660" }}>Select an object to see its documentation, dependencies and findings.</p>
          </Card>
        )}
        {active && !detail && (
          <Card>
            <p style={{ fontSize: 14, color: "#A49C95" }}>Loading {active}…</p>
          </Card>
        )}
        {detail && detail.object && (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <Card>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                  <GradeBadge grade={detail.grade} size={22} />
                  <h2 style={{ fontSize: 17, fontWeight: 600, fontFamily: "JetBrains Mono, monospace" }}>{detail.object.name}</h2>
                  {detail.process_areas.map((a) => (
                    <ProcessChip key={a} area={a} onClick={() => { setAreaFilter(a); }} />
                  ))}
                </span>
                <span style={{ fontSize: 12, color: "#A49C95", flexShrink: 0 }}>
                  {detail.object.object_type}
                  {detail.object.category ? ` · ${detail.object.category}` : ""} · parse {detail.object.parse_status}
                </span>
              </div>
              {detail.object.summary ? (
                <>
                  <div style={{ marginTop: 10 }}>
                    <Markdown>{detail.object.summary}</Markdown>
                  </div>
                  <p style={{ fontSize: 11, color: "#A49C95", marginTop: 8 }}>
                    Auto-generated documentation ({detail.object.summary_model}); grounded in the stored source below.
                  </p>
                </>
              ) : (
                <p style={{ fontSize: 13, color: "#A49C95", marginTop: 10 }}>No summary generated.</p>
              )}
              {detail.usage && (
                <p style={{ fontSize: 13, color: "#6E6660", marginTop: 8 }}>
                  Usage (24 months): <strong>{Number(detail.usage.call_count_24m).toLocaleString("en-US")}</strong> calls
                  {detail.usage.last_executed ? `, last executed ${String(detail.usage.last_executed).slice(0, 10)}` : ", never executed"}
                  {detail.usage.simulated && (
                    <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 600, color: "#CC420B", backgroundColor: "#FCEDE4", borderRadius: 6, padding: "2px 8px" }}>
                      SIMULATED
                    </span>
                  )}
                </p>
              )}
            </Card>

            {detail.findings.length > 0 && (
              <Card>
                <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 10 }}>S/4HANA findings</h3>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {detail.findings.map((f, i) => (
                    <div key={i} style={{ borderLeft: `3px solid ${f.tier === 1 ? "#F04E0D" : f.tier === 2 ? "#A49C95" : "#E8E2DB"}`, paddingLeft: 12 }}>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>
                        Tier {f.tier} — {f.title}
                        {f.sap_note && <span style={{ fontWeight: 400, color: "#6E6660" }}> · SAP Note {f.sap_note}</span>}
                      </div>
                      <div style={{ fontSize: 13, color: "#6E6660", marginTop: 2 }}>{f.detail}</div>
                      {f.evidence && (
                        <pre style={{ fontSize: 12, fontFamily: "JetBrains Mono, monospace", backgroundColor: "#FAF8F5", border: "1px solid #E8E2DB", borderRadius: 6, padding: 8, marginTop: 6, whiteSpace: "pre-wrap" }}>
                          {f.evidence_file}:{f.evidence_line} {f.evidence}
                        </pre>
                      )}
                      {/* CO-04: display-only remediation — Tier-1 renders the
                          rule's seeded replacement, Tier-2 is expert-review */}
                      {f.tier === 1 && f.replacement && (
                        <div style={{ fontSize: 12, color: "#1B1817", backgroundColor: "#FCEDE4", borderRadius: 6, padding: "8px 10px", marginTop: 6 }}>
                          <span style={{ fontWeight: 600, color: "#CC420B" }}>Suggested remediation: </span>
                          {f.replacement}
                        </div>
                      )}
                      {f.tier === 2 && (
                        <div style={{ fontSize: 12, color: "#6E6660", marginTop: 6 }}>
                          <span style={{ fontWeight: 600 }}>Requires expert review</span> — evidence-linked
                          finding; interpretation is not machine-verified.
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {detail.mermaid && (
              <Card>
                <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>Dependencies</h3>
                <p style={{ fontSize: 11, color: "#A49C95", marginBottom: 10 }}>
                  Computed from extracted call edges — dashed nodes are not in this workspace.
                </p>
                <MermaidDiagram definition={detail.mermaid} />
              </Card>
            )}

            <Card>
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 10 }}>Source</h3>
              <pre style={{ fontSize: 12, fontFamily: "JetBrains Mono, monospace", backgroundColor: "#FAF8F5", border: "1px solid #E8E2DB", borderRadius: 8, padding: 12, overflowX: "auto", maxHeight: 480 }}>
                {detail.object.source.slice(0, 40000)}
              </pre>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}

function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, color: "#CC420B", backgroundColor: "#FCEDE4", borderRadius: 6, padding: "3px 8px" }}>
      {label}
      <button
        onClick={onClear}
        aria-label={`Clear filter ${label}`}
        style={{ background: "none", border: "none", color: "#CC420B", cursor: "pointer", padding: 0, fontSize: 12, lineHeight: 1, fontFamily: "inherit" }}
      >
        ✕
      </button>
    </span>
  );
}

/** Process-area chip (CO-05). A span, not a button — it renders inside the
 *  list-row buttons; clicks filter the list. */
function ProcessChip({ area, onClick }: { area: string; onClick: () => void }) {
  return (
    <span
      role="button"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.stopPropagation();
          onClick();
        }
      }}
      title={`Filter by process area ${area}`}
      style={{ fontSize: 11, fontWeight: 600, color: "#6E6660", backgroundColor: "#F0EDE8", borderRadius: 6, padding: "1px 7px", cursor: "pointer", whiteSpace: "nowrap" }}
    >
      {area}
    </span>
  );
}
