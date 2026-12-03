/* Sends account email (verification, password reset) through Resend's HTTP API. No SDK: one
   fetch. Only account email goes out from here; anything marketing-like would need consent and an
   unsubscribe link, and a privacy-policy update. */

export type Email = { to: string; subject: string; text: string; html: string };

const FROM = process.env.EMAIL_FROM ?? "Abugida <no-reply@mail.theabugida.org>";
const REPLY_TO = "support@theabugida.org";

export async function sendEmail(email: Email): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    // Locally, print the email so links can be clicked. On Railway a missing key is a
    // misconfiguration; never log the body there, since it holds a sign-in-grade token.
    if (process.env.RAILWAY_ENVIRONMENT_NAME) throw new Error("RESEND_API_KEY is not set");
    process.stdout.write(`\n[email] to ${email.to}: ${email.subject}\n${email.text}\n\n`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [email.to], reply_to: REPLY_TO, subject: email.subject, text: email.text, html: email.html }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
}
