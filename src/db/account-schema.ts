import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

// IDs of deleted accounts, so a restore from a backup taken before the deletion can delete them
// again (README, "Backups"). Holds no personal data; pruned nightly after the backups expire.
export const deletedUser = pgTable("deleted_user", {
  userId: text("user_id").primaryKey(),
  deletedAt: timestamp("deleted_at").defaultNow().notNull(),
});
