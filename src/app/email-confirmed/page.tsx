import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { getSession } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Confirm your email" };

// Where the link in the verification email lands. Better Auth adds ?error= when the link has
// expired or was already used; it works signed in or out, and doesn't sign anyone in.
export default async function Page({ searchParams }: PageProps<"/email-confirmed">) {
  const { error } = await searchParams;
  const session = await getSession();

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-3 px-gutter py-section text-center">
      {error ? (
        <>
          <h1 className="text-xl font-semibold">This link has expired</h1>
          <p className="text-muted-foreground">
            Confirmation links work for 24 hours. If the top of the page still asks you to confirm your email
            {session ? "" : " after you log in"}, use &ldquo;Send the link again&rdquo; there.
          </p>
          <Link href={session ? "/lessons" : "/login"} className={buttonVariants()}>
            {session ? "Go to your lessons" : "Log in"}
          </Link>
        </>
      ) : (
        <>
          <h1 className="text-xl font-semibold">Your email is confirmed</h1>
          {session ? (
            <>
              <p className="text-muted-foreground">
                Thanks. You can now reset your password by email if you ever need to.
              </p>
              <Link href="/lessons" className={buttonVariants()}>
                Go to your lessons
              </Link>
            </>
          ) : (
            <>
              <p className="text-muted-foreground">
                Thanks. Log in to start learning. If your password doesn&apos;t work, use &ldquo;Forgot your
                password?&rdquo;
              </p>
              <Link href="/login" className={buttonVariants()}>
                Log in
              </Link>
            </>
          )}
        </>
      )}
    </main>
  );
}
