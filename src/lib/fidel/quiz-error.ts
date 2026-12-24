/** An error written for the learner, so its message can be shown as it is. */
export class LearnerError extends Error {
  readonly signedOut: boolean;

  constructor(message: string, signedOut = false) {
    super(message);
    this.name = "LearnerError";
    this.signedOut = signedOut;
  }
}

/** What to tell the learner when an error stops the quiz. Any other error carries the browser's or
    Next's own words ("Failed to fetch"), so those are replaced. The server saves each Test answer as
    it's given, but a Test may not have started yet: hence "any earlier answers". */
export function describeQuizError(error: unknown): { message: string; signedOut: boolean } {
  if (error instanceof LearnerError) return { message: error.message, signedOut: error.signedOut };
  // `fetch` rejects with a TypeError when the server can't be reached.
  const message =
    error instanceof TypeError
      ? "Couldn't reach the server. Check your connection and try again. Any earlier answers are saved."
      : "Something went wrong. Try again, or reload the page if it keeps happening. Any earlier answers are saved.";
  return { message, signedOut: false };
}
