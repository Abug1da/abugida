import assert from "node:assert/strict";
import { test } from "node:test";
import { sendEmail, type Email } from "./send.ts";

const sampleEmail: Email = {
  to: "learner@example.com",
  subject: "Reset your password",
  text: "Click https://theabugida.org/reset-password?token=SUPER-SECRET-TOKEN",
  html: "<p>SUPER-SECRET-TOKEN</p>",
};

function withEnv(overrides: Record<string, string | undefined>, fn: () => Promise<void>) {
  const saved: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    saved[key] = process.env[key];
    if (overrides[key] === undefined) delete process.env[key];
    else process.env[key] = overrides[key];
  }
  return fn().finally(() => {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });
}

test("sendEmail: throws on Railway when RESEND_API_KEY is missing and never logs the email body", async () => {
  let stdout = "";
  const origWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array) => {
    stdout += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stdout.write;

  try {
    await withEnv({ RESEND_API_KEY: undefined, RAILWAY_ENVIRONMENT_NAME: "production" }, async () => {
      await assert.rejects(() => sendEmail(sampleEmail), /RESEND_API_KEY is not set/);
    });
  } finally {
    process.stdout.write = origWrite;
  }

  assert.equal(stdout, "", "must not print email body or token on Railway");
});

test("sendEmail: prints locally when RESEND_API_KEY is missing outside Railway", async () => {
  let stdout = "";
  const origWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array) => {
    stdout += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stdout.write;

  try {
    await withEnv({ RESEND_API_KEY: undefined, RAILWAY_ENVIRONMENT_NAME: undefined }, async () => {
      await sendEmail(sampleEmail);
    });
  } finally {
    process.stdout.write = origWrite;
  }

  assert.match(stdout, /\[email\] to learner@example\.com/);
});

test("sendEmail: POSTs to Resend with bearer key and throws on non-2xx", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return new Response(JSON.stringify({ id: "re_123" }), { status: 200 });
  }) as typeof fetch;

  try {
    await withEnv({ RESEND_API_KEY: "re_test_key", RAILWAY_ENVIRONMENT_NAME: "production" }, async () => {
      await sendEmail(sampleEmail);
    });
    assert.equal(calls.length, 1);
    const [call] = calls;
    assert.ok(call);
    assert.equal(call.url, "https://api.resend.com/emails");
    assert.equal((call.init?.headers as Record<string, string>).Authorization, "Bearer re_test_key");

    globalThis.fetch = (async () => new Response("rate limited", { status: 429 })) as typeof fetch;
    await withEnv({ RESEND_API_KEY: "re_test_key" }, async () => {
      await assert.rejects(() => sendEmail(sampleEmail), /Resend answered 429/);
    });
  } finally {
    globalThis.fetch = origFetch;
  }
});
