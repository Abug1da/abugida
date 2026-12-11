"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getErrorDigest } from "@/lib/error-digest";

export interface ErrorBoundaryProps {
  error: unknown;
  reset: () => void;
  retry?: () => void;
}

export function ErrorFallback({ error, reset, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest = getErrorDigest(error);
  const handleRetry = retry ?? reset;

  return (
    <main className="flex flex-1 items-center justify-center px-gutter py-section">
      <Card className="w-full max-w-md [--card-spacing:--spacing(6)]">
        <CardHeader className="gap-2">
          <p className="text-sm font-medium text-destructive">Something went wrong</p>
          <CardTitle>
            <h1 className="text-2xl font-semibold tracking-tight">We couldn&apos;t load this page</h1>
          </CardTitle>
          <CardDescription className="leading-relaxed">
            An unexpected error got in the way. Try again, or head back to the home page.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" onClick={() => handleRetry()}>
              Try again
            </Button>
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go home
            </Link>
            <Link href="/lessons" className={buttonVariants({ variant: "ghost" })}>
              Go to lessons
            </Link>
          </div>
          {digest && (
            <p className="border-t pt-3 text-xs text-muted-foreground">
              Reference: <code className="font-mono text-foreground">{digest}</code>
            </p>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
