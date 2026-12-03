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
