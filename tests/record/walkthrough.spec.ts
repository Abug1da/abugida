import crypto from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

// Records a short walkthrough video of the site per viewport project (see playwright.config.ts).
// Run only on visual PRs by the CI "Smoke" job; it is not part of the smoke gate.

const OUT_DIR = path.join(process.cwd(), "recordings");
const DWELL_MS = 700;

function extraRoutes(): string[] {
  return (process.env.RECORD_ROUTES ?? "")
    .split(",")
    .map((route) => route.trim())
    .filter((route) => route.startsWith("/"));
}

async function show(page: Page, route: string, visited: string[]): Promise<void> {
  await page.goto(route);
  await page.waitForLoadState("load");
  await page.waitForTimeout(DWELL_MS);
  // Scroll once so content below the fold shows up in the video, then settle.
  await page.evaluate(() => window.scrollBy({ top: 600, behavior: "smooth" }));
  await page.waitForTimeout(DWELL_MS / 2);
  visited.push(new URL(page.url()).pathname);
}

test("walk key pages", async ({ page }, testInfo) => {
  const visited: string[] = [];
  const uniqueId = crypto.randomUUID().slice(0, 12);
  const email = `record-${uniqueId}@example.com`;
  const password = `Abugida-Record-${uniqueId}-Strong!9`;

  // Logged out: home and login.
  await show(page, "/", visited);
  await show(page, "/login", visited);

  // Create an account through the API (email verification is optional for login), then log in via the form.
  const status = await page.evaluate(
    async ({ targetEmail, targetPassword }) => {
      const res = await fetch("/api/auth/sign-up/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "", email: targetEmail, password: targetPassword, acceptTerms: true }),
      });
      return res.status;
    },
    { targetEmail: email, targetPassword: password },
  );
  expect(status).toBe(200);

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/lessons$/);
  await page.waitForTimeout(DWELL_MS);
  visited.push("/lessons");

  // A lesson page.
  await page.locator("main ol > li").first().getByRole("link").click();
  await expect(page).toHaveURL(/\/lessons\/[^/]+$/);
  await page.waitForTimeout(DWELL_MS);
  visited.push(new URL(page.url()).pathname);

  // Page routes changed in the PR, visited signed in.
  for (const route of extraRoutes()) {
    await show(page, route, visited);
  }

  const video = page.video();
  await page.close();
  mkdirSync(OUT_DIR, { recursive: true });
  const name = testInfo.project.name;
  if (video) await video.saveAs(path.join(OUT_DIR, `${name}.webm`));
  const viewport = testInfo.project.use.viewport;
  writeFileSync(
    path.join(OUT_DIR, `${name}.json`),
    JSON.stringify({ project: name, viewport, pages: visited }, null, 2),
  );
});
