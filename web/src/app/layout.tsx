import type { Metadata } from "next";
import { firaCode, playfair } from "./fonts";
import "./globals.css";
import PostHogProvider from "@/components/PostHogProvider";

export const metadata: Metadata = {
  title: "ProveIt — Validate your product idea before you build",
  description:
    "The PM validation tool that tells you when your idea is bad. Fast Check in a couple of minutes, or Full Validation with evidence, named methodology, and kill signals.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${playfair.variable} ${firaCode.variable}`}>
      <body className="min-h-screen">
        <PostHogProvider>{children}</PostHogProvider>
      </body>
    </html>
  );
}
