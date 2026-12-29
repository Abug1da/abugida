export const DEFAULT_SITE_URL = "https://theabugida.org";

/**
 * Returns the canonical site origin (no trailing slash) for metadataBase,
 * robots.txt sitemap links, and sitemap.xml URLs.
 *
 * Reads `NEXT_PUBLIC_SITE_URL` if set, then `BETTER_AUTH_URL` (already
 * configured per environment on Railway and in `.env.example`), falling back
 * to `https://theabugida.org`.
 */
export function getSiteUrl(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const raw = env.NEXT_PUBLIC_SITE_URL?.trim() || env.BETTER_AUTH_URL?.trim();
  if (!raw) return DEFAULT_SITE_URL;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.origin;
    }
  } catch {
    // Fall back to the canonical production origin if the env var is malformed.
  }
  return DEFAULT_SITE_URL;
}

/** Fits Resend's free plan (100 emails a day, 3,000 a month): 31 days at 90 is 2,790. */
export const DEFAULT_EMAIL_DAILY_CAP = 90;

/**
 * Most account emails sent across all recipients in any 24 hours, from
 * `EMAIL_DAILY_CAP`. Anything but a whole number falls back to the default, so
 * a typo can't remove the cap.
 */
export function getEmailDailyCap(
  env: Readonly<Record<string, string | undefined>> = process.env,
): number {
  const raw = env.EMAIL_DAILY_CAP?.trim() ?? "";
  return /^\d+$/.test(raw) ? Number(raw) : DEFAULT_EMAIL_DAILY_CAP;
}

/**
 * Cloudflare Turnstile keys for the sign-up, login and forgot-password forms, from
 * `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`. Both or neither: with only one set the forms and
 * the server would disagree and nobody could log in, so the check stays off.
 */
export function getTurnstileKeys(
  env: Readonly<Record<string, string | undefined>> = process.env,
): { siteKey: string; secretKey: string } | undefined {
  const siteKey = env.TURNSTILE_SITE_KEY?.trim();
  const secretKey = env.TURNSTILE_SECRET_KEY?.trim();
  return siteKey && secretKey ? { siteKey, secretKey } : undefined;
}

/**
 * Returns true only in a live production deployment.
 *
 * Explicit platform markers (`RAILWAY_ENVIRONMENT_NAME`, `VERCEL_ENV`) take
 * precedence so staging and PR preview deployments (which still run with
 * `NODE_ENV=production`) are treated as non-production and blocked from search
 * indexing. When neither marker is set (local dev, CI, local `next start`, or
 * an unconfigured host), this fails closed (`false`) so non-production
 * instances cannot be indexed by accident.
 */
export function isProductionEnvironment(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  if (env.RAILWAY_ENVIRONMENT_NAME !== undefined) {
    return env.RAILWAY_ENVIRONMENT_NAME === "production";
  }
  if (env.VERCEL_ENV !== undefined) {
    return env.VERCEL_ENV === "production";
  }
  return false;
}
