"use client";

/**
 * Connect a source — dedicated setup page, kept off the workspace list on
 * purpose: connecting happens rarely and this flow will grow (today a public
 * git URL; later e.g. direct SAP system connections with their own
 * credentials/config). Submitting starts an ingestion job and forwards to
 * its progress screen (/ingest/<job>).
 */
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Card from "../../../../components/ui/Card";

/** Mirrors lib/ingest/git.ts workspaceNameForUrl — preview only; the server
 *  derives the authoritative name. */
function derivedName(url: string): string {
  const base = url.trim().replace(/\/+$/, "").replace(/\.git$/, "").split("/").pop() ?? "";
  return base.toLowerCase().replace(/[^a-z0-9-_]/g, "-").replace(/^-+|-+$/g, "");
}

/** Mirrors lib/ingest/git.ts normalizeWorkspaceName — preview only. */
function normalizedName(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9-_]+/g, "-").replace(/^-+|-+$/g, "");
}

export default function ConnectSourcePage() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // the name the workspace will actually get (custom wins; else URL-derived)
  const effectiveName = name.trim() ? normalizedName(name) : derivedName(url);

  const connect = async () => {
    if (!url.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim(), ...(name.trim() ? { name: name.trim() } : {}) }),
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

  return (
    <div style={{ padding: 24, maxWidth: 720, display: "flex", flexDirection: "column", gap: 16 }}>
      <div>
        <Link href="/workspaces" style={{ fontSize: 13, color: "#A49C95", textDecoration: "none" }}>
          ← Workspaces
        </Link>
        <h2 style={{ fontSize: 16, fontWeight: 600, margin: "8px 0 0" }}>Connect a source</h2>
        <p style={{ fontSize: 13, color: "#6E6660", marginTop: 4 }}>
          A connected source becomes a workspace: parsed objects, call graph, auto-docs and the
          S/4HANA migration report.
        </p>
      </div>

      <Card>
        <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>Git repository</h3>
        <p style={{ fontSize: 12, color: "#6E6660", marginBottom: 12 }}>
          Paste a public HTTPS git URL of an ABAP repository (abapGit layout). Caps: 3,000 ABAP files /
          25 MB source. One ingestion runs at a time; further requests queue.
        </p>
        <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#6E6660", marginBottom: 6 }}>
          Repository URL
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && connect()}
            placeholder="https://github.com/abap2xlsx/abap2xlsx"
            autoFocus
            style={{
              display: "block", width: "100%", marginTop: 6, fontSize: 13,
              fontFamily: "JetBrains Mono, monospace", padding: "9px 12px",
              backgroundColor: "#FAF8F5", border: "1px solid #E8E2DB", borderRadius: 8, outline: "none",
            }}
          />
        </label>

        <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#6E6660", margin: "12px 0 6px" }}>
          Workspace name <span style={{ fontWeight: 400 }}>(optional)</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && connect()}
            placeholder={derivedName(url) || "defaults to the repository name"}
            style={{
              display: "block", width: "100%", marginTop: 6, fontSize: 13,
              fontFamily: "JetBrains Mono, monospace", padding: "9px 12px",
              backgroundColor: "#FAF8F5", border: "1px solid #E8E2DB", borderRadius: 8, outline: "none",
            }}
          />
        </label>
        <p style={{ fontSize: 11, color: "#A49C95", margin: "0 0 12px" }}>
          Shown everywhere the workspace appears (list, tabs, chat, reports).
          Lowercase letters, numbers, - and _{effectiveName ? <> — will be created as <span style={{ fontFamily: "JetBrains Mono, monospace", color: "#6E6660" }}>{effectiveName}</span></> : null}.
        </p>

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
        {error && <p style={{ fontSize: 12, color: "#CC420B", marginTop: 8 }}>{error}</p>}
      </Card>

      <p style={{ fontSize: 12, color: "#A49C95" }}>
        More source types (e.g. a direct SAP system connection) will plug in here.
      </p>
    </div>
  );
}
