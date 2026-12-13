import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
    await withEnv(
      { RESEND_API_KEY: undefined, RAILWAY_ENVIRONMENT_NAME: "production", EMAIL_CAPTURE_FILE: undefined },
      async () => {
        await assert.rejects(() => sendEmail(sampleEmail), /RESEND_API_KEY is not set/);
      },
    );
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
    await withEnv(
      { RESEND_API_KEY: undefined, RAILWAY_ENVIRONMENT_NAME: undefined, EMAIL_CAPTURE_FILE: undefined },
      async () => {
        await sendEmail(sampleEmail);
      },
    );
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
    await withEnv(
      { RESEND_API_KEY: "re_test_key", RAILWAY_ENVIRONMENT_NAME: "production", EMAIL_CAPTURE_FILE: undefined },
      async () => {
        await sendEmail(sampleEmail);
      },
    );
    assert.equal(calls.length, 1);
    const [call] = calls;
    assert.ok(call);
    assert.equal(call.url, "https://api.resend.com/emails");
    assert.equal((call.init?.headers as Record<string, string>).Authorization, "Bearer re_test_key");

    globalThis.fetch = (async () => new Response("rate limited", { status: 429 })) as typeof fetch;
    await withEnv({ RESEND_API_KEY: "re_test_key", EMAIL_CAPTURE_FILE: undefined }, async () => {
      await assert.rejects(() => sendEmail(sampleEmail), /Resend answered 429/);
    });
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("sendEmail: writes NDJSON to EMAIL_CAPTURE_FILE outside Railway without calling Resend or stdout", async () => {
  const dir = mkdtempSync(join(tmpdir(), "abugida-email-capture-"));
  const capturePath = join(dir, "nested", "emails.ndjson");
  let fetchCalled = false;
  let stdout = "";
  const origFetch = globalThis.fetch;
  const origWrite = process.stdout.write.bind(process.stdout);

  globalThis.fetch = (async () => {
    fetchCalled = true;
    return new Response("unexpected", { status: 500 });
  }) as typeof fetch;
  process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
    if (typeof chunk !== "string") {
      return (origWrite as (...args: unknown[]) => boolean)(chunk, ...rest);
    }
    stdout += chunk;
    return true;
  }) as typeof process.stdout.write;

  try {
    await withEnv(
      {
        RESEND_API_KEY: "re_should_not_be_used",
        RAILWAY_ENVIRONMENT_NAME: undefined,
        EMAIL_CAPTURE_FILE: capturePath,
      },
      async () => {
        await sendEmail(sampleEmail);
      },
    );
  } finally {
    globalThis.fetch = origFetch;
    process.stdout.write = origWrite;
  }

  try {
    assert.equal(fetchCalled, false, "must not call Resend when EMAIL_CAPTURE_FILE is set");
    assert.equal(stdout, "", "must not print email body to stdout when capturing to file");
    const lines = readFileSync(capturePath, "utf8").trim().split("\n");
    assert.equal(lines.length, 1);
    const [line] = lines;
    assert.ok(line);
    assert.deepEqual(JSON.parse(line), sampleEmail);
    if (process.platform !== "win32") {
      assert.equal(statSync(capturePath).mode & 0o777, 0o600, "capture file must be owner-readable/writable only");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sendEmail: rejects EMAIL_CAPTURE_FILE on Railway without writing to disk or stdout", async () => {
  const dir = mkdtempSync(join(tmpdir(), "abugida-email-capture-railway-"));
  const capturePath = join(dir, "emails.ndjson");
  let stdout = "";
  const origWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
    if (typeof chunk !== "string") {
      return (origWrite as (...args: unknown[]) => boolean)(chunk, ...rest);
    }
    stdout += chunk;
    return true;
  }) as typeof process.stdout.write;

  try {
    await withEnv(
      {
        RESEND_API_KEY: "re_test_key",
        RAILWAY_ENVIRONMENT_NAME: "production",
        EMAIL_CAPTURE_FILE: capturePath,
      },
      async () => {
        await assert.rejects(() => sendEmail(sampleEmail), /EMAIL_CAPTURE_FILE must not be set on Railway/);
      },
    );
  } finally {
    process.stdout.write = origWrite;
  }

  try {
    assert.equal(existsSync(capturePath), false, "must not write capture file on Railway");
    assert.equal(stdout, "", "must not log email body on Railway");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
