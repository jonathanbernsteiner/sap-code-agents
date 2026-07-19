// Sidebar navigation. `icon` must match a key in the iconMap inside
// components/layout/Sidebar.tsx.

export interface NavItem {
  key: string;
  label: string;
  path: string;
  icon: string;
}

export const navItems: NavItem[] = [
  // Overview/Objects/Report live as tabs inside a workspace (/w/[id]/…, with
  // the workspace switcher in its header); the global sidebar only carries
  // the cross-workspace surfaces.
  { key: "connections", label: "Connections", path: "/connections", icon: "Plug" },
  { key: "chat", label: "Chat", path: "/chat", icon: "MessageSquare" },
  // Settings is the pinned gear in the sidebar footer (see Sidebar.tsx).
];
