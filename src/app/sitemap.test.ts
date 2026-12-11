import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import sitemap, { dynamic } from "./sitemap.ts";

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

function collectAppRoutes(dir: string, segments: string[] = []): Set<string> {
  const routes = new Set<string>();
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && /^page\.(?:tsx|ts|jsx|js)$/.test(entry.name)) {
      routes.add(`/${segments.join("/")}`);
    } else if (entry.isDirectory()) {
      const nextSegments = entry.name.startsWith("(") && entry.name.endsWith(")")
        ? segments
        : [...segments, entry.name];
      for (const route of collectAppRoutes(path.join(dir, entry.name), nextSegments)) {
        routes.add(route);
      }
    }
  }
  return routes;
}

test("sitemap: evaluates dynamically at request time", () => {
  assert.equal(dynamic, "force-dynamic");
});

test("sitemap: lists all public routes under the canonical production origin by default", () => {
  withEnv({ NEXT_PUBLIC_SITE_URL: undefined, BETTER_AUTH_URL: undefined }, () => {
    const entries = sitemap();
    assert.deepEqual(
      entries.map((entry) => entry.url),
      [
        "https://theabugida.org",
        "https://theabugida.org/login",
        "https://theabugida.org/signup",
        "https://theabugida.org/privacy",
        "https://theabugida.org/terms",
      ],
    );
  });
});

test("sitemap: uses configured site origin when BETTER_AUTH_URL is set", () => {
  withEnv({ NEXT_PUBLIC_SITE_URL: undefined, BETTER_AUTH_URL: "https://theabugida.org/" }, () => {
    const entries = sitemap();
    assert.equal(entries[0]?.url, "https://theabugida.org");
    assert.equal(entries[1]?.url, "https://theabugida.org/login");
  });
});

test("sitemap: every listed path maps to an existing Next.js page route", () => {
  const appRoutes = collectAppRoutes(import.meta.dirname);
  withEnv({ NEXT_PUBLIC_SITE_URL: undefined, BETTER_AUTH_URL: undefined }, () => {
    for (const entry of sitemap()) {
      const pathname = new URL(entry.url).pathname;
      assert.ok(appRoutes.has(pathname), `Expected route ${pathname} to exist under src/app`);
    }
  });
});
