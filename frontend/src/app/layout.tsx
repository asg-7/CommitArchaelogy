import type { Metadata } from "next";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource/instrument-sans/400.css";
import "@fontsource/instrument-sans/500.css";
import "@fontsource/instrument-sans/600.css";
import "@fontsource/commit-mono/400.css";
import "@fontsource/commit-mono/500.css";
import "@/styles/globals.css";

import { MotionConfig } from "motion/react";

import { ContextCursor } from "@/components/motion/ContextCursor";
import { ToastProvider } from "@/components/ui/Toast";

export const metadata: Metadata = {
  metadataBase: new URL("https://frontend-roan-phi-37.vercel.app"),
  title: "Commit Archaeology — Structure, History, Cited Answers",
  description:
    "Turns a public GitHub repository into an inspectable map of its current structure, its history, and answers that cite the exact file, symbol and commit.",
  openGraph: {
    type: "website",
    title: "Commit Archaeology",
    description: "Explore repository structure, trace dependencies and investigate the history behind your code.",
    url: "/",
    images: [{ url: "/social-preview.png", width: 1200, height: 630, alt: "Commit Archaeology with the HTTPX dependency graph" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Commit Archaeology",
    description: "Explore repository structure, dependencies and history.",
    images: ["/social-preview.png"],
  },
  icons: {
    icon: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: "document.documentElement.classList.add('js');",
          }}
        />
      </head>
      <body>
        <MotionConfig reducedMotion="user">
          <ToastProvider>
            <ContextCursor />
            {children}
          </ToastProvider>
        </MotionConfig>
      </body>
    </html>
  );
}
