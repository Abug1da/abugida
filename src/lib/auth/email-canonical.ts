import { createHash } from "node:crypto";
import type { Email } from "../email/send.ts";
import { log } from "../log.ts";

export const EMAILS_PER_HOUR = 3;

export type EmailSendKind = "verify" | "reset";

export interface EmailSendStore {
  recordIfUnderCap(emailHash: string, kind: EmailSendKind, cap: number): Promise<boolean>;
}

/**
 * Canonicalizes an email address for the per-inbox email cap key:
 * - trims whitespace and lowercases
 * - strips `+tag` subaddressing from the local part
 * - maps `googlemail.com` to `gmail.com`
 * - strips `.` from the local part for `gmail.com` (other domains keep their dots)
 *
 * Never use the canonicalized form for delivery; send to the exact address the user typed.
 */
export function canonicalizeEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  const atIndex = normalized.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === normalized.length - 1) {
    return normalized;
  }

  let local = normalized.slice(0, atIndex);
  let domain = normalized.slice(atIndex + 1);

  const plusIndex = local.indexOf("+");
  if (plusIndex !== -1) {
    local = local.slice(0, plusIndex);
  }

  if (domain === "googlemail.com") {
    domain = "gmail.com";
  }

  if (domain === "gmail.com") {
    local = local.replace(/\./g, "");
  }

  return `${local}@${domain}`;
}

export function hashCanonicalEmail(email: string): string {
  return createHash("sha256").update(canonicalizeEmail(email)).digest("hex");
}

export async function sendLimitedEmail(
  store: EmailSendStore,
  deliver: (email: Email) => Promise<void>,
  userId: string,
  kind: EmailSendKind,
  email: Email,
  cap = EMAILS_PER_HOUR,
  requestId?: string,
): Promise<boolean> {
  const emailHash = hashCanonicalEmail(email.to);
  const allowed = await store.recordIfUnderCap(emailHash, kind, cap);
  if (!allowed) {
    log.warn("Auth email skipped, hourly cap reached", {
      requestId,
      route: "auth:email",
      kind,
      userId,
    });
    return false;
  }
  await deliver(email);
  return true;
}
