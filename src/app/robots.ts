import type { MetadataRoute } from "next";
import { getSiteUrl, isProductionEnvironment } from "../lib/env.ts";

// Evaluate at request time so the same build serves the right policy in every environment.
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  if (!isProductionEnvironment()) {
    return {
      rules: {
        userAgent: "*",
        disallow: "/",
      },
    };
  }

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/account", "/admin", "/lessons", "/profile", "/reset-password", "/email-confirmed"],
    },
    sitemap: `${getSiteUrl()}/sitemap.xml`,
  };
}
