import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t">
      <div className="mx-auto flex w-full max-w-page flex-col gap-2 px-gutter py-4 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <p>Abugida is a free community project for people learning Amharic.</p>
        <nav aria-label="Site" className="flex flex-wrap items-center gap-x-2 gap-y-0">
          <Link href="/privacy" className="inline-flex min-h-11 min-w-11 items-center hover:text-foreground">
            Privacy
          </Link>
          <Link href="/terms" className="inline-flex min-h-11 min-w-11 items-center hover:text-foreground">
            Terms
          </Link>
          <a href="mailto:support@theabugida.org" className="inline-flex min-h-11 items-center hover:text-foreground">
            support@theabugida.org
          </a>
        </nav>
      </div>
    </footer>
  );
}
