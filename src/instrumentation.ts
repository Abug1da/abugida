import type { Instrumentation } from "next";
import { getErrorDigest } from "./lib/error-digest.ts";
import { log } from "./lib/log.ts";
import { extractRequestId } from "./lib/request-id.ts";

function stripQuery(path: string): string {
  const queryIndex = path.indexOf("?");
  return queryIndex === -1 ? path : path.slice(0, queryIndex);
}

/**
 * Server-side Next.js error hook for unhandled errors in Server Components, Route Handlers,
 * Server Actions, and Proxy (the server side of `error.tsx` / `global-error.tsx`).
 */
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  const requestId = extractRequestId(request.headers);
  const digest = getErrorDigest(error);
  const route = context.routePath || stripQuery(request.path);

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
