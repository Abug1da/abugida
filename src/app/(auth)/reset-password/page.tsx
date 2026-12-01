import type { Metadata } from "next";
import Link from "next/link";
import { ResetPasswordForm } from "./form";

// The reset token is in this page's URL: never send it to another site as a referrer.
export const metadata: Metadata = { title: "Choose a new password", referrer: "no-referrer" };

export default async function Page({ searchParams }: PageProps<"/reset-password">) {
  const { token, error } = await searchParams;
  const valid = typeof token === "string" && token && !error;

  return (
    <main className="flex flex-1 items-center justify-center px-gutter py-section">
      {valid ? (
        <ResetPasswordForm token={token} />
      ) : (
        <div className="flex max-w-sm flex-col gap-3 text-center">
          <h1 className="text-xl font-semibold">This link has expired</h1>
          <p className="text-muted-foreground">Reset links work once, for 1 hour. Ask for a new one.</p>
          <Link href="/forgot-password" className="font-medium text-primary underline underline-offset-4">
            Send a new link
          </Link>
        </div>
      )}
    </main>
  );
}
