export type AdminGrantRole = "admin" | "learner";

export interface AdminGrantUser {
  email: string;
  emailVerified: boolean;
}

export interface AdminGrantStore {
  findUserByEmail(normalizedEmail: string): Promise<AdminGrantUser | undefined>;
  updateUserRole(
    normalizedEmail: string,
    role: AdminGrantRole,
    options: { requireVerified: boolean },
  ): Promise<{ email: string } | undefined>;
}

export type AdminGrantResult =
  | { ok: true; email: string; role: AdminGrantRole; message: string }
  | { ok: false; reason: "not_found" | "unverified"; message: string };

export async function setAdminRole(
  store: AdminGrantStore,
  email: string,
  role: AdminGrantRole,
): Promise<AdminGrantResult> {
  const normalizedEmail = email.trim().toLowerCase();
  const existing = await store.findUserByEmail(normalizedEmail);
  if (!existing) {
    return {
      ok: false,
      reason: "not_found",
      message: `no account for ${email}; they need to sign up first`,
    };
  }

  const requireVerified = role === "admin";
  if (requireVerified && existing.emailVerified !== true) {
    return {
      ok: false,
      reason: "unverified",
      message: `cannot grant admin to ${existing.email}: email is not verified yet`,
    };
  }

  const updated = await store.updateUserRole(normalizedEmail, role, { requireVerified });
  if (!updated) {
    return {
      ok: false,
      reason: requireVerified ? "unverified" : "not_found",
      message: requireVerified
        ? `cannot grant admin to ${existing.email}: email is not verified yet`
        : `no account for ${email}; they need to sign up first`,
    };
  }

  return {
    ok: true,
    email: updated.email,
    role,
    message: `${updated.email} is now ${role === "admin" ? "an admin" : "a learner"}`,
  };
}
