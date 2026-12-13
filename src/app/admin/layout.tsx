import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { requireAdmin } from "@/lib/auth/admin";
import { AdminNav } from "./admin-nav";

export const metadata: Metadata = {
  title: { default: "Admin", template: "%s · Admin · Abugida" },
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  await requireAdmin();

  return (
    <main className="mx-auto flex w-full max-w-page flex-1 flex-col gap-6 px-gutter py-section">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div className="flex flex-wrap items-center gap-4">
          <span className="font-heading text-lg font-semibold tracking-tight">Course Admin</span>
          <AdminNav />
        </div>
        <Link href="/lessons" className={buttonVariants({ variant: "outline", size: "sm" })}>
          View live lessons
        </Link>
      </div>
      {children}
    </main>
  );
}
