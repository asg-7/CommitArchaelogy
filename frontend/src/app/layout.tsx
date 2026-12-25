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
  title: "Commit Archaeology — Structure, History, Cited Answers",
  description:
    "Turns a public GitHub repository into an inspectable map of its current structure, its history, and answers that cite the exact file, symbol and commit.",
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
