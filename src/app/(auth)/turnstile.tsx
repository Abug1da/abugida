"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
// Cloudflare's full-size widget needs this many pixels; narrower forms get the compact one.
const FULL_WIDTH = 300;
// A check usually takes a second or two. After this long, the page says what the button is waiting for.
const SLOW_MS = 5000;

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

function StillChecking() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div aria-live="polite">
      {slow && (
        <p className="mt-2 text-sm text-muted-foreground">
          Still checking that you&apos;re a person. The button below turns on when that&apos;s done. If it takes more than
          a minute, reload the page.
        </p>
      )}
    </div>
  );
}

function Widget({
  siteKey,
  ready,
  onToken,
  onRestart,
}: {
  siteKey: string;
  ready: boolean;
  onToken: (token: string | undefined) => void;
  onRestart: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"checking" | "passed" | "failed">("checking");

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
            setState("passed");
            onToken(token);
          },
          "expired-callback": () => {
            setState("checking");
            onToken(undefined);
          },
          "error-callback": () => setState("failed"),
        });
        remove = () => turnstile.remove(id);
      })
      .catch(() => {
        if (!unmounted) setState("failed");
      });
    return () => {
      unmounted = true;
      remove?.();
    };
  }, [siteKey, onToken]);

  // A check that started offline only recovers by itself after about 45 seconds.
  useEffect(() => {
    if (state === "passed") return;
    window.addEventListener("online", onRestart);
    return () => window.removeEventListener("online", onRestart);
  }, [state, onRestart]);

  return (
    <div>
      <div ref={containerRef} className="min-h-[65px]" />
      {!ready && state === "checking" && <StillChecking />}
      {!ready && state === "failed" && (
        <p role="alert" className="mt-2 text-sm text-destructive">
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
  /** Starts a new check. A token works only once, so call this when the server turned a request down. */
  reset: () => void;
  /**
   * Also starts a new check, but keeps the token until that one is done. Call this when a request got no
   * answer: it may never have arrived, and then the token still works.
   */
  renew: () => void;
  widget: ReactNode;
} {
  const [token, setToken] = useState<string>();
  const [round, setRound] = useState(0);
  const ready = !siteKey || !!token;
  const renew = () => setRound((n) => n + 1);
  return {
    ready,
    fetchOptions: token ? { headers: { "x-captcha-response": token } } : undefined,
    reset: () => {
      setToken(undefined);
      renew();
    },
    renew,
    widget: siteKey ? (
      <Widget key={round} siteKey={siteKey} ready={ready} onToken={setToken} onRestart={renew} />
    ) : null,
  };
}
