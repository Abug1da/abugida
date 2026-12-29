import assert from "node:assert/strict";
import { test } from "node:test";
import { buildContentSecurityPolicy, generateNonce } from "./csp.ts";

// Matches Next.js's own nonce extraction regex in get-script-nonce-from-header.
const NEXT_NONCE_PATTERN = /^[A-Za-z0-9+/_-]+={0,2}$/;

test("generateNonce: returns unique 128-bit base64 nonces compatible with Next.js CSP parsing", () => {
  const nonces = new Set<string>();
  for (let i = 0; i < 32; i++) {
    const nonce = generateNonce();
    assert.match(nonce, NEXT_NONCE_PATTERN);
    assert.equal(Buffer.from(nonce, "base64").byteLength, 16);
    nonces.add(nonce);
  }
  assert.equal(nonces.size, 32);
});

test("buildContentSecurityPolicy: production policy uses nonce + strict-dynamic without unsafe-inline or unsafe-eval", () => {
  const nonce = "dGVzdC1ub25jZS0xMjM0NTY=";
  const csp = buildContentSecurityPolicy(nonce, { isDev: false });
  const directives = new Map(
    csp.split("; ").map((entry) => {
      const space = entry.indexOf(" ");
      return [entry.slice(0, space), entry.slice(space + 1)];
    }),
  );

  assert.equal(directives.get("default-src"), "'self'");
  assert.equal(directives.get("script-src"), `'self' 'nonce-${nonce}' 'strict-dynamic'`);
  assert.doesNotMatch(directives.get("script-src") ?? "", /'unsafe-inline'/);
  assert.doesNotMatch(directives.get("script-src") ?? "", /'unsafe-eval'/);
  assert.equal(directives.get("style-src"), "'self' 'unsafe-inline'");
  assert.equal(directives.get("img-src"), "'self' blob: data:");
  assert.equal(directives.get("font-src"), "'self'");
  assert.equal(directives.get("media-src"), "'self' https://media.theabugida.org");
  assert.equal(directives.get("connect-src"), "'self'");
  assert.equal(directives.get("frame-src"), "https://challenges.cloudflare.com");
  assert.equal(directives.get("object-src"), "'none'");
  assert.equal(directives.get("base-uri"), "'self'");
  assert.equal(directives.get("form-action"), "'self'");
  assert.equal(directives.get("frame-ancestors"), "'none'");
});

test("buildContentSecurityPolicy: development policy adds unsafe-eval while keeping script-src free of unsafe-inline", () => {
  const nonce = "ZGV2LW5vbmNlLTEyMzQ1Njc=";
  const csp = buildContentSecurityPolicy(nonce, { isDev: true });
  const scriptSrc = csp
    .split("; ")
    .find((entry) => entry.startsWith("script-src "));

  assert.equal(scriptSrc, `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval'`);
  assert.doesNotMatch(scriptSrc ?? "", /'unsafe-inline'/);
});
