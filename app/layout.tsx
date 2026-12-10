import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

const BRAND = process.env.NEXT_PUBLIC_BRAND_NAME || "Devoteam";

export const metadata: Metadata = {
  title: `AI Clearance — by ${BRAND}`,
  description:
    "Un essaim d'agents Claude produit en quelques minutes le dossier go / no-go d'un projet d'IA : AI Act, RGPD, DORA / NIS2, souveraineté cloud.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#FFFFFF",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font -- App Router root layout: applies to every page. */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Montserrat:ital,wght@0,300;0,400;0,500;0,600;1,400&display=swap"
        />
      </head>
      <body className="min-h-dvh bg-paper text-ink">{children}</body>
    </html>
  );
}
