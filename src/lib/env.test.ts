import assert from "node:assert/strict";
import { test } from "node:test";
import { isProductionEnvironment } from "./env.ts";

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
