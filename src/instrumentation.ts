import type { Instrumentation } from "next";
import { getErrorDigest } from "./lib/error-digest.ts";
import { log } from "./lib/log.ts";
import { extractRequestId } from "./lib/request-id.ts";

/**
 * Server-side Next.js error hook for unhandled errors in Server Components, Route Handlers,
 * Server Actions, and Proxy (the server side of `error.tsx` / `global-error.tsx`).
 */
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  const requestId = extractRequestId(request.headers);
  const digest = getErrorDigest(error);
  // Only log Next.js's static route template (never fall back to raw untrusted request.path).
  const route = context.routePath || "(unmatched)";

  log.error("Unhandled server request error", {
    requestId,
    route,
    method: request.method,
    routeType: context.routeType,
    routerKind: context.routerKind,
    ...(digest ? { digest } : {}),
    error,
  });
};
