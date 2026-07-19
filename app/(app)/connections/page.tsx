"use client";

/**
 * Connections — source administration. Connect a repository, see every
 * connected source with its ingestion pipeline status, re-ingest, delete
 * (cascade per CO-03). Source names link into their workspace; day-to-day
 * navigation between workspaces happens via the workspace switcher in the
 * workspace header, not here.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Card from "../../../components/ui/Card";
import type { IngestionJobInfo, PendingJob, WorkspaceInfo } from "../../../components/useWorkspace";

const ACTIVE_STATUSES = ["queued", "cloning", "parsing", "graph", "summarizing"];

/** Mirrors lib/ingest/git.ts workspaceNameForUrl — preview only. */
function derivedName(url: string): string {
  const base = url.trim().replace(/\/+$/, "").replace(/\.git$/, "").split("/").pop() ?? "";
  return base.toLowerCase().replace(/[^a-z0-9-_]/g, "-").replace(/^-+|-+$/g, "");
}

/** Mirrors lib/ingest/git.ts normalizeWorkspaceName — preview only. */
function normalizedName(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9-_]+/g, "-").replace(/^-+|-+$/g, "");
}

function jobStageLabel(j: IngestionJobInfo): string {
  switch (j.status) {
    case "queued":
      return "queued";
    case "cloning":
      return "cloning repository";
    case "parsing":
      return j.files_total ? `parsing ${j.files_parsed ?? 0}/${j.files_total} files` : "parsing";
    case "graph":
      return "building call graph";
    case "summarizing":
      return j.summaries_planned
        ? `auto-docs ${j.summaries_done ?? 0}/${j.summaries_planned}`
        : "generating auto-docs";
    default:
      return j.status;
  }
}

export default function ConnectionsPage() {
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[] | null>(null);
  const [pendingJobs, setPendingJobs] = useState<PendingJob[]>([]);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await fetch("/api/workspaces").then((r) => r.json());
      setWorkspaces(d.workspaces ?? []);
      setPendingJobs(d.pending_jobs ?? []);
      return { workspaces: (d.workspaces ?? []) as WorkspaceInfo[], pending: (d.pending_jobs ?? []) as PendingJob[] };
    } catch {
      return null;
    }
  }, []);

  // poll while any ingestion is active so pipeline status updates live
  useEffect(() => {
    let stopped = false;
    async function tick() {
      if (stopped) return;
      const res = await load();
      const active =
        !!res &&
        (res.pending.some((j) => ACTIVE_STATUSES.includes(j.status)) ||
          res.workspaces.some((w) => w.last_job && ACTIVE_STATUSES.includes(w.last_job.status)));
      timer.current = setTimeout(tick, active ? 2000 : 15000);
    }
    tick();
    return () => {
      stopped = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [load]);

  const startIngest = async (url: string, name?: string): Promise<string | null> => {
    try {
      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, ...(name ? { name } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) return data.error ?? "Ingestion could not be started.";
      await load();
      return null;
    } catch {
      return "Ingestion could not be started.";
    }
  };

  const remove = async (name: string) => {
    if (!window.confirm(`Delete system "${name}" and all its analysis data? This cannot be undone.`)) return;
    setError(null);
    const res = await fetch(`/api/workspaces?name=${encodeURIComponent(name)}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Delete failed.");
    }
    await load();
  };

  const dismissJob = async (id: string) => {
    setError(null);
    const res = await fetch(`/api/ingest/jobs/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not dismiss the job.");
    }
    await load();
  };

  return (
    <div style={{ padding: 24, maxWidth: 900, display: "flex", flexDirection: "column", gap: 16 }}>
      <ConnectCard onIngest={startIngest} />

      {error && (
        <div style={{ fontSize: 13, color: "#CC420B", backgroundColor: "#FCEDE4", border: "1px solid #F6D9CB", borderRadius: 8, padding: "10px 12px" }}>
          {error}
        </div>
      )}

      <Card>
        <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>Connected systems</h2>
        {workspaces === null && <p style={{ fontSize: 13, color: "#A49C95" }}>Loading…</p>}
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {pendingJobs.map((j) => (
            <PendingJobRow key={j.id} job={j} onRetry={startIngest} onDismiss={dismissJob} />
          ))}
          {(workspaces ?? []).map((w) => (
            <SourceRow key={w.name} w={w} onReingest={startIngest} onDelete={remove} />
          ))}
        </div>
      </Card>
    </div>
  );
}

function ConnectCard({ onIngest }: { onIngest: (url: string, name?: string) => Promise<string | null> }) {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const effectiveName = name.trim() ? normalizedName(name) : derivedName(url);

  const connect = async () => {
    if (!url.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    const err = await onIngest(url.trim(), name.trim() || undefined);
    if (err) setError(err);
    else {
      setUrl("");
      setName("");
    }
    setSubmitting(false);
  };

  return (
    <Card>
      <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Connect a system</h2>
      <p style={{ fontSize: 12, color: "#6E6660", marginBottom: 12 }}>
        Currently: public ABAP git repositories. A direct SAP system connection would plug in here.
        Paste a public HTTPS git URL of an ABAP repository (abapGit layout). Caps: 3,000 ABAP files /
        25 MB source. One ingestion runs at a time; further requests queue.
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && connect()}
          placeholder="https://github.com/abap2xlsx/abap2xlsx"
          style={{
            flex: "2 1 320px", fontSize: 13, fontFamily: "JetBrains Mono, monospace", padding: "9px 12px",
            backgroundColor: "#FAF8F5", border: "1px solid #E8E2DB", borderRadius: 8, outline: "none",
          }}
        />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && connect()}
          placeholder={derivedName(url) || "system name (optional)"}
          style={{
            flex: "1 1 180px", fontSize: 13, fontFamily: "JetBrains Mono, monospace", padding: "9px 12px",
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
      {effectiveName && (
        <p style={{ fontSize: 11, color: "#A49C95", marginTop: 8, marginBottom: 0 }}>
          Will be created as{" "}
          <span style={{ fontFamily: "JetBrains Mono, monospace", color: "#6E6660" }}>{effectiveName}</span>
          {" "}— lowercase letters, numbers, - and _.
        </p>
      )}
      {error && <p style={{ fontSize: 12, color: "#CC420B", marginTop: 8, marginBottom: 0 }}>{error}</p>}
    </Card>
  );
}

function Badge({ children, tone }: { children: React.ReactNode; tone: "accent" | "muted" | "failed" }) {
  return (
    <span
      style={{
        fontSize: 11, fontWeight: 600, borderRadius: 6, padding: "2px 8px", whiteSpace: "nowrap",
        color: tone === "muted" ? "#6E6660" : "#CC420B",
        backgroundColor: tone === "muted" ? "#F0EDE8" : "#FCEDE4",
      }}
    >
      {children}
    </span>
  );
}

function StatusChip({ job }: { job: IngestionJobInfo }) {
  if (ACTIVE_STATUSES.includes(job.status)) {
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 600, color: "#CC420B" }}>
        <span style={{ width: 7, height: 7, borderRadius: "50%", backgroundColor: "#F04E0D" }} />
        INGESTING — {jobStageLabel(job)}
      </span>
    );
  }
  if (job.status === "failed") {
    return <Badge tone="failed">FAILED</Badge>;
  }
  return <span style={{ fontSize: 11, fontWeight: 600, color: "#A49C95" }}>READY</span>;
}

function ActionButton({ label, onClick, danger, disabled }: { label: string; onClick: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        fontSize: 12, fontWeight: 600, color: danger ? "#CC420B" : "#1B1817",
        backgroundColor: "#FFFFFF", border: "1px solid #E8E2DB", borderRadius: 8,
        padding: "6px 12px", cursor: disabled ? "default" : "pointer", fontFamily: "inherit",
        opacity: disabled ? 0.5 : 1, flexShrink: 0,
      }}
    >
      {label}
    </button>
  );
}

/** A source with no workspace row yet — fresh ingestion or failed attempt. */
function PendingJobRow({
  job, onRetry, onDismiss,
}: {
  job: PendingJob;
  onRetry: (url: string, name?: string) => Promise<string | null>;
  onDismiss: (id: string) => void;
}) {
  const active = ACTIVE_STATUSES.includes(job.status);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", border: "1px solid #E8E2DB", borderRadius: 10, backgroundColor: "#FFFFFF" }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 2, flexWrap: "wrap" }}>
          <span style={{ fontSize: 14, fontWeight: 600, fontFamily: "JetBrains Mono, monospace", color: "#1B1817" }}>
            {job.workspace_name}
          </span>
          <Badge tone="muted">{job.git_url}</Badge>
          <StatusChip job={job} />
        </div>
        {job.status === "failed" && job.error && (
          <div style={{ fontSize: 12, color: "#CC420B", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {job.error}
          </div>
        )}
        {active && (
          <Link href={`/ingest/${job.id}`} style={{ fontSize: 12, color: "#CC420B", fontWeight: 600 }}>
            View pipeline →
          </Link>
        )}
      </div>
      {job.status === "failed" && (
        <>
          <ActionButton label="Retry" onClick={() => onRetry(job.git_url, job.workspace_name)} />
          <ActionButton label="Dismiss" onClick={() => onDismiss(job.id)} danger />
        </>
      )}
    </div>
  );
}

function SourceRow({
  w, onReingest, onDelete,
}: {
  w: WorkspaceInfo;
  onReingest: (url: string, name?: string) => Promise<string | null>;
  onDelete: (name: string) => void;
}) {
  const router = useRouter();
  const [reingesting, setReingesting] = useState(false);
  const active = !!w.last_job && ACTIVE_STATUSES.includes(w.last_job.status);
  const findings = Number(w.tier1_findings) + Number(w.tier2_findings);

  const reingest = async () => {
    if (!window.confirm(`Re-ingest "${w.name}" from ${w.source}? The system is replaced by the fresh ingestion.`)) return;
    setReingesting(true);
    const err = await onReingest(w.source, w.name);
    if (err) window.alert(err);
    setReingesting(false);
  };

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", border: "1px solid #E8E2DB", borderRadius: 10, backgroundColor: "#FFFFFF" }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 2, flexWrap: "wrap" }}>
          {/* straight to Overview — the sidebar "Workspace" item takes over,
              no visual discontinuity */}
          <button
            onClick={() => router.push(`/w/${encodeURIComponent(w.name)}/overview`)}
            style={{ fontSize: 14, fontWeight: 600, color: "#1B1817", background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "JetBrains Mono, monospace" }}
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
          {w.simulated_usage && <Badge tone="accent">SIMULATED USAGE</Badge>}
          {w.kind === "ingested" && w.last_job && <StatusChip job={w.last_job} />}
        </div>
        <div style={{ fontSize: 12, color: "#6E6660", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {Number(w.objects).toLocaleString("en-US")} objects · {Number(w.call_edges).toLocaleString("en-US")} call edges
          {findings > 0 ? ` · ${findings.toLocaleString("en-US")} findings (T1+T2)` : " · no report run yet"}
          {Number(w.usage_rows) > 0 ? ` · usage data${w.simulated_usage ? " (simulated)" : ""}` : " · no usage data"}
        </div>
        {w.last_job?.status === "failed" && w.last_job.error && (
          <div style={{ fontSize: 12, color: "#CC420B", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            Last ingestion failed: {w.last_job.error}
          </div>
        )}
        {active && w.last_job && (
          <Link href={`/ingest/${w.last_job.id}`} style={{ fontSize: 12, color: "#CC420B", fontWeight: 600 }}>
            View pipeline →
          </Link>
        )}
      </div>
      {w.kind === "ingested" && (
        <>
          <ActionButton label={reingesting ? "Starting…" : "Re-ingest"} onClick={reingest} disabled={reingesting || active} />
          <ActionButton label="Delete" onClick={() => onDelete(w.name)} danger disabled={active} />
        </>
      )}
    </div>
  );
}
