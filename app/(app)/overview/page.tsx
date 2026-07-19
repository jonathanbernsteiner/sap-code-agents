"use client";

import Card from "../../../components/ui/Card";
import { useWorkspace } from "../../../components/useWorkspace";

const num = (v: string | number) => Number(v).toLocaleString("en-US");

export default function OverviewPage() {
  const { workspaces } = useWorkspace();

  return (
    <div style={{ padding: 24, maxWidth: 1100 }}>
      <p style={{ color: "#6E6660", fontSize: 14, marginBottom: 20 }}>
        Ingested ABAP workspaces. Every number on this page is computed by SQL over the
        parsed codebase — nothing is estimated.
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(420px, 1fr))", gap: 16 }}>
        {workspaces.map((w) => (
          <Card key={w.name}>
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
              <h2 style={{ fontSize: 17, fontWeight: 600, color: "#1B1817" }}>{w.name}</h2>
              {w.simulated_usage && (
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: "#CC420B",
                    backgroundColor: "#FCEDE4",
                    borderRadius: 6,
                    padding: "2px 8px",
                  }}
                >
                  SIMULATED USAGE DATA
                </span>
              )}
            </div>
            <div style={{ fontSize: 12, color: "#A49C95", marginTop: 2, marginBottom: 16 }}>{w.source}</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
              <Stat label="Objects" value={num(w.objects)} />
              <Stat label="Call edges" value={num(w.call_edges)} />
              <Stat label="Table accesses" value={num(w.table_accesses)} />
              <Stat label="Parse failures" value={num(w.parse_failed)} />
              <Stat label="Summaries" value={num(w.summaries)} />
              <Stat label="Usage rows" value={w.usage_rows === "0" ? "none" : num(w.usage_rows)} />
              <Stat label="Tier 1 findings" value={num(w.tier1_findings)} accent />
              <Stat label="Tier 2 findings" value={num(w.tier2_findings)} />
            </div>
          </Card>
        ))}
        {workspaces.length === 0 && (
          <Card>
            <p style={{ color: "#6E6660", fontSize: 14 }}>
              No workspaces yet. Seed one with{" "}
              <code style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 13 }}>
                npm run seed -- --workspace &lt;name&gt; --source &lt;git-url-or-path&gt;
              </code>
            </p>
          </Card>
        )}
      </div>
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
