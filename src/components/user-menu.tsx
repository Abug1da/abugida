import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { yeseva } from "@/app/fonts";
import { buttonVariants } from "@/components/ui/button";
import { getSession } from "@/lib/auth/server";
import { log } from "@/lib/log";
import { getRequestId } from "@/lib/request-context";
import { cn } from "@/lib/utils";
import { SessionRefresher } from "./session-refresher";
import { SignOutButton } from "./sign-out-button";

async function readSession() {
  try {
    return await getSession();
  } catch (error) {
    unstable_rethrow(error); // let Next.js's own control-flow errors (dynamic bailout, redirect) through
    // Auth or database trouble shouldn't take down every page through the header.
    log.error("Header session read failed", {
      requestId: await getRequestId(),
      route: "component:UserMenu",
      error,
    });
    return null;
  }
}

// Reads the session at request time, so render it inside <Suspense>.
export async function UserMenu() {
  const session = await readSession();
  if (!session) {
    return (
      <Link
        href="/login"
        className={cn(
          buttonVariants({ size: "sm" }),
          yeseva.className,
          "h-12 bg-brand-navy px-4 text-xl text-brand-cream hover:bg-brand-navy/90",
        )}
      >
        Sign In
      </Link>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1 sm:gap-2">
      <SessionRefresher />
      {session.user.role === "admin" && (
        <Link
          href="/admin"
          className="inline-flex min-h-11 min-w-11 items-center justify-center px-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          Admin
        </Link>
      )}
      <Link
        href="/profile"
        className="inline-flex min-h-11 min-w-11 items-center justify-center px-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        Profile
      </Link>
      <Link
        href="/account"
        className="inline-flex min-h-11 min-w-11 items-center justify-center px-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        Account
      </Link>
      <SignOutButton />
    </div>
  );
}
