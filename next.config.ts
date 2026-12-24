import type { NextConfig } from "next";

const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Next buffers every body for src/proxy.ts, up to 10 MB by default. Server actions already stop at
  // 1 MB and nothing else sends more than a few fields.
  experimental: { proxyClientMaxBodySize: "1mb" },
  // Cache Components is off: nonce-based CSP requires dynamic rendering per request, and /lessons
  // also reads the session outside <Suspense> so logged-out visitors get a real 307.
  // Content-Security-Policy is set per request in src/proxy.ts with a fresh cryptographic nonce.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
  // One canonical host: Better Auth only accepts its BETTER_AUTH_URL origin, so www must not serve the app.
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.theabugida.org" }],
        destination: "https://theabugida.org/:path*",
        permanent: true,
      },
      {
        // The Railway-provided URL would serve pages whose logins fail the origin check.
        // (Railway's healthcheck uses its own host, so it isn't redirected.)
        source: "/:path*",
        has: [{ type: "host", value: "(?<sub>.+)\\.up\\.railway\\.app" }],
        destination: "https://theabugida.org/:path*",
        permanent: false,
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
