import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ESLint } from "eslint";
import { ADMIN_ACCESS_DENIED, enforceAdminPage } from "./admin-guard.ts";

class RedirectSignal extends Error {
  readonly url: string;
  constructor(url: string) {
    super(`NEXT_REDIRECT:${url}`);
    this.url = url;
  }
}

class NotFoundSignal extends Error {
  constructor() {
    super("NEXT_NOT_FOUND");
  }
}

test("enforceAdminPage: redirects logged-out visitors to /login", async () => {
  let notFoundCalled = false;

  await assert.rejects(
    () =>
      enforceAdminPage({
        getViewer: async () => null,
        redirect: (url: string): never => {
          throw new RedirectSignal(url);
        },
        notFound: (): never => {
          notFoundCalled = true;
          throw new NotFoundSignal();
        },
      }),
    (error: unknown) => error instanceof RedirectSignal && error.url === "/login",
  );

  assert.equal(notFoundCalled, false);
});

test("enforceAdminPage: returns 404 for signed-in non-admin learners", async () => {
  let redirectCalled = false;

  await assert.rejects(
    () =>
      enforceAdminPage({
        getViewer: async () => ({ id: "learner-1", email: "learner@example.com", isAdmin: false }),
        redirect: (url: string): never => {
          redirectCalled = true;
          throw new RedirectSignal(url);
        },
        notFound: (): never => {
          throw new NotFoundSignal();
        },
      }),
    (error: unknown) => error instanceof NotFoundSignal,
  );

  assert.equal(redirectCalled, false);
});

test("enforceAdminPage: allows signed-in admins through", async () => {
  const admin = await enforceAdminPage({
    getViewer: async () => ({ id: "admin-1", email: "admin@example.com", isAdmin: true }),
    redirect: (url: string): never => {
      throw new Error(`Unexpected redirect to ${url}`);
    },
    notFound: (): never => {
      throw new Error("Unexpected notFound");
    },
  });

  assert.deepEqual(admin, { id: "admin-1", email: "admin@example.com", isAdmin: true });
});

test("ADMIN_ACCESS_DENIED: returns a non-ok error payload for denied Server Actions", () => {
  assert.deepEqual(ADMIN_ACCESS_DENIED, { ok: false, error: "Admin access required." });
});

test("admin routes & server actions: every /admin entrypoint enforces server-side admin checks", async () => {
  const repoRoot = path.resolve(import.meta.dirname, "../../..");
  const adminRoot = path.join(repoRoot, "src/app/admin");
  const entrypoints: string[] = [];

  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (/^(?:page|layout|route|actions)\.(?:ts|tsx)$/.test(entry.name)) {
        entrypoints.push(fullPath);
      }
    }
  }

  walk(adminRoot);
  assert.ok(entrypoints.length >= 4, `expected at least 4 /admin entrypoints, found ${entrypoints.length}`);

  const eslint = new ESLint({ cwd: repoRoot });
  const results = await eslint.lintFiles(entrypoints);
  for (const result of results) {
    const guardErrors = result.messages.filter((m) => m.ruleId === "abugida/require-admin-guard");
    assert.deepEqual(
      guardErrors,
      [],
      `admin guard lint errors in ${result.filePath}: ${JSON.stringify(guardErrors)}`,
    );
  }
});
