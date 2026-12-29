"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";

export function SignOutButton() {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  function signOut() {
    setFailed(false); // outside the transition, so a second failure is announced again
    startTransition(async () => {
      try {
        const { error } = await authClient.signOut();
        if (error) {
          setFailed(true);
          return;
        }
      } catch {
        setFailed(true);
        return;
      }
      router.push("/");
      router.refresh();
    });
  }

  return (
    <>
      {/* Stays focusable while it waits, so a keyboard user can press it again after a failure. */}
      <Button
        variant="outline"
        size="sm"
        className="data-disabled:opacity-50"
        disabled={pending}
        focusableWhenDisabled
        onClick={signOut}
      >
        Log out
      </Button>
      {/* A row of its own under the menu. The widths keep the text from widening the menu, and the
          negative margin cancels the menu's gap, so the button doesn't move. */}
      {failed && (
        <p role="alert" className="-me-1 w-0 min-w-full text-right text-sm text-destructive sm:-me-2">
          Couldn&apos;t log out. Try again.
        </p>
      )}
    </>
  );
}
