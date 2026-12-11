import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { VerifyEmailBanner } from "@/components/verify-email-banner";
import { getSiteUrl } from "@/lib/env";
import { fontVariables } from "./fonts";
import "./globals.css";

const siteTitle = "Abugida";
const siteDescription = "Learn to read Amharic, free. Start with the fidel, the script Amharic is written in.";

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: { default: siteTitle, template: `%s · ${siteTitle}` },
  description: siteDescription,
  openGraph: {
    type: "website",
    siteName: siteTitle,
    title: siteTitle,
    description: siteDescription,
    url: "./",
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: siteTitle,
    description: siteDescription,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${fontVariables} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <SiteHeader />
        <Suspense fallback={null}>
          <VerifyEmailBanner />
        </Suspense>
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
