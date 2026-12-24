import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * False in the server's HTML and until React runs in the browser, then true. A form that works
 * through `onSubmit` keeps its button off until then (and has `method="post"`), because the browser
 * would send the form itself and the page would come back empty.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
