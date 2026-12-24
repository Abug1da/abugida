"use client";

import { Volume2 } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";

export type Card = { fidel: string; romanization: string; audioUrl: string | null };

export function LearnCards({ cards }: { cards: Card[] }) {
  const lastPress = useRef(0);
  const [failedPress, setFailedPress] = useState<number | null>(null);

  const listen = (button: HTMLElement, audioUrl: string) => {
    const press = ++lastPress.current;
    // Only the latest press counts: an earlier letter's sound may still be loading, and can fail late.
    const finish = (failed: number | null) => {
      if (lastPress.current !== press) return;
      setFailedPress(failed);
      if (failed === null) return;
      // Near the bottom of the screen the message would cover the button to press again. Its scroll
      // margin leaves room for the message. Don't pull the page back if they've scrolled on.
      const { top } = button.getBoundingClientRect();
      if (top > 0 && top < window.innerHeight) button.scrollIntoView({ block: "nearest" });
    };
    new Audio(audioUrl).play().then(
      () => finish(null),
      () => finish(press),
    );
  };

  return (
    <>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {cards.map((c) => (
          <li key={c.fidel} className="flex flex-col items-center gap-2 rounded-xl border p-4">
            <span lang="am" className="font-fidel text-5xl leading-snug">
              {c.fidel}
            </span>
            <span translate="no" className="text-muted-foreground">
              {c.romanization || "—"}
            </span>
            {c.audioUrl && (
              <Button
                variant="ghost"
                size="sm"
                className="scroll-mb-24"
                aria-label={`Listen to ${c.fidel}`}
                onClick={(event) => listen(event.currentTarget, c.audioUrl!)}
              >
                <Volume2 /> Listen
              </Button>
            )}
          </li>
        ))}
      </ul>
      {/* Sticks to the bottom of the screen while the letters run past it. The key makes screen readers
          read it again when another try fails. */}
      {failedPress !== null && (
        <p
          key={failedPress}
          role="alert"
          className="sticky bottom-4 rounded-xl border bg-card p-3 text-sm text-destructive"
        >
          That sound couldn&apos;t be played. Check your connection and try again.
        </p>
      )}
    </>
  );
}
