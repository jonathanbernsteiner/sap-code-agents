/**
 * Chat history for one workspace: GET /api/chat/sessions?workspace=<name>.
 * Sessions are strictly workspace-scoped — no cross-workspace leakage.
 */
import { NextRequest } from "next/server";
import { resolveWorkspace } from "../../../../lib/agent/tools";
import { listSessions } from "../../../../lib/chat/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const workspace = req.nextUrl.searchParams.get("workspace");
  if (!workspace) return Response.json({ error: "workspace is required" }, { status: 400 });
  const ws = await resolveWorkspace(workspace);
  if (!ws) return Response.json({ error: `workspace '${workspace}' not found` }, { status: 404 });
  return Response.json({ sessions: await listSessions(ws.id) });
}
