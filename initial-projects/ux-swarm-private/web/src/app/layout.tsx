import type { Metadata, Viewport } from "next";
import { Fira_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

const firaMono = Fira_Mono({
  variable: "--font-fira-mono",
  subsets: ["latin"],
  weight: ["400", "700"],
});

export const metadata: Metadata = {
  title: "ux-swarm",
  description: "synthetic ux testing",
};

export const viewport: Viewport = {
  themeColor: "#282a36",
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={firaMono.variable}>
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
