import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/lib/auth/server";
import { elapsedMs, log } from "@/lib/log";
import { extractRequestId } from "@/lib/request-id";

// Better Auth serves many more routes than the app uses. Only these, and the two with a token below,
// reach it; anything else answers 404.
const KNOWN_AUTH_ROUTES = new Set([
  "/api/auth/sign-in/email",
  "/api/auth/sign-up/email",
  "/api/auth/sign-out",
  "/api/auth/get-session",
  "/api/auth/request-password-reset",
  "/api/auth/reset-password",
  "/api/auth/change-password",
  "/api/auth/delete-user",
  "/api/auth/send-verification-email",
  "/api/auth/verify-email",
  "/api/auth/ok",
  "/api/auth/error",
]);
const OTHER_ROUTE = "/api/auth/[other]";

// Map incoming auth URLs to a fixed route template so unknown segments, tokens, or
// URL-encoded caller input never land in server logs.
function safeAuthRoute(requestUrl: string): string {
  try {
    const pathname = new URL(requestUrl).pathname.replace(/\/+$/, "");
    if (KNOWN_AUTH_ROUTES.has(pathname)) return pathname;
    if (pathname.startsWith("/api/auth/reset-password/")) return "/api/auth/reset-password/[token]";
    if (pathname.startsWith("/api/auth/verify-email/")) return "/api/auth/verify-email/[token]";
    return OTHER_ROUTE;
  } catch {
    return OTHER_ROUTE;
  }
}

async function handleAuthRequest(request: Request): Promise<Response> {
  const startedAt = performance.now();
  const requestId = extractRequestId(request.headers);
  const route = safeAuthRoute(request.url);
  const method = request.method;

  try {
    const response = route === OTHER_ROUTE ? new Response(null, { status: 404 }) : await getAuth().handler(request);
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
