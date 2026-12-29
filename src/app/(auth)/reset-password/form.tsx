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

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<{ message: string; expired: boolean }>();
  const [pending, startTransition] = useTransition();
  const hydrated = useHydrated();
  const doneRef = useRef<HTMLParagraphElement>(null);

  // Keep the token out of the address bar and history once the page has it.
  useEffect(() => window.history.replaceState(null, "", "/reset-password"), []);
  // The form unmounts on success; move focus to the confirmation so it isn't lost.
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const newPassword = String(new FormData(event.currentTarget).get("password") ?? "");
    startTransition(async () => {
      setError(undefined);
      try {
        const { error } = await authClient.resetPassword({ newPassword, token });
        if (error) {
          const expired = error.code === "INVALID_TOKEN";
          setError({
            expired,
            message: expired ? "This link has expired or was already used." : (error.message ?? "Something went wrong. Try again."),
          });
          return;
        }
        setDone(true);
        router.refresh(); // every session was signed out, so the header and banner must update
      } catch {
        setError({ expired: false, message: "Couldn't reach the server. Check your connection and try again." });
      }
    });
  }

  return (
    <Card className="w-full max-w-sm [--card-spacing:--spacing(6)]">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl font-semibold">Choose a new password</h1>
        </CardTitle>
        <CardDescription>
          {done ? "Your password is changed." : `At least ${MIN_PASSWORD_LENGTH} characters.`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {done ? (
          <div className="flex flex-col gap-4 text-sm">
            <p ref={doneRef} tabIndex={-1} role="status" className="outline-none">
              Your password is changed, and you&apos;ve been signed out everywhere. Log in with your new password.
            </p>
            <Link href="/login" className="inline-flex min-h-11 items-center self-start font-medium text-primary underline underline-offset-4">
              Log in
            </Link>
          </div>
        ) : (
          <form method="post" onSubmit={submit} className="flex flex-col gap-4">
            <div className="grid gap-2">
              <Label htmlFor="password">New password</Label>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                required
                aria-invalid={!!error}
                aria-describedby={error ? "reset-error" : undefined}
                className="h-11"
              />
            </div>
            {error && (
              <p id="reset-error" role="alert" className="text-sm text-destructive">
                {error.message}{" "}
                {error.expired && (
                  <Link href="/forgot-password" className="font-medium underline underline-offset-4">
                    Send a new link
                  </Link>
                )}
              </p>
            )}
            <Button type="submit" disabled={pending || !hydrated} className="h-11 text-base">
              {pending ? "One moment…" : "Save new password"}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
