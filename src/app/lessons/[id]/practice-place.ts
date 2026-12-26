import type { QuestionView } from "@/lib/fidel/view";

export type PracticeQuestion = { view: QuestionView; answerIndex: number };
/** How far a learner is in Practice: the questions left, and how the first tries went. */
export type PracticeState = {
  queue: (PracticeQuestion & { retry: boolean })[];
  right: number;
  firstTries: number;
};
/**
 * Where the browser keeps it, one per learner and lesson. `letters` is every letter Practice can ask about and
 * its sound: once one is edited, the questions kept from before no longer fit and are dropped.
 */
export type PracticePlace = { key: string; letters: string };

const VERSION = 1; // raise it when PracticeState or QuestionView changes, so older saves are dropped

/** The unfinished Practice kept in this browser, if there is one. Always null on the server. */
export function loadPractice(place: PracticePlace | null): PracticeState | null {
  if (!place || typeof window === "undefined") return null;
  try {
    const saved = JSON.parse(window.localStorage.getItem(place.key) ?? "null") as
      | { version: number; letters: string; state: PracticeState }
      | null;
    return saved?.version === VERSION && saved.letters === place.letters ? saved.state : null;
  } catch {
    return null; // the browser blocks storage
  }
}

/** Null forgets it. */
export function savePractice(place: PracticePlace | null, state: PracticeState | null): void {
  if (!place) return;
  try {
    if (state) window.localStorage.setItem(place.key, JSON.stringify({ version: VERSION, letters: place.letters, state }));
    else window.localStorage.removeItem(place.key);
  } catch {
    // Storage is blocked or full. Practice still works, it just starts again next time.
  }
}
