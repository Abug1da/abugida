import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "../../db/schema";
import { type Email, sendEmail } from "../email/send";
import { resetPassword, verifyEmail } from "../email/templates";
import { assertSignUpTermsAccepted, stampTermsAcceptedAt, TERMS_ACCEPTED_AT_FIELD } from "./consent";
import { passwordPolicyPlugin } from "./password-policy";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./password-rules";

const EMAILS_PER_HOUR = 3;

// Pure factory with no server-only imports, so the Better Auth CLI can load it too.
export function createAuth(db: PostgresJsDatabase<typeof schema>) {
  // Better Auth rate-limits these endpoints per IP; this also caps each address, so nobody can
  // flood one inbox (or burn the provider's daily quota) from many IPs. Runs in the background so
  // the response time never hints at whether an account exists.
  function sendLimited(userId: string, kind: "verify" | "reset", email: Email) {
    const emailHash = createHash("sha256").update(email.to.trim().toLowerCase()).digest("hex");
    void (async () => {
      // Count and record under a per-address lock, so a burst of parallel requests can't all
      // see "under the cap". The send happens after commit.
      const allowed = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${emailHash}))`);
        const [{ sent }] = await tx.execute<{ sent: number }>(
          sql`select count(*)::int as sent from email_send where email_hash = ${emailHash} and sent_at > now() - interval '1 hour'`,
        );
        if (sent >= EMAILS_PER_HOUR) return false;
        await tx.insert(schema.emailSend).values({ emailHash, kind });
        return true;
      });
      if (!allowed) return console.warn(`email: ${kind} for ${userId} skipped, hourly cap reached`);
      await sendEmail(email);
    })().catch((error) => console.error(`email: ${kind} for ${userId} failed`, error));
  }

  return betterAuth({
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
      // Keep login open before verification (a banner nudges confirmation), but skip auto-sign-in
      // on sign-up so Better Auth returns a timing-equalized synthetic 200 for existing emails
      // instead of 422 USER_ALREADY_EXISTS. Clicking the verification link still auto-signs in.
      requireEmailVerification: false,
      autoSignIn: false,
      sendResetPassword: async ({ user, url }) => sendLimited(user.id, "reset", resetPassword(user.email, url)),
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      // Following a reset link proves the inbox is theirs.
      onPasswordReset: async ({ user }) => {
        await db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.id, user.id));
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: 24 * 60 * 60,
      sendVerificationEmail: async ({ user, url }) => sendLimited(user.id, "verify", verifyEmail(user.email, url)),
    },
    user: {
      additionalFields: {
        // "admin" can use /admin. Never settable from sign-up or the API (input: false); granted
        // only by `bun run admin:grant <email>`.
        role: { type: "string", required: false, defaultValue: "learner", input: false },
        termsAcceptedAt: TERMS_ACCEPTED_AT_FIELD,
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
    // /delete-user checks a password, so it gets the same strict limit as sign-in. The three
    // endpoints that send email get a few per 15 minutes per IP, to protect the provider's daily
    // quota (sign-up sends a verification email).
    rateLimit: {
      storage: "database",
      customRules: {
        "/delete-user": { window: 60, max: 3 },
        "/request-password-reset": { window: 15 * 60, max: 3 },
        "/send-verification-email": { window: 15 * 60, max: 3 },
        "/sign-up/email": { window: 15 * 60, max: 5 },
      },
    },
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
        // Server-side 13+ / Terms check so direct POST /api/auth/sign-up/email cannot bypass the form checkbox.
        assertSignUpTermsAccepted(ctx.path, ctx.body);
      }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => stampTermsAcceptedAt(user, ctx?.path),
        },
      },
    },
    // nextCookies must stay last: it lets server actions set auth cookies.
    plugins: [passwordPolicyPlugin(), nextCookies()],
  });
}

export type Auth = ReturnType<typeof createAuth>;
