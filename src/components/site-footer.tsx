import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t">
      <div className="mx-auto flex w-full max-w-page flex-col gap-3 px-gutter py-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <p>Abugida is a free community project for people learning Amharic.</p>
        <nav aria-label="Site" className="flex flex-wrap gap-x-4 gap-y-1">
          <Link href="/privacy" className="hover:text-foreground">
            Privacy
          </Link>
          <Link href="/terms" className="hover:text-foreground">
            Terms
          </Link>
          <a href="mailto:support@theabugida.org" className="hover:text-foreground">
            support@theabugida.org
          </a>
        </nav>
      </div>
    </footer>
  );
}
