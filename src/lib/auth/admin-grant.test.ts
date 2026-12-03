import assert from "node:assert/strict";
import { test } from "node:test";
import { setAdminRole, type AdminGrantStore, type AdminGrantUser } from "./admin-grant.ts";

function createMemoryStore(initial: AdminGrantUser[]) {
  const users = new Map(initial.map((u) => [u.email.toLowerCase(), { ...u, role: "learner" }]));
  const updates: Array<{ email: string; role: string; requireVerified: boolean }> = [];

  const store: AdminGrantStore = {
    async findUserByEmail(normalizedEmail) {
      const found = users.get(normalizedEmail);
      return found ? { email: found.email, emailVerified: found.emailVerified } : undefined;
    },
    async updateUserRole(normalizedEmail, role, { requireVerified }) {
      updates.push({ email: normalizedEmail, role, requireVerified });
      const found = users.get(normalizedEmail);
      if (!found) return undefined;
      if (requireVerified && !found.emailVerified) return undefined;
      found.role = role;
      return { email: found.email };
    },
  };

  return { store, users, updates };
}

test("setAdminRole: refuses when account does not exist", async () => {
  const { store, updates } = createMemoryStore([]);
  const res = await setAdminRole(store, "missing@example.com", "admin");
  assert.equal(res.ok, false);
  assert.equal(res.reason, "not_found");
  assert.match(res.message, /no account for missing@example\.com/);
  assert.equal(updates.length, 0);
});

test("setAdminRole: refuses to grant admin to an unverified account", async () => {
  const { store, users, updates } = createMemoryStore([
    { email: "unverified@example.com", emailVerified: false },
  ]);
  const res = await setAdminRole(store, "Unverified@Example.com", "admin");
  assert.equal(res.ok, false);
  assert.equal(res.reason, "unverified");
  assert.match(res.message, /not verified/i);
  assert.equal(updates.length, 0);
  assert.equal(users.get("unverified@example.com")?.role, "learner");
});

test("setAdminRole: grants admin when email is verified and enforces verified guard on update", async () => {
  const { store, users, updates } = createMemoryStore([
    { email: "admin@example.com", emailVerified: true },
  ]);
  const res = await setAdminRole(store, "  Admin@Example.com ", "admin");
  assert.equal(res.ok, true);
  assert.equal(res.role, "admin");
  assert.equal(res.message, "admin@example.com is now an admin");
  assert.equal(users.get("admin@example.com")?.role, "admin");
  assert.deepEqual(updates, [{ email: "admin@example.com", role: "admin", requireVerified: true }]);
});

test("setAdminRole: allows revoking admin even if email is not verified", async () => {
  const { store, users, updates } = createMemoryStore([
    { email: "legacy@example.com", emailVerified: false },
  ]);
  users.get("legacy@example.com")!.role = "admin";

  const res = await setAdminRole(store, "legacy@example.com", "learner");
  assert.equal(res.ok, true);
  assert.equal(res.role, "learner");
  assert.equal(res.message, "legacy@example.com is now a learner");
  assert.equal(users.get("legacy@example.com")?.role, "learner");
  assert.deepEqual(updates, [{ email: "legacy@example.com", role: "learner", requireVerified: false }]);
});

test("setAdminRole: fails safely if verification state changes before update commits", async () => {
  const store: AdminGrantStore = {
    async findUserByEmail(normalizedEmail) {
      return { email: normalizedEmail, emailVerified: true };
    },
    async updateUserRole() {
      return undefined;
    },
  };
  const res = await setAdminRole(store, "race@example.com", "admin");
  assert.equal(res.ok, false);
  assert.equal(res.reason, "unverified");
  assert.match(res.message, /not verified/i);
});
