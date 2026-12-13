import "server-only";
import { headers } from "next/headers";
import { extractRequestId } from "./request-id";

/**
 * Reads the current request ID propagated by `src/proxy.ts` (or incoming `cf-ray`/`x-request-id`).
 * Returns `undefined` when called outside a Next.js request scope (e.g. build/prerender/tests).
 */
export async function getRequestId(): Promise<string | undefined> {
  try {
    return extractRequestId(await headers());
  } catch {
    return undefined;
  }
}
