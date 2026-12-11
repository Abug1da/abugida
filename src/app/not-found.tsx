import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Page not found",
};

export default function NotFound() {
  return (
    <main className="flex flex-1 items-center justify-center px-gutter py-section">
      <Card className="w-full max-w-md [--card-spacing:--spacing(6)]">
        <CardHeader className="gap-2">
          <p className="text-sm font-medium text-primary">404</p>
          <CardTitle>
            <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
          </CardTitle>
          <CardDescription className="leading-relaxed">
            We couldn&apos;t find the page you&apos;re looking for. The link may be out of date, or the address might
            have a typo.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <Link href="/" className={buttonVariants()}>
            Go home
          </Link>
          <Link href="/lessons" className={buttonVariants({ variant: "outline" })}>
            Go to lessons
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
