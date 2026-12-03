export type DbSslOption = "prefer" | "require" | false | undefined;

const IPV4_LOOPBACK = /^127(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

function isLocalHost(hostname: string): boolean {
  const normalized = hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (!normalized) return true; // Unix domain socket URL (e.g. postgres:///db?host=/var/run/postgresql)
  if (normalized === "localhost" || normalized.endsWith(".localhost")) return true;
  if (normalized === "::1" || IPV4_LOOPBACK.test(normalized)) return true;
  if (normalized === "host.docker.internal" || normalized.endsWith(".local")) return true;
  // Single-label hostnames (e.g. Docker Compose service names like `postgres` or `db`)
  // are local/container network hosts rather than public internet hosts.
  if (!normalized.includes(".") && !normalized.includes(":")) return true;
  return false;
}

/**
 * Pick the postgres.js `ssl` option for a connection URL:
 * - Explicit `sslmode` or `ssl` query param in the URL -> `undefined` (let postgres.js honor it).
 * - Local / Docker hosts (`localhost`, loopback, `host.docker.internal`, single-label Docker
 *   service names, Unix sockets) -> `false` (no TLS).
 * - Railway private network (`*.railway.internal`) -> `"prefer"` (the internal network is already
 *   private and Railway's internal Postgres may not offer TLS).
 * - All other hosts (e.g. Railway's public TCP proxy `*.proxy.rlwy.net` or external Postgres) ->
 *   `"require"` (encrypts without silently downgrading to plaintext; postgres.js's `"require"`
 *   accepts Railway's self-signed server certificate).
 */
export function resolveDbSsl(url: string): DbSslOption {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "require";
  }

  const explicitSslMode = parsed.searchParams.get("sslmode");
  const explicitSsl = parsed.searchParams.get("ssl");
  if ((explicitSslMode && explicitSslMode.trim() !== "") || (explicitSsl && explicitSsl.trim() !== "")) {
    return undefined;
  }

  const hostname = parsed.hostname.replace(/\.$/, "").toLowerCase();
  if (isLocalHost(hostname)) {
    return false;
  }

  if (hostname.endsWith(".railway.internal")) {
    return "prefer";
  }

  return "require";
}
