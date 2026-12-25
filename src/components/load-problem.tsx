"use client";

import { buttonVariants } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

// React takes the message out of the page when it starts. If it's still there once every script has
// loaded or failed, React never will. A failed script gets a second try, often after the page's own
// "load", so the 5 seconds start over each time a script ends, and a script on its way holds them up.
// It listens on the document, because a script's "load" never reaches the window.
const SHOW_IF_STUCK = `addEventListener("load", (loaded) => {
  const message = document.getElementById("load-problem");
  if (!message) return;
  const ended = new WeakSet(document.scripts);
  let timer;
  const wait = (event) => {
    ended.add(event.target);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const onItsWay = [...document.scripts].some((script) => script.src && !ended.has(script));
      if (!onItsWay) message.hidden = false;
    }, 5000);
  };
  document.addEventListener("load", wait, true);
  document.addEventListener("error", wait, true);
  wait(loaded);
});`;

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
