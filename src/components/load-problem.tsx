"use client";

import { buttonVariants } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

// React takes the message out of the page when it starts, so if it's still there once loading has
// ended, React never will: a script file got lost. A page whose own text was cut off never gets to
// "load"; the text is small, so after 30 seconds the rest isn't coming.
const SHOW_IF_STUCK = `(function () {
  function show() {
    var message = document.getElementById("load-problem");
    if (message) message.hidden = false;
  }
  addEventListener("load", function () { setTimeout(show, 5000); });
  setTimeout(function () { if (document.readyState === "loading") show(); }, 30000);
})();`;

// When the connection drops while a page loads, the page can stay on screen with none of its buttons
// working. Nothing in the app's own files can say so, because they are what's missing.
export function LoadProblem({ nonce }: { nonce?: string }) {
  if (useHydrated()) return null;

  return (
    <>
      <div id="load-problem" role="alert" hidden suppressHydrationWarning className="sticky top-0 z-10 border-b bg-muted">
        <div className="mx-auto flex w-full max-w-page flex-wrap items-center justify-center gap-x-4 gap-y-2 px-gutter py-2 text-center text-sm">
          <p>This page didn&apos;t finish loading, so its buttons may not work.</p>
          <a href="" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Reload the page
          </a>
        </div>
      </div>
      <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: SHOW_IF_STUCK }} />
    </>
  );
}
