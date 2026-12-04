import type { Metadata } from "next";
import { Barlow, DM_Sans } from "next/font/google";
import "./globals.css";

const display = Barlow({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--type-display", display: "swap" });
const sans = DM_Sans({ subsets: ["latin"], variable: "--type-body", display: "swap" });

export const metadata: Metadata = {
  title: { default: "MRI One | Breast MRI research", template: "%s | MRI One" },
  icons: { icon: { url: "/brand/mri-one-mark.svg", type: "image/svg+xml" } },
  description:
    "Explore field-strength edits for breast MRI research. Compare source and synthetic slices, inspect predictor scores and export reproducible datasets.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable}`}>
      <body>{children}</body>
    </html>
  );
}
