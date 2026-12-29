import crypto from "node:crypto";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const parsedUrl = new URL(process.env.BETTER_AUTH_URL?.trim() || "http://127.0.0.1:3000");
const baseURL = parsedUrl.origin;
const host = parsedUrl.hostname;
const port = parsedUrl.port || (parsedUrl.protocol === "https:" ? "443" : "80");

const explicitCaptureFile = process.env.EMAIL_CAPTURE_FILE?.trim();
const emailCaptureFile =
  explicitCaptureFile || path.join(process.cwd(), "test-results", `smoke-emails-${crypto.randomUUID()}.ndjson`);

// Ensure test workers read the exact same email capture file the app server writes to.
process.env.EMAIL_CAPTURE_FILE = emailCaptureFile;
if (!explicitCaptureFile) {
  process.env.SMOKE_OWNED_CAPTURE_FILE = "1";
}

const serverEnv: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) {
  if (value !== undefined) serverEnv[key] = value;
}
serverEnv.BETTER_AUTH_URL = baseURL;
serverEnv.EMAIL_CAPTURE_FILE = emailCaptureFile;
serverEnv.NEXT_TELEMETRY_DISABLED = "1";
delete serverEnv.RESEND_API_KEY;
// No bot check here: the tests post straight to the API. Empty, so .env.local can't turn it on either.
serverEnv.TURNSTILE_SECRET_KEY = "";

// Walkthrough video projects, run only by the CI Smoke job on visual PRs (`bun run test:record`).
// Each gets its own client IP (the auth config trusts x-real-ip) so its sign-up/login stays out of the
// smoke test's auth rate-limit bucket.
const recordProject = (name: string, viewport: { width: number; height: number }, mobile: boolean, ip: string) => ({
  name,
  testDir: "./tests/record",
  use: {
    ...devices["Desktop Chrome"],
    viewport,
    ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
    extraHTTPHeaders: { "x-real-ip": ip },
    video: { mode: "on" as const, size: viewport },
  },
});

export default defineConfig({
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      testDir: "./tests/smoke",
      use: { ...devices["Desktop Chrome"] },
    },
    recordProject("record-desktop", { width: 1280, height: 720 }, false, "10.10.0.1"),
    recordProject("record-mobile", { width: 390, height: 844 }, true, "10.10.0.2"),
  ],
  webServer: {
    command: `bunx next start --hostname ${host} --port ${port}`,
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: serverEnv,
  },
});
