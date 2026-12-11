"use client";

import { ErrorFallback, type ErrorBoundaryProps } from "@/components/error-fallback";

export default function ErrorPage(props: ErrorBoundaryProps) {
  return <ErrorFallback {...props} />;
}
