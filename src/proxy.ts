import { NextResponse } from "next/server";
import { isProductionEnvironment } from "@/lib/env";

// Prevent search engines from indexing non-production deployments (staging, PR previews, local).
// Checked at request time so it follows the runtime environment rather than build-time env.
export function proxy() {
  const response = NextResponse.next();
  if (!isProductionEnvironment()) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
