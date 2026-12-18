import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { AuthProvider } from "@/lib/auth-context";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "MilletConnect | India's Climate-Resilient Millet B2B Value Chain",
  description:
    "Connecting India's dryland millet farmers and FPOs directly with D2C health-food brands, institutional buyers, and verified agri-logistics partners.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen bg-millet-cream font-sans text-millet-ink antialiased selection:bg-millet-sage-soft selection:text-millet-green-dark">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
