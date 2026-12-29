"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
// Cloudflare's full-size widget needs this many pixels; narrower forms get the compact one.
const FULL_WIDTH = 300;

interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      size: "flexible" | "compact";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ): string;
  remove(widgetId: string): void;
}

let turnstileApi: Promise<TurnstileApi> | undefined;

function loadTurnstile(): Promise<TurnstileApi> {
  turnstileApi ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.onload = () => {
      const { turnstile } = window as { turnstile?: TurnstileApi };
      if (turnstile) resolve(turnstile);
      else reject(new Error("Turnstile didn't start"));
    };
    script.onerror = () => reject(new Error("Turnstile didn't load"));
    document.head.append(script);
  }).catch((error) => {
    turnstileApi = undefined; // let the next form try again
    throw error;
  });
  return turnstileApi;
}

function Widget({ siteKey, onToken }: { siteKey: string; onToken: (token: string | undefined) => void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let remove: (() => void) | undefined;
    let unmounted = false;
    loadTurnstile()
      .then((turnstile) => {
        if (unmounted) return;
        const id = turnstile.render(container, {
          sitekey: siteKey,
          size: container.clientWidth < FULL_WIDTH ? "compact" : "flexible",
          callback: (token) => {
            setFailed(false);
            onToken(token);
          },
          "expired-callback": () => onToken(undefined),
          "error-callback": () => setFailed(true),
        });
        remove = () => turnstile.remove(id);
      })
      .catch(() => {
        if (!unmounted) setFailed(true);
      });
    return () => {
      unmounted = true;
      remove?.();
    };
  }, [siteKey, onToken]);

  return (
    <div className="flex flex-col gap-2">
      <div ref={containerRef} className="min-h-[65px]" />
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          We couldn&apos;t check that you&apos;re a person. Check your connection, turn off any ad blocker for this page,
          then reload it.
        </p>
      )}
    </div>
  );
}

/** What to tell the learner when a guarded request fails. The captcha plugin's own words are jargon. */
export function authErrorMessage(error: { code?: string; message?: string }): string {
  if (error.code === "VERIFICATION_FAILED" || error.code === "UNKNOWN_ERROR") {
    return "We couldn't check that you're a person. Try again in a few minutes.";
  }
  return error.message ?? "Something went wrong. Try again.";
}

/**
 * Cloudflare's bot check for a form that Better Auth's captcha plugin guards. Without a site key
 * there is no check and the form works as usual.
 */
export function useTurnstile(siteKey: string | undefined): {
  /** False until the learner has passed the check. */
  ready: boolean;
  fetchOptions: { headers: Record<string, string> } | undefined;
  /** Starts a new check. A token works only once, so call this after every failed request. */
  reset: () => void;
  widget: ReactNode;
} {
  const [token, setToken] = useState<string>();
  const [round, setRound] = useState(0);
  return {
    ready: !siteKey || !!token,
    fetchOptions: token ? { headers: { "x-captcha-response": token } } : undefined,
    reset: () => {
      setToken(undefined);
      setRound((n) => n + 1);
    },
    widget: siteKey ? <Widget key={round} siteKey={siteKey} onToken={setToken} /> : null,
  };
}
