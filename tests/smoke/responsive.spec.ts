import { expect, test } from "@playwright/test";
import { expectNoHorizontalOverflow } from "./overflow";

const PUBLIC_ROUTES = [
  { path: "/", heading: "Learn to read Amharic." },
  { path: "/signup", heading: "Create your account" },
  { path: "/login", heading: "Welcome back" },
  { path: "/forgot-password", heading: "Reset your password" },
  { path: "/privacy", heading: "Privacy policy" },
  { path: "/terms", heading: "Terms" },
  { path: "/not-found-responsive-check", heading: "Page not found" },
] as const;

test("no horizontal overflow on key public pages at 375px and 768px", async ({ page }) => {
  for (const route of PUBLIC_ROUTES) {
    await page.goto(route.path);
    await expect(page.getByRole("heading", { name: route.heading, level: 1 })).toBeVisible();
    await expectNoHorizontalOverflow(page, route.path);
  }
});
