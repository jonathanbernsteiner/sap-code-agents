"use client";

import { useRef, useState } from "react";
import Card from "../../components/ui/Card";
import Markdown from "../../components/Markdown";
import WorkspacePicker from "../../components/WorkspacePicker";
import { useWorkspace } from "../../components/useWorkspace";

interface ToolCall {
  name: string;
  input: Record<string, unknown>;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  toolCalls?: ToolCall[];
}

export default function ChatPage() {
  const { workspaces, selected, setSelected, current } = useWorkspace();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  async function send() {
    const question = input.trim();
    if (!question || busy || !selected) return;
    setInput("");
    setBusy(true);
    const history = [...messages, { role: "user" as const, content: question }];
    setMessages([...history, { role: "assistant", content: "", toolCalls: [] }]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspace: selected,
          turns: history.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line);
          setMessages((prev) => {
            const next = [...prev];
            const last = { ...next[next.length - 1] };
            if (event.type === "text") last.content += event.delta;
            if (event.type === "tool_use")
              last.toolCalls = [...(last.toolCalls ?? []), { name: event.name, input: event.input }];
            if (event.type === "error") last.content += `\n\n**Error:** ${event.message}`;
            next[next.length - 1] = last;
            return next;
          });
          scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
        }
      }
    } catch (e) {
      setMessages((prev) => {
        const next = [...prev];
        next[next.length - 1] = {
          role: "assistant",
          content: `**Error:** ${(e as Error).message}`,
        };
        return next;
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ padding: 24, maxWidth: 900, display: "flex", flexDirection: "column", height: "calc(100vh - 56px)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <WorkspacePicker workspaces={workspaces} selected={selected} onChange={setSelected} />
        {current?.simulated_usage && (
          <span style={{ fontSize: 11, fontWeight: 600, color: "#CC420B", backgroundColor: "#FCEDE4", borderRadius: 6, padding: "2px 8px" }}>
            SIMULATED USAGE DATA
          </span>
        )}
      </div>

      <div ref={scrollRef} style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 12, paddingBottom: 12 }}>
        {messages.length === 0 && (
          <Card>
            <p style={{ fontSize: 14, color: "#6E6660", lineHeight: 1.6 }}>
              Ask about this workspace&apos;s custom ABAP code — what an object does, where it is
              used, what usage looks like, or what breaks on S/4HANA. The agent answers only from
              retrieved evidence (max 10 tool calls per question); references it could not resolve
              are marked <em>[not in workspace]</em>.
            </p>
          </Card>
        )}
        {messages.map((m, i) => (
          <div key={i} style={{ alignSelf: m.role === "user" ? "flex-end" : "stretch", maxWidth: m.role === "user" ? "75%" : "100%" }}>
            {m.role === "user" ? (
              <div style={{ backgroundColor: "#171412", color: "#FFF", borderRadius: 12, padding: "10px 14px", fontSize: 14 }}>
                {m.content}
              </div>
            ) : (
              <Card>
                {(m.toolCalls ?? []).length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                    {m.toolCalls!.map((t, j) => (
                      <span
                        key={j}
                        title={JSON.stringify(t.input)}
                        style={{
                          fontSize: 11,
                          fontFamily: "JetBrains Mono, monospace",
                          color: "#6E6660",
                          backgroundColor: "#FAF8F5",
                          border: "1px solid #E8E2DB",
                          borderRadius: 6,
                          padding: "2px 8px",
                        }}
                      >
                        {t.name}({summarizeInput(t.input)})
                      </span>
                    ))}
                  </div>
                )}
                {m.content ? (
                  <Markdown>{m.content}</Markdown>
                ) : (
                  <div style={{ fontSize: 14, color: "#A49C95" }}>
                    {busy && i === messages.length - 1 ? "…" : ""}
                  </div>
                )}
              </Card>
            )}
          </div>
        ))}
      </div>

      <div style={{ display: "flex", gap: 8, paddingTop: 12, borderTop: "1px solid #E8E2DB" }}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder={busy ? "Working…" : "e.g. Which objects are safe to retire?"}
          disabled={busy}
          style={{
            flex: 1,
            fontSize: 14,
            padding: "10px 14px",
            borderRadius: 10,
            border: "1px solid #E8E2DB",
            backgroundColor: "#FFFFFF",
            color: "#1B1817",
            outline: "none",
            fontFamily: "inherit",
          }}
        />
        <button
          onClick={send}
          disabled={busy || !input.trim()}
          style={{
            fontSize: 14,
            fontWeight: 600,
            padding: "10px 20px",
            borderRadius: 10,
            border: "none",
            cursor: busy || !input.trim() ? "default" : "pointer",
            backgroundColor: busy || !input.trim() ? "#E8E2DB" : "#F04E0D",
            color: busy || !input.trim() ? "#A49C95" : "#FFFFFF",
            fontFamily: "inherit",
          }}
        >
          Send
        </button>
      </div>
    </div>
  );
}

function summarizeInput(input: Record<string, unknown>): string {
  return Object.values(input)
    .map((v) => String(v))
    .join(", ")
    .slice(0, 40);
}
