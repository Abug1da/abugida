import { yeseva } from "@/app/fonts";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

// Client-safe header chrome shared by SiteHeader and global-error.tsx (which cannot run UserMenu's server session read).
export function SiteHeaderShell({ children }: { children?: ReactNode }) {
  return (
    <header className="relative z-20">
      {/* Wraps to two rows on narrow phones instead of overflowing. */}
      <div className="flex min-h-20 w-full flex-wrap items-center justify-between gap-4 px-6 py-4 md:px-14">
        <nav className={`${yeseva.className} flex items-center gap-6 text-[#192343]`}>
          <Link href="/" className="inline-flex min-h-11 items-center text-3xl">
           <span className="inline-flex items-center gap-4">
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
            className="inline-flex min-h-11 items-center px-2 text-xl text-[#192343] transition-colors hover:text-[#BC3828]"
          >
            Lessons
          </Link>
          <Link
  href="/profile"
  className="inline-flex min-h-11 items-center px-2 text-xl text-[#192343] transition-colors hover:text-[#BC3828]"
>
  My Progress
</Link>
<Link
  href="/about"
  className="inline-flex min-h-11 items-center px-2 text-xl text-[#192343] transition-colors hover:text-[#BC3828]"
>
  About Us
</Link>
        </nav>
        {children}
      </div>
    </header>
  );
}
