import { yeseva } from "@/app/fonts";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

// Client-safe header chrome shared by SiteHeader and global-error.tsx (which cannot run UserMenu's server session read).
export function SiteHeaderShell({ children }: { children?: ReactNode }) {
  return (
    <header className="relative z-20">
      {/* Wraps to two rows on narrow phones instead of overflowing. */}
      <div className="flex min-h-20 w-full flex-wrap items-center justify-between gap-4 px-5 py-4 lg:px-14 max-md:[&>a]:absolute max-md:[&>a]:right-4 max-md:[&>a]:top-4">
        <nav className={`${yeseva.className} flex items-center gap-2 text-brand-navy max-md:w-full max-md:flex-wrap max-md:justify-between lg:gap-6 max-lg:[&>a]:text-base max-lg:[&>a]:px-0`}>
          <Link href="/" className="inline-flex min-h-11 items-center max-md:w-full">
           <span className="inline-flex items-center gap-4 text-2xl lg:text-3xl">
  <Image
  src="/logo.svg"
  alt="አቡጊዳ"
  width={40}
  height={40}
  className="scale-150"
/>
  Abugida
</span>
          </Link>
          <Link
            href="/lessons"
            className="inline-flex min-h-11 items-center px-2 text-xl text-brand-navy transition-colors hover:text-brand-red"
          >
            Lessons
          </Link>
          <Link
  href="/profile"
  className="inline-flex min-h-11 items-center px-2 text-xl text-brand-navy transition-colors hover:text-brand-red"
>
  My Progress
</Link>
<Link
  href="/about"
  className="inline-flex min-h-11 items-center px-2 text-xl text-brand-navy transition-colors hover:text-brand-red"
>
  About Us
</Link>
        </nav>
        {children}
      </div>
    </header>
  );
}
