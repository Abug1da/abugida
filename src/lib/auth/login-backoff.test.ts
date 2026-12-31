import assert from "node:assert/strict";
import { test } from "node:test";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { AUTH_RATE_LIMIT_RULES } from "./config.ts";
import {
  computeBackoffDelaySeconds,
  computeNextBackoffState,
  hashAccountEmail,
  LOGIN_BACKOFF_BASE_SECONDS,
  LOGIN_BACKOFF_ERROR_MESSAGE,
  LOGIN_BACKOFF_FREE_FAILURES,
  LOGIN_BACKOFF_MAX_SECONDS,
  LOGIN_BACKOFF_WINDOW_MS,
  loginBackoffPlugin,
  type LoginBackoffRecord,
  type LoginBackoffStore,
} from "./login-backoff.ts";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./password-rules.ts";

function createMemoryBackoffStore() {
  const records = new Map<string, LoginBackoffRecord>();

  const store: LoginBackoffStore = {
    async countTry(emailHash, now) {
      const existing = records.get(emailHash) ?? null;
      if (existing?.lockedUntil && existing.lockedUntil > now) return existing.lockedUntil;
      records.set(emailHash, computeNextBackoffState(existing, now));
      return null;
    },
    async giveBackTry(emailHash) {
      const existing = records.get(emailHash);
      if (!existing) return;
      if (existing.failures <= 1) records.delete(emailHash);
      else records.set(emailHash, { ...existing, failures: existing.failures - 1, lockedUntil: null });
    },
    async clear(emailHash) {
      records.delete(emailHash);
    },
  };

  return { store, records };
}

function makeAuth(options: { enableIpRateLimit?: boolean; now?: () => Date } = {}) {
  const dbStore: Record<string, Record<string, unknown>[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
  };
  const backoff = createMemoryBackoffStore();

  const auth = betterAuth({
    secret: "test-secret-at-least-32-characters-long",
    baseURL: "http://localhost:3000",
    database: memoryAdapter(dbStore),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
      requireEmailVerification: false,
      autoSignIn: false,
    },
    rateLimit: {
      enabled: options.enableIpRateLimit ?? false,
      storage: "memory",
      customRules: AUTH_RATE_LIMIT_RULES,
    },
    advanced: { ipAddress: { ipAddressHeaders: ["x-real-ip"] } },
    plugins: [loginBackoffPlugin(backoff.store, { now: options.now })],
  });

  return { auth, backoff };
}

function authPost(path: string, body: Record<string, unknown>, ip: string) {
  return new Request(`http://localhost:3000/api/auth${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-real-ip": ip,
    },
    body: JSON.stringify(body),
  });
}

test("hashAccountEmail: normalizes case and whitespace while keeping distinct Better Auth accounts separate", () => {
  const base = hashAccountEmail("alice@gmail.com");
  assert.match(base, /^[0-9a-f]{64}$/);
  assert.equal(base.includes("alice"), false);

  assert.equal(hashAccountEmail("  ALICE@GMAIL.COM  "), base);
  // Distinct Better Auth accounts must not share a login-backoff bucket.
  assert.notEqual(hashAccountEmail("alice+x@gmail.com"), base);
  assert.notEqual(hashAccountEmail("a.lice@gmail.com"), base);
  assert.notEqual(hashAccountEmail("alice@googlemail.com"), base);
});

test("computeBackoffDelaySeconds and computeNextBackoffState: exponential schedule with cap and idle reset", () => {
  for (let i = 1; i < LOGIN_BACKOFF_FREE_FAILURES; i++) {
    assert.equal(computeBackoffDelaySeconds(i), 0);
  }
  assert.equal(computeBackoffDelaySeconds(5), LOGIN_BACKOFF_BASE_SECONDS); // 30s
  assert.equal(computeBackoffDelaySeconds(6), 60);
  assert.equal(computeBackoffDelaySeconds(7), 120);
  assert.equal(computeBackoffDelaySeconds(8), 240);
  assert.equal(computeBackoffDelaySeconds(9), 480);
  assert.equal(computeBackoffDelaySeconds(10), LOGIN_BACKOFF_MAX_SECONDS); // 900s cap
  assert.equal(computeBackoffDelaySeconds(10_000), LOGIN_BACKOFF_MAX_SECONDS);

  const start = new Date("2026-12-11T12:00:00.000Z");
  const first = computeNextBackoffState(null, start);
  assert.deepEqual(first, { failures: 1, lockedUntil: null, updatedAt: start });

  const fourth = computeNextBackoffState({ failures: 3, updatedAt: start }, new Date(start.getTime() + 1_000));
  assert.equal(fourth.failures, 4);
  assert.equal(fourth.lockedUntil, null);

  const fifth = computeNextBackoffState(fourth, new Date(start.getTime() + 2_000));
  assert.equal(fifth.failures, 5);
  assert.equal(fifth.lockedUntil?.getTime(), start.getTime() + 2_000 + LOGIN_BACKOFF_BASE_SECONDS * 1_000);

  // After the idle decay window, counting restarts from 1 with no lockout.
  const afterDecay = computeNextBackoffState(fifth, new Date(fifth.updatedAt.getTime() + LOGIN_BACKOFF_WINDOW_MS));
  assert.equal(afterDecay.failures, 1);
  assert.equal(afterDecay.lockedUntil, null);
});

test("IP rate limit: 6 wrong logins in a minute from one IP returns 429 on the 6th", async () => {
  const { auth } = makeAuth({ enableIpRateLimit: true });
  // Use a unique IP so Better Auth's module-level memory rate-limit map is isolated to this test.
  const attackerIp = "198.51.100.25";
  const otherIp = "198.51.100.26";

  for (let i = 1; i <= 5; i++) {
    // Distinct emails ensure we specifically exercise the per-IP /sign-in/email rule.
    const res = await auth.handler(
      authPost("/sign-in/email", { email: `spray-${i}@example.com`, password: "wrong-password-123" }, attackerIp),
    );
    assert.equal(res.status, 401, `expected attempt ${i} to reach auth handler and return 401`);
  }

  const sixth = await auth.handler(
    authPost("/sign-in/email", { email: "spray-6@example.com", password: "wrong-password-123" }, attackerIp),
  );
  assert.equal(sixth.status, 429);
  assert.ok(Number(sixth.headers.get("x-retry-after")) > 0);
  const body = (await sixth.json()) as { message?: string };
  assert.equal(body.message, LOGIN_BACKOFF_ERROR_MESSAGE);

  // Another IP is unaffected by attackerIp's per-IP bucket.
  const fromOtherIp = await auth.handler(
    authPost("/sign-in/email", { email: "spray-other@example.com", password: "wrong-password-123" }, otherIp),
  );
  assert.equal(fromOtherIp.status, 401);
});

test("IP rate limit: /reset-password (5 per 15m) and /change-password (3 per 60s) return 429 once exceeded", async () => {
  const { auth } = makeAuth({ enableIpRateLimit: true });

  const resetIp = "198.51.100.31";
  for (let i = 1; i <= 5; i++) {
    const res = await auth.handler(
      authPost("/reset-password", { token: "invalid-token", newPassword: "unique-strong-passphrase-2026!" }, resetIp),
    );
    assert.notEqual(res.status, 429, `expected /reset-password attempt ${i} not to be rate-limited`);
  }
  const resetSixth = await auth.handler(
    authPost("/reset-password", { token: "invalid-token", newPassword: "unique-strong-passphrase-2026!" }, resetIp),
  );
  assert.equal(resetSixth.status, 429);

  const changeIp = "198.51.100.32";
  for (let i = 1; i <= 3; i++) {
    const res = await auth.handler(
      authPost(
        "/change-password",
        { currentPassword: "old-password-123", newPassword: "unique-strong-passphrase-2026!" },
        changeIp,
      ),
    );
    assert.notEqual(res.status, 429, `expected /change-password attempt ${i} not to be rate-limited`);
  }
  const changeFourth = await auth.handler(
    authPost(
      "/change-password",
      { currentPassword: "old-password-123", newPassword: "unique-strong-passphrase-2026!" },
      changeIp,
    ),
  );
  assert.equal(changeFourth.status, 429);
});

test("per-account backoff: throttles failures across different IPs and case variants without leaking account existence or storing raw emails", async () => {
  let clockMs = Date.parse("2026-12-11T12:00:00.000Z");
  const { auth, backoff } = makeAuth({ enableIpRateLimit: true, now: () => new Date(clockMs) });

  const validPassword = "unique-strong-passphrase-2026!";
  const signUpRes = await auth.handler(
    authPost(
      "/sign-up/email",
      { name: "", email: "alice@gmail.com", password: validPassword },
      "203.0.113.100",
    ),
  );
  assert.equal(signUpRes.status, 200);

  // Send 5 wrong logins across 5 different IPs and case variants for the same account.
  const variants = [
    "alice@gmail.com",
    "ALICE@gmail.com",
    "Alice@Gmail.COM",
    "alice@GMAIL.com",
    "aLiCe@gMaIl.CoM",
  ];
  for (let i = 0; i < variants.length; i++) {
    const res = await auth.handler(
      authPost("/sign-in/email", { email: variants[i], password: "wrong-password-123" }, `203.0.113.${i + 1}`),
    );
    assert.equal(res.status, 401);
  }

  // 6th attempt from a brand-new IP is throttled with 429.
  const lockedExisting = await auth.handler(
    authPost("/sign-in/email", { email: "alice@gmail.com", password: validPassword }, "203.0.113.6"),
  );
  assert.equal(lockedExisting.status, 429);
  assert.equal(lockedExisting.headers.get("retry-after"), "30");
  assert.equal(lockedExisting.headers.get("x-retry-after"), "30");
  const existingBody = (await lockedExisting.json()) as { message?: string };
  assert.equal(existingBody.message, LOGIN_BACKOFF_ERROR_MESSAGE);

  // Non-existent account gets the exact same 401s and 429 response (no account enumeration).
  for (let i = 0; i < 5; i++) {
    const res = await auth.handler(
      authPost("/sign-in/email", { email: "ghost@example.com", password: "wrong-password-123" }, `203.0.113.${i + 20}`),
    );
    assert.equal(res.status, 401);
  }
  const lockedGhost = await auth.handler(
    authPost("/sign-in/email", { email: "ghost@example.com", password: "wrong-password-123" }, "203.0.113.26"),
  );
  assert.equal(lockedGhost.status, 429);
  assert.equal(lockedGhost.headers.get("retry-after"), "30");
  assert.deepEqual(await lockedGhost.json(), existingBody);

  // Store holds only 2 hashed keys (one for alice@gmail.com, one for ghost@example.com) and zero raw emails.
  assert.equal(backoff.records.size, 2);
  for (const key of backoff.records.keys()) {
    assert.match(key, /^[0-9a-f]{64}$/);
    assert.equal(key.includes("alice"), false);
    assert.equal(key.includes("ghost"), false);
    assert.equal(key.includes("@"), false);
  }

  // After the 30s lockout expires, another wrong login escalates lockout to 60s.
  clockMs += 30_000;
  const sixthFailure = await auth.handler(
    authPost("/sign-in/email", { email: "alice@gmail.com", password: "wrong-password-123" }, "203.0.113.7"),
  );
  assert.equal(sixthFailure.status, 401);

  const locked60s = await auth.handler(
    authPost("/sign-in/email", { email: "alice@gmail.com", password: validPassword }, "203.0.113.8"),
  );
  assert.equal(locked60s.status, 429);
  assert.equal(locked60s.headers.get("retry-after"), "60");

  // Once the 60s lockout expires, a successful login succeeds and resets the failure counter.
  clockMs += 60_000;
  const success = await auth.handler(
    authPost("/sign-in/email", { email: "alice@gmail.com", password: validPassword }, "203.0.113.9"),
  );
  assert.equal(success.status, 200);
  assert.equal(backoff.records.size, 1, "alice backoff entry must be cleared on successful sign-in");

  // After reset, another failed attempt starts fresh at count 1 (not locked).
  const freshFail = await auth.handler(
    authPost("/sign-in/email", { email: "alice@gmail.com", password: "wrong-password-123" }, "203.0.113.10"),
  );
  assert.equal(freshFail.status, 401);
  const secondFreshFail = await auth.handler(
    authPost("/sign-in/email", { email: "alice@gmail.com", password: "wrong-password-123" }, "203.0.113.11"),
  );
  assert.equal(secondFreshFail.status, 401);
});

test("per-account backoff: successful sign-in on an alias account does not clear the victim's failure counter", async () => {
  const clockMs = Date.parse("2026-12-11T13:00:00.000Z");
  const { auth } = makeAuth({ enableIpRateLimit: true, now: () => new Date(clockMs) });

  const victimPassword = "victim-unique-passphrase-2026!";
  const aliasPassword = "alias-unique-passphrase-2026!";

  const signUpVictim = await auth.handler(
    authPost("/sign-up/email", { name: "", email: "victim@gmail.com", password: victimPassword }, "203.0.113.110"),
  );
  assert.equal(signUpVictim.status, 200);

  const signUpAlias = await auth.handler(
    authPost("/sign-up/email", { name: "", email: "victim+x@gmail.com", password: aliasPassword }, "203.0.113.111"),
  );
  assert.equal(signUpAlias.status, 200);

  // 4 failures on the victim across different IPs.
  for (let i = 1; i <= 4; i++) {
    const res = await auth.handler(
      authPost("/sign-in/email", { email: "victim@gmail.com", password: "wrong-password-123" }, `203.0.113.${120 + i}`),
    );
    assert.equal(res.status, 401);
  }

  // Successful login on the distinct alias account must not clear victim@gmail.com's counter.
  const aliasLogin = await auth.handler(
    authPost("/sign-in/email", { email: "victim+x@gmail.com", password: aliasPassword }, "203.0.113.130"),
  );
  assert.equal(aliasLogin.status, 200);

  // Victim's 5th failure still reaches the threshold and locks out the 6th attempt.
  const fifthFail = await auth.handler(
    authPost("/sign-in/email", { email: "victim@gmail.com", password: "wrong-password-123" }, "203.0.113.131"),
  );
  assert.equal(fifthFail.status, 401);

  const locked = await auth.handler(
    authPost("/sign-in/email", { email: "victim@gmail.com", password: victimPassword }, "203.0.113.132"),
  );
  assert.equal(locked.status, 429);
  assert.equal(locked.headers.get("retry-after"), "30");
});

test("per-account backoff: ignores malformed email BAD_REQUEST responses", async () => {
  const { auth, backoff } = makeAuth({ enableIpRateLimit: false });

  for (let i = 0; i < 6; i++) {
    const res = await auth.handler(
      authPost("/sign-in/email", { email: "not-an-email", password: "wrong-password-123" }, `203.0.113.${i + 40}`),
    );
    assert.equal(res.status, 400);
  }
  assert.equal(backoff.records.size, 0);
});

test("per-account backoff: logins sent together count one by one", async () => {
  const { auth } = makeAuth();
  const signUp = await auth.handler(
    authPost(
      "/sign-up/email",
      { name: "", email: "together@example.com", password: "unique-strong-passphrase-2026!" },
      "203.0.113.150",
    ),
  );
  assert.equal(signUp.status, 200);

  for (const email of ["together@example.com", "nobody@example.com"]) {
    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        auth.handler(authPost("/sign-in/email", { email, password: "wrong-password-123" }, `203.0.113.${i + 160}`)),
      ),
    );
    const statuses = responses.map((res) => res.status);
    assert.equal(statuses.filter((status) => status === 401).length, LOGIN_BACKOFF_FREE_FAILURES, email);
    assert.equal(statuses.filter((status) => status === 429).length, 20 - LOGIN_BACKOFF_FREE_FAILURES, email);
  }
});

test("per-account backoff: only wrong passwords use up tries, and the right one still works on the last", async () => {
  const { auth, backoff } = makeAuth();
  const email = "last-try@example.com";
  const password = "unique-strong-passphrase-2026!";
  const signIn = async (tried: string) =>
    (await auth.handler(authPost("/sign-in/email", { email, password: tried }, "203.0.113.190"))).status;
  const signUp = await auth.handler(authPost("/sign-up/email", { name: "", email, password }, "203.0.113.190"));
  assert.equal(signUp.status, 200);

  for (let i = 1; i < LOGIN_BACKOFF_FREE_FAILURES; i++) assert.equal(await signIn("wrong-password-123"), 401);
  // Refused before the password is checked, so it neither starts a pause nor uses up the last try.
  assert.equal(await signIn("x".repeat(MAX_PASSWORD_LENGTH + 1)), 400);
  assert.equal(await signIn(password), 200);
  assert.equal(backoff.records.size, 0);
});
