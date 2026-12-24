"use client";

import { Volume2 } from "lucide-react";
import { Fragment, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import type { LearnRow } from "@/lib/fidel/learn";
import { cn } from "@/lib/utils";

export function LearnCards({ rows }: { rows: LearnRow[] }) {
  const lastPress = useRef(0);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const [failedPress, setFailedPress] = useState<number | null>(null);

  const listen = (button: HTMLElement, audioUrl: string) => {
    const press = ++lastPress.current;
    // Only the latest press counts: an earlier letter's sound may still be loading, and can fail late.
    const finish = (failed: number | null) => {
      if (lastPress.current !== press) return;
      flushSync(() => setFailedPress(failed));
      if (!messageRef.current) return;
      // If the message landed on the button to press again, scroll the button clear of it.
      const pressed = button.getBoundingClientRect();
      const message = messageRef.current.getBoundingClientRect();
      if (pressed.top < message.bottom && pressed.bottom > message.top) {
        window.scrollBy(0, pressed.bottom - message.top + 8);
      }
    };
    new Audio(audioUrl).play().then(
      () => finish(null),
      () => finish(press),
    );
  };

  return (
    <>
      {rows.map((row) => (
        <section key={row.family} aria-labelledby={row.family ? `row-${row.family}` : undefined} className="flex flex-col gap-3">
          {row.family && (
            <div className="flex flex-col gap-1">
              <h2 id={`row-${row.family}`} className="text-lg font-semibold">
                <Letter>{row.family}</Letter> row
              </h2>
              {row.sameAs.length > 0 && (
                <p className="max-w-reading text-sm text-muted-foreground">
                  Sounds the same as the{" "}
                  {row.sameAs.map((family, i) => (
                    <Fragment key={family}>
                      {i > 0 && (i === row.sameAs.length - 1 ? " and " : ", ")}
                      <Letter>{family}</Letter>
                    </Fragment>
                  ))}{" "}
                  {row.sameAs.length === 1 ? "row" : "rows"}
                  {row.firstDiffers && ", apart from its first letter"}. Each word has its usual spelling, so you learn{" "}
                  {row.sameAs.length === 1 ? "both" : "them all"}.
                </p>
              )}
            </div>
          )}
          <ul className={cn("grid grid-cols-2 gap-3 lg:grid-cols-6", row.family ? "sm:grid-cols-3" : "sm:grid-cols-4")}>
            {row.cards.map((c) => (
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
                    aria-label={`Listen to ${c.fidel}`}
                    onClick={(event) => listen(event.currentTarget, c.audioUrl!)}
                  >
                    <Volume2 /> Listen
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {/* Sticks to the bottom of the screen while the letters run past it. The key makes screen readers
          read it again when another try fails. */}
      {failedPress !== null && (
        <p
          key={failedPress}
          ref={messageRef}
          role="alert"
          className="sticky bottom-4 rounded-xl border bg-card p-3 text-sm text-destructive"
        >
          That sound couldn&apos;t be played. Check your connection and try again.
        </p>
      )}
    </>
  );
}

function Letter({ children }: { children: string }) {
  return (
    <span lang="am" translate="no" className="font-ethiopic text-foreground">
      {children}
    </span>
  );
}
