"use client";

/**
 * Workspaces — the analysis home. Pure list of workspace cards; every card is
 * a mini dashboard (headline stats, risk-grade bar, findings/retirement deep
 * links) and clicks straight into the workspace (its last-opened tab).
 * Connecting a new source lives on its own page (/workspaces/new) — the rare
 * setup action, kept out of the everyday list and free to grow (git today,
 * SAP system connections later).
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import Card from "../../../components/ui/Card";
import GradeBar from "../../../components/ui/GradeBar";
import { useWorkspace, type WorkspaceInfo } from "../../../components/useWorkspace";

export default function WorkspacesPage() {
  const router = useRouter();
  const { workspaces, setSelected } = useWorkspace();
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const remove = async (name: string) => {
    if (!window.confirm(`Delete workspace "${name}" and all its analysis data? This cannot be undone.`)) return;
    setDeleting(name);
    setError(null);
    const res = await fetch(`/api/workspaces?name=${encodeURIComponent(name)}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Delete failed.");
    } else {
      window.location.reload();
    }
    setDeleting(null);
  };

  const open = (name: string, path = "") => {
    setSelected(name); // keeps chat + top-bar search scoped to the same workspace
    router.push(`/w/${encodeURIComponent(name)}${path}`);
  };

  return (
    <div style={{ padding: 24, maxWidth: 900, display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Workspaces</h2>
        <button
          onClick={() => router.push("/workspaces/new")}
          style={{ fontSize: 13, fontWeight: 600, color: "#FFFFFF", backgroundColor: "#F04E0D", border: "none", borderRadius: 8, padding: "9px 16px", cursor: "pointer", fontFamily: "inherit" }}
        >
          ＋ Connect repository
        </button>
      </div>

      {error && (
        <div style={{ fontSize: 13, color: "#CC420B", backgroundColor: "#FCEDE4", border: "1px solid #F6D9CB", borderRadius: 8, padding: "10px 12px" }}>
          {error}
        </div>
      )}

      {workspaces.length === 0 && (
        <Card>
          <p style={{ fontSize: 13, color: "#A49C95" }}>Loading…</p>
        </Card>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {workspaces.map((w) => (
          <WorkspaceCard
            key={w.name}
            w={w}
            onOpen={open}
            onDelete={remove}
            deleting={deleting === w.name}
          />
        ))}
      </div>
    </div>
  );
}

function Badge({ children, tone }: { children: React.ReactNode; tone: "accent" | "muted" }) {
  return (
    <span
      style={{
        fontSize: 11, fontWeight: 600, borderRadius: 6, padding: "2px 8px", whiteSpace: "nowrap",
        color: tone === "accent" ? "#CC420B" : "#6E6660",
        backgroundColor: tone === "accent" ? "#FCEDE4" : "#F0EDE8",
      }}
    >
      {children}
    </span>
  );
}

/** Deep-link fragment inside a clickable card — stops the card's own click. */
function CardLink({ label, onGo }: { label: string; onGo: () => void }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onGo();
      }}
      style={{ fontSize: 12, color: "#CC420B", fontWeight: 600, background: "none", border: "none", cursor: "pointer", padding: 0, fontFamily: "inherit", whiteSpace: "nowrap" }}
    >
      {label}
    </button>
  );
}

function WorkspaceCard({
  w, onOpen, onDelete, deleting,
}: {
  w: WorkspaceInfo;
  onOpen: (name: string, path?: string) => void;
  onDelete: (name: string) => void;
  deleting: boolean;
}) {
  const [hover, setHover] = useState(false);
  const findings = Number(w.tier1_findings) + Number(w.tier2_findings);
  const retirement = w.retirement_candidates === null ? null : Number(w.retirement_candidates);
  const hasRun = !!w.grades;

  return (
    <div
      role="link"
      tabIndex={0}
      onClick={() => onOpen(w.name)}
      onKeyDown={(e) => e.key === "Enter" && onOpen(w.name)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: "flex", alignItems: "center", gap: 16, padding: "14px 16px",
        border: `1px solid ${hover ? "#F04E0D" : "#E8E2DB"}`, borderRadius: 10,
        backgroundColor: "#FFFFFF", cursor: "pointer", transition: "border-color 120ms ease",
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4, flexWrap: "wrap" }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: "#1B1817", fontFamily: "JetBrains Mono, monospace" }}>
            {w.name}
          </span>
          {w.kind === "example" ? (
            <Badge tone="accent">EXAMPLE</Badge>
          ) : (
            <Badge tone="muted">
              {w.source} · ingested {String(w.seeded_at).slice(0, 10)}
            </Badge>
          )}
          {w.simulated_usage && <Badge tone="accent">SIMULATED USAGE</Badge>}
        </div>

        <div style={{ fontSize: 12, color: "#6E6660", display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <CardLink
            label={`${Number(w.objects).toLocaleString("en-US")} objects`}
            onGo={() => onOpen(w.name, "/objects")}
          />
          <span>{Number(w.call_edges).toLocaleString("en-US")} call edges</span>
          {hasRun ? (
            <CardLink
              label={`${findings.toLocaleString("en-US")} findings (T1+T2)`}
              onGo={() => onOpen(w.name, "/report")}
            />
          ) : (
            <span>no report run yet</span>
          )}
          {retirement !== null && retirement > 0 && (
            <CardLink
              label={`${retirement} retirement candidate${retirement === 1 ? "" : "s"}`}
              onGo={() => onOpen(w.name, "/report")}
            />
          )}
          <span>
            {Number(w.usage_rows) > 0 ? `usage data${w.simulated_usage ? " (simulated)" : ""}` : "no usage data"}
          </span>
        </div>
      </div>

      {/* Risk-grade mini bar — clicking a segment filters that grade's objects */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ width: 150, flexShrink: 0 }}
        title={hasRun ? undefined : "No report run yet — grades appear after the first run"}
      >
        {hasRun ? (
          <>
            <GradeBar
              compact
              grades={w.grades!}
              onClick={(g) => onOpen(w.name, `/objects?grade=${encodeURIComponent(g)}`)}
            />
            <div style={{ fontSize: 10.5, color: "#A49C95", marginTop: 4, display: "flex", gap: 8 }}>
              {(["A", "B", "C", "D"] as const).map((g) => (
                <span key={g}>{g} {w.grades![g] ?? 0}</span>
              ))}
            </div>
          </>
        ) : (
          <div style={{ fontSize: 11, color: "#A49C95", textAlign: "right" }}>not graded yet</div>
        )}
      </div>

      {w.kind === "ingested" && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onDelete(w.name);
          }}
          disabled={deleting}
          style={{
            fontSize: 12, fontWeight: 600, color: "#CC420B", backgroundColor: "#FFFFFF",
            border: "1px solid #E8E2DB", borderRadius: 8, padding: "6px 12px",
            cursor: deleting ? "default" : "pointer", fontFamily: "inherit", flexShrink: 0,
          }}
        >
          {deleting ? "Deleting…" : "Delete"}
        </button>
      )}
    </div>
  );
}
