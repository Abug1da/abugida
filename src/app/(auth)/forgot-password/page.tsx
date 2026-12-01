import type { Metadata } from "next";
import { ForgotPasswordForm } from "./form";

export const metadata: Metadata = { title: "Reset your password" };

export default function Page() {
  return (
    <main className="flex flex-1 items-center justify-center px-gutter py-section">
      <ForgotPasswordForm />
    </main>
  );
}
