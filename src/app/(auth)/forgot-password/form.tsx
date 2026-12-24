"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth/client";
import { useHydrated } from "@/lib/use-hydrated";

export function ForgotPasswordForm() {
  const [sentTo, setSentTo] = useState<string>();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const hydrated = useHydrated();
  const sentRef = useRef<HTMLParagraphElement>(null);
  // The form unmounts once sent; move focus to the confirmation so it isn't lost.
  useEffect(() => {
    if (sentTo) sentRef.current?.focus();
  }, [sentTo]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    startTransition(async () => {
      setError(undefined);
      try {
        // The answer is the same whether or not the address has an account.
        const { error } = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
        if (error) {
          setError(error.message ?? "Something went wrong. Try again.");
          return;
        }
        setSentTo(email);
      } catch {
        setError("Couldn't reach the server. Check your connection and try again.");
      }
    });
  }

  return (
    <Card className="w-full max-w-sm [--card-spacing:--spacing(6)]">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl font-semibold">Reset your password</h1>
        </CardTitle>
        <CardDescription>
          {sentTo ? "Check your email." : "Enter your account's email and we'll send you a link to choose a new password."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {sentTo ? (
          <div className="flex flex-col gap-4 text-sm">
            <p ref={sentRef} tabIndex={-1} role="status" className="outline-none">
              If {sentTo} has an Abugida account, a reset link is on its way. It works for 1 hour. Check your spam folder
              if it doesn&apos;t arrive in a few minutes.
            </p>
            <Link href="/login" className="inline-flex min-h-11 items-center self-start font-medium text-primary underline underline-offset-4">
              Back to log in
            </Link>
          </div>
        ) : (
          <form method="post" onSubmit={submit} className="flex flex-col gap-4">
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                aria-invalid={!!error}
                aria-describedby={error ? "forgot-error" : undefined}
                className="h-11"
              />
            </div>
            {error && (
              <p id="forgot-error" role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" disabled={pending || !hydrated} className="h-11 text-base">
              {pending ? "One moment…" : "Send reset link"}
            </Button>
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center justify-center text-sm font-medium text-primary underline underline-offset-4"
            >
              Back to log in
            </Link>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
