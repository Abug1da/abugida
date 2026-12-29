import assert from "node:assert/strict";
import { test } from "node:test";
import type { Email } from "../email/send.ts";
import {
  canonicalizeEmail,
  emailCaps,
  EMAILS_PER_HOUR,
  type EmailSendStore,
  hashCanonicalEmail,
  sendLimitedEmail,
} from "./email-canonical.ts";

test("canonicalizeEmail: strips plus-tags, Gmail dots, googlemail.com, case, and whitespace", () => {
  assert.equal(canonicalizeEmail("victim+1@gmail.com"), "victim@gmail.com");
  assert.equal(canonicalizeEmail("victim+2+nested@gmail.com"), "victim@gmail.com");
  assert.equal(canonicalizeEmail("victim+@gmail.com"), "victim@gmail.com");
  assert.equal(canonicalizeEmail("v.i.c.t.i.m@gmail.com"), "victim@gmail.com");
  assert.equal(canonicalizeEmail("v.i.c+tag@gmail.com"), "vic@gmail.com");
  assert.equal(canonicalizeEmail("v.i.c+1@googlemail.com"), "vic@gmail.com");
  assert.equal(canonicalizeEmail("  Vi.Ct.Im+Promo@GoogleMail.COM  "), "victim@gmail.com");
});

test("canonicalizeEmail: strips plus-tags but preserves dots on non-Gmail domains", () => {
  assert.equal(canonicalizeEmail("first.last@example.com"), "first.last@example.com");
  assert.equal(canonicalizeEmail("First.Last+News@Example.COM"), "first.last@example.com");
  assert.notEqual(canonicalizeEmail("first.last@example.com"), canonicalizeEmail("firstlast@example.com"));
  // Subdomains of gmail.com are not gmail.com and must keep their dots.
  assert.equal(canonicalizeEmail("a.b@sub.gmail.com"), "a.b@sub.gmail.com");
});

test("canonicalizeEmail: handles malformed inputs safely", () => {
  assert.equal(canonicalizeEmail(""), "");
  assert.equal(canonicalizeEmail("  NoAtSign  "), "noatsign");
  assert.equal(canonicalizeEmail("@gmail.com"), "@gmail.com");
  assert.equal(canonicalizeEmail("local@"), "local@");
});

test("hashCanonicalEmail: produces identical SHA-256 hex for aliases and never exposes raw email", () => {
  const canonical = hashCanonicalEmail("alice@gmail.com");
  assert.match(canonical, /^[0-9a-f]{64}$/);
  assert.equal(canonical.includes("alice"), false);

  assert.equal(hashCanonicalEmail("a.l.i.c.e@gmail.com"), canonical);
  assert.equal(hashCanonicalEmail("alice+1@gmail.com"), canonical);
  assert.equal(hashCanonicalEmail("A.L.I.C.E+tag@GoogleMail.com"), canonical);

  assert.notEqual(hashCanonicalEmail("first.last@example.com"), hashCanonicalEmail("firstlast@example.com"));
  assert.equal(hashCanonicalEmail("first.last+1@example.com"), hashCanonicalEmail("FIRST.LAST+2@EXAMPLE.COM"));
});

test("sendLimitedEmail: shares one hourly cap across Gmail aliases while delivering to the exact address typed", async () => {
  const counts = new Map<string, number>();
  const store: EmailSendStore = {
    async recordIfUnderCap(emailHash, _kind, caps) {
      const current = counts.get(emailHash) ?? 0;
      if (current >= caps.inboxHourly) return "hourly";
      counts.set(emailHash, current + 1);
      return "recorded";
    },
  };

  const delivered: Email[] = [];
  const deliver = async (email: Email) => {
    delivered.push(email);
  };
  const makeEmail = (to: string): Email => ({
    to,
    subject: "Verify your email",
    text: "Click the link",
    html: "<p>Click the link</p>",
  });
  const caps = { inboxHourly: EMAILS_PER_HOUR, daily: 100 };

  const aliases = ["a.b+1@gmail.com", "ab+2@gmail.com", "A.B+3@googlemail.com"];
  assert.equal(EMAILS_PER_HOUR, 3);
  for (const address of aliases) {
    const sent = await sendLimitedEmail(store, deliver, "user-1", "verify", makeEmail(address), caps);
    assert.equal(sent, true, `expected ${address} to be under the hourly cap`);
  }

  // 4th email to another alias of the same Gmail inbox is blocked by the shared cap.
  const blocked = await sendLimitedEmail(store, deliver, "user-1", "reset", makeEmail("ab+4@gmail.com"), caps);
  assert.equal(blocked, false);

  // Delivery kept the exact addresses typed (not canonicalized).
  assert.deepEqual(
    delivered.map((e) => e.to),
    aliases,
  );
  // Only one canonical hashed bucket was created, with no raw address stored.
  assert.equal(counts.size, 1);
  for (const key of counts.keys()) {
    assert.match(key, /^[0-9a-f]{64}$/);
    assert.equal(key.includes("@"), false);
  }

  // Non-Gmail addresses with different dots stay in separate buckets.
  assert.equal(await sendLimitedEmail(store, deliver, "u2", "verify", makeEmail("a.b@example.com"), caps), true);
  assert.equal(await sendLimitedEmail(store, deliver, "u3", "verify", makeEmail("ab@example.com"), caps), true);
  assert.equal(counts.size, 3);
});

test("emailCaps: sign-up emails stop before the caps, so a password reset still goes out, even with a low daily cap", () => {
  assert.deepEqual(emailCaps("reset", 90), { inboxHourly: 3, daily: 90 });
  for (const kind of ["verify", "existing"] as const) {
    assert.deepEqual(emailCaps(kind, 90), { inboxHourly: 2, daily: 72 });
    assert.deepEqual([5, 2, 1, 0].map((cap) => emailCaps(kind, cap).daily), [4, 1, 0, 0]);
  }
});

test("sendLimitedEmail: delivers nothing once the daily cap is reached", async () => {
  const store: EmailSendStore = { recordIfUnderCap: async () => "daily" };
  const deliver = async () => assert.fail("must not deliver over the daily cap");
  const email: Email = { to: "a@example.com", subject: "Verify", text: "", html: "" };
  assert.equal(await sendLimitedEmail(store, deliver, "u1", "verify", email, { inboxHourly: 3, daily: 2 }), false);
});
