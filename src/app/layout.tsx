import type { Metadata } from "next";
import { Hanken_Grotesk, Noto_Sans_Ethiopic, Noto_Serif_Ethiopic } from "next/font/google";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { VerifyEmailBanner } from "@/components/verify-email-banner";
import { getSiteUrl } from "@/lib/env";
import { Suspense } from "react";
import "./globals.css";

// Font files. Which font plays which role is decided in globals.css (the --font-* lines).
const latin = Hanken_Grotesk({ variable: "--font-latin", subsets: ["latin"] });
const fidelSans = Noto_Sans_Ethiopic({ variable: "--font-noto-sans-ethiopic", subsets: ["ethiopic"] });
const fidelSerif = Noto_Serif_Ethiopic({ variable: "--font-noto-serif-ethiopic", subsets: ["ethiopic"] });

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
    <html
      lang="en"
      className={`${latin.variable} ${fidelSans.variable} ${fidelSerif.variable} h-full antialiased`}
    >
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
