"use client";

/**
 * B1/B3 — live ingestion progress: polls /api/ingest/jobs/<id> while the
 * chunked worker runs (cloning → parsing → graph → summaries) and hands off
 * to the workspace when ready. Polling doubles as stall recovery.
 */
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Card from "../../../../components/ui/Card";

interface Job {
  id: string;
  git_url: string;
  workspace_name: string;
  status: "queued" | "cloning" | "parsing" | "summarizing" | "ready" | "failed";
  error: string | null;
  files_total: number | null;
  files_parsed: number | null;
  objects_total: number | null;
  edges_total: number | null;
  summaries_planned: number | null;
  summaries_done: number;
}

const STEPS = [
  { key: "cloning", label: "Cloning repository" },
  { key: "parsing", label: "Parsing ABAP sources" },
  { key: "graph", label: "Building object graph" },
  { key: "summaries", label: "Generating summaries" },
] as const;

function stepState(job: Job, step: (typeof STEPS)[number]["key"]): "done" | "active" | "pending" {
  const order = { queued: 0, cloning: 1, parsing: 2, summarizing: 4, ready: 5, failed: 5 } as const;
  const pos = order[job.status];
  switch (step) {
    case "cloning":
      return pos > 1 ? "done" : pos === 1 ? "active" : "pending";
    case "parsing":
      return pos > 2 ? "done" : pos === 2 ? "active" : "pending";
    case "graph":
      // graph insert happens inside the parsing invocation, right after parse
      return pos > 2 ? "done" : "pending";
    case "summaries":
      return job.status === "ready" ? "done" : job.status === "summarizing" ? "active" : "pending";
  }
}

export default function IngestProgressPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [job, setJob] = useState<Job | null>(null);
  const [notFound, setNotFound] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let stopped = false;
    async function poll() {
      if (stopped) return;
      try {
        const res = await fetch(`/api/ingest/jobs/${id}`);
        if (res.status === 404) {
          setNotFound(true);
          return;
        }
        const data = await res.json();
        if (data.job) {
          setJob(data.job);
          if (data.job.status === "ready" || data.job.status === "failed") return;
        }
      } catch {
        // transient — keep polling
      }
      timer.current = setTimeout(poll, 1500);
    }
    poll();
    return () => {
      stopped = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [id]);

  const openWorkspace = () => {
    if (!job) return;
    localStorage.setItem("workspace", job.workspace_name);
    router.push("/overview");
  };

  return (
    <div style={{ padding: 24, maxWidth: 700 }}>
      <Card>
        {notFound && <p style={{ fontSize: 13, color: "#CC420B" }}>Ingestion job not found.</p>}
        {!job && !notFound && <p style={{ fontSize: 13, color: "#A49C95" }}>Loading…</p>}
        {job && (
          <>
            <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 2 }}>
              Ingesting <span style={{ fontFamily: "JetBrains Mono, monospace" }}>{job.workspace_name}</span>
            </h2>
            <p style={{ fontSize: 12, color: "#6E6660", marginBottom: 16, fontFamily: "JetBrains Mono, monospace" }}>
              {job.git_url}
            </p>

            {job.status === "queued" && (
              <p style={{ fontSize: 13, color: "#6E6660", marginBottom: 12 }}>
                Queued — another ingestion is running; this one starts automatically when it finishes.
              </p>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 16 }}>
              {STEPS.map((s) => {
                const state = job.status === "failed" ? (stepState(job, s.key) === "done" ? "done" : "pending") : stepState(job, s.key);
                return (
                  <div key={s.key} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span
                      style={{
                        width: 18, height: 18, borderRadius: 9, display: "inline-flex", alignItems: "center",
                        justifyContent: "center", fontSize: 11, fontWeight: 700,
                        color: state === "pending" ? "#A49C95" : "#FFFFFF",
                        backgroundColor: state === "done" ? "#F04E0D" : state === "active" ? "#F04E0D" : "#F0EDE8",
                        opacity: state === "active" ? 0.75 : 1,
                      }}
                    >
                      {state === "done" ? "✓" : state === "active" ? "…" : ""}
                    </span>
                    <span style={{ fontSize: 13, color: state === "pending" ? "#A49C95" : "#1B1817", fontWeight: state === "active" ? 600 : 400 }}>
                      {s.label}
                      {s.key === "parsing" && job.files_total != null && ` — ${job.files_total.toLocaleString("en-US")} files`}
                      {s.key === "graph" && job.objects_total != null &&
                        ` — ${job.objects_total.toLocaleString("en-US")} objects, ${Number(job.edges_total ?? 0).toLocaleString("en-US")} edges`}
                      {s.key === "summaries" && job.summaries_planned != null && job.summaries_planned > 0 &&
                        ` — ${job.summaries_done}/${job.summaries_planned}${job.status === "ready" ? "" : " (rest generated on first access)"}`}
                    </span>
                  </div>
                );
              })}
            </div>

            {job.status === "summarizing" && job.summaries_planned ? (
              <div style={{ height: 6, borderRadius: 3, backgroundColor: "#F0EDE8", marginBottom: 16, overflow: "hidden" }}>
                <div
                  style={{
                    height: "100%", backgroundColor: "#F04E0D", transition: "width 0.6s",
                    width: `${Math.min(100, Math.round((100 * job.summaries_done) / job.summaries_planned))}%`,
                  }}
                />
              </div>
            ) : null}

            {job.status === "failed" && (
              <div style={{ fontSize: 13, color: "#CC420B", backgroundColor: "#FCEDE4", border: "1px solid #F6D9CB", borderRadius: 8, padding: "10px 12px", marginBottom: 12 }}>
                Ingestion failed: {job.error ?? "unknown error"}
              </div>
            )}

            <div style={{ display: "flex", gap: 8 }}>
              {job.status === "ready" && (
                <button
                  onClick={openWorkspace}
                  style={{ fontSize: 13, fontWeight: 600, color: "#FFFFFF", backgroundColor: "#F04E0D", border: "none", borderRadius: 8, padding: "9px 16px", cursor: "pointer", fontFamily: "inherit" }}
                >
                  Open workspace
                </button>
              )}
              <button
                onClick={() => router.push("/workspaces")}
                style={{ fontSize: 13, fontWeight: 600, color: "#1B1817", backgroundColor: "#FFFFFF", border: "1px solid #E8E2DB", borderRadius: 8, padding: "9px 16px", cursor: "pointer", fontFamily: "inherit" }}
              >
                Back to workspaces
              </button>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
