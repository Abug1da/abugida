import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/lib/auth/server";
import { elapsedMs, log } from "@/lib/log";
import { extractRequestId } from "@/lib/request-id";

// Strip query strings and redact token path segments (e.g. /api/auth/reset-password/<token>).
function safeAuthRoute(requestUrl: string): string {
  try {
    const pathname = new URL(requestUrl).pathname;
    return pathname.replace(/^(\/api\/auth\/(?:reset-password|verify-email))\/[^/]+$/, "$1/[REDACTED]");
  } catch {
    return "/api/auth";
  }
}

async function handleAuthRequest(request: Request): Promise<Response> {
  const startedAt = performance.now();
  const requestId = extractRequestId(request.headers);
  const route = safeAuthRoute(request.url);
  const method = request.method;

  try {
    const response = await getAuth().handler(request);
    const duration = elapsedMs(startedAt);
    const status = response.status;

    if (status >= 500) {
      log.error("Auth request failed", { requestId, route, method, status, duration });
    } else if (status === 429) {
      log.warn("Auth request rate limited", { requestId, route, method, status, duration });
    } else if (method !== "GET" && method !== "HEAD") {
      log.info("Auth request completed", { requestId, route, method, status, duration });
    }

    return response;
  } catch (error) {
    log.error("Auth handler threw unexpectedly", {
      requestId,
      route,
      method,
      duration: elapsedMs(startedAt),
      error,
    });
    throw error;
  }
}

export const { GET, POST } = toNextJsHandler(handleAuthRequest);
