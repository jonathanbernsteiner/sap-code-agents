"use client";

/**
 * Pre-restructure deep links (/overview, /objects?grade=…, /report) carry no
 * workspace in the URL — the selection lived in localStorage. Forward them to
 * the workspace-scoped tab routes (/w/<name>/<tab>), keeping the query string
 * so ?focus=/?grade=/?area= deep links stay alive. Without a stored (still
 * existing) workspace, fall back to the workspace list.
 */
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function LegacyWorkspaceRedirect({ tab }: { tab: "overview" | "objects" | "report" }) {
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    const search = window.location.search;
    const stored = localStorage.getItem("workspace");
    fetch("/api/workspaces")
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        const list: { name: string }[] = d.workspaces ?? [];
        const target =
          stored && list.some((w) => w.name === stored) ? stored : list[0]?.name;
        if (target) router.replace(`/w/${encodeURIComponent(target)}/${tab}${search}`);
        else router.replace("/workspaces");
      })
      .catch(() => {
        if (!cancelled) router.replace("/workspaces");
      });
    return () => {
      cancelled = true;
    };
  }, [router, tab]);

  return (
    <div style={{ padding: 24 }}>
      <p style={{ fontSize: 14, color: "#A49C95" }}>Redirecting…</p>
    </div>
  );
}
