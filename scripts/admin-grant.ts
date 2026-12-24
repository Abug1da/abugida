// The only way to make someone an admin: bun run admin:grant <email> [--revoke]
// First the person signs up, verifies their email, and sets a fresh password with "Forgot your
// password?". Against production:
// railway run bun run admin:grant <email>
import { and, eq } from "drizzle-orm";
import { user } from "../src/db/schema";
import { setAdminRole } from "../src/lib/auth/admin-grant";
import { scriptDb } from "./env";

const [email, flag] = process.argv.slice(2);
if (!email || (flag && flag !== "--revoke")) {
  console.error("usage: bun run admin:grant <email> [--revoke]");
  process.exit(1);
}
const role = flag === "--revoke" ? "learner" : "admin";
const db = scriptDb();
const result = await setAdminRole(
  {
    async findUserByEmail(normalizedEmail) {
      const [found] = await db
        .select({ email: user.email, emailVerified: user.emailVerified })
        .from(user)
        .where(eq(user.email, normalizedEmail))
        .limit(1);
      return found;
    },
    async updateUserRole(normalizedEmail, nextRole, { requireVerified }) {
      const condition = requireVerified
        ? and(eq(user.email, normalizedEmail), eq(user.emailVerified, true))
        : eq(user.email, normalizedEmail);
      const [updated] = await db
        .update(user)
        .set({ role: nextRole })
        .where(condition)
        .returning({ email: user.email });
      return updated;
    },
  },
  email,
  role,
);

if (!result.ok) {
  console.error(result.message);
  process.exit(1);
}
console.log(result.message);
process.exit(0);
