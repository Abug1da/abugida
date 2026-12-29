const NONCE_BYTE_LENGTH = 16;

export function generateNonce(): string {
  const bytes = new Uint8Array(NONCE_BYTE_LENGTH);
  crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString("base64");
}

export function buildContentSecurityPolicy(
  nonce: string,
  options: { isDev?: boolean } = {},
): string {
  const isDev = options.isDev ?? process.env.NODE_ENV === "development";
  const scriptSrc = [
    "'self'",
    `'nonce-${nonce}'`,
    "'strict-dynamic'",
    ...(isDev ? ["'unsafe-eval'"] : []),
  ].join(" ");

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    // Keep 'unsafe-inline' for styles: CSP nonces do not apply to inline style="" attributes
    // (e.g. dynamic progress bar width in /profile and React/UI runtime style attributes).
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "media-src 'self' https://media.theabugida.org",
    "connect-src 'self'",
    // Turnstile's widget runs in a frame. Its script needs no entry: our own code adds it, which
    // 'strict-dynamic' allows.
    "frame-src https://challenges.cloudflare.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
