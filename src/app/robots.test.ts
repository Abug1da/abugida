import assert from "node:assert/strict";
import { test } from "node:test";
import robots, { dynamic } from "./robots.ts";

function withEnv(overrides: Record<string, string | undefined>, fn: () => void) {
  const saved: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    saved[key] = process.env[key];
    if (overrides[key] === undefined) delete process.env[key];
    else process.env[key] = overrides[key];
  }
  try {
    fn();
  } finally {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

test("robots: evaluates dynamically at request time", () => {
  assert.equal(dynamic, "force-dynamic");
});

test("robots: allows public routes and links to sitemap.xml in production", () => {
  withEnv(
    {
      RAILWAY_ENVIRONMENT_NAME: "production",
      VERCEL_ENV: undefined,
      NEXT_PUBLIC_SITE_URL: undefined,
      BETTER_AUTH_URL: "https://theabugida.org",
    },
    () => {
      assert.deepEqual(robots(), {
        rules: {
          userAgent: "*",
          allow: "/",
          disallow: ["/api/", "/account", "/admin", "/lessons", "/profile", "/reset-password", "/email-confirmed"],
        },
        sitemap: "https://theabugida.org/sitemap.xml",
      });
    },
  );
});

test("robots: disallows everything and omits sitemap outside production", () => {
  for (const env of [
    { RAILWAY_ENVIRONMENT_NAME: "staging", VERCEL_ENV: undefined, BETTER_AUTH_URL: "https://staging.theabugida.org" },
    { RAILWAY_ENVIRONMENT_NAME: undefined, VERCEL_ENV: "preview", BETTER_AUTH_URL: "https://preview.theabugida.org" },
    { RAILWAY_ENVIRONMENT_NAME: undefined, VERCEL_ENV: undefined, BETTER_AUTH_URL: "http://localhost:3000" },
  ]) {
    withEnv(env, () => {
      const result = robots();
      assert.deepEqual(result, {
        rules: {
          userAgent: "*",
          disallow: "/",
        },
      });
      assert.equal("sitemap" in result, false);
    });
  }
});
