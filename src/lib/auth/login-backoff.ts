import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "../../db/schema.ts";
import { hashCanonicalEmail } from "./email-canonical.ts";

/** Number of consecutive failed sign-ins before per-account exponential backoff begins. */
export const LOGIN_BACKOFF_FREE_FAILURES = 5;
/** Initial lockout duration (seconds) once the failure threshold is reached. */
export const LOGIN_BACKOFF_BASE_SECONDS = 30;
/** Maximum lockout duration (seconds) so an attacker cannot permanently lock out an account. */
export const LOGIN_BACKOFF_MAX_SECONDS = 15 * 60;
/** Idle window (ms) after which prior failures expire and counting starts fresh. */
export const LOGIN_BACKOFF_WINDOW_MS = 60 * 60 * 1_000;
/** Matches Better Auth's 429 message so responses never hint at whether an account exists. */
export const LOGIN_BACKOFF_ERROR_MESSAGE = "Too many requests. Please try again later.";

export interface LoginBackoffRecord {
  failures: number;
  lockedUntil: Date | null;
  updatedAt: Date;
}

export interface LoginBackoffStore {
  getLockedUntil(emailHash: string): Promise<Date | null>;
  recordFailure(emailHash: string, now: Date): Promise<void>;
  clear(emailHash: string): Promise<void>;
}

interface LoginBackoffPluginOptions {
  /** Override wall clock for deterministic tests. Defaults to `() => new Date()`. */
  now?: () => Date;
}

export function computeBackoffDelaySeconds(failures: number): number {
  if (failures < LOGIN_BACKOFF_FREE_FAILURES) return 0;
  const exponent = failures - LOGIN_BACKOFF_FREE_FAILURES;
  return Math.min(LOGIN_BACKOFF_BASE_SECONDS * 2 ** exponent, LOGIN_BACKOFF_MAX_SECONDS);
}

export function computeNextBackoffState(
  existing: Pick<LoginBackoffRecord, "failures" | "updatedAt"> | null,
  now: Date,
): LoginBackoffRecord {
  const isStale = !existing || now.getTime() - existing.updatedAt.getTime() >= LOGIN_BACKOFF_WINDOW_MS;
  const failures = isStale ? 1 : existing.failures + 1;
  const delaySeconds = computeBackoffDelaySeconds(failures);
  const lockedUntil = delaySeconds > 0 ? new Date(now.getTime() + delaySeconds * 1_000) : null;
  return { failures, lockedUntil, updatedAt: now };
}

export function createPostgresLoginBackoffStore(db: PostgresJsDatabase<typeof schema>): LoginBackoffStore {
  return {
    async getLockedUntil(emailHash: string): Promise<Date | null> {
      const [row] = await db
        .select({ lockedUntil: schema.loginBackoff.lockedUntil })
        .from(schema.loginBackoff)
        .where(eq(schema.loginBackoff.emailHash, emailHash));
      return row?.lockedUntil ?? null;
    },

    async recordFailure(emailHash: string, now: Date): Promise<void> {
      await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`login_backoff:${emailHash}`}))`);
        const [existing] = await tx
          .select({
            failures: schema.loginBackoff.failures,
            updatedAt: schema.loginBackoff.updatedAt,
          })
          .from(schema.loginBackoff)
          .where(eq(schema.loginBackoff.emailHash, emailHash));

        const next = computeNextBackoffState(existing ?? null, now);
        await tx
          .insert(schema.loginBackoff)
          .values({
            emailHash,
            failures: next.failures,
            lockedUntil: next.lockedUntil,
            updatedAt: next.updatedAt,
          })
          .onConflictDoUpdate({
            target: schema.loginBackoff.emailHash,
            set: {
              failures: next.failures,
              lockedUntil: next.lockedUntil,
              updatedAt: next.updatedAt,
            },
          });
      });
    },

    async clear(emailHash: string): Promise<void> {
      await db.delete(schema.loginBackoff).where(eq(schema.loginBackoff.emailHash, emailHash));
    },
  };
}

function extractEmail(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const email = (body as { email?: unknown }).email;
  if (typeof email !== "string" || email.trim().length === 0) return null;
  return email;
}

function isInvalidCredentialsError(returned: unknown): boolean {
  return (
    returned instanceof APIError &&
    returned.statusCode === 401 &&
    returned.body?.code === "INVALID_EMAIL_OR_PASSWORD"
  );
}

/**
 * Better Auth plugin enforcing per-account exponential backoff on `/sign-in/email`.
 * Keyed only by SHA-256 of the canonicalized email so attacks distributed across many IPs
 * (or email aliases) still get throttled without storing raw addresses or leaking account existence.
 */
export function loginBackoffPlugin(
  store: LoginBackoffStore,
  options: LoginBackoffPluginOptions = {},
): BetterAuthPlugin {
  const getNow = options.now ?? (() => new Date());

  return {
    id: "login-backoff",
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === "/sign-in/email",
          handler: createAuthMiddleware(async (ctx) => {
            const email = extractEmail(ctx.body);
            if (!email) return;
            const emailHash = hashCanonicalEmail(email);
            const now = getNow();
            const lockedUntil = await store.getLockedUntil(emailHash);
            if (lockedUntil && lockedUntil.getTime() > now.getTime()) {
              const retryAfter = Math.max(1, Math.ceil((lockedUntil.getTime() - now.getTime()) / 1_000));
              throw new APIError(
                "TOO_MANY_REQUESTS",
                { message: LOGIN_BACKOFF_ERROR_MESSAGE },
                { "Retry-After": String(retryAfter), "X-Retry-After": String(retryAfter) },
              );
            }
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) => ctx.path === "/sign-in/email",
          handler: createAuthMiddleware(async (ctx) => {
            const email = extractEmail(ctx.body);
            if (!email) return;
            const emailHash = hashCanonicalEmail(email);
            const returned = ctx.context.returned;
            if (isInvalidCredentialsError(returned)) {
              await store.recordFailure(emailHash, getNow());
            } else if (!(returned instanceof APIError) && ctx.context.newSession) {
              await store.clear(emailHash);
            }
          }),
        },
      ],
    },
  };
}
