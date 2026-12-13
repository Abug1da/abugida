import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { elapsedMs, log } from "@/lib/log";
import { extractRequestId } from "@/lib/request-id";

// Railway's healthcheck: only report healthy once the database answers.
export async function GET(request?: Request) {
  const startedAt = performance.now();
  try {
    await getDb().execute(sql`select 1`);
    return Response.json({ ok: true });
  } catch (error) {
    log.error("Healthcheck database query failed", {
      requestId: request ? extractRequestId(request.headers) : undefined,
      route: "/api/health",
      duration: elapsedMs(startedAt),
      error,
    });
    return Response.json({ ok: false }, { status: 503 });
  }
}
