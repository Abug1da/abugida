import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { test } from "node:test";
import {
  extractRequestId,
  REQUEST_ID_HEADER,
  resolveRequestId,
  sanitizeRequestId,
} from "./request-id.ts";

// Node's native ESM resolver requires `.js` for Next's CJS subpaths; keep `src/proxy.ts` on
// `"next/server"` and alias it here for direct unit testing.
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
const { proxy } = await import("../proxy.ts");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

test("sanitizeRequestId: accepts safe opaque IDs and trims surrounding whitespace", () => {
  assert.equal(sanitizeRequestId("8a1b2c3d4e5f6789-SJC"), "8a1b2c3d4e5f6789-SJC");
  assert.equal(sanitizeRequestId("  req_01.abc:def-42  "), "req_01.abc:def-42");
  assert.equal(sanitizeRequestId("a".repeat(128)), "a".repeat(128));
});

test("sanitizeRequestId: rejects empty, overlong, or unsafe header values", () => {
  for (const invalid of [
    null,
    undefined,
    "",
    "   ",
    "a".repeat(129),
    "req-1\r\nX-Injected: true",
    "req-1\n{\"level\":\"info\"}",
    "req with spaces",
    "req-1, req-2",
    "\"quoted\"",
    "<script>alert(1)</script>",
    "203.0.113.42",
    "192.0.2.1:8080",
    "req-203.0.113.42",
    "req.203.0.113.42",
    "2001:db8::1",
    "::1",
    "2001:db8:85a3:0:0:8a2e:370:7334",
    "re_1234567890abcdef1234",
    "sk_live_1234567890abcdef1234",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
  ]) {
    assert.equal(sanitizeRequestId(invalid), null, `expected ${JSON.stringify(invalid)} to be rejected`);
  }
});

test("extractRequestId and resolveRequestId: honor cf-ray before x-request-id and fall back to UUID", () => {
  // Prefers Cloudflare's cf-ray over a client-supplied x-request-id.
  const both = new Headers({
    "cf-ray": "8a1b2c3d4e5f6789-SJC",
    "x-request-id": "client-spoofed-id",
  });
  assert.equal(extractRequestId(both), "8a1b2c3d4e5f6789-SJC");
  assert.equal(resolveRequestId(both), "8a1b2c3d4e5f6789-SJC");

  // Honors x-request-id when cf-ray is absent.
  const onlyReqId = new Headers({ "x-request-id": "upstream-req-42" });
  assert.equal(extractRequestId(onlyReqId), "upstream-req-42");
  assert.equal(resolveRequestId(onlyReqId), "upstream-req-42");

  // Falls back from invalid cf-ray to valid x-request-id.
  const invalidCfRay = new Headers({
    "cf-ray": "bad value with spaces",
    "x-request-id": "fallback-req-99",
  });
  assert.equal(resolveRequestId(invalidCfRay), "fallback-req-99");

  // Generates a UUID when neither header is present or valid.
  const empty = new Headers();
  assert.equal(extractRequestId(empty), undefined);
  assert.match(resolveRequestId(empty), UUID_RE);

  const injected = new Headers({ "x-request-id": "<script>alert(1)</script>" });
  assert.equal(extractRequestId(injected), undefined);
  assert.match(resolveRequestId(injected), UUID_RE);

  const crlfRecord = { "x-request-id": "bad\r\nheader" };
  assert.equal(extractRequestId(crlfRecord), undefined);
  assert.match(resolveRequestId(crlfRecord), UUID_RE);
});

test("extractRequestId: supports plain Node/Next header records case-insensitively", () => {
  assert.equal(
    extractRequestId({ "CF-Ray": "9f8e7d6c5b4a3210-IAD", "X-Request-Id": "other" }),
    "9f8e7d6c5b4a3210-IAD",
  );
  assert.equal(extractRequestId({ "X-Request-ID": "plain-obj-id" }), "plain-obj-id");
  // Multi-value header arrays join with ", " and are rejected just like Web Headers.
  assert.equal(extractRequestId({ "x-request-id": ["one", "two"] }), undefined);
});

test("proxy: propagates cf-ray or x-request-id to request and response headers and generates UUID otherwise", () => {
  const withCfRay = new NextRequest("https://theabugida.org/lessons", {
    headers: { "cf-ray": "8a1b2c3d4e5f6789-SJC", "x-request-id": "spoofed" },
  });
  const cfRes = proxy(withCfRay);
  assert.equal(cfRes.headers.get(REQUEST_ID_HEADER), "8a1b2c3d4e5f6789-SJC");
  assert.equal(cfRes.headers.get(`x-middleware-request-${REQUEST_ID_HEADER}`), "8a1b2c3d4e5f6789-SJC");

  const withIncoming = new NextRequest("https://theabugida.org/api/health", {
    headers: { "x-request-id": "monitor-check-123" },
  });
  const incomingRes = proxy(withIncoming);
  assert.equal(incomingRes.headers.get(REQUEST_ID_HEADER), "monitor-check-123");
  assert.equal(incomingRes.headers.get(`x-middleware-request-${REQUEST_ID_HEADER}`), "monitor-check-123");

  const withoutHeader = new NextRequest("https://theabugida.org/");
  const generatedRes = proxy(withoutHeader);
  const generatedId = generatedRes.headers.get(REQUEST_ID_HEADER);
  assert.ok(generatedId, "expected proxy to set x-request-id response header");
  assert.match(generatedId, UUID_RE);
  assert.equal(generatedRes.headers.get(`x-middleware-request-${REQUEST_ID_HEADER}`), generatedId);
});
