export const REQUEST_ID_HEADER = "x-request-id";
const CLOUDFLARE_RAY_HEADER = "cf-ray";
const MAX_REQUEST_ID_LENGTH = 128;

// Allow safe opaque ID tokens (UUIDs, Cloudflare cf-ray like "8a1b2c3d4e5f6789-SJC",
// W3C trace/request IDs) while rejecting whitespace, control chars, CRLF, header injection,
// raw IPv4/IPv6 addresses, and credential-shaped tokens so incoming IDs cannot smuggle sensitive
// data into echoed headers or server logs.
const VALID_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const IPV4_CANDIDATE_RE =
  /(?:^|[^\d])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?::\d{1,5})?(?:$|[^\d])/;
const IPV6_CANDIDATE_RE =
  /::|(?:^|[^0-9a-fA-F:])(?:[0-9a-fA-F]{1,4}:){3,7}[0-9a-fA-F]{1,4}(?:$|[^0-9a-fA-F:])/;
const CREDENTIAL_CANDIDATE_RE =
  /^(?:(?:re|sk|pk)_(?:live_|test_)?[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+)$/;

type HeaderSource =
  | Pick<Headers, "get">
  | Readonly<Record<string, string | string[] | undefined>>;

function readHeader(headers: HeaderSource, name: string): string | undefined {
  if (typeof (headers as Pick<Headers, "get">).get === "function") {
    return (headers as Pick<Headers, "get">).get(name) ?? undefined;
  }

  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== target) continue;
    if (typeof value === "string") return value;
    if (Array.isArray(value)) return value.join(", ");
    return undefined;
  }
  return undefined;
}

/**
 * Validates and trims a candidate request ID. Returns `null` if empty, overlong, IP-shaped,
 * credential-shaped, or containing characters that could break HTTP headers or structured log lines.
 */
export function sanitizeRequestId(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_REQUEST_ID_LENGTH) return null;
  if (!VALID_REQUEST_ID.test(trimmed)) return null;
  if (
    IPV4_CANDIDATE_RE.test(trimmed) ||
    IPV6_CANDIDATE_RE.test(trimmed) ||
    CREDENTIAL_CANDIDATE_RE.test(trimmed)
  ) {
    return null;
  }
  return trimmed;
}

/**
 * Extracts a validated request ID from incoming headers, honoring Cloudflare's edge-assigned
 * `cf-ray` before `x-request-id` so clients behind Cloudflare cannot spoof a trace ID.
 */
export function extractRequestId(headers: HeaderSource): string | undefined {
  const cfRay = sanitizeRequestId(readHeader(headers, CLOUDFLARE_RAY_HEADER));
  if (cfRay) return cfRay;

  const incoming = sanitizeRequestId(readHeader(headers, REQUEST_ID_HEADER));
  if (incoming) return incoming;

  return undefined;
}

/**
 * Resolves the canonical request ID for a request: honors a valid incoming `cf-ray` or
 * `x-request-id`, otherwise generates a fresh UUID.
 */
export function resolveRequestId(
  headers: HeaderSource,
  generate: () => string = () => crypto.randomUUID(),
): string {
  return extractRequestId(headers) ?? generate();
}
