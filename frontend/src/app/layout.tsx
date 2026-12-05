import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "10-Text Analyzer",
  description:
    "Submit 10 passages (150–250 words each) and generate a Gemini summary under 100 words.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
