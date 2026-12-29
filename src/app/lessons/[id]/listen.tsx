"use client";

import { Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";

/**
 * Plays letters' sounds, one at a time, and says so when one can't be played. Shared by Learn and the quiz.
 * A sound can still be loading when the learner moves on: once `active` ends it is dropped, so that it
 * never plays over the next question.
 */
export function useListen(active = true) {
  const lastPress = useRef(0);
  const playing = useRef<HTMLAudioElement | null>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const [failedPress, setFailedPress] = useState<number | null>(null);

  useEffect(() => {
    if (!active) return;
    return () => {
      lastPress.current += 1;
      playing.current?.pause();
      playing.current = null;
      setFailedPress(null);
    };
  }, [active]);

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
    playing.current?.pause();
    playing.current = new Audio(audioUrl);
    playing.current.play().then(
      () => finish(null),
      () => finish(press),
    );
  };

  // Sticks to the bottom of the screen while the letters run past it. The key makes screen readers
  // read it again when another try fails.
  const problem = active && failedPress !== null && (
    <p
      key={failedPress}
      ref={messageRef}
      role="alert"
      className="sticky bottom-4 rounded-xl border bg-card p-3 text-sm text-destructive"
    >
      That sound couldn&apos;t be played. Check your connection and try again.
    </p>
  );

  return { listen, problem };
}

export function ListenButton(props: { fidel: string; audioUrl: string; listen: (button: HTMLElement, audioUrl: string) => void }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={`Listen to ${props.fidel}`}
      onClick={(event) => props.listen(event.currentTarget, props.audioUrl)}
    >
      <Volume2 /> Listen
    </Button>
  );
}
