import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/server";
import { DeleteAccount } from "./delete-account";

export const metadata: Metadata = { title: "Your account" };

export default async function Page() {
  const session = await getSession();
  if (!session) redirect("/login");

  return (
    <main className="mx-auto flex w-full max-w-reading flex-1 flex-col gap-section px-gutter py-section">
      <section className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Your account</h1>
        <p className="text-muted-foreground">Signed in as {session.user.email}.</p>
      </section>

      <section aria-labelledby="your-data" className="flex flex-col gap-2">
        <h2 id="your-data" className="text-xl font-semibold">
          Your data
        </h2>
        <p className="leading-relaxed text-muted-foreground">
          We keep your email address, your password (as a secure hash) and your lesson progress. The{" "}
          <Link href="/privacy" className="text-primary underline underline-offset-4">
            privacy policy
          </Link>{" "}
          lists everything. For a copy of your data, email{" "}
          <a href="mailto:support@theabugida.org" className="text-primary underline underline-offset-4">
            support@theabugida.org
          </a>
          .
        </p>
      </section>

      <section aria-labelledby="delete" className="flex flex-col gap-3">
        <h2 id="delete" className="text-xl font-semibold">
          Delete your account
        </h2>
        <p className="leading-relaxed text-muted-foreground">
          This deletes your account and all your progress right away, and it can&apos;t be undone. Copies in our
          backups expire within 31 days.
        </p>
        <DeleteAccount />
      </section>
    </main>
  );
}
