import { NextResponse, type NextRequest } from "next/server";
import { isProductionEnvironment } from "./lib/env.ts";
import { REQUEST_ID_HEADER, resolveRequestId } from "./lib/request-id.ts";

// Propagate or generate a per-request ID and (outside production) prevent search engines from
// indexing non-production deployments (staging, PR previews, local).
// Checked at request time so it follows the runtime environment rather than build-time env.
export function proxy(request: NextRequest) {
  const requestId = resolveRequestId(request.headers);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(REQUEST_ID_HEADER, requestId);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  response.headers.set(REQUEST_ID_HEADER, requestId);

  if (!isProductionEnvironment()) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
