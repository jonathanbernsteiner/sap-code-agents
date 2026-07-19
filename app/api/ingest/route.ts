/**
 * B1 — trigger ingestion: POST /api/ingest { url: "<public https git url>" }
 * Creates (or returns the company's already-active) job and kicks the chunk
 * worker. The progress screen polls /api/ingest/jobs/<id>.
 */
import { NextRequest, after } from "next/server";
import { requireUser } from "../../../lib/auth/server";
import { createJob } from "../../../lib/ingest/jobs";
import { kickWorker } from "../../../lib/ingest/worker-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof Response) return auth;
  let url: unknown;
  try {
    ({ url } = await req.json());
  } catch {
    return Response.json({ error: "JSON body with { url } required" }, { status: 400 });
  }
  if (typeof url !== "string" || !url.trim()) {
    return Response.json({ error: "url required" }, { status: 400 });
  }
  const result = await createJob(url, auth.companyId);
  if ("error" in result) return Response.json({ error: result.error }, { status: 400 });

  const origin = req.nextUrl.origin;
  after(async () => {
    await kickWorker(origin);
  });
  return Response.json({ job: result.job }, { status: 202 });
}
