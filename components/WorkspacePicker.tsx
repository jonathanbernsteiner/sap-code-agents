"use client";

import type { WorkspaceInfo } from "./useWorkspace";
import Select from "./ui/Select";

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
      <Select
        ariaLabel="Workspace"
        value={selected}
        onChange={onChange}
        options={workspaces.map((w) => ({ value: w.name, label: w.name }))}
      />
    </label>
  );
}
