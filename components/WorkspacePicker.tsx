"use client";

import type { WorkspaceInfo } from "./useWorkspace";

export default function WorkspacePicker({
  workspaces,
  selected,
  onChange,
}: {
  workspaces: WorkspaceInfo[];
  selected: string;
  onChange: (name: string) => void;
}) {
  return (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "#6E6660" }}>
      Workspace
      <select
        value={selected}
        onChange={(e) => onChange(e.target.value)}
        style={{
          fontSize: 13,
          padding: "6px 10px",
          borderRadius: 8,
          border: "1px solid #E8E2DB",
          backgroundColor: "#FAF8F5",
          color: "#1B1817",
          fontFamily: "inherit",
        }}
      >
        {workspaces.map((w) => (
          <option key={w.name} value={w.name}>
            {w.name}
          </option>
        ))}
      </select>
    </label>
  );
}
