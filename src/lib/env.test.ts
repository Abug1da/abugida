import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_EMAIL_DAILY_CAP,
  DEFAULT_SITE_URL,
  getEmailDailyCap,
  getSiteUrl,
  getTurnstileKeys,
  isProductionEnvironment,
} from "./env.ts";

test("getSiteUrl: prefers NEXT_PUBLIC_SITE_URL, falls back to BETTER_AUTH_URL, then canonical production origin", () => {
  assert.equal(
    getSiteUrl({
      NEXT_PUBLIC_SITE_URL: "https://theabugida.org/",
      BETTER_AUTH_URL: "http://localhost:3000",
    }),
    "https://theabugida.org",
  );
  assert.equal(getSiteUrl({ BETTER_AUTH_URL: "http://localhost:3000/" }), "http://localhost:3000");
  assert.equal(getSiteUrl({ NEXT_PUBLIC_SITE_URL: "   ", BETTER_AUTH_URL: "https://staging.theabugida.org/app" }), "https://staging.theabugida.org");
  assert.equal(getSiteUrl({}), DEFAULT_SITE_URL);
});

test("getSiteUrl: falls back to canonical production origin on malformed or non-HTTP URLs", () => {
  assert.equal(getSiteUrl({ BETTER_AUTH_URL: "not-a-url" }), DEFAULT_SITE_URL);
  assert.equal(getSiteUrl({ BETTER_AUTH_URL: "javascript:alert(1)" }), DEFAULT_SITE_URL);
  assert.equal(getSiteUrl({ BETTER_AUTH_URL: "" }), DEFAULT_SITE_URL);
});

test("getEmailDailyCap: reads a whole number and keeps a cap when the value is missing or malformed", () => {
  assert.equal(getEmailDailyCap({ EMAIL_DAILY_CAP: " 500 " }), 500);
  assert.equal(getEmailDailyCap({ EMAIL_DAILY_CAP: "0" }), 0);
  for (const EMAIL_DAILY_CAP of [undefined, "", "-1", "1.5", "1e9", "Infinity", "unlimited"]) {
    assert.equal(getEmailDailyCap({ EMAIL_DAILY_CAP }), DEFAULT_EMAIL_DAILY_CAP);
  }
});

test("getTurnstileKeys: needs both keys, so half a setup leaves the check off instead of blocking logins", () => {
  assert.deepEqual(getTurnstileKeys({ TURNSTILE_SITE_KEY: " site ", TURNSTILE_SECRET_KEY: "secret" }), {
    siteKey: "site",
    secretKey: "secret",
  });
  assert.equal(getTurnstileKeys({ TURNSTILE_SITE_KEY: "site" }), undefined);
  assert.equal(getTurnstileKeys({ TURNSTILE_SITE_KEY: " ", TURNSTILE_SECRET_KEY: "secret" }), undefined);
});

test("isProductionEnvironment: recognizes Railway production and rejects non-production Railway envs", () => {
  assert.equal(isProductionEnvironment({ RAILWAY_ENVIRONMENT_NAME: "production", NODE_ENV: "production" }), true);
  assert.equal(isProductionEnvironment({ RAILWAY_ENVIRONMENT_NAME: "staging", NODE_ENV: "production" }), false);
  assert.equal(isProductionEnvironment({ RAILWAY_ENVIRONMENT_NAME: "pr-42", NODE_ENV: "production" }), false);
  assert.equal(isProductionEnvironment({ RAILWAY_ENVIRONMENT_NAME: "", NODE_ENV: "production" }), false);
});

test("isProductionEnvironment: recognizes Vercel production and rejects preview/development", () => {
  assert.equal(isProductionEnvironment({ VERCEL_ENV: "production", NODE_ENV: "production" }), true);
  assert.equal(isProductionEnvironment({ VERCEL_ENV: "preview", NODE_ENV: "production" }), false);
  assert.equal(isProductionEnvironment({ VERCEL_ENV: "development", NODE_ENV: "development" }), false);
});

test("isProductionEnvironment: fails closed when no platform marker is set", () => {
  assert.equal(isProductionEnvironment({}), false);
  assert.equal(isProductionEnvironment({ NODE_ENV: "development" }), false);
  assert.equal(isProductionEnvironment({ NODE_ENV: "production" }), false);
});
