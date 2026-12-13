import assert from "node:assert/strict";
import { test } from "node:test";
import { onRequestError } from "../instrumentation.ts";
import { createLogger, elapsedMs, redactString } from "./log.ts";

function captureLogger() {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const fixedNow = () => new Date("2026-12-12T22:37:11.123Z");
  const logger = createLogger({
    now: fixedNow,
    writer: {
      stdout: (line) => stdout.push(line),
      stderr: (line) => stderr.push(line),
    },
  });
  return { logger, stdout, stderr };
}

test("createLogger: emits single-line structured JSON with core fields and routes streams by level", () => {
  const { logger, stdout, stderr } = captureLogger();

  logger.info("Auth request completed", {
    requestId: "8a1b2c3d4e5f6789-SJC",
    route: "/api/auth/sign-in/email",
    duration: 42.567,
    status: 200,
  });
  logger.warn("Rate limit triggered", {
    requestId: "req-42",
    route: "/api/auth/sign-in/email",
    status: 429,
  });
  logger.error("Healthcheck failed", {
    requestId: "req-99",
    route: "/api/health",
    duration: 12,
  });

  assert.equal(stdout.length, 1);
  assert.equal(stderr.length, 2);

  const infoLine = stdout[0];
  assert.ok(infoLine);
  assert.equal(infoLine.includes("\n"), false);
  assert.deepEqual(JSON.parse(infoLine), {
    timestamp: "2026-12-12T22:37:11.123Z",
    level: "info",
    message: "Auth request completed",
    requestId: "8a1b2c3d4e5f6789-SJC",
    route: "/api/auth/sign-in/email",
    duration: 42.57,
    status: 200,
  });

  const warnEntry = JSON.parse(stderr[0] ?? "{}");
  assert.equal(warnEntry.level, "warn");
  assert.equal(warnEntry.requestId, "req-42");

  const errorEntry = JSON.parse(stderr[1] ?? "{}");
  assert.equal(errorEntry.level, "error");
  assert.equal(errorEntry.duration, 12);
});

test("createLogger: child logger merges bound fields and allows per-call overrides", () => {
  const { logger, stdout } = captureLogger();
  const reqLog = logger.child({ requestId: "req-abc", route: "/lessons/1" });
  reqLog.debug("Step complete", { duration: 5 });
  reqLog.info("Redirecting", { route: "/login" });

  assert.equal(stdout.length, 2);
  const first = JSON.parse(stdout[0] ?? "{}");
  assert.equal(first.level, "debug");
  assert.equal(first.requestId, "req-abc");
  assert.equal(first.route, "/lessons/1");
  assert.equal(first.duration, 5);

  const second = JSON.parse(stdout[1] ?? "{}");
  assert.equal(second.requestId, "req-abc");
  assert.equal(second.route, "/login");
});

test("createLogger: redacts sensitive keys across nested objects, arrays, Headers, and URLSearchParams", () => {
  const { logger, stderr } = captureLogger();

  logger.error("Sensitive payload test", {
    password: "super-secret-password",
    newPassword: "another-password",
    token: "tok_abc123",
    resendApiKey: "re_1234567890abcdefghij",
    secret: "s3cr3t",
    authorization: "Bearer my-jwt-token",
    cookie: "better-auth.session_token=abc",
    sessionId: "sess-secret-id",
    email: "learner@example.com",
    userEmail: "second@example.com",
    ip: "203.0.113.42",
    xRealIp: "198.51.100.7",
    xForwardedFor: "203.0.113.1, 10.0.0.1",
    cfConnectingIp: "2001:db8::1",
    nested: {
      databaseUrl: "postgres://abugida:pw@db.internal:5432/prod",
      items: [{ clientSecret: "topsecret", safe: "kept" }],
    },
    headers: new Headers({
      authorization: "Bearer header-secret",
      "x-real-ip": "192.0.2.55",
      "x-request-id": "req-keep-me",
    }),
    params: new URLSearchParams({ token: "reset-tok", lesson: "fidel-1" }),
  });

  const raw = stderr[0] ?? "";
  for (const forbidden of [
    "super-secret-password",
    "another-password",
    "tok_abc123",
    "re_1234567890abcdefghij",
    "s3cr3t",
    "my-jwt-token",
    "better-auth.session_token",
    "sess-secret-id",
    "learner@example.com",
    "second@example.com",
    "203.0.113.42",
    "198.51.100.7",
    "203.0.113.1",
    "2001:db8::1",
    "abugida:pw",
    "topsecret",
    "header-secret",
    "192.0.2.55",
    "reset-tok",
  ]) {
    assert.equal(raw.includes(forbidden), false, `log output leaked ${forbidden}: ${raw}`);
  }

  const parsed = JSON.parse(raw);
  assert.equal(parsed.password, "[REDACTED]");
  assert.equal(parsed.email, "[REDACTED]");
  assert.equal(parsed.ip, "[REDACTED]");
  assert.equal(parsed.nested.items[0].safe, "kept");
  assert.equal(parsed.nested.items[0].clientSecret, "[REDACTED]");
  assert.equal(parsed.headers["x-request-id"], "req-keep-me");
  assert.equal(parsed.headers.authorization, "[REDACTED]");
  assert.equal(parsed.headers["x-real-ip"], "[REDACTED]");
  assert.equal(parsed.params.token, "[REDACTED]");
  assert.equal(parsed.params.lesson, "fidel-1");
});

test("redactString: scrubs inline credentials, tokens, emails, and IPv4/IPv6 without mangling safe strings", () => {
  const jwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";
  const dirty = [
    "db=postgres://abugida:myPass123@db.internal:5432/app",
    "Authorization: Bearer abc.def.ghi",
    `jwt=${jwt}`,
    "resend=re_1234567890abcdef1234",
    "url=https://theabugida.org/reset-password?token=secretTok99&keep=1",
    "email=user.name+tag@example.org",
    "ipv4=203.0.113.9:8443",
    "ipv6=2001:db8:85a3::8a2e:370:7334",
    "mapped=::ffff:192.0.2.128",
    "loopback=::1",
    "bracket=[fe80::1]:443",
  ].join(" ");

  const cleaned = redactString(dirty);
  for (const forbidden of [
    "abugida:myPass123",
    "abc.def.ghi",
    jwt,
    "re_1234567890abcdef1234",
    "secretTok99",
    "user.name+tag@example.org",
    "203.0.113.9",
    "2001:db8:85a3::8a2e:370:7334",
    "192.0.2.128",
    "fe80::1",
  ]) {
    assert.equal(cleaned.includes(forbidden), false, `cleaned string leaked ${forbidden}: ${cleaned}`);
  }
  assert.match(cleaned, /postgres:\/\/\[REDACTED\]@db\.internal:5432\/app/);
  assert.match(cleaned, /keep=1/);
  assert.match(cleaned, /\[REDACTED_EMAIL\]/);
  assert.match(cleaned, /\[REDACTED_IP\]/);

  // Non-sensitive technical strings stay intact.
  const safe = "Next 16.4.6 at 2026-12-12T22:37:11.123Z cf-ray 8a1b2c3d4e5f6789-SJC action:startTest uuid 550e8400-e29b-41d4-a716-446655440000";
  assert.equal(redactString(safe), safe);
});

test("redactString: scrubs JSON-quoted sensitive keys including escaped quotes", () => {
  const jsonErr = `Auth failed: {"password":"my\\"secret\\"pw","token":"tok_987","safe":"ok"}`;
  const cleaned = redactString(jsonErr);
  assert.equal(cleaned.includes("my\\\"secret"), false, cleaned);
  assert.equal(cleaned.includes("tok_987"), false, cleaned);
  assert.match(cleaned, /"safe":"ok"/);
  assert.match(cleaned, /"password":\[REDACTED\]/);
  assert.match(cleaned, /"token":\[REDACTED\]/);
});

test("redactString: never leaks credentials or emails split across the 4000-char truncation boundary", () => {
  const boundaryUrl = `${"x".repeat(3969)} postgres://user:review-password-secret@db.internal/db`;
  const cleanedUrl = redactString(boundaryUrl);
  assert.equal(cleanedUrl.includes("review-password"), false, cleanedUrl);
  assert.ok(cleanedUrl.endsWith("...[truncated]"));

  const boundaryEmail = `${"x".repeat(3988)} learner.secret@example.org`;
  const cleanedEmail = redactString(boundaryEmail);
  assert.equal(cleanedEmail.includes("learner.secret"), false, cleanedEmail);
  assert.ok(cleanedEmail.endsWith("...[truncated]"));

  const hugePasswordUrl = `${"x".repeat(3950)} postgres://user:${"p".repeat(1000)}@db.internal/db`;
  const cleanedHuge = redactString(hugePasswordUrl);
  assert.equal(cleanedHuge.includes("pppppp"), false, cleanedHuge);
  assert.ok(cleanedHuge.endsWith("...[truncated]"));

  const unbrokenUrl = `postgres://user:${"q".repeat(5000)}@db.internal/db`;
  const cleanedUnbroken = redactString(unbrokenUrl);
  assert.equal(cleanedUnbroken.includes("qqqqqq"), false, cleanedUnbroken);
  assert.equal(cleanedUnbroken, "postgres://[REDACTED]...[truncated]");
});

test("redactString: redacts long (>256 char), @-containing, and long-scheme URL credentials within the scan bound", () => {
  const longPassword = "a".repeat(300);
  assert.equal(redactString(`https://u:${longPassword}@localhost/path`), "https://[REDACTED]@localhost/path");
  assert.equal(
    redactString("postgres://u:alpha@beta@localhost:5432/db"),
    "postgres://[REDACTED]@localhost:5432/db",
  );
  assert.equal(
    redactString("postgresql+psycopg://u:secret-pw@localhost:5432/db"),
    "postgresql+psycopg://[REDACTED]@localhost:5432/db",
  );
});

test("redactString: bounds oversized inputs and stays linear-time on pathological strings (ReDoS guard)", () => {
  const startedAt = performance.now();
  const longAlpha = redactString("a".repeat(32_000));
  const longDotted = redactString("a.".repeat(16_000));
  const longColons = redactString("1:".repeat(16_000));
  const longUrlColons = redactString(`https://${"a:".repeat(2_000)}`);
  const duration = performance.now() - startedAt;

  assert.ok(duration < 100, `expected linear-time redaction, took ${duration}ms`);
  assert.ok(longAlpha.endsWith("...[truncated]"));
  assert.ok(longAlpha.length <= 4_020);
  assert.ok(longDotted.endsWith("...[truncated]"));
  assert.ok(longColons.endsWith("...[truncated]"));
  assert.ok(longUrlColons.endsWith("...[truncated]"));
});

test("createLogger: sanitizes Error instances (preserving digest), circular refs, BigInt, and invalid duration/requestId", () => {
  const { logger, stderr } = captureLogger();
  const rootCause = new Error("connect failed for postgres://user:pw@192.0.2.10:5432/db");
  const err = Object.assign(new Error("Request for alice@example.com failed with Bearer tok12345"), {
    code: "ECONNREFUSED",
    digest: "NEXT_DIGEST_42",
    cause: rootCause,
  });

  const circular: Record<string, unknown> = { label: "loop" };
  circular.self = circular;

  logger.error("Operation failed", {
    requestId: "bad\r\nid",
    duration: -5,
    error: err,
    circular,
    big: BigInt("9007199254740993"),
    url: new URL("https://admin:secret@theabugida.org/path?code=xyz123"),
  });

  const raw = stderr[0] ?? "";
  assert.equal(raw.includes("user:pw"), false);
  assert.equal(raw.includes("192.0.2.10"), false);
  assert.equal(raw.includes("alice@example.com"), false);
  assert.equal(raw.includes("tok12345"), false);
  assert.equal(raw.includes("admin:secret"), false);
  assert.equal(raw.includes("xyz123"), false);

  const parsed = JSON.parse(raw);
  assert.equal("requestId" in parsed, false, "invalid requestId should be omitted");
  assert.equal("duration" in parsed, false, "negative duration should be omitted");
  assert.equal(parsed.error.name, "Error");
  assert.equal(parsed.error.code, "ECONNREFUSED");
  assert.equal(parsed.error.digest, "NEXT_DIGEST_42");
  assert.equal(parsed.error.cause.name, "Error");
  assert.equal(parsed.circular.self, "[Circular]");
  assert.equal(parsed.big, "9007199254740993");
  assert.match(parsed.url, /^https:\/\/\[REDACTED\]@theabugida\.org\/path\?code=\[REDACTED\]$/);
});

test("elapsedMs: returns non-negative rounded milliseconds", () => {
  const now = performance.now();
  const ms = elapsedMs(now - 12.345);
  assert.equal(typeof ms, "number");
  assert.ok(ms >= 12);
  assert.equal(elapsedMs(now + 1_000), 0);
});

test("onRequestError: logs structured error with propagated requestId, digest, static route template, and redacted message", async () => {
  const lines: string[] = [];
  const origWrite = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: string | Uint8Array) => {
    lines.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
    return true;
  }) as typeof process.stderr.write;

  try {
    const err = Object.assign(new Error("DB error for alice@example.com at 203.0.113.8"), {
      digest: "DIGEST_777",
    });
    await onRequestError(
      err,
      {
        path: "/reset-password/supersecret?token=supersecret",
        method: "GET",
        headers: { "x-request-id": "req-err-1", "x-real-ip": "203.0.113.8" },
      },
      {
        routerKind: "App Router",
        routePath: "",
        routeType: "render",
        renderSource: "react-server-components",
        revalidateReason: undefined,
      },
    );
    await onRequestError(
      err,
      {
        path: "/lessons/fidel-1",
        method: "GET",
        headers: { "x-request-id": "req-err-2" },
      },
      {
        routerKind: "App Router",
        routePath: "/lessons/[id]",
        routeType: "render",
        renderSource: "react-server-components",
        revalidateReason: undefined,
      },
    );
  } finally {
    process.stderr.write = origWrite;
  }

  assert.equal(lines.length, 2);
  const raw = lines[0] ?? "";
  assert.equal(raw.includes("alice@example.com"), false);
  assert.equal(raw.includes("203.0.113.8"), false);
  assert.equal(raw.includes("supersecret"), false);

  const unmatched = JSON.parse(raw);
  assert.equal(unmatched.level, "error");
  assert.equal(unmatched.requestId, "req-err-1");
  assert.equal(unmatched.route, "(unmatched)");
  assert.equal(unmatched.digest, "DIGEST_777");
  assert.equal(unmatched.routeType, "render");

  const matched = JSON.parse(lines[1] ?? "{}");
  assert.equal(matched.requestId, "req-err-2");
  assert.equal(matched.route, "/lessons/[id]");
});
