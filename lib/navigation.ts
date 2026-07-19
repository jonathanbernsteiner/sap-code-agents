// Sidebar navigation. `icon` must match a key in the iconMap inside
// components/layout/Sidebar.tsx.

export interface NavItem {
  key: string;
  label: string;
  path: string;
  icon: string;
}

export const navItems: NavItem[] = [
  { key: "overview", label: "Overview", path: "/overview", icon: "LayoutDashboard" },
  { key: "workspaces", label: "Workspaces", path: "/workspaces", icon: "FolderGit2" },
  { key: "chat", label: "Chat", path: "/chat", icon: "MessageSquare" },
  { key: "objects", label: "Objects", path: "/objects", icon: "Boxes" },
  { key: "report", label: "Migration Report", path: "/report", icon: "FileText" },
  // Settings is the pinned gear in the sidebar footer (see Sidebar.tsx).
];
