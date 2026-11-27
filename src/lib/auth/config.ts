import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "../../db/schema";

// Pure factory with no server-only imports, so the Better Auth CLI can load it too.
export function createAuth(db: PostgresJsDatabase<typeof schema>) {
  return betterAuth({
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    emailAndPassword: { enabled: true },
    user: {
      additionalFields: {
        // "admin" can use /admin. Never settable from sign-up or the API (input: false); granted
        // only by `bun run admin:grant <email>`.
        role: { type: "string", required: false, defaultValue: "learner", input: false },
      },
      // Self-serve deletion from /account, confirmed with the password. Progress, results and
      // sessions go with the user through ON DELETE CASCADE; backups age out within 31 days.
      deleteUser: {
        enabled: true,
        // Remembered so a restore from an older backup can't bring the account back.
        afterDelete: async (deleted) => {
          await db.insert(schema.deletedUser).values({ userId: deleted.id }).onConflictDoNothing();
        },
      },
    },
    // Rate limiting only covers requests through /api/auth, so auth forms must call that endpoint
    // (authClient), not auth.api. Counters live in Postgres so they survive restarts and replicas.
    // /delete-user checks a password, so it gets the same strict limit as sign-in.
    rateLimit: { storage: "database", customRules: { "/delete-user": { window: 60, max: 3 } } },
    // Railway's edge overwrites X-Real-IP with the client IP (from CF-Connecting-IP when Cloudflare
    // proxies in front). Re-check after the first deploy that it isn't a proxy address.
    advanced: { ipAddress: { ipAddressHeaders: ["x-real-ip"] } },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // Better Auth deletes without a password when the session is under a day old. Always
        // require it, so an unattended signed-in browser can't delete the account.
        if (ctx.path === "/delete-user" && !(typeof ctx.body?.password === "string" && ctx.body.password)) {
          throw new APIError("BAD_REQUEST", { message: "Enter your password to delete your account." });
        }
      }),
    },
    // nextCookies must stay last: it lets server actions set auth cookies.
    plugins: [nextCookies()],
  });
}

export type Auth = ReturnType<typeof createAuth>;
