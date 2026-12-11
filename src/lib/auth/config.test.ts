import assert from "node:assert/strict";
import { test } from "node:test";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "../../db/schema.ts";
import { createAuth } from "./config.ts";

// Importing and calling createAuth under Node (outside Next.js) also proves no `server-only`
// dependency leaks into the Better Auth CLI path (`better-auth.config.ts`).
const auth = createAuth(drizzle.mock({ schema }));

test("createAuth: role is an immutable additionalField defaulting to learner, without Better Auth's admin plugin", () => {
  const roleField = auth.options.user?.additionalFields?.role;
  assert.ok(roleField, "user.additionalFields.role must be declared");
  assert.equal(roleField.defaultValue, "learner");
  assert.equal(roleField.input, false, "role must never be client-settable");

  const termsField = auth.options.user?.additionalFields?.termsAcceptedAt;
  assert.ok(termsField, "user.additionalFields.termsAcceptedAt must be declared");
  assert.equal(termsField.input, false, "termsAcceptedAt must never be client-settable");

  const pluginIds = (auth.options.plugins ?? []).map((p) => p.id);
  assert.ok(!pluginIds.includes("admin"), "Better Auth admin plugin must not be enabled");
});

test("createAuth: nextCookies stays last in plugins and login-backoff is registered", () => {
  const plugins = auth.options.plugins ?? [];
  assert.ok(plugins.length > 0, "expected plugins to be configured");
  const pluginIds = plugins.map((p) => p.id);
  assert.ok(pluginIds.includes("login-backoff"), "login-backoff plugin must be enabled");
  assert.equal(plugins.at(-1)?.id, "next-cookies", "nextCookies must remain the last Better Auth plugin");
});

test("createAuth: preserves sign-up enumeration, session revocation, self-serve deletion, and DB rate limits", () => {
  assert.equal(auth.options.emailAndPassword?.requireEmailVerification, false);
  assert.equal(auth.options.emailAndPassword?.autoSignIn, false);
  assert.equal(auth.options.emailAndPassword?.revokeSessionsOnPasswordReset, true);
  assert.equal(auth.options.user?.deleteUser?.enabled, true);

  assert.equal(auth.options.rateLimit?.storage, "database");
  const customRules = auth.options.rateLimit?.customRules ?? {};
  assert.deepEqual(customRules["/sign-in/email"], { window: 60, max: 5 });
  assert.deepEqual(customRules["/reset-password"], { window: 15 * 60, max: 5 });
  assert.deepEqual(customRules["/change-password"], { window: 60, max: 3 });
  assert.deepEqual(customRules["/delete-user"], { window: 60, max: 3 });
  assert.deepEqual(customRules["/request-password-reset"], { window: 15 * 60, max: 3 });
  assert.deepEqual(customRules["/send-verification-email"], { window: 15 * 60, max: 3 });
  assert.deepEqual(customRules["/sign-up/email"], { window: 15 * 60, max: 5 });

  assert.deepEqual(auth.options.advanced?.ipAddress?.ipAddressHeaders, ["x-real-ip"]);
});
