// Next.js attaches an opaque `digest` hash to server errors for matching logs.
// Never read or expose `message`, `stack`, or arbitrary thrown values in the UI.
export function getErrorDigest(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("digest" in error)) {
    return null;
  }
  const { digest } = error as { digest?: unknown };
  if (typeof digest !== "string") return null;
  const trimmed = digest.trim();
  return trimmed.length > 0 ? trimmed : null;
}
