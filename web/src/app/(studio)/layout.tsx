import { Sidebar } from "@/components/sidebar";

export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="studio-bg">
      <a href="#content" className="skip-link">Skip to content</a>
      <div className="md:flex">
        <Sidebar />
        <div className="studio-content">{children}</div>
      </div>
    </div>
  );
}
