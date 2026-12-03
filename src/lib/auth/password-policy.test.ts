import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { APIError } from "better-auth/api";
import {
  isCommonPassword,
  parseHibpRangeCount,
  passwordPolicyPlugin,
  validateNewPassword,
} from "./password-policy.ts";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./password-rules.ts";

function sha1Parts(password: string) {
  const hash = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
  return { prefix: hash.slice(0, 5), suffix: hash.slice(5) };
}

test("validateNewPassword: enforces minimum and maximum length locally without calling HIBP", async () => {
  let called = false;
  const fetchImpl: typeof fetch = async () => {
    called = true;
    throw new Error("should not call fetch");
  };

  for (const pw of ["password", "12345678", "a".repeat(MIN_PASSWORD_LENGTH - 1)]) {
    const res = await validateNewPassword(pw, { fetchImpl });
    assert.equal(res.ok, false);
    assert.equal(res.code, "PASSWORD_TOO_SHORT");
  }

  const tooLong = await validateNewPassword("x".repeat(MAX_PASSWORD_LENGTH + 1), { fetchImpl });
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.code, "PASSWORD_TOO_LONG");
  assert.equal(called, false);
});

test("validateNewPassword: blocks common and trivial passwords locally without calling HIBP", async () => {
  let called = false;
  const fetchImpl: typeof fetch = async () => {
    called = true;
    throw new Error("should not call fetch");
  };

  const weak = [
    "password123",
    "Password123",
    "  PASSWORD123  ",
    "1234567890",
    "9876543210",
    "qwerty1234",
    "abugida123",
    "aaaaaaaaaa",
    "abcdefghij",
    "          ",
  ];

  for (const pw of weak) {
    assert.equal(isCommonPassword(pw), true, `expected ${JSON.stringify(pw)} to be rejected locally`);
    const res = await validateNewPassword(pw, { fetchImpl });
    assert.equal(res.ok, false);
    assert.equal(res.code, "PASSWORD_COMPROMISED");
  }
  assert.equal(called, false);
});

test("validateNewPassword: uses HIBP k-anonymity range API and respects padding counts", async () => {
  const pw = "correct-horse-staple-99!";
  const { prefix, suffix } = sha1Parts(pw);
  let requestedUrl = "";
  let addPaddingHeader: string | null = null;

  const breachedFetch: typeof fetch = async (input, init) => {
    requestedUrl = String(input);
    addPaddingHeader = new Headers(init?.headers).get("Add-Padding");
    return new Response(`00000000000000000000000000000000000:12\r\n${suffix}:42\r\n`, { status: 200 });
  };

  const breached = await validateNewPassword(pw, { fetchImpl: breachedFetch });
  assert.equal(breached.ok, false);
  assert.equal(breached.code, "PASSWORD_COMPROMISED");
  assert.equal(requestedUrl, `https://api.pwnedpasswords.com/range/${prefix}`);
  assert.equal(requestedUrl.includes(suffix), false);
  assert.equal(addPaddingHeader, "true");

  // HIBP Add-Padding emits dummy entries with count 0; count 0 must NOT be treated as breached.
  const paddedZeroFetch: typeof fetch = async () => new Response(`${suffix}:0\n`, { status: 200 });
  const allowed = await validateNewPassword(pw, { fetchImpl: paddedZeroFetch });
  assert.deepEqual(allowed, { ok: true });
  assert.equal(parseHibpRangeCount(`${suffix}:0\n`, suffix), 0);
});

test("validateNewPassword: fails open when HIBP is unreachable while still blocking local denylist", async () => {
  const networkDown: typeof fetch = async () => {
    throw new TypeError("fetch failed");
  };
  const serverError: typeof fetch = async () => new Response("unavailable", { status: 503 });

  const strong = "uncommon-fidel-passphrase-2026!";
  assert.deepEqual(await validateNewPassword(strong, { fetchImpl: networkDown }), { ok: true });
  assert.deepEqual(await validateNewPassword(strong, { fetchImpl: serverError }), { ok: true });

  // Local common passwords are still blocked during an HIBP outage.
  const weak = await validateNewPassword("password123", { fetchImpl: networkDown });
  assert.equal(weak.ok, false);
  assert.equal(weak.code, "PASSWORD_COMPROMISED");
});

test("passwordPolicyPlugin: enforces policy on sign-up, reset-password, and change-password only", async () => {
  const plugin = passwordPolicyPlugin({ checkHibp: false });
  const beforeHook = plugin.hooks?.before?.[0];
  assert.ok(beforeHook);

  const match = (path: string) => beforeHook.matcher({ path } as Parameters<typeof beforeHook.matcher>[0]);
  assert.equal(match("/sign-up/email"), true);
  assert.equal(match("/reset-password"), true);
  assert.equal(match("/change-password"), true);
  assert.equal(match("/sign-in/email"), false);
  assert.equal(match("/delete-user"), false);

  const run = (path: string, body: Record<string, unknown>) =>
    beforeHook.handler({ path, body } as unknown as Parameters<typeof beforeHook.handler>[0]);

  await assert.rejects(
    () => run("/sign-up/email", { email: "a@example.com", password: "password123" }),
    (err: unknown) => err instanceof APIError && err.statusCode === 400 && err.body?.code === "PASSWORD_COMPROMISED",
  );
  await assert.rejects(
    () => run("/reset-password", { token: "tok", newPassword: "1234567890" }),
    (err: unknown) => err instanceof APIError && err.statusCode === 400 && err.body?.code === "PASSWORD_COMPROMISED",
  );
  await assert.rejects(
    () => run("/change-password", { currentPassword: "old", newPassword: "short" }),
    (err: unknown) => err instanceof APIError && err.statusCode === 400 && err.body?.code === "PASSWORD_TOO_SHORT",
  );

  // Strong passwords pass through cleanly on all three endpoints.
  await run("/sign-up/email", { email: "a@example.com", password: "unique-strong-passphrase-2026" });
  await run("/reset-password", { token: "tok", newPassword: "unique-strong-passphrase-2026" });
  await run("/change-password", { currentPassword: "old", newPassword: "unique-strong-passphrase-2026" });
});
