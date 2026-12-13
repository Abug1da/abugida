import assert from "node:assert/strict";
import { test } from "node:test";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { createAuthMiddleware } from "better-auth/api";
import {
  assertSignUpTermsAccepted,
  stampTermsAcceptedAt,
  TERMS_ACCEPTED_AT_FIELD,
  TERMS_CONSENT_ERROR,
} from "./consent.ts";
import { passwordPolicyPlugin } from "./password-policy.ts";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./password-rules.ts";

type UserRow = {
  id: string;
  email: string;
  termsAcceptedAt?: Date | null;
  [key: string]: unknown;
};

function makeAuth() {
  const store: Record<string, Record<string, unknown>[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
  };
  const auth = betterAuth({
    secret: "test-secret-at-least-32-characters-long",
    baseURL: "http://localhost:3000",
    database: memoryAdapter(store),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
      autoSignIn: false,
    },
    user: {
      additionalFields: {
        termsAcceptedAt: TERMS_ACCEPTED_AT_FIELD,
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        assertSignUpTermsAccepted(ctx.path, ctx.body);
      }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => stampTermsAcceptedAt(user, ctx?.path),
        },
      },
    },
    plugins: [passwordPolicyPlugin({ checkHibp: false })],
  });
  return { auth, getUsers: () => store.user as UserRow[] };
}

function signUpRequest(body: Record<string, unknown>) {
  return new Request("http://localhost:3000/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("sign-up rejects missing, false, or non-boolean acceptTerms", async () => {
  const { auth, getUsers } = makeAuth();

  for (const extra of [{}, { acceptTerms: false }, { acceptTerms: "true" }, { acceptTerms: 1 }]) {
    const res = await auth.handler(
      signUpRequest({
        name: "",
        email: "learner@example.com",
        password: "correct horse battery staple",
        ...extra,
      }),
    );
    assert.equal(res.status, 400);
    const data = (await res.json()) as { message?: string };
    assert.equal(data.message, TERMS_CONSENT_ERROR);
  }
  assert.equal(getUsers().length, 0);
});

test("sign-up rejects client-supplied termsAcceptedAt", async () => {
  const { auth, getUsers } = makeAuth();
  const res = await auth.handler(
    signUpRequest({
      name: "",
      email: "spoof@example.com",
      password: "correct horse battery staple",
      acceptTerms: true,
      termsAcceptedAt: "2000-01-01T00:00:00.000Z",
    }),
  );
  assert.equal(res.status, 400);
  assert.equal(getUsers().length, 0);
});

test("sign-up with acceptTerms: true records server-clock termsAcceptedAt", async () => {
  const { auth, getUsers } = makeAuth();
  const before = new Date();
  const res = await auth.handler(
    signUpRequest({
      name: "",
      email: "ok@example.com",
      password: "correct horse battery staple",
      acceptTerms: true,
    }),
  );
  const after = new Date();

  assert.equal(res.status, 200);
  const body = (await res.json()) as { user?: Record<string, unknown> };
  assert.equal("termsAcceptedAt" in (body.user ?? {}), false);

  const users = getUsers();
  assert.equal(users.length, 1);
  const [user] = users;
  assert.ok(user?.termsAcceptedAt instanceof Date);
  assert.ok(user.termsAcceptedAt >= before && user.termsAcceptedAt <= after);
});

test("sign-up checks consent before password policy, enforces weak passwords, and keeps duplicate responses uniform", async () => {
  const { auth, getUsers } = makeAuth();

  // Missing acceptTerms with a weak password still returns the consent error first.
  const noConsent = await auth.handler(
    signUpRequest({ name: "", email: "order@example.com", password: "password123" }),
  );
  assert.equal(noConsent.status, 400);
  assert.equal(((await noConsent.json()) as { message?: string }).message, TERMS_CONSENT_ERROR);

  // With acceptTerms: true, weak passwords are still rejected by passwordPolicyPlugin.
  const weakPw = await auth.handler(
    signUpRequest({ name: "", email: "order@example.com", password: "password123", acceptTerms: true }),
  );
  assert.equal(weakPw.status, 400);
  assert.equal(((await weakPw.json()) as { code?: string }).code, "PASSWORD_COMPROMISED");
  assert.equal(getUsers().length, 0);

  // Valid sign-up and duplicate sign-up both return 200 with matching user keys (no termsAcceptedAt leak).
  const first = await auth.handler(
    signUpRequest({
      name: "",
      email: "dup@example.com",
      password: "unique-strong-passphrase-2026!",
      acceptTerms: true,
    }),
  );
  const second = await auth.handler(
    signUpRequest({
      name: "",
      email: "dup@example.com",
      password: "another-strong-passphrase-2026!",
      acceptTerms: true,
    }),
  );
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  const firstBody = (await first.json()) as { token: unknown; user: Record<string, unknown> };
  const secondBody = (await second.json()) as { token: unknown; user: Record<string, unknown> };
  assert.equal(firstBody.token, null);
  assert.equal(secondBody.token, null);
  assert.equal("termsAcceptedAt" in firstBody.user, false);
  assert.equal("termsAcceptedAt" in secondBody.user, false);
  assert.equal(getUsers().length, 1);
  const [created] = getUsers();
  assert.ok(created?.termsAcceptedAt instanceof Date);
});

test("stampTermsAcceptedAt only stamps /sign-up/email", () => {
  const fixed = new Date("2026-12-03T12:00:00.000Z");
  assert.equal(stampTermsAcceptedAt({ email: "a@example.com" }, "/other", () => fixed), undefined);
  assert.deepEqual(stampTermsAcceptedAt({ email: "a@example.com" }, "/sign-up/email", () => fixed), {
    data: { email: "a@example.com", termsAcceptedAt: fixed },
  });
});
