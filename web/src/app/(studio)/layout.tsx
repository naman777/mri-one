import { Sidebar } from "@/components/sidebar";

export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="studio-bg relative min-h-screen">
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-raised focus:px-3 focus:py-2">
        Skip to content
      </a>
      <div className="relative z-10 md:flex">
        <Sidebar />
        <div id="content" className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
