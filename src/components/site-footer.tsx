import { yeseva } from "@/app/fonts";
import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className={`${yeseva.className} bg-city-night text-brand-cream`}>
      <div className="mx-auto flex w-full max-w-page flex-col gap-2 px-gutter py-4 text-base lg:flex-row lg:items-center lg:justify-between">
        <p>Abugida is a free community project for people learning Amharic.</p>
        <nav aria-label="Site" className="flex flex-wrap items-center gap-x-5 gap-y-0">
          <Link href="/privacy" className="inline-flex min-h-11 min-w-11 items-center underline-offset-4 hover:underline">
            Privacy
          </Link>
          <Link href="/terms" className="inline-flex min-h-11 min-w-11 items-center underline-offset-4 hover:underline">
            Terms
          </Link>
          <a href="mailto:support@theabugida.org" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">
            support@theabugida.org
          </a>
        </nav>
      </div>
    </footer>
  );
}
