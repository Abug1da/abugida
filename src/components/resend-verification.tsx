"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";

export function ResendVerification({ email }: { email: string }) {
  const [message, setMessage] = useState<string>();
  const [confirmed, setConfirmed] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <>
      {!confirmed && (
        <p className="wrap-anywhere">
          Please confirm your email, {email}, so you can reset your password if you forget it.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-center gap-3">
        <span aria-live="polite" className="text-muted-foreground">
          {message}
        </span>
        {!confirmed && (
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                try {
                  const { error } = await authClient.sendVerificationEmail({ email, callbackURL: "/email-confirmed" });
                  // Confirmed in another tab or on a phone since this page loaded. No router.refresh() here: if
                  // it failed, Next.js would reload the page and the learner would lose their place in Practice.
                  if (error?.code === "EMAIL_ALREADY_VERIFIED") {
                    setConfirmed(true);
                    setMessage("Your email is already confirmed.");
                    return;
                  }
                  // Not "Sent": an email limit may have stopped it. The server doesn't say, because addresses that
                  // share an inbox share the limit, so the answer could show that someone else has an account.
                  setMessage(
                    error
                      ? "Couldn't send. Try again in a few minutes."
                      : "Check your inbox and spam folder. If nothing comes in a few minutes, try again in an hour.",
                  );
                } catch {
                  setMessage("Couldn't reach the server.");
                }
              })
            }
          >
            Send the link again
          </Button>
        )}
      </div>
    </>
  );
}
