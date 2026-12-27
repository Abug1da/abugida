import { createHash } from "node:crypto";
import type { Email } from "../email/send.ts";
import { log } from "../log.ts";

export const EMAILS_PER_HOUR = 3;

export type EmailSendKind = "verify" | "existing" | "reset";

export interface EmailCaps {
  /** Per canonicalized inbox, per hour. */
  inboxHourly: number;
  /** Across all inboxes, per rolling 24 hours. */
  daily: number;
}

/**
 * Everything but a password reset stops early, so a locked-out learner can still get in: one send
 * short per inbox, and a fifth short of the day's cap (72 of 90) across all inboxes.
 */
export function emailCaps(kind: EmailSendKind, dailyCap: number): EmailCaps {
  if (kind === "reset") return { inboxHourly: EMAILS_PER_HOUR, daily: dailyCap };
  return { inboxHourly: EMAILS_PER_HOUR - 1, daily: dailyCap - Math.ceil(dailyCap / 5) };
}

export interface EmailSendStore {
  /** Records the send if it fits both caps; otherwise returns the cap that stopped it. */
  recordIfUnderCap(emailHash: string, kind: EmailSendKind, caps: EmailCaps): Promise<"recorded" | "hourly" | "daily">;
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
  caps: EmailCaps,
  requestId?: string,
): Promise<boolean> {
  const emailHash = hashCanonicalEmail(email.to);
  const result = await store.recordIfUnderCap(emailHash, kind, caps);
  if (result !== "recorded") {
    log.warn(`Auth email skipped, ${result} cap reached`, {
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
