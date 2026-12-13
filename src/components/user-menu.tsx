import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { getSession } from "@/lib/auth/server";
import { SessionRefresher } from "./session-refresher";
import { SignOutButton } from "./sign-out-button";

async function readSession() {
  try {
    return await getSession();
  } catch (error) {
    unstable_rethrow(error); // let Next.js's own control-flow errors (dynamic bailout, redirect) through
    // Auth or database trouble shouldn't take down every page through the header.
    console.error("Header session read failed", error);
    return null;
  }
}

// Reads the session at request time, so render it inside <Suspense>.
export async function UserMenu() {
  const session = await readSession();
  if (!session) {
    return (
      <div className="flex gap-2">
        <Link href="/login" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Log in
        </Link>
        <Link href="/signup" className={buttonVariants({ size: "sm" })}>
          Sign up
        </Link>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1 sm:gap-2">
      <SessionRefresher />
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
