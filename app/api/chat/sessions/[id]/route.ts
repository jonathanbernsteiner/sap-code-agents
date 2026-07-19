/**
 * One chat session: GET → full transcript (incl. stored tool-call rows),
 * DELETE → remove session + messages (cascade).
 */
import { NextRequest } from "next/server";
import { query } from "../../../../../lib/db/client";
import { deleteSession, getMessages, getSession } from "../../../../../lib/chat/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const session = await getSession(id);
  if (!session) return Response.json({ error: "session not found" }, { status: 404 });
  const wsRows = await query<{ name: string }>(`select name from workspaces where id = $1`, [
    session.workspace_id,
  ]);
  const messages = await getMessages(session.id);
  return Response.json({
    session: {
      id: session.id,
      title: session.title,
      workspace: wsRows[0]?.name,
      created_at: session.created_at,
      updated_at: session.updated_at,
    },
    messages: messages.map((m) => ({
      id: m.id,
      role: m.role,
      content_md: m.content_md,
      tool_calls: m.tool_calls_json,
      trace_id: m.trace_id,
      created_at: m.created_at,
    })),
  });
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const deleted = await deleteSession(id);
  if (!deleted) return Response.json({ error: "session not found" }, { status: 404 });
  return Response.json({ deleted: true });
}
