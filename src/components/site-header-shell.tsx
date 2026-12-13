import Link from "next/link";
import type { ReactNode } from "react";

// Client-safe header chrome shared by SiteHeader and global-error.tsx (which cannot run UserMenu's server session read).
export function SiteHeaderShell({ children }: { children?: ReactNode }) {
  return (
    <header className="border-b">
      {/* Wraps to two rows on narrow phones instead of overflowing. */}
      <div className="mx-auto flex min-h-14 w-full max-w-page flex-wrap items-center justify-between gap-x-2 gap-y-1 px-gutter py-1.5">
        <nav className="flex items-center gap-1 sm:gap-4">
          <Link href="/" className="inline-flex min-h-11 items-center font-heading text-lg font-semibold">
            <span className="inline-flex items-baseline gap-2">
              Abugida
              <span lang="am" className="font-ethiopic text-base font-medium text-primary">
                አቡጊዳ
              </span>
            </span>
          </Link>
          <Link
            href="/lessons"
            className="inline-flex min-h-11 min-w-11 items-center justify-center px-1 text-sm text-muted-foreground hover:text-foreground"
          >
            Lessons
          </Link>
        </nav>
        {children}
      </div>
    </header>
  );
}
