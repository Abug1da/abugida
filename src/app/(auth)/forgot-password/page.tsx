import type { Metadata } from "next";
import { getTurnstileKeys } from "@/lib/env";
import { ForgotPasswordForm } from "./form";

export const metadata: Metadata = { title: "Reset your password" };

export default function Page() {
  return (
    <main className="flex flex-1 items-center justify-center px-gutter py-section">
      <ForgotPasswordForm turnstileSiteKey={getTurnstileKeys()?.siteKey} />
    </main>
  );
}
