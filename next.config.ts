import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "media-src 'self' https://media.theabugida.org https://res.cloudinary.com",
  "connect-src 'self'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Cache Components is off for now: /lessons reads the session outside <Suspense> so logged-out
  // visitors get a real 307. Turning it on means moving that check into proxy.ts first.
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
