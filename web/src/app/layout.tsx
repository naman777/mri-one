import type { Metadata } from "next";
import "./globals.css";
import { Sidebar } from "@/components/sidebar";

export const metadata: Metadata = {
  title: { default: "MRI-one · Dataset Drop Lab", template: "%s · MRI-one" },
  description: "Import breast MRI slices, check scanner groups, test a scanner edit and export a reproducible research dataset.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">
          Skip to content
        </a>
        <div className="md:flex">
          <Sidebar />
          <div id="content" className="min-w-0 flex-1">{children}</div>
        </div>
      </body>
    </html>
  );
}
