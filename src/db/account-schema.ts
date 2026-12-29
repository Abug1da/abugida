import { index, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

// IDs of deleted accounts, so a restore from a backup taken before the deletion can delete them
// again. Holds no personal data; pruned nightly after the backups expire.
export const deletedUser = pgTable("deleted_user", {
  userId: text("user_id").primaryKey(),
  deletedAt: timestamp("deleted_at").defaultNow().notNull(),
});

// One row per account email sent (verification, repeat sign-up, password reset), so one address
// can't be sent more than a few an hour however many IPs ask. Keyed by a SHA-256 of the
// canonicalized address, not the user, so deleting and re-creating an account (or using +tags /
// Gmail dot aliases) doesn't reset the count. Pruned nightly after a day and left out of backups.
export const emailSend = pgTable(
  "email_send",
  {
    id: serial("id").primaryKey(),
    emailHash: text("email_hash").notNull(),
    kind: text("kind", { enum: ["verify", "existing", "reset"] }).notNull(),
    sentAt: timestamp("sent_at").defaultNow().notNull(),
  },
  (t) => [index("email_send_hash_sent_idx").on(t.emailHash, t.sentAt)],
);

// Per-account failed-login backoff so password guesses spread across many IPs still get throttled.
// Keyed by a SHA-256 of the trimmed, lowercased account email (never raw emails). Reset on
// successful sign-in or password reset; pruned nightly after a day and left out of backups.
export const loginBackoff = pgTable(
  "login_backoff",
  {
    emailHash: text("email_hash").primaryKey(),
    failures: integer("failures").notNull(),
    lockedUntil: timestamp("locked_until"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("login_backoff_updated_at_idx").on(t.updatedAt)],
);
