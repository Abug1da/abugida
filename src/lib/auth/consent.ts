import { APIError } from "better-auth/api";

export const TERMS_CONSENT_ERROR =
  "You must confirm you are 13 or older and agree to the Terms to sign up.";

// Recorded server-side on sign-up once 13+ / Terms consent is verified (input: false so clients
// cannot forge it, returned: false so responses stay uniform, nullable for older accounts).
export const TERMS_ACCEPTED_AT_FIELD = {
  type: "date",
  required: false,
  input: false,
  returned: false,
} as const;

export function assertSignUpTermsAccepted(path: string, body: unknown): void {
  if (path !== "/sign-up/email") return;
  const accepted =
    typeof body === "object" && body !== null && (body as { acceptTerms?: unknown }).acceptTerms === true;
  if (!accepted) {
    throw new APIError("BAD_REQUEST", { message: TERMS_CONSENT_ERROR });
  }
}

export function stampTermsAcceptedAt<T extends Record<string, unknown>>(
  user: T,
  path: string | undefined,
  now: () => Date = () => new Date(),
): { data: T & { termsAcceptedAt: Date } } | undefined {
  if (path !== "/sign-up/email") return undefined;
  return { data: { ...user, termsAcceptedAt: now() } };
}
