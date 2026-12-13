import { getErrorDigest } from "./error-digest.ts";
import { sanitizeRequestId } from "./request-id.ts";

type LogLevel = "debug" | "info" | "warn" | "error";

interface LogFields {
  requestId?: string;
  route?: string;
  duration?: number;
  error?: unknown;
  [key: string]: unknown;
}

interface LogWriter {
  stdout: (line: string) => void;
  stderr: (line: string) => void;
}

interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  child(bindings: Omit<LogFields, "error">): Logger;
}

interface LoggerOptions {
  writer?: LogWriter;
  now?: () => Date;
  bindings?: Omit<LogFields, "error">;
}

const REDACTED = "[REDACTED]";
const REDACTED_EMAIL = "[REDACTED_EMAIL]";
const REDACTED_IP = "[REDACTED_IP]";
const MAX_DEPTH = 6;
const MAX_STACK_LENGTH = 1_500;
const MAX_STRING_LENGTH = 4_000;
const TRUNCATION_LOOKAHEAD = 512;

// Keys whose values are always replaced with "[REDACTED]" (compared after lowercasing and
// stripping `-` and `_`). Substring patterns catch variants like `newPassword`, `resendApiKey`,
// `setCookie`, or `xAuthToken`; exact keys catch short names like `ip`, `pwd`, and `email`.
const SENSITIVE_KEY_SUBSTRINGS = [
  "password",
  "passwd",
  "passphrase",
  "secret",
  "token",
  "apikey",
  "privatekey",
  "accesskey",
  "signingkey",
  "authorization",
  "cookie",
  "credential",
  "connectionstring",
  "databaseurl",
  "jwt",
  "bearer",
  "sessionid",
  "csrf",
  "xsrf",
];

const SENSITIVE_EXACT_KEYS = new Set([
  "pwd",
  "pass",
  "auth",
  "email",
  "useremail",
  "emailaddress",
  "recipient",
  "ip",
  "ipaddress",
  "clientip",
  "remoteip",
  "remoteaddress",
  "peerip",
  "sourceip",
  "xrealip",
  "xforwardedfor",
  "cfconnectingip",
  "trueclientip",
  "forwarded",
  "ssn",
  "cvv",
  "cardnumber",
]);

const RESERVED_KEYS = new Set(["timestamp", "level", "message", "requestId", "route", "duration", "error"]);

const URL_CREDENTIALS_RE = /(?<![a-z0-9+.-])([a-z][a-z0-9+.-]{0,15}:\/\/)([^/\s@:]{1,256}:[^/\s@]{1,256}@)/gi;
const BEARER_OR_BASIC_RE = /\b((?:Bearer|Basic)\s+)[A-Za-z0-9._~+/=-]+/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\b/g;
const API_KEY_PREFIX_RE = /\b(?:re|sk|pk)_(?:live_|test_)?[A-Za-z0-9_-]{16,}\b/g;
const SENSITIVE_QUERY_PARAM_RE =
  /([?&](?:token|access_token|refresh_token|id_token|api_key|apikey|secret|password|passwd|pwd|code|sig|signature|key)=)[^&\s#]+/gi;
const SENSITIVE_KV_KEY =
  "(?:password|new_?password|current_?password|passwd|passphrase|secret|client_?secret|token|access_?token|refresh_?token|id_?token|session_?token|api[_-]?key|private_?key|authorization|cookie)";
const SENSITIVE_KV_RE = new RegExp(
  `((?:["']${SENSITIVE_KV_KEY}["']|\\b${SENSITIVE_KV_KEY})\\s*[:=]\\s*)(?:"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|[^\\s,;&#}\\]]+)`,
  "gi",
);
const INCOMPLETE_TRAILING_MARKER_RE = /(?:[a-z][a-z0-9+.-]{0,15}:\/\/|@|\beyJ|[=:])/i;
const EMAIL_RE = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,24}\b/g;
const IPV4_MAPPED_IPV6_RE =
  /(?<![0-9a-fA-F:])::(?:ffff:)?(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/gi;
const BRACKETED_IPV6_RE = /\[(?:[0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}(?:%[0-9A-Za-z._-]+)?\](?::\d{1,5})?/g;
const FULL_IPV6_RE = /(?<![0-9a-fA-F:])(?:[0-9a-fA-F]{1,4}:){3,7}[0-9a-fA-F]{1,4}(?![0-9a-fA-F:])/g;
const COMPRESSED_IPV6_RE =
  /(?<![0-9a-fA-F:])(?:(?:[0-9a-fA-F]{1,4}:){1,6}:(?:[0-9a-fA-F]{1,4}(?::[0-9a-fA-F]{1,4}){0,5})?|::(?:[0-9a-fA-F]{1,4}:){0,6}[0-9a-fA-F]{1,4})(?![0-9a-fA-F:])/g;
const IPV4_RE =
  /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?::\d{1,5})?(?![\d.])/g;

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[-_]/g, "");
}

function isSensitiveKey(key: string): boolean {
  const normalized = normalizeKey(key);
  if (SENSITIVE_EXACT_KEYS.has(normalized)) return true;
  return SENSITIVE_KEY_SUBSTRINGS.some((needle) => normalized.includes(needle));
}

/**
 * Scrubs inline secrets, credentials, tokens, email addresses, and IP addresses from log strings.
 * Scans a bounded window (including a short lookahead past the truncation limit so secrets
 * straddling the limit are still recognized and redacted), then trims any partial trailing token.
 */
export function redactString(input: string): string {
  const needsTruncation = input.length > MAX_STRING_LENGTH;
  const scanLimit = MAX_STRING_LENGTH + TRUNCATION_LOOKAHEAD;
  const truncatedBeforeScan = input.length > scanLimit;
  let out = truncatedBeforeScan ? input.slice(0, scanLimit) : input;

  if (out.includes("://")) {
    out = out.replace(URL_CREDENTIALS_RE, `$1${REDACTED}@`);
  }
  out = out.replace(BEARER_OR_BASIC_RE, `$1${REDACTED}`);
  if (out.includes("eyJ")) {
    out = out.replace(JWT_RE, REDACTED);
  }
  out = out.replace(API_KEY_PREFIX_RE, REDACTED);
  if (out.includes("=")) {
    out = out.replace(SENSITIVE_QUERY_PARAM_RE, `$1${REDACTED}`);
  }
  if (out.includes("=") || out.includes(":")) {
    out = out.replace(SENSITIVE_KV_RE, `$1${REDACTED}`);
  }
  if (out.includes("@")) {
    out = out.replace(EMAIL_RE, REDACTED_EMAIL);
  }
  if (out.includes(":")) {
    out = out
      .replace(IPV4_MAPPED_IPV6_RE, REDACTED_IP)
      .replace(BRACKETED_IPV6_RE, REDACTED_IP)
      .replace(FULL_IPV6_RE, REDACTED_IP)
      .replace(COMPRESSED_IPV6_RE, REDACTED_IP);
  }
  if (out.includes(".")) {
    out = out.replace(IPV4_RE, REDACTED_IP);
  }

  if (!needsTruncation && out.length <= MAX_STRING_LENGTH) {
    return out;
  }

  // When truncating, drop any incomplete trailing token that might have lost its closing
  // delimiter (e.g. `@`, `.tld`, or closing quote) at the slice boundary.
  let cut = out.length > MAX_STRING_LENGTH ? out.slice(0, MAX_STRING_LENGTH) : out;
  if (out.length > MAX_STRING_LENGTH || truncatedBeforeScan) {
    const trailingTokenMatch = /\s[^\s]*$/.exec(cut);
    if (trailingTokenMatch) {
      cut = cut.slice(0, trailingTokenMatch.index);
    } else {
      const markerMatch = INCOMPLETE_TRAILING_MARKER_RE.exec(cut);
      if (markerMatch) {
        const keepEnd = markerMatch.index + (markerMatch[0].endsWith("://") ? markerMatch[0].length : 0);
        cut = `${cut.slice(0, keepEnd)}${REDACTED}`;
      }
    }
  }
  return `${cut}...[truncated]`;
}

function sanitizeError(error: unknown, depth: number, seen: WeakSet<object>): Record<string, unknown> {
  if (error instanceof Error) {
    if (seen.has(error)) return { name: error.name, message: "[Circular]" };
    seen.add(error);

    const out: Record<string, unknown> = {
      name: redactString(error.name || "Error"),
      message: redactString(error.message || ""),
    };

    const rawCode = (error as { code?: unknown }).code;
    if (typeof rawCode === "string" || typeof rawCode === "number") {
      out.code = typeof rawCode === "string" ? redactString(rawCode) : rawCode;
    }

    const digest = getErrorDigest(error);
    if (digest) {
      out.digest = digest;
    }

    if (typeof error.stack === "string" && error.stack.length > 0) {
      out.stack = redactString(error.stack).slice(0, MAX_STACK_LENGTH);
    }

    const cause = (error as { cause?: unknown }).cause;
    if (cause !== undefined && depth < MAX_DEPTH) {
      out.cause = sanitizeValue(cause, depth + 1, seen);
    }

    return out;
  }

  const digest = getErrorDigest(error);
  return {
    name: "UnknownError",
    message: typeof error === "string" ? redactString(error) : "Non-Error value thrown",
    ...(digest ? { digest } : {}),
  };
}

function sanitizeValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactString(value);
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value !== "object") return undefined;

  if (value instanceof Error) return sanitizeError(value, depth, seen);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString();
  if (value instanceof URL) return redactString(value.toString());

  if (value instanceof URLSearchParams) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of value.entries()) {
      out[key] = isSensitiveKey(key) ? REDACTED : redactString(entry);
    }
    return out;
  }

  if (typeof Headers !== "undefined" && value instanceof Headers) {
    const out: Record<string, unknown> = {};
    value.forEach((entry, key) => {
      out[key] = isSensitiveKey(key) ? REDACTED : redactString(entry);
    });
    return out;
  }

  if (seen.has(value)) return "[Circular]";
  if (depth >= MAX_DEPTH) return "[Truncated]";
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1, seen));
  }

  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined) continue;
    out[key] = isSensitiveKey(key) ? REDACTED : sanitizeValue(entry, depth + 1, seen);
  }
  return out;
}

function normalizeDuration(duration: unknown): number | undefined {
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration < 0) {
    return undefined;
  }
  return Math.round(duration * 100) / 100;
}

const defaultWriter: LogWriter = {
  stdout: (line) => {
    // eslint-disable-next-line no-console -- structured logger sink (Edge + Node compatible)
    console.log(line);
  },
  stderr: (line) => {
    console.error(line);
  },
};

/**
 * Computes non-negative elapsed milliseconds from a `performance.now()` timestamp.
 */
export function elapsedMs(startedAt: number): number {
  return Math.max(0, Math.round((performance.now() - startedAt) * 100) / 100);
}

/**
 * Creates a structured single-line JSON logger with built-in PII and secret redaction.
 */
export function createLogger(options: LoggerOptions = {}): Logger {
  const writer = options.writer ?? defaultWriter;
  const now = options.now ?? (() => new Date());
  const bindings = options.bindings ?? {};

  function emit(level: LogLevel, message: string, fields?: LogFields): void {
    const merged: LogFields = fields ? { ...bindings, ...fields } : { ...bindings };
    const seen = new WeakSet<object>();

    const record: Record<string, unknown> = {
      timestamp: now().toISOString(),
      level,
      message: redactString(message),
    };

    const requestId = sanitizeRequestId(merged.requestId);
    if (requestId) {
      record.requestId = requestId;
    }

    if (typeof merged.route === "string" && merged.route.trim().length > 0) {
      record.route = redactString(merged.route.trim());
    }

    const duration = normalizeDuration(merged.duration);
    if (duration !== undefined) {
      record.duration = duration;
    }

    if (merged.error !== undefined) {
      record.error = sanitizeError(merged.error, 0, seen);
    }

    for (const [key, value] of Object.entries(merged)) {
      if (RESERVED_KEYS.has(key) || value === undefined) continue;
      record[key] = isSensitiveKey(key) ? REDACTED : sanitizeValue(value, 0, seen);
    }

    let line: string;
    try {
      line = JSON.stringify(record);
    } catch {
      line = JSON.stringify({
        timestamp: now().toISOString(),
        level,
        message: redactString(message),
        serializationError: true,
      });
    }

    if (level === "warn" || level === "error") {
      writer.stderr(line);
    } else {
      writer.stdout(line);
    }
  }

  return {
    debug: (message, fields) => emit("debug", message, fields),
    info: (message, fields) => emit("info", message, fields),
    warn: (message, fields) => emit("warn", message, fields),
    error: (message, fields) => emit("error", message, fields),
    child: (extra) =>
      createLogger({
        writer,
        now,
        bindings: { ...bindings, ...extra },
      }),
  };
}

export const log = createLogger();
