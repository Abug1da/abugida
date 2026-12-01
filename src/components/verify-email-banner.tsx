import { unstable_rethrow } from "next/navigation";
import { getSession } from "@/lib/auth/server";
import { ResendVerification } from "./resend-verification";

// Shown to signed-in learners who haven't confirmed their email yet. Reads the session at request
// time, so render it inside <Suspense>.
export async function VerifyEmailBanner() {
  let session;
  try {
    session = await getSession();
  } catch (error) {
    unstable_rethrow(error);
    return null; // never take a page down over the banner
  }
  if (!session || session.user.emailVerified) return null;

  return (
    <aside aria-label="Confirm your email" className="border-b bg-muted">
      <div className="mx-auto flex w-full max-w-page flex-wrap items-center justify-between gap-x-4 gap-y-2 px-gutter py-2 text-sm">
        <p>
          Please confirm your email, {session.user.email}, so you can reset your password if you forget it. Check your
          inbox for our link.
        </p>
        <ResendVerification email={session.user.email} />
      </div>
    </aside>
  );
}
