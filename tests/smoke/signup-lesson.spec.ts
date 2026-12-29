import crypto from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { expectNoHorizontalOverflow } from "./overflow";

interface CapturedEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

function getEmailCaptureFile(): string {
  const file = process.env.EMAIL_CAPTURE_FILE?.trim();
  if (!file) {
    throw new Error("EMAIL_CAPTURE_FILE must be set for the smoke test");
  }
  return file;
}

function readCapturedEmails(captureFile: string): CapturedEmail[] {
  if (!existsSync(captureFile)) return [];
  const raw = readFileSync(captureFile, "utf8");
  const emails: CapturedEmail[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    emails.push(JSON.parse(trimmed) as CapturedEmail);
  }
  return emails;
}

function extractVerificationUrl(email: CapturedEmail): string {
  const match =
    email.text.match(/Confirm my email:\s+(https?:\/\/\S+)/) ??
    email.text.match(/(https?:\/\/\S+\/api\/auth\/verify-email\S*)/);
  if (!match?.[1]) {
    throw new Error(`Could not find verification URL in captured email: ${email.subject}`);
  }
  return match[1];
}

function pickCorrectOptionIndex(
  instruction: string,
  prompt: string,
  options: string[],
  fidelToRomanization: Map<string, string>,
): number {
  if (instruction === "What sound does this make?") {
    const expected = fidelToRomanization.get(prompt);
    if (expected === undefined) {
      throw new Error(`No romanization learned for fidel "${prompt}"`);
    }
    return options.indexOf(expected);
  }

  if (instruction === "Which fidel makes this sound?") {
    return options.findIndex((opt) => fidelToRomanization.get(opt) === prompt);
  }

  if (instruction === "Which row of the fidel is this from?") {
    const promptCp = prompt.codePointAt(0);
    if (promptCp === undefined) return -1;
    return options.findIndex((opt) => {
      const optCp = opt.codePointAt(0);
      return optCp !== undefined && optCp <= promptCp && promptCp - optCp < 7;
    });
  }

  throw new Error(`Unexpected quiz instruction: "${instruction}"`);
}

test.afterAll(() => {
  const file = process.env.EMAIL_CAPTURE_FILE?.trim();
  if (file && process.env.SMOKE_OWNED_CAPTURE_FILE === "1") {
    rmSync(file, { force: true });
  }
});

test("sign-up, email verification, login, lesson test, and reload persistence", async ({ page }) => {
  const captureFile = getEmailCaptureFile();
  const uniqueId = crypto.randomUUID().slice(0, 12);
  const email = `smoke-${uniqueId}@example.com`;
  const strongPassword = `Abugida-Smoke-${uniqueId}-Strong!9`;

  // 1. Logged-out visitors are redirected from /lessons to /login, then navigate to /signup.
  await page.goto("/lessons");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();

  await page.getByRole("main").getByRole("link", { name: "Sign up" }).click();
  await expect(page).toHaveURL(/\/signup$/);
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();

  const emailInput = page.getByLabel("Email");
  const passwordInput = page.getByLabel("Password");
  const termsCheckbox = page.getByLabel(/13 or older.*agree to the Terms/i);
  const signUpButton = page.getByRole("button", { name: "Sign up" });

  // 2. 13+/Terms check: client-side form validation blocks submission when unchecked.
  await emailInput.fill(email);
  await passwordInput.fill(strongPassword);
  await expect(termsCheckbox).not.toBeChecked();
  await signUpButton.click();
  const missingConsent = await termsCheckbox.evaluate((el: HTMLInputElement) => el.validity.valueMissing);
  expect(missingConsent).toBe(true);
  await expect(page).toHaveURL(/\/signup$/);
  await expect(page.getByText("Check your email.")).toBeHidden();

  // 2b. 13+/Terms check: server-side guard rejects direct API sign-up without acceptTerms: true.
  const serverConsentResult = await page.evaluate(
    async ({ targetEmail, targetPassword }) => {
      const res = await fetch("/api/auth/sign-up/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "",
          email: targetEmail,
          password: targetPassword,
          acceptTerms: false,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      return { status: res.status, message: body.message ?? "" };
    },
    { targetEmail: email, targetPassword: strongPassword },
  );
  expect(serverConsentResult.status).toBe(400);
  expect(serverConsentResult.message).toMatch(/13 or older.*agree to the Terms/i);

  // 2c. Auth routes the app doesn't use aren't served.
  expect((await page.request.get("/api/auth/list-sessions")).status()).toBe(404);

  // 3. Weak-password rejection: common password (>= min length) is rejected by the server policy.
  await termsCheckbox.check();
  await passwordInput.fill("password1234");
  await signUpButton.click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(/too common/i);
  await expect(passwordInput).toHaveAttribute("aria-invalid", "true");
  await expect(emailInput).toHaveAttribute("aria-invalid", "false");
  await expect(page).toHaveURL(/\/signup$/);

  // 4. Valid sign-up succeeds and sends a verification email captured by the stubbed sender.
  await passwordInput.fill(strongPassword);
  await expect(termsCheckbox).toBeChecked();
  await signUpButton.click();

  await expect(page.getByText("Check your email.")).toBeVisible();
  await expect(page.getByRole("status")).toContainText(email);

  let verificationEmail: CapturedEmail | undefined;
  await expect
    .poll(
      () => {
        verificationEmail = readCapturedEmails(captureFile).find(
          (msg) => msg.to === email && /confirm your email/i.test(msg.subject),
        );
        return Boolean(verificationEmail);
      },
      { message: `Expected verification email for ${email} in ${captureFile}`, timeout: 15_000 },
    )
    .toBe(true);

  if (!verificationEmail) {
    throw new Error("Verification email was not captured");
  }
  const verificationUrl = extractVerificationUrl(verificationEmail);
  const parsedVerificationUrl = new URL(verificationUrl);
  expect(parsedVerificationUrl.pathname).toBe("/api/auth/verify-email");
  expect(parsedVerificationUrl.searchParams.get("token")).toBeTruthy();

  // 5. The verification link confirms the address without signing in; after logging in, the unverified banner is gone.
  await page.goto(verificationUrl);
  await expect(page).toHaveURL(/\/email-confirmed$/);
  await expect(page.getByRole("heading", { name: "Your email is confirmed" })).toBeVisible();

  await page.getByRole("main").getByRole("link", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(strongPassword);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/lessons$/);
  await expect(page.getByRole("heading", { name: "The fidel" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Confirm your email" })).toBeHidden();

  // 6. Signing up again with the same address looks the same to the caller and emails the owner instead.
  const repeatSignUp = await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: new URL(page.url()).origin },
    data: { name: "", email, password: `${strongPassword}-other`, acceptTerms: true },
  });
  expect(repeatSignUp.status()).toBe(200);
  await expect
    .poll(() => readCapturedEmails(captureFile).filter((msg) => msg.to === email).map((msg) => msg.subject))
    .toEqual(["Confirm your email for Abugida", "You already have an Abugida account"]);

  // 7. Open the first available lesson, learn its cards from the page, and pass its graded Test.
  const lessonItems = page.locator("main ol > li");
  const lessonCount = await lessonItems.count();
  expect(lessonCount).toBeGreaterThanOrEqual(1);

  const firstLesson = lessonItems.nth(0);
  await expect(firstLesson).toContainText("Start");
  if (lessonCount >= 2) {
    await expect(lessonItems.nth(1)).toContainText("Locked");
  }

  await firstLesson.getByRole("link").click();
  await expect(page).toHaveURL(/\/lessons\/[^/]+$/);

  const learnCardItems = page.locator("main ul > li");
  await expect(learnCardItems.first()).toBeVisible();
  const cardCount = await learnCardItems.count();
  expect(cardCount).toBeGreaterThanOrEqual(4);

  const fidelToRomanization = new Map<string, string>();
  for (let i = 0; i < cardCount; i++) {
    const card = learnCardItems.nth(i);
    const fidel = (await card.locator('span[lang="am"]').textContent())?.trim() ?? "";
    const romanization = (await card.locator("> span").nth(1).textContent())?.trim() ?? "";
    expect(fidel).toBeTruthy();
    expect(romanization).toBeTruthy();
    fidelToRomanization.set(fidel, romanization);
  }

  await page.getByRole("navigation", { name: "Lesson steps" }).getByRole("button", { name: "Test" }).click();
  await page.getByRole("button", { name: "Take the test" }).click();

  const instructionLocator = page
    .locator("main")
    .getByText(
      /^(What sound does this make\?|Which fidel makes this sound\?|Which row of the fidel is this from\?)$/,
    );
  const promptLocator = page.locator("main").locator("div:has(> span:text-matches('^[0-9]+ left$')) + p");
  const optionButtons = page.locator("main .grid.grid-cols-2 > button");
  const advanceButton = page.getByRole("button", { name: /^(Next|See result)$/ });

  await expect(instructionLocator).toBeVisible();

  const maxQuestions = 100;
  let answeredCount = 0;
  for (; answeredCount < maxQuestions; answeredCount++) {
    await expect(optionButtons).toHaveCount(4);
    await expect(optionButtons.first()).toBeEnabled();

    const instruction = (await instructionLocator.textContent())?.trim() ?? "";
    const prompt = (await promptLocator.textContent())?.trim() ?? "";
    const options = (await optionButtons.allTextContents()).map((text) => text.trim());

    const correctIdx = pickCorrectOptionIndex(instruction, prompt, options, fidelToRomanization);
    expect(
      correctIdx,
      `Could not match answer for "${instruction}" with prompt "${prompt}" in options [${options.join(", ")}]`,
    ).toBeGreaterThanOrEqual(0);

    await optionButtons.nth(correctIdx).click();
    await expect(page.getByText("Correct", { exact: true })).toBeVisible();

    const advanceLabel = (await advanceButton.textContent())?.trim();
    await advanceButton.click();

    if (advanceLabel === "See result") {
      break;
    }
    await expect(advanceButton).toBeHidden();
  }

  expect(answeredCount).toBeGreaterThan(0);
  expect(answeredCount).toBeLessThan(maxQuestions);

  await expect(page.getByText("100% on the first try")).toBeVisible();
  await expect(page.getByText(/Passed\./)).toBeVisible();

  // 8. Verify progress persists on /lessons and /profile, including after full page reloads.
  await page.goto("/lessons");
  await expect(lessonItems.nth(0)).toContainText("Done");
  if (lessonCount >= 2) {
    await expect(lessonItems.nth(1)).toContainText("Start");
    await expect(lessonItems.nth(1).getByRole("link")).toBeVisible();
    await expect(page.getByRole("region", { name: "Continue learning" })).toContainText("Up next · Lesson 2");
  }

  await page.reload();
  await expect(lessonItems.nth(0)).toContainText("Done");
  if (lessonCount >= 2) {
    await expect(lessonItems.nth(1)).toContainText("Start");
    await expect(page.getByRole("region", { name: "Continue learning" })).toContainText("Up next · Lesson 2");
  }

  await page.goto("/profile");
  const progressBar = page.getByRole("progressbar", { name: "Lessons completed" });
  await expect(progressBar).toHaveAttribute("aria-valuenow", "1");
  await expect(page.locator("main ol > li").nth(0)).toContainText("100%");
  await expect(page.locator("main ol > li").nth(0)).toContainText("Complete");

  await page.reload();
  await expect(progressBar).toHaveAttribute("aria-valuenow", "1");
  await expect(page.locator("main ol > li").nth(0)).toContainText("Complete");

  // 9. Assert no horizontal overflow at 375px and 768px on key authenticated pages.
  await expectNoHorizontalOverflow(page, "/profile");

  await page.goto("/lessons");
  await expect(page.getByRole("heading", { name: "The fidel" })).toBeVisible();
  await expectNoHorizontalOverflow(page, "/lessons");

  await page.locator("main ol > li").nth(0).getByRole("link").click();
  await expect(page).toHaveURL(/\/lessons\/[^/]+$/);
  await expect(page.locator("main ul > li").first()).toBeVisible();
  await expectNoHorizontalOverflow(page, "lesson learn");

  await page.goto("/account");
  await expect(page.getByRole("heading", { name: "Your account", level: 1 })).toBeVisible();
  await expectNoHorizontalOverflow(page, "/account");

  // 10. Log out, first with the request failing.
  await page.route("**/api/auth/sign-out", (route) => route.abort());
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByText("Couldn't log out.")).toBeVisible();
  await expect(page).toHaveURL(/\/account$/);
  await expectNoHorizontalOverflow(page, "failed log-out");
  await page.unroute("**/api/auth/sign-out");
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("banner").getByRole("link", { name: "Log in" })).toBeVisible();
});
