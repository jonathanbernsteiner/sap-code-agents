"use client";

/**
 * Workspace area (/w/[id]/…) — [id] is the workspace name (globally unique,
 * URL-safe slug). One shared header with the workspace identity + badges and
 * the Overview | Objects | Report tab row; each tab is its own route, so
 * every tab is deep-linkable.
 */
import { useEffect } from "react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useWorkspace } from "../../../../components/useWorkspace";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "objects", label: "Objects" },
  { key: "report", label: "Report" },
] as const;

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const params = useParams<{ id: string }>();
  const pathname = usePathname();
  const name = decodeURIComponent(params.id);
  const { workspaces, current, setSelected } = useWorkspace();

  // Keep the global selection (chat scope, top-bar search) in sync with the
  // workspace being viewed.
  useEffect(() => {
    if (name) setSelected(name);
    // setSelected is stable in behavior (localStorage + state); depending on
    // it would re-run on every render of the hook.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);

  // Remember the last-opened tab per workspace — /w/<name> (and the smart
  // landing on "/") resolve back to it.
  const activeTab = pathname?.split("/")[3];
  useEffect(() => {
    if (name && activeTab && TABS.some((t) => t.key === activeTab)) {
      localStorage.setItem(`ws-tab:${name}`, activeTab);
    }
  }, [name, activeTab]);

  const loaded = workspaces.length > 0;
  const info = workspaces.find((w) => w.name === name) ?? (current?.name === name ? current : undefined);
  const notFound = loaded && !info;

  return (
    // Fixed header + tab row; the content area below scrolls on its own so
    // the tabs stay visible (the Objects tab relies on the bounded height).
    <div style={{ display: "flex", flexDirection: "column", height: "calc(100vh - 56px)", overflow: "hidden" }}>
      {/* Workspace header + tab row */}
      <div style={{ backgroundColor: "#FFFFFF", borderBottom: "1px solid #E8E2DB", padding: "16px 24px 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <Link
            href="/workspaces"
            style={{ fontSize: 13, color: "#A49C95", textDecoration: "none", whiteSpace: "nowrap" }}
          >
            Workspaces /
          </Link>
          <h1 style={{ fontSize: 17, fontWeight: 600, color: "#1B1817", margin: 0, fontFamily: "JetBrains Mono, monospace" }}>
            {name}
          </h1>
          {info?.kind === "example" && <HeaderBadge tone="accent">EXAMPLE</HeaderBadge>}
          {info?.simulated_usage && <HeaderBadge tone="accent">SIMULATED USAGE DATA</HeaderBadge>}
          {info && info.kind !== "example" && (
            <HeaderBadge tone="muted">
              {info.source} · ingested {String(info.seeded_at).slice(0, 10)}
            </HeaderBadge>
          )}
        </div>

        <nav style={{ display: "flex", gap: 24, marginTop: 12 }} aria-label="Workspace sections">
          {TABS.map((t) => {
            const href = `/w/${encodeURIComponent(name)}/${t.key}`;
            const active = pathname === href || pathname?.startsWith(href + "/");
            return (
              <Link
                key={t.key}
                href={href}
                aria-current={active ? "page" : undefined}
                style={{
                  fontSize: 13,
                  fontWeight: 600,
                  color: active ? "#1B1817" : "#6E6660",
                  textDecoration: "none",
                  padding: "6px 2px 10px",
                  borderBottom: active ? "2px solid #F04E0D" : "2px solid transparent",
                  marginBottom: -1,
                }}
              >
                {t.label}
              </Link>
            );
          })}
        </nav>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
        {notFound ? (
          <div style={{ padding: 24 }}>
            <p style={{ fontSize: 14, color: "#6E6660" }}>
              Workspace <span style={{ fontFamily: "JetBrains Mono, monospace" }}>{name}</span> was not found
              (or is not visible to your company).{" "}
              <Link href="/workspaces" style={{ color: "#CC420B", fontWeight: 600 }}>
                Back to workspaces
              </Link>
            </p>
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

function HeaderBadge({ children, tone }: { children: React.ReactNode; tone: "accent" | "muted" }) {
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
