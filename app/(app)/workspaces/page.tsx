"use client";

/**
 * B3 — workspace management: example workspaces (badged), user-ingested
 * workspaces (source URL + ingestion date, deletable), and "Connect a
 * repository" (public git URL → ingestion job → progress screen).
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import Card from "../../../components/ui/Card";
import { useWorkspace, type WorkspaceInfo } from "../../../components/useWorkspace";

export default function WorkspacesPage() {
  const router = useRouter();
  const { workspaces, setSelected } = useWorkspace();
  const [url, setUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const connect = async () => {
    if (!url.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Ingestion could not be started.");
      } else {
        router.push(`/ingest/${data.job.id}`);
      }
    } catch {
      setError("Ingestion could not be started.");
    } finally {
      setSubmitting(false);
    }
  };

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

  const open = (name: string) => {
    setSelected(name); // keeps chat + top-bar search scoped to the same workspace
    router.push(`/w/${encodeURIComponent(name)}/overview`);
  };

  return (
    <div style={{ padding: 24, maxWidth: 900, display: "flex", flexDirection: "column", gap: 16 }}>
      <Card>
        <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Connect a repository</h2>
        <p style={{ fontSize: 12, color: "#6E6660", marginBottom: 12 }}>
          Paste a public HTTPS git URL of an ABAP repository (abapGit layout). Caps: 3,000 ABAP files / 25 MB
          source. One ingestion runs at a time; further requests queue.
        </p>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && connect()}
            placeholder="https://github.com/abap2xlsx/abap2xlsx"
            style={{
              flex: 1, fontSize: 13, fontFamily: "JetBrains Mono, monospace", padding: "9px 12px",
              backgroundColor: "#FAF8F5", border: "1px solid #E8E2DB", borderRadius: 8, outline: "none",
            }}
          />
          <button
            onClick={connect}
            disabled={submitting || !url.trim()}
            style={{
              fontSize: 13, fontWeight: 600, color: "#FFFFFF",
              backgroundColor: submitting || !url.trim() ? "#A49C95" : "#F04E0D",
              border: "none", borderRadius: 8, padding: "9px 16px",
              cursor: submitting || !url.trim() ? "default" : "pointer", fontFamily: "inherit",
            }}
          >
            {submitting ? "Starting…" : "Ingest"}
          </button>
        </div>
        {error && <p style={{ fontSize: 12, color: "#CC420B", marginTop: 8 }}>{error}</p>}
      </Card>

      <Card>
        <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>Workspaces</h2>
        {workspaces.length === 0 && <p style={{ fontSize: 13, color: "#A49C95" }}>Loading…</p>}
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {workspaces.map((w) => (
            <WorkspaceRow key={w.name} w={w} onOpen={open} onDelete={remove} deleting={deleting === w.name} />
          ))}
        </div>
      </Card>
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

function WorkspaceRow({
  w, onOpen, onDelete, deleting,
}: {
  w: WorkspaceInfo;
  onOpen: (name: string) => void;
  onDelete: (name: string) => void;
  deleting: boolean;
}) {
  const stats = [
    `${Number(w.objects).toLocaleString("en-US")} objects`,
    `${Number(w.call_edges).toLocaleString("en-US")} call edges`,
    `${Number(w.table_accesses).toLocaleString("en-US")} table accesses`,
    Number(w.tier1_findings) + Number(w.tier2_findings) > 0
      ? `${Number(w.tier1_findings) + Number(w.tier2_findings)} findings (T1+T2)`
      : null,
    Number(w.usage_rows) > 0 ? `usage data${w.simulated_usage ? " (simulated)" : ""}` : "no usage data",
  ].filter(Boolean);

  return (
    <div
      style={{
        display: "flex", alignItems: "center", gap: 12, padding: "12px 14px",
        border: "1px solid #E8E2DB", borderRadius: 10, backgroundColor: "#FFFFFF",
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 2 }}>
          <button
            onClick={() => onOpen(w.name)}
            style={{
              fontSize: 14, fontWeight: 600, color: "#1B1817", background: "none", border: "none",
              padding: 0, cursor: "pointer", fontFamily: "JetBrains Mono, monospace",
            }}
          >
            {w.name}
          </button>
          {w.kind === "example" ? (
            <Badge tone="accent">EXAMPLE</Badge>
          ) : (
            <Badge tone="muted">
              {w.source} · ingested {String(w.seeded_at).slice(0, 10)}
            </Badge>
          )}
        </div>
        <div style={{ fontSize: 12, color: "#6E6660", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {stats.join(" · ")}
        </div>
      </div>
      <button
        onClick={() => onOpen(w.name)}
        style={{
          fontSize: 12, fontWeight: 600, color: "#1B1817", backgroundColor: "#FFFFFF",
          border: "1px solid #E8E2DB", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontFamily: "inherit",
        }}
      >
        Open
      </button>
      {w.kind === "ingested" && (
        <button
          onClick={() => onDelete(w.name)}
          disabled={deleting}
          style={{
            fontSize: 12, fontWeight: 600, color: "#CC420B", backgroundColor: "#FFFFFF",
            border: "1px solid #E8E2DB", borderRadius: 8, padding: "6px 12px",
            cursor: deleting ? "default" : "pointer", fontFamily: "inherit",
          }}
        >
          {deleting ? "Deleting…" : "Delete"}
        </button>
      )}
    </div>
  );
}
