"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth/client";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password-rules";
import { useHydrated } from "@/lib/use-hydrated";
import { authErrorMessage, useTurnstile } from "./turnstile";

/** Tries one, because Chrome's navigator.cookieEnabled stays true when its settings block cookies. */
function cookiesBlocked(): boolean {
  document.cookie = "cookie_check=1";
  const kept = document.cookie.includes("cookie_check=1");
  document.cookie = "cookie_check=; max-age=0";
  return !kept;
}

// Goes through /api/auth (not a server action) so Better Auth's rate limiting applies.
export function AuthForm({ mode, turnstileSiteKey }: { mode: "login" | "signup"; turnstileSiteKey?: string }) {
  const signup = mode === "signup";
  const router = useRouter();
  const [submittedEmail, setSubmittedEmail] = useState<string>();
  const [error, setError] = useState<{ message: string; passwordOnly?: boolean; cookies?: boolean }>();
  const [pending, startTransition] = useTransition();
  const hydrated = useHydrated();
  const doneRef = useRef<HTMLParagraphElement>(null);
  const turnstile = useTurnstile(turnstileSiteKey);

  // The form unmounts once submitted on sign-up; move focus to the confirmation so it isn't lost.
  useEffect(() => {
    if (submittedEmail) doneRef.current?.focus();
  }, [submittedEmail]);

  // onSubmit rather than <form action>: React resets the form after an action, which would wipe
  // what the learner typed whenever login fails.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");
    const acceptTerms = formData.get("agree") === "on";

    // Without cookies the login isn't kept, so /lessons would send them back to an empty form.
    // The message says to reload because Firefox keeps blocking them on a page that's already open.
    if (!signup && cookiesBlocked()) {
      setError({
        message:
          "Your browser is blocking cookies, and you need them to log in. Allow cookies for this site, then reload this page.",
        cookies: true,
      });
      return;
    }

    startTransition(async () => {
      setError(undefined);
      try {
        const { error } = signup
          ? // No name: we never need it (Better Auth requires the field, so it's stored empty).
            await authClient.signUp.email({
              name: "",
              email,
              password,
              callbackURL: "/email-confirmed",
              fetchOptions: { body: { acceptTerms }, ...turnstile.fetchOptions },
            })
          : await authClient.signIn.email({ email, password, fetchOptions: turnstile.fetchOptions });
        if (error) {
          // These codes are only about the password (too short, too long, common or breached), not the email.
          setError({ message: authErrorMessage(error), passwordOnly: error.code?.startsWith("PASSWORD_") });
          turnstile.reset();
          return;
        }
      } catch {
        setError({ message: "Couldn't reach the server. Check your connection and try again." });
        turnstile.renew();
        return;
      }
      if (signup) {
        setSubmittedEmail(email);
        return;
      }
      router.push("/lessons");
      router.refresh();
    });
  }

  const passwordInvalid = !!error && !error.cookies;
  const emailInvalid = passwordInvalid && !error.passwordOnly;

  if (submittedEmail) {
    return (
      <Card className="w-full max-w-sm [--card-spacing:--spacing(6)]">
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl font-semibold">Create your account</h1>
          </CardTitle>
          <CardDescription>Check your email.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4 text-sm">
            <p ref={doneRef} tabIndex={-1} role="status" className="outline-none">
              If {submittedEmail} can be registered, we&apos;ve sent a confirmation link to your inbox. Check your spam
              folder if it doesn&apos;t arrive in a few minutes, or log in with your email and password.
            </p>
            <Link href="/login" className="inline-flex min-h-11 items-center self-start font-medium text-primary underline underline-offset-4">
              Log in
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full max-w-sm [--card-spacing:--spacing(6)]">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl font-semibold">{signup ? "Create your account" : "Welcome back"}</h1>
        </CardTitle>
        <CardDescription>
          {signup ? "Abugida is free. Your progress is saved to your account." : "Log in to pick up where you left off."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form method="post" onSubmit={submit} className="flex flex-col gap-4">
          <div className="grid gap-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              aria-invalid={emailInvalid}
              aria-describedby={emailInvalid ? "auth-error" : undefined}
              className="h-11"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete={signup ? "new-password" : "current-password"}
              minLength={signup ? MIN_PASSWORD_LENGTH : undefined}
              required
              aria-invalid={passwordInvalid}
              aria-describedby={passwordInvalid ? "auth-error" : undefined}
              className="h-11"
            />
            {signup ? (
              <p className="text-xs text-muted-foreground">At least {MIN_PASSWORD_LENGTH} characters.</p>
            ) : (
              <Link
                href="/forgot-password"
                className="inline-flex min-h-11 items-center justify-self-end text-sm text-primary underline underline-offset-4"
              >
                Forgot your password?
              </Link>
            )}
          </div>
          {signup && (
            <div className="flex flex-col gap-2 text-sm">
              <div className="flex items-start gap-2.5">
                <input id="agree" type="checkbox" name="agree" required className="mt-1.5 size-5 shrink-0 accent-primary" />
                <label htmlFor="agree" className="min-h-11 py-1">
                  I&apos;m 13 or older (16 in some EU countries) and I agree to the Terms.
                </label>
              </div>
              {/* Links stay outside the <label>: links inside labels confuse screen readers. */}
              <p className="text-muted-foreground">
                Younger learners can use a parent&apos;s account. Read the{" "}
                <Link href="/terms" target="_blank" className="font-medium text-primary underline underline-offset-4">
                  Terms<span className="sr-only"> (opens in a new tab)</span>
                </Link>{" "}
                and how we handle your data in the{" "}
                <Link href="/privacy" target="_blank" className="font-medium text-primary underline underline-offset-4">
                  Privacy policy<span className="sr-only"> (opens in a new tab)</span>
                </Link>
                .
              </p>
            </div>
          )}
          {error && (
            <p id="auth-error" role="alert" className="text-sm text-destructive">
              {error.message}
            </p>
          )}
          {turnstile.widget}
          <Button type="submit" disabled={pending || !hydrated || !turnstile.ready} className="h-11 text-base">
            {pending ? "One moment…" : signup ? "Sign up" : "Log in"}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            {signup ? "Already have an account? " : "New here? "}
            <Link href={signup ? "/login" : "/signup"} className="font-medium text-primary underline underline-offset-4">
              {signup ? "Log in" : "Sign up"}
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
