"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";

export function ResendVerification({ email }: { email: string }) {
  const [message, setMessage] = useState<string>();
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <span aria-live="polite" className="text-muted-foreground">
        {message}
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={pending || sent}
        onClick={() =>
          startTransition(async () => {
            try {
              const { error } = await authClient.sendVerificationEmail({ email, callbackURL: "/email-confirmed" });
              setSent(!error);
              setMessage(error ? "Couldn't send. Try again in a few minutes." : "Sent. Check your inbox.");
            } catch {
              setMessage("Couldn't reach the server.");
            }
          })
        }
      >
        Send the link again
      </Button>
    </div>
  );
}
