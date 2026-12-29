"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth/client";
import { useHydrated } from "@/lib/use-hydrated";

// Through /api/auth (authClient), so Better Auth's rate limiting covers the password check.
export function DeleteAccount() {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const hydrated = useHydrated();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password") ?? "");
    startTransition(async () => {
      setError(undefined);
      try {
        const { error } = await authClient.deleteUser({ password });
        if (error) {
          setError(error.message ?? "Something went wrong. Try again.");
          return;
        }
      } catch {
        setError("Couldn't reach the server. Check your connection and try again.");
        return;
      }
      router.push("/");
      router.refresh();
    });
  }

  return (
    <form method="post" onSubmit={submit} className="flex max-w-sm flex-col gap-3">
      <div className="grid gap-2">
        <Label htmlFor="delete-password">Enter your password to confirm</Label>
        <Input
          id="delete-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-invalid={!!error}
          aria-describedby={error ? "delete-error" : undefined}
          className="h-11"
        />
      </div>
      {/* A second, deliberate step, since a password manager can fill the password in. */}
      <label className="flex min-h-11 items-start gap-2.5 py-1 text-sm">
        <input type="checkbox" name="confirm" required className="mt-0.5 size-5 shrink-0 accent-destructive" />
        <span>I understand this deletes my account and progress for good.</span>
      </label>
      {error && (
        <p id="delete-error" role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" variant="destructive" disabled={pending || !hydrated}>
          {pending ? "Deleting…" : "Delete my account"}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Forgot your password?{" "}
        <Link href="/forgot-password" className="text-primary underline underline-offset-4">
          Reset it
        </Link>
        , or email{" "}
        <a href="mailto:support@theabugida.org" className="text-primary underline underline-offset-4">
          support@theabugida.org
        </a>{" "}
        from your account&apos;s address and we&apos;ll delete it for you.
      </p>
    </form>
  );
}
