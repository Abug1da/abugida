import type { Email } from "./send";

/* Plain text plus minimal HTML (no images, no tracking). Placeholder wording; the designer can
   restyle the HTML later. */

const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function render(to: string, subject: string, lines: string[], action: { label: string; url: string }, footer: string): Email {
  const text = [...lines, "", `${action.label}: ${action.url}`, "", footer, "", "— Abugida (theabugida.org)"].join("\n");
  // Yahoo and AOL ignore word-break, so the long link also gets places to break.
  const breakableUrl = (action.url.match(/.{1,20}/g) ?? []).map(escape).join("<wbr>");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escape(subject)}</title></head>
<body style="font-family:system-ui,sans-serif;line-height:1.5;color:#2b2420;max-width:480px;margin:0 auto;padding:24px">
${lines.map((l) => `<p>${escape(l)}</p>`).join("\n")}
<p><a href="${escape(action.url)}" style="display:inline-block;background:#2f5d46;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">${escape(action.label)}</a></p>
<p style="font-size:14px;color:#6b625b">Or paste this link into your browser:<br><span style="word-break:break-all">${breakableUrl}</span></p>
<p style="font-size:14px;color:#6b625b">${escape(footer)}</p>
<p style="font-size:14px;color:#6b625b">Abugida · theabugida.org</p>
</body></html>`;
  return { to, subject, text, html };
}

export const verifyEmail = (to: string, url: string) =>
  render(
    to,
    "Confirm your email for Abugida",
    ["Welcome to Abugida! Please confirm this is your email address, so you can reset your password if you ever need to."],
    { label: "Confirm my email", url },
    "The link works for 24 hours. If you didn't sign up for Abugida, ignore this email.",
  );

export const existingAccount = (to: string, url: string) =>
  render(
    to,
    "You already have an Abugida account",
    [
      "Someone (hopefully you) tried to sign up for Abugida with this address, but it already has an account. Its password hasn't changed.",
      "Log in with that password. If you don't know it, choose a new one.",
    ],
    { label: "Choose a new password", url },
    "If this wasn't you, you can ignore this email.",
  );

export const resetPassword = (to: string, url: string) =>
  render(
    to,
    "Reset your Abugida password",
    ["Someone (hopefully you) asked to reset the password for your Abugida account."],
    { label: "Choose a new password", url },
    "The link works for 1 hour. If you didn't ask for this, ignore this email and your password stays the same.",
  );
