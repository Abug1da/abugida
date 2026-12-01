import { index, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

// IDs of deleted accounts, so a restore from a backup taken before the deletion can delete them
// again (README, "Backups"). Holds no personal data; pruned nightly after the backups expire.
export const deletedUser = pgTable("deleted_user", {
  userId: text("user_id").primaryKey(),
  deletedAt: timestamp("deleted_at").defaultNow().notNull(),
});

// One row per account email sent (verification, password reset), so one address can't be sent more
// than a few an hour however many IPs ask. Keyed by a SHA-256 of the lowercased address, not the
// user, so deleting and re-creating an account doesn't reset the count. Pruned nightly after a
// day and left out of backups.
export const emailSend = pgTable(
  "email_send",
  {
    id: serial("id").primaryKey(),
    emailHash: text("email_hash").notNull(),
    kind: text("kind", { enum: ["verify", "reset"] }).notNull(),
    sentAt: timestamp("sent_at").defaultNow().notNull(),
  },
  (t) => [index("email_send_hash_sent_idx").on(t.emailHash, t.sentAt)],
);
