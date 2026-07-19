"use client";

import LegacyWorkspaceRedirect from "../../components/LegacyWorkspaceRedirect";

// Smart landing: straight into the last-opened workspace (its last tab);
// the workspace list only when there is no valid stored selection.
export default function Home() {
  return <LegacyWorkspaceRedirect />;
}
