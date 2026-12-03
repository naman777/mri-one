import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Brand } from "@/components/brand";

export default function NotFound() {
  return (
    <>
      <header className="site-header">
        <div className="landing-wrap site-navigation"><Brand /></div>
      </header>
      <main className="landing-wrap landing-section">
        <h1 className="text-5xl font-semibold">Page not found</h1>
        <p className="section-description mt-3">Check the address, or open the lab to find datasets and jobs in your workspace.</p>
        <Link href="/datasets" className="landing-button btn-primary mt-5">Open the lab <ArrowRight size={17} aria-hidden /></Link>
      </main>
    </>
  );
}
