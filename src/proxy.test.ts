import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { test } from "node:test";

// Node's native ESM resolver requires the `.js` extension for Next's CJS subpaths;
// keep `src/proxy.ts` on the standard `"next/server"` specifier and alias it here.
(
  nodeModule as unknown as {
    registerHooks: (hooks: {
      resolve: (
        specifier: string,
        context: Record<string, unknown>,
        nextResolve: (specifier: string, context?: Record<string, unknown>) => unknown,
      ) => unknown;
    }) => void;
  }
).registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/server") {
      return nextResolve("next/server.js", context);
    }
    return nextResolve(specifier, context);
  },
});

const { NextRequest } = await import("next/server");
const { config, proxy } = await import("./proxy.ts");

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

function extractNonce(csp: string | null): string | null {
  const match = csp?.match(/script-src [^;]*'nonce-([A-Za-z0-9+/_-]+={0,2})'/);
  return match?.[1] ?? null;
}

test("proxy: sets matching per-request nonce and CSP on forwarded request and response headers", () => {
  withEnv({ NODE_ENV: "production", RAILWAY_ENVIRONMENT_NAME: "production" }, () => {
    const req1 = new NextRequest("https://theabugida.org/", {
      headers: {
        "x-nonce": "attacker-forged-nonce",
        "content-security-policy": "script-src 'unsafe-inline'",
      },
    });
    const res1 = proxy(req1);

    const responseCsp1 = res1.headers.get("content-security-policy");
    const forwardedCsp1 = res1.headers.get("x-middleware-request-content-security-policy");
    const forwardedNonce1 = res1.headers.get("x-middleware-request-x-nonce");

    assert.ok(responseCsp1, "expected response Content-Security-Policy header");
    assert.equal(forwardedCsp1, responseCsp1);

    const nonce1 = extractNonce(responseCsp1);
    assert.ok(nonce1, "expected nonce in script-src");
    assert.notEqual(nonce1, "attacker-forged-nonce");
    assert.equal(forwardedNonce1, nonce1);
    assert.doesNotMatch(responseCsp1, /script-src [^;]*'unsafe-inline'/);
    assert.doesNotMatch(responseCsp1, /script-src [^;]*'unsafe-eval'/);
    assert.equal(res1.headers.get("x-robots-tag"), null);

    // A second request must receive a fresh, distinct nonce.
    const res2 = proxy(new NextRequest("https://theabugida.org/"));
    const nonce2 = extractNonce(res2.headers.get("content-security-policy"));
    assert.ok(nonce2);
    assert.notEqual(nonce2, nonce1);
  });
});

test("proxy: sets X-Robots-Tag outside production alongside CSP", () => {
  withEnv({ NODE_ENV: "production", RAILWAY_ENVIRONMENT_NAME: "staging" }, () => {
    const res = proxy(new NextRequest("https://staging.theabugida.org/login"));
    assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.ok(extractNonce(res.headers.get("content-security-policy")));
  });
});

test("proxy config matcher: excludes only real static/image/favicon paths and matches fallback paths", () => {
  const [pattern] = config.matcher;
  assert.equal(typeof pattern, "string");
  const regex = new RegExp(`^${pattern}$`);

  for (const excluded of ["/_next/static/chunks/app.js", "/_next/image", "/favicon.ico"]) {
    assert.equal(regex.test(excluded), false, `expected ${excluded} to bypass proxy`);
  }

  for (const matched of [
    "/",
    "/login",
    "/_next/static",
    "/_next/static-fake",
    "/_next/image/not-found",
    "/_next/image-fake",
    "/favicon.ico/not-found",
    "/favicon.ico-fake",
  ]) {
    assert.equal(regex.test(matched), true, `expected ${matched} to run through proxy`);
  }
});
