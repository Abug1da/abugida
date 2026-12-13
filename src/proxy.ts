import { NextResponse, type NextRequest } from "next/server";
import { buildContentSecurityPolicy, generateNonce } from "./lib/csp.ts";
import { isProductionEnvironment } from "./lib/env.ts";
import { REQUEST_ID_HEADER, resolveRequestId } from "./lib/request-id.ts";

// Attach a per-request ID, nonce-based Content-Security-Policy, and (outside production) prevent
// search engines from indexing non-production deployments (staging, PR previews, local).
// Checked at request time so it follows the runtime environment rather than build-time env.
export function proxy(request: NextRequest) {
  const requestId = resolveRequestId(request.headers);
  const nonce = generateNonce();
  const csp = buildContentSecurityPolicy(nonce);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(REQUEST_ID_HEADER, requestId);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  response.headers.set(REQUEST_ID_HEADER, requestId);
  response.headers.set("Content-Security-Policy", csp);

  if (!isProductionEnvironment()) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return response;
}

export const config = {
  // Exclude only exact asset endpoints so unmatched paths like /_next/image/foo or /favicon.ico/foo
  // still run Proxy and receive a nonce-based CSP on their HTML 404 response.
  matcher: ["/((?!_next/static/|_next/image$|favicon\\.ico$).*)"],
};
