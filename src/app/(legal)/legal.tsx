import Link from "next/link";
import type { ReactNode } from "react";

/* Shared bits for /privacy and /terms. Plain-English policies, not lawyered: keep them true to
   what the code does, and update LAST_UPDATED (and tell users of big changes) when they change. */

export const LAST_UPDATED = "December 3, 2026";
export const CONTACT = "support@theabugida.org";

// Who "we" is. No legal entity yet (as of Nov 2026 the team is preparing to file one): when it's
// registered, put its name here, drop the "isn't a registered organization yet" paragraph in /privacy, and
// update LAST_UPDATED.
export const OPERATOR = "the Abugida team";
// Governing law for the Terms (confirmed by Nathan, Dec 2026). Revisit when the organization is registered.
export const GOVERNING_LAW = "the State of Texas, USA";

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-reading flex-1 flex-col gap-8 px-gutter py-section">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">Last updated {LAST_UPDATED}</p>
      </header>
      {children}
    </main>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 leading-relaxed [&_li]:ml-5 [&_li]:list-disc [&_ul]:flex [&_ul]:flex-col [&_ul]:gap-1">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function A({ href, children }: { href: string; children: ReactNode }) {
  const className = "text-primary underline underline-offset-4";
  return href.startsWith("/") ? (
    <Link href={href} className={className}>
      {children}
    </Link>
  ) : (
    <a href={href} className={className}>
      {children}
    </a>
  );
}

export const Mail = () => <A href={`mailto:${CONTACT}`}>{CONTACT}</A>;
