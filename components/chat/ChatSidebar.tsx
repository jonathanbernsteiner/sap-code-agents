"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Plus, Trash2, X } from "lucide-react";
import type { WorkspaceInfo } from "../useWorkspace";

export interface SessionInfo {
  id: string;
  title: string;
  updated_at: string;
  /** False for colleagues' sessions ("All company chats" view). */
  is_mine?: boolean;
  creator_name?: string;
}

/** "2m ago" / "3h ago" / "5d ago" — coarse on purpose. */
export function relativeTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString();
}

/** Short badge for a workspace: category for examples, source for ingested. */
function workspaceBadge(w: WorkspaceInfo): string {
  if (w.kind !== "ingested") return "example";
  const src = w.source.replace(/\.git$/, "");
  return src.split("/").filter(Boolean).pop() ?? "ingested";
}

export default function ChatSidebar({
  workspaces,
  selected,
  current,
  onSelectWorkspace,
  sessions,
  activeSessionId,
  scope,
  onScopeChange,
  onNewChat,
  onOpenSession,
  onDeleteSession,
}: {
  workspaces: WorkspaceInfo[];
  selected: string;
  current: WorkspaceInfo | undefined;
  onSelectWorkspace: (name: string) => void;
  sessions: SessionInfo[];
  activeSessionId: string | null;
  scope: "mine" | "company";
  onScopeChange: (scope: "mine" | "company") => void;
  onNewChat: () => void;
  onOpenSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setPickerOpen(false);
    };
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, []);

  return (
    <aside
      style={{
        width: 264,
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        backgroundColor: "#FAF8F5",
        borderRight: "1px solid #E8E2DB",
      }}
    >
      {/* Workspace switcher — context for everything below it */}
      <div ref={pickerRef} style={{ position: "relative", padding: 12, borderBottom: "1px solid #E8E2DB" }}>
        <button
          onClick={() => setPickerOpen((o) => !o)}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            width: "100%",
            padding: "8px 10px",
            borderRadius: 8,
            border: "1px solid #E8E2DB",
            backgroundColor: "#FFFFFF",
            cursor: "pointer",
            fontFamily: "inherit",
            textAlign: "left",
          }}
        >
          <span
            style={{
              flex: 1,
              fontSize: 13,
              fontWeight: 600,
              color: "#1B1817",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {selected || "…"}
          </span>
          {current && (
            <span
              style={{
                fontSize: 10,
                fontWeight: 600,
                color: "#6E6660",
                backgroundColor: "#F3EFEA",
                border: "1px solid #E8E2DB",
                borderRadius: 5,
                padding: "1px 6px",
                maxWidth: 90,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {workspaceBadge(current)}
            </span>
          )}
          <ChevronDown size={14} style={{ color: "#A49C95", flexShrink: 0 }} />
        </button>

        {pickerOpen && (
          <div
            style={{
              position: "absolute",
              top: "calc(100% - 4px)",
              left: 12,
              right: 12,
              backgroundColor: "#FFFFFF",
              border: "1px solid #E8E2DB",
              borderRadius: 10,
              boxShadow: "0 8px 24px rgba(23,20,18,0.12)",
              overflow: "hidden",
              zIndex: 30,
            }}
          >
            {workspaces.map((w) => (
              <button
                key={w.name}
                onClick={() => {
                  setPickerOpen(false);
                  if (w.name !== selected) onSelectWorkspace(w.name);
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  width: "100%",
                  padding: "8px 12px",
                  border: "none",
                  cursor: "pointer",
                  backgroundColor: w.name === selected ? "#FCEDE4" : "#FFFFFF",
                  fontFamily: "inherit",
                  textAlign: "left",
                }}
              >
                <span
                  style={{
                    flex: 1,
                    fontSize: 13,
                    fontWeight: w.name === selected ? 600 : 400,
                    color: "#1B1817",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {w.name}
                </span>
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 600,
                    color: "#6E6660",
                    backgroundColor: "#F3EFEA",
                    border: "1px solid #E8E2DB",
                    borderRadius: 5,
                    padding: "1px 6px",
                    maxWidth: 90,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {workspaceBadge(w)}
                </span>
              </button>
            ))}
          </div>
        )}

        {current?.simulated_usage && (
          <div
            style={{
              marginTop: 8,
              fontSize: 10,
              fontWeight: 600,
              color: "#CC420B",
              backgroundColor: "#FCEDE4",
              borderRadius: 6,
              padding: "3px 8px",
              textAlign: "center",
            }}
          >
            SIMULATED USAGE DATA
          </div>
        )}
      </div>

      {/* New chat */}
      <div style={{ padding: 12, paddingBottom: 6 }}>
        <button
          onClick={onNewChat}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            width: "100%",
            padding: "8px 12px",
            borderRadius: 8,
            border: "none",
            backgroundColor: "#F04E0D",
            color: "#FFFFFF",
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer",
            fontFamily: "inherit",
          }}
        >
          <Plus size={15} />
          New chat
        </button>
      </div>

      {/* Own history by default; toggle for the whole company's (read-only) */}
      <div style={{ display: "flex", gap: 4, padding: "0 12px 6px" }}>
        {(
          [
            ["mine", "My chats"],
            ["company", "All company chats"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            onClick={() => onScopeChange(value)}
            style={{
              flex: 1,
              fontSize: 11,
              fontWeight: 600,
              padding: "5px 6px",
              borderRadius: 6,
              border: "1px solid #E8E2DB",
              cursor: "pointer",
              fontFamily: "inherit",
              backgroundColor: scope === value ? "#FCEDE4" : "#FFFFFF",
              color: scope === value ? "#CC420B" : "#6E6660",
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {/* History — sessions of the active workspace only, newest first */}
      <div style={{ flex: 1, overflowY: "auto", padding: "6px 12px 12px" }}>
        {sessions.length === 0 && (
          <div style={{ fontSize: 12, color: "#A49C95", padding: "8px 2px" }}>
            {scope === "mine"
              ? "No conversations of yours yet in this workspace."
              : "No company conversations yet in this workspace."}
          </div>
        )}
        {sessions.map((s) => {
          const active = s.id === activeSessionId;
          const confirming = confirmDelete === s.id;
          return (
            <div
              key={s.id}
              className="group"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                borderRadius: 8,
                backgroundColor: active ? "#FCEDE4" : "transparent",
                marginBottom: 2,
              }}
            >
              <button
                onClick={() => onOpenSession(s.id)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: "7px 8px",
                  border: "none",
                  backgroundColor: "transparent",
                  cursor: "pointer",
                  fontFamily: "inherit",
                  textAlign: "left",
                }}
              >
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: active ? 600 : 400,
                    color: "#1B1817",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {s.title}
                </div>
                <div style={{ fontSize: 11, color: "#A49C95" }}>
                  {scope === "company" && s.is_mine === false && s.creator_name
                    ? `${s.creator_name} · `
                    : ""}
                  {relativeTime(s.updated_at)}
                </div>
              </button>
              {s.is_mine === false ? null : confirming ? (
                <span style={{ display: "flex", gap: 2, paddingRight: 6, flexShrink: 0 }}>
                  <button
                    onClick={() => {
                      setConfirmDelete(null);
                      onDeleteSession(s.id);
                    }}
                    aria-label="Confirm delete"
                    title="Delete conversation"
                    style={{ border: "none", background: "none", cursor: "pointer", padding: 4, color: "#CC420B" }}
                  >
                    <Check size={14} />
                  </button>
                  <button
                    onClick={() => setConfirmDelete(null)}
                    aria-label="Cancel delete"
                    style={{ border: "none", background: "none", cursor: "pointer", padding: 4, color: "#6E6660" }}
                  >
                    <X size={14} />
                  </button>
                </span>
              ) : (
                <button
                  onClick={() => setConfirmDelete(s.id)}
                  aria-label={`Delete "${s.title}"`}
                  title="Delete conversation"
                  className="opacity-0 group-hover:opacity-100"
                  style={{
                    border: "none",
                    background: "none",
                    cursor: "pointer",
                    padding: "4px 8px 4px 4px",
                    color: "#A49C95",
                    flexShrink: 0,
                    transition: "opacity 120ms ease",
                  }}
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
