"use client";

import { ErrorFallback, type ErrorBoundaryProps } from "@/components/error-fallback";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeaderShell } from "@/components/site-header-shell";
import { fontVariables } from "./fonts";
import "./globals.css";

export default function GlobalError(props: ErrorBoundaryProps) {
  return (
    <html lang="en" className={`${fontVariables} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <title>Something went wrong · Abugida</title>
        <SiteHeaderShell />
        <ErrorFallback {...props} />
        <SiteFooter />
      </body>
    </html>
  );
}
