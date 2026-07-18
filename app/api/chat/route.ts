/**
 * Streaming chat endpoint: POST { workspace, turns } → NDJSON stream of
 * AgentEvents (text deltas, tool calls, done).
 */
import { NextRequest } from "next/server";
import { runAgent, type AgentTurn } from "../../../lib/agent/loop";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const workspace = body?.workspace;
  const turns: AgentTurn[] = body?.turns;
  if (typeof workspace !== "string" || !Array.isArray(turns) || turns.length === 0) {
    return Response.json({ error: "expected { workspace, turns: [{role, content}, ...] }" }, { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        await runAgent({
          workspaceName: workspace,
          turns,
          onEvent: (e) => {
            controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
          },
        });
      } catch (e) {
        controller.enqueue(
          encoder.encode(JSON.stringify({ type: "error", message: (e as Error).message }) + "\n")
        );
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache",
    },
  });
}
