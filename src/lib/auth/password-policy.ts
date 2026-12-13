import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { createHash } from "node:crypto";
import { elapsedMs, log } from "../log.ts";
import { extractRequestId } from "../request-id.ts";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./password-rules.ts";

const HIBP_RANGE_URL = "https://api.pwnedpasswords.com/range/";
const DEFAULT_HIBP_TIMEOUT_MS = 3_000;

// Bundled fallback denylist of common/weak passwords (lowercased). Evaluated locally before the
// HIBP k-anonymity lookup, so obvious weak passwords are still blocked even if HIBP is unreachable.
const COMMON_PASSWORDS = new Set([
  "password",
  "password1",
  "password12",
  "password123",
  "password1234",
  "password12345",
  "password123!",
  "password!",
  "password01",
  "password99",
  "passw0rd",
  "passw0rd1",
  "passw0rd12",
  "passw0rd123",
  "p@ssword",
  "p@ssword1",
  "p@ssword12",
  "p@ssword123",
  "p@ssw0rd",
  "p@ssw0rd1",
  "p@ssw0rd12",
  "p@ssw0rd123",
  "12345678",
  "123456789",
  "1234567890",
  "12345678901",
  "123456789012",
  "0123456789",
  "9876543210",
  "1234512345",
  "1231231231",
  "1234123412",
  "1111111111",
  "0000000000",
  "123456789a",
  "1q2w3e4r5t",
  "1qaz2wsx3e",
  "1qaz2wsx3edc",
  "qazwsxedcr",
  "qazwsxedcrf",
  "zaq12wsx3e",
  "qwertyuiop",
  "qwerty123",
  "qwerty1234",
  "qwerty12345",
  "qwerty123!",
  "qwertyuiop1",
  "asdfghjkl",
  "asdfghjkl1",
  "asdfghjkl;",
  "zxcvbnm123",
  "abc1234567",
  "abcd123456",
  "letmein123",
  "letmein1234",
  "letmeinnow",
  "welcome123",
  "welcome1234",
  "welcome123!",
  "admin12345",
  "admin123456",
  "administrator",
  "iloveyou12",
  "iloveyou123",
  "iloveyou1234",
  "iloveyou!!",
  "changeme12",
  "changeme123",
  "changemenow",
  "trustno123",
  "football12",
  "football123",
  "baseball12",
  "baseball123",
  "basketball",
  "basketball1",
  "soccer1234",
  "superman12",
  "superman123",
  "princess12",
  "princess123",
  "sunshine12",
  "sunshine123",
  "monkey1234",
  "monkey12345",
  "dragon1234",
  "dragon12345",
  "master1234",
  "master12345",
  "shadow1234",
  "shadow12345",
  "michael123",
  "jennifer12",
  "chocolate1",
  "chocolate12",
  "starwars12",
  "starwars123",
  "pokemon123",
  "minecraft1",
  "minecraft12",
  "freedom123",
  "whatever12",
  "nothing123",
  "secret1234",
  "testing123",
  "test123456",
  "sample1234",
  "default123",
  "guest12345",
  "user123456",
  "login12345",
  "account123",
  "abugida123",
  "abugida1234",
  "theabugida",
  "amharic123",
  "ethiopia12",
  "ethiopia123",
]);

const PASSWORD_FIELDS_BY_PATH: Record<string, "password" | "newPassword"> = {
  "/sign-up/email": "password",
  "/reset-password": "newPassword",
  "/change-password": "newPassword",
};

type PasswordValidationResult =
  | { ok: true }
  | {
      ok: false;
      code: "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "PASSWORD_COMPROMISED";
      message: string;
    };

interface PasswordPolicyOptions {
  /** Override fetch for tests. Defaults to globalThis.fetch. */
  fetchImpl?: typeof fetch;
  /** Timeout for the HIBP k-anonymity range lookup. Defaults to 3000ms. */
  timeoutMs?: number;
  /** Disable the remote HIBP lookup (local checks still run). Defaults to true. */
  checkHibp?: boolean;
  /** Request ID for correlating fallback warnings in structured logs. */
  requestId?: string;
}

function isSimpleSequence(value: string): boolean {
  if (value.length < 4) return false;
  const lower = value.toLowerCase();
  const step = lower.charCodeAt(1) - lower.charCodeAt(0);
  if (step !== 1 && step !== -1) return false;
  for (let i = 2; i < lower.length; i++) {
    if (lower.charCodeAt(i) - lower.charCodeAt(i - 1) !== step) return false;
  }
  return true;
}

export function isCommonPassword(password: string): boolean {
  const trimmed = password.trim();
  if (trimmed.length === 0) return true;
  if (new Set(password).size === 1) return true;
  if (COMMON_PASSWORDS.has(trimmed.toLowerCase())) return true;
  if (isSimpleSequence(trimmed)) return true;
  return false;
}

export function parseHibpRangeCount(body: string, suffix: string): number {
  const target = `${suffix.toUpperCase()}:`;
  for (const line of body.split(/\r?\n/)) {
    if (!line.toUpperCase().startsWith(target)) continue;
    const countText = line.slice(target.length).trim();
    const count = Number(countText);
    return Number.isSafeInteger(count) && count >= 0 ? count : 0;
  }
  return 0;
}

/**
 * Checks the Have I Been Pwned Pwned Passwords range API using k-anonymity (only the first 5
 * uppercase hex chars of SHA-1 leave the server). Fails open (returns false) on network errors,
 * non-2xx responses, or timeouts so sign-ups and password resets don't break if HIBP is down.
 */
async function isBreachedPassword(password: string, options: PasswordPolicyOptions = {}): Promise<boolean> {
  if (options.checkHibp === false) return false;

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_HIBP_TIMEOUT_MS;
  const sha1 = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);

  const startedAt = performance.now();
  try {
    const response = await fetchImpl(`${HIBP_RANGE_URL}${prefix}`, {
      headers: {
        "Add-Padding": "true",
        "User-Agent": "Abugida Password Checker",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      log.warn("HIBP lookup returned non-2xx; failing open to local checks", {
        requestId: options.requestId,
        route: "auth:password-policy",
        duration: elapsedMs(startedAt),
        status: response.status,
      });
      return false;
    }
    const body = await response.text();
    return parseHibpRangeCount(body, suffix) > 0;
  } catch (error) {
    const reason = error instanceof Error ? error.name : "unknown error";
    log.warn("HIBP lookup failed; failing open to local checks", {
      requestId: options.requestId,
      route: "auth:password-policy",
      duration: elapsedMs(startedAt),
      errorName: reason,
    });
    return false;
  }
}

export async function validateNewPassword(
  password: string,
  options: PasswordPolicyOptions = {},
): Promise<PasswordValidationResult> {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      code: "PASSWORD_TOO_SHORT",
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
    };
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return {
      ok: false,
      code: "PASSWORD_TOO_LONG",
      message: `Password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`,
    };
  }
  if (isCommonPassword(password)) {
    return {
      ok: false,
      code: "PASSWORD_COMPROMISED",
      message: "This password is too common. Please choose a stronger password.",
    };
  }
  if (await isBreachedPassword(password, options)) {
    return {
      ok: false,
      code: "PASSWORD_COMPROMISED",
      message: "This password has appeared in a data breach. Please choose a different password.",
    };
  }
  return { ok: true };
}

/**
 * Better Auth plugin that enforces the password policy on sign-up, password reset, and password
 * change before any database user lookup or password hashing occurs.
 */
export function passwordPolicyPlugin(options: PasswordPolicyOptions = {}): BetterAuthPlugin {
  return {
    id: "password-policy",
    hooks: {
      before: [
        {
          matcher: (ctx) => typeof ctx.path === "string" && ctx.path in PASSWORD_FIELDS_BY_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            const field = PASSWORD_FIELDS_BY_PATH[ctx.path];
            if (!field) return;
            const password = ctx.body?.[field];
            if (typeof password !== "string") return;
            const requestId = ctx.headers ? extractRequestId(ctx.headers) : undefined;
            const result = await validateNewPassword(password, { ...options, requestId });
            if (!result.ok) {
              throw new APIError("BAD_REQUEST", { code: result.code, message: result.message });
            }
          }),
        },
      ],
    },
  };
}
