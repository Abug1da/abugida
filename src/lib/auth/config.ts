import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { captcha } from "better-auth/plugins/captcha";
import { eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "../../db/schema.ts";
import { type Email, sendEmail } from "../email/send.ts";
import { existingAccount, resetPassword, verifyEmail } from "../email/templates.ts";
import { getEmailDailyCap, getTurnstileKeys } from "../env.ts";
import { elapsedMs, log } from "../log.ts";
import { extractRequestId } from "../request-id.ts";
import { assertSignUpTermsAccepted, stampTermsAcceptedAt, TERMS_ACCEPTED_AT_FIELD } from "./consent.ts";
import { emailCaps, type EmailSendKind, type EmailSendStore, sendLimitedEmail } from "./email-canonical.ts";
import { createPostgresLoginBackoffStore, hashAccountEmail, loginBackoffPlugin } from "./login-backoff.ts";
import { passwordPolicyPlugin } from "./password-policy.ts";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./password-rules.ts";

export const AUTH_RATE_LIMIT_RULES = {
  "/sign-in/email": { window: 60, max: 5 },
  "/reset-password": { window: 15 * 60, max: 5 },
  "/change-password": { window: 60, max: 3 },
  "/delete-user": { window: 60, max: 3 },
  "/request-password-reset": { window: 15 * 60, max: 3 },
  "/send-verification-email": { window: 15 * 60, max: 3 },
  "/sign-up/email": { window: 15 * 60, max: 5 },
} as const;

// One Wi-Fi is one IP address, so a class signing up together shares these. Only with the bot check
// on, which is what stops scripts then.
const BOT_CHECKED_RATE_LIMIT_RULES = {
  ...AUTH_RATE_LIMIT_RULES,
  "/sign-in/email": { window: 60, max: 40 },
  "/sign-up/email": { window: 15 * 60, max: 40 },
};

// The longest address email can be delivered to (RFC 5321).
const MAX_EMAIL_LENGTH = 254;

export function createAuth(db: PostgresJsDatabase<typeof schema>) {
  const loginBackoffStore = createPostgresLoginBackoffStore(db);
  const turnstile = getTurnstileKeys();
  const emailSendStore: EmailSendStore = {
    async recordIfUnderCap(emailHash, kind, caps) {
      // Count and record under one lock shared by every inbox, so a burst of parallel requests
      // can't all see "under the cap". The send happens after commit.
      return db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('email_send'))`);
        const [row] = await tx.execute<{ inbox: number; total: number }>(
          sql`select count(*) filter (where email_hash = ${emailHash} and sent_at > now() - interval '1 hour')::int as inbox, count(*)::int as total from email_send where sent_at > now() - interval '1 day'`,
        );
        if (!row || row.inbox >= caps.inboxHourly) return "hourly";
        if (row.total >= caps.daily) return "daily";
        await tx.insert(schema.emailSend).values({ emailHash, kind });
        return "recorded";
      });
    },
  };

  // Better Auth rate-limits email-sending endpoints per IP; this also caps each canonicalized
  // inbox across all IPs (while still delivering to the exact address typed) so nobody can flood
  // one inbox, and all inboxes together so nobody can burn the provider's quota. Runs in the
  // background so the response time never hints at whether an account exists.
  function sendLimited(userId: string, kind: EmailSendKind, email: Email, request?: Request) {
    const requestId = request ? extractRequestId(request.headers) : undefined;
    const startedAt = performance.now();
    const caps = emailCaps(kind, getEmailDailyCap());
    void sendLimitedEmail(emailSendStore, sendEmail, userId, kind, email, caps, requestId).catch((error) =>
      log.error("Auth email delivery failed", {
        requestId,
        route: "auth:email",
        duration: elapsedMs(startedAt),
        kind,
        userId,
        error,
      }),
    );
  }

  return betterAuth({
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    // Same clean, one-line JSON as the rest of our logs. Leave `level` unset: with one set, Better Auth
    // also logs every ordinary refusal.
    logger: {
      log: (level, message, ...args) => log[level]("Better Auth", { detail: String(message), args }),
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
      // Keep login open before verification (a banner nudges confirmation), but skip auto-sign-in
      // on sign-up so Better Auth returns a timing-equalized synthetic 200 for existing emails
      // instead of 422 USER_ALREADY_EXISTS.
      requireEmailVerification: false,
      autoSignIn: false,
      // The page gives the same answer either way; only the inbox's owner learns the account exists.
      onExistingUserSignUp: async ({ user }, request) => {
        const url = new URL("/forgot-password", process.env.BETTER_AUTH_URL || request?.url).href;
        sendLimited(user.id, "existing", existingAccount(user.email, url), request);
      },
      sendResetPassword: async ({ user, url }, request) =>
        sendLimited(user.id, "reset", resetPassword(user.email, url), request),
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      // Following a reset link proves the inbox is theirs; also clear any login backoff.
      onPasswordReset: async ({ user }) => {
        await db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.id, user.id));
        await loginBackoffStore.clear(hashAccountEmail(user.email));
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      // Following the link confirms the address; logging in still takes the password.
      autoSignInAfterVerification: false,
      expiresIn: 24 * 60 * 60,
      sendVerificationEmail: async ({ user, url }, request) =>
        sendLimited(user.id, "verify", verifyEmail(user.email, url), request),
    },
    user: {
      additionalFields: {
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
    // Per-IP counters live in Postgres so they survive restarts and replicas. Explicit rules cover
    // sign-in, password reset/change, account deletion, and email-sending endpoints; per-account
    // failed-login backoff across IPs is enforced by loginBackoffPlugin below.
    rateLimit: {
      storage: "database",
      customRules: turnstile ? BOT_CHECKED_RATE_LIMIT_RULES : AUTH_RATE_LIMIT_RULES,
    },
    // It only edits the name and picture, which accounts don't have.
    disabledPaths: ["/update-user"],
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
        // Accounts have no name or picture, so sign-up takes neither. Refused here rather than blanked
        // on save, so the reply stays the same whether or not the address already has an account.
        if (
          ctx.path === "/sign-up/email" &&
          (ctx.body?.name ||
            ctx.body?.image ||
            (typeof ctx.body?.email === "string" && ctx.body.email.length > MAX_EMAIL_LENGTH))
        ) {
          throw new APIError("BAD_REQUEST", { message: "Sign up with just an email address and a password." });
        }
        // Only the signed-in banner asks for this, so a script can't use it without an account.
        if (ctx.path === "/send-verification-email" && !(await getSessionFromCtx(ctx))) {
          throw new APIError("UNAUTHORIZED", { message: "Log in to get a new confirmation link." });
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
    plugins: [
      // Runs after the rate limit and before anything looks up an account.
      ...(turnstile
        ? [
            captcha({
              provider: "cloudflare-turnstile",
              secretKey: turnstile.secretKey,
              endpoints: ["/sign-up/email", "/sign-in/email", "/request-password-reset"],
            }),
          ]
        : []),
      passwordPolicyPlugin(),
      loginBackoffPlugin(loginBackoffStore),
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
