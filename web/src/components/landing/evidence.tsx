import Link from "next/link";
import { ArrowRight, ArrowUpRight, Github, Orbit } from "lucide-react";
import { researchSources, singleAxisRows } from "@/data/revised-paper";

export function Evidence() {
  return (
    <section id="evidence" className="landing-section evidence-section">
      <div className="landing-wrap">
        <div className="section-heading">
          <h2>What the Duke study found</h2>
          <p className="section-description">Revised paper v2 evaluated field strength and manufacturer on 100 held-out slices per task. Both used the original acquisition predictor to score the edits.</p>
        </div>
        <div className="study-table-scroll rounded-md border border-hair" role="region" aria-label="Single-axis study results" tabIndex={0}>
          <table className="study-table">
            <caption className="sr-only">Single-axis study results</caption>
            <thead><tr><th scope="col">Measure</th><th scope="col">Field strength</th><th scope="col">Manufacturer</th></tr></thead>
            <tbody>{singleAxisRows.map(([measure, fieldStrength, manufacturer], index) => (
              <tr key={measure} className={index === 1 ? "bg-wash font-semibold text-accent" : undefined}>
                <th scope="row">{measure}</th><td>{fieldStrength}</td><td>{manufacturer}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link href="/research" className="landing-button btn-primary">All paper results and model weights <ArrowRight size={16} aria-hidden /></Link>
          <Link href="/research/model" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent hover:underline"><Orbit size={16} aria-hidden /> Explore the serving model</Link>
          <a href={researchSources.fieldRecords} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent hover:underline"><Github size={16} aria-hidden /> Field-strength run <ArrowUpRight size={14} aria-hidden /></a>
          <a href={researchSources.manufacturerRecords} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent hover:underline"><Github size={16} aria-hidden /> Manufacturer run <ArrowUpRight size={14} aria-hidden /></a>
        </div>
        <p className="study-source">The paper reports predictor hit rates as point estimates. Lesion-level fidelity remains unverified.</p>
      </div>
    </section>
  );
}
