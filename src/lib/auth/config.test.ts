import assert from "node:assert/strict";
import { test } from "node:test";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "../../db/schema.ts";
import { createAuth } from "./config.ts";

// Importing and calling createAuth under Node (outside Next.js) also proves no `server-only`
// dependency leaks into the Better Auth CLI path (`better-auth.config.ts`).
delete process.env.TURNSTILE_SECRET_KEY; // `bun run` passes on a developer's .env.local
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
  assert.equal(auth.options.emailVerification?.autoSignInAfterVerification, false);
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

function post(path: string, body: Record<string, unknown>, target = auth) {
  return target.handler(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

test("createAuth: sign-up takes no name, picture or overlong address, and profiles can't be edited", async () => {
  const valid = { name: "", email: "learner@example.com", password: "short", acceptTerms: true };
  const refused = "Sign up with just an email address and a password.";
  const signUpError = async (extra: Record<string, unknown>) => {
    const res = await post("/sign-up/email", { ...valid, ...extra });
    assert.equal(res.status, 400);
    return (await res.json()) as { message?: string; code?: string };
  };

  assert.equal((await signUpError({ name: "x".repeat(1000) })).message, refused);
  assert.equal((await signUpError({ image: "https://example.com/a.png" })).message, refused);
  assert.equal((await signUpError({ email: `${"a".repeat(243)}@example.com` })).message, refused);
  // The longest allowed address gets past this check, then stops at the password before the database.
  assert.equal((await signUpError({ email: `${"a".repeat(242)}@example.com` })).code, "PASSWORD_TOO_SHORT");

  assert.equal((await post("/update-user", { name: "x" })).status, 404);
});

test("createAuth: with Turnstile keys, requests without a token are refused and a group can share an IP", async (t) => {
  assert.ok(!(auth.options.plugins ?? []).some((p) => p.id === "captcha"), "no keys, no check");

  const keys = { TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret" };
  Object.assign(process.env, keys);
  t.after(() => {
    for (const name of Object.keys(keys)) delete process.env[name];
  });
  const guarded = createAuth(drizzle.mock({ schema }));
  for (const path of ["/sign-up/email", "/sign-in/email", "/request-password-reset"]) {
    const res = await post(path, { email: "learner@example.com", password: "a long enough password" }, guarded);
    assert.equal(res.status, 400, path);
    assert.equal(((await res.json()) as { code?: string }).code, "MISSING_RESPONSE", path);
  }
  const customRules = guarded.options.rateLimit?.customRules ?? {};
  assert.deepEqual(customRules["/sign-in/email"], { window: 60, max: 40 });
  assert.deepEqual(customRules["/sign-up/email"], { window: 15 * 60, max: 40 });
  assert.deepEqual(customRules["/request-password-reset"], { window: 15 * 60, max: 3 });
});

test("createAuth: Better Auth logs through our logger", async (t) => {
  const lines: unknown[] = [];
  for (const method of ["log", "warn", "error"] as const) {
    t.mock.method(console, method, (...args: unknown[]) => void lines.push(...args));
  }

  const res = await auth.handler(
    new Request("http://localhost:3000/api/auth/verify-email?token=x&callbackURL=https://example.com/?to=learner@example.com"),
  );
  assert.equal(res.status, 403);
  assert.equal(lines.length, 1);
  const line = JSON.parse(String(lines[0])) as Record<string, unknown>;
  assert.equal(line.level, "error");
  assert.equal(line.message, "Better Auth");
  assert.equal(line.detail, "Invalid callbackURL: https://example.com/?to=[REDACTED_EMAIL]");
});
