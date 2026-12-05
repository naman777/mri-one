import type { Metadata } from "next";
import { ArrowDown, ArrowRight, ArrowUpRight, ChevronDown, Github, GitMerge, Route } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { CompareSlider } from "@/components/compare-slider";
import detection from "@/data/detection-demo.json";
import study from "@/data/field-strength-study.json";
import { chapters, generator, type Source } from "@/data/research-journey";
import "./journey.css";

export const metadata: Metadata = {
  title: "Research journey",
  description: "Follow the Counterfactual MRI Generation project from its first Duke MRI edits through failed experiments, independent replication and the MRI One lab.",
};

const featured = {
  source: "/showcase/FS-P032_a.png",
  edit: "/showcase/FS-P032_b.png",
  diff: "/showcase/FS-P032_d.png",
  ssim: "/showcase/FS-P032_s.png",
};

const percent = (value: number) => `${value.toFixed(1)}%`;

function Sources({ links }: { links: Source[] }) {
  return (
    <ul className="journey-sources" aria-label="GitHub sources">
      {links.map(({ label, href }) => (
        <li key={label}><a href={href}>{label} <ArrowUpRight size={13} aria-hidden /></a></li>
      ))}
    </ul>
  );
}

function ScanPair() {
  return (
    <figure className="journey-scan-plate">
      <div className="journey-plate-header"><span>Duke axial T1</span><span>Case FS-P032</span></div>
      <div className="journey-scan-pair">
        <div className="journey-scan">
          <Image src={featured.source} alt="Acquired axial breast MRI slice" width={128} height={128} unoptimized preload />
          <span><strong>1.5 T</strong> Acquired</span>
        </div>
        <ArrowRight className="journey-scan-arrow" size={24} aria-hidden />
        <div className="journey-scan">
          <Image src={featured.edit} alt="Synthetic field-strength edit of the same axial slice" width={128} height={128} unoptimized preload />
          <span><strong>3.0 T</strong> Synthetic target</span>
        </div>
      </div>
      <figcaption>One acquired slice and its saved field-strength edit.</figcaption>
    </figure>
  );
}

function Cohort() {
  const splits = study.cohort.splits;

  return (
    <figure className="journey-cohort">
      <figcaption><strong>{study.cohort.slices.toLocaleString("en-US")}</strong><span>axial T1 slices from {study.cohort.patients} patients</span></figcaption>
      <div className="journey-patient-strip" aria-hidden>
        {splits.map(({ name, patients }) => <span key={name} style={{ flexGrow: patients }} />)}
      </div>
      <ul className="journey-split-legend" aria-label="Patient split">
        {splits.map(({ name, patients }) => <li key={name}><strong>{patients}</strong> {name.toLowerCase()} patients</li>)}
      </ul>
    </figure>
  );
}

type Rate = { label: string; value: number; interval: [number, number]; tone?: "warm" | "neutral" };

function RateChart({ title, context, groups }: { title: string; context: string; groups: { label?: string; rates: Rate[] }[] }) {
  return (
    <figure className="journey-chart">
      <figcaption><strong>{title}</strong><span>{context}</span></figcaption>
      {groups.map(({ label, rates }) => (
        <div className="journey-chart-group" key={label ?? title}>
          {label && <h3>{label}</h3>}
          <ul>
            {rates.map(({ label, value, interval: [low, high], tone }) => (
              <li className="journey-chart-row" data-tone={tone} key={label}>
                <div className="journey-rate-label"><span>{label}</span><strong>{percent(value)}</strong></div>
                <div className="journey-track" aria-hidden><span style={{ width: `${value}%` }} /></div>
                <small>95% CI {percent(low)}–{percent(high)}</small>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="journey-axis" aria-hidden><span>0%</span><span>50%</span><span>100%</span></div>
    </figure>
  );
}

function DevelopmentForks() {
  const branches = [
    ["Finer guides", "Closer to the source", "Missed editing safeguards"],
    ["Guide dropout", "Compared with prior guides", "Missed advancement rule"],
    ["Sampler variants", "Met image-distance margin", "Missed editing safeguards"],
    ["Lower noise", "Less source change", "Weaker target recognition"],
  ];
  return (
    <figure className="journey-forks">
      <figcaption><GitMerge size={19} aria-hidden /> What happened on the development branches</figcaption>
      <ul>
        {branches.map(([name, finding, stop]) => (
          <li key={name}><strong>{name}</strong><span>{finding}</span><small>{stop}</small></li>
        ))}
      </ul>
    </figure>
  );
}

const original = detection.summary["siemens_1.5T"].arms.original;
const target = detection.summary["siemens_1.5T"].arms.target;
function detectorRate(label: string, metric: { value: number; ci95: number[] }, tone?: Rate["tone"]): Rate {
  return { label, value: metric.value * 100, interval: [metric.ci95[0] * 100, metric.ci95[1] * 100], tone };
}

const visuals: Record<string, React.ReactNode> = {
  build: <Cohort />,
  measure: (
    <figure className="journey-inspector">
      <div className="journey-replay on-dark">
        <CompareSlider source={featured.source} edit={featured.edit} diff={featured.diff} ssim={featured.ssim} editLabel="3.0 T edit" />
      </div>
      <figcaption><strong>{study.hits}%</strong><span>Original predictor target hits in Phase 12</span><small>95% patient-bootstrap CI {Math.round(study.ci[0] * 100)}–{Math.round(study.ci[1] * 100)}%. Guidance {study.guidance}. The image shows one saved example.</small></figcaption>
    </figure>
  ),
  audit: <RateChart title="Same edits, different readers" context="Historical field-strength sweep at guidance 5. Patient-clustered intervals." groups={[{ rates: [
    { label: "Original predictor", value: 94, interval: [85.1, 100] },
    { label: "Training-cohort robust ResNet-18, seed 0", value: 7, interval: [1.0, 15.0], tone: "warm" },
  ] }]} />,
  iterate: <DevelopmentForks />,
  replicate: <RateChart title="Target recognition on fresh Duke cases" context="300 slices from 60 patients. Rates weight patients equally." groups={[
    { label: "Epoch 10", rates: [
      { label: "Original predictor", value: 95.0, interval: [92.3, 97.7], tone: "neutral" },
      { label: "Held-out orientation-robust judge 0", value: 23.0, interval: [16.7, 29.7] },
    ] },
    { label: "Epoch 110", rates: [
      { label: "Original predictor", value: 99.3, interval: [98.3, 100.0], tone: "neutral" },
      { label: "Held-out orientation-robust judge 0", value: 55.7, interval: [48.7, 62.7] },
    ] },
  ]} />,
  ship: <RateChart title="Tumour detector trade-off" context="Frozen ResNet-18 on held-out Siemens 1.5 T slices. Patient-clustered intervals." groups={[
    { label: "Sensitivity", rates: [detectorRate("Acquired", original.sensitivity, "neutral"), detectorRate("3.0 T target edit", target.sensitivity)] },
    { label: "Specificity", rates: [detectorRate("Acquired", original.specificity, "neutral"), detectorRate("3.0 T target edit", target.specificity, "warm")] },
  ]} />,
};

export default function ResearchJourney() {
  return (
    <main className="journey-page" id="content" tabIndex={-1}>
      <header className="journey-hero">
        <div className="journey-wrap">
          <div className="journey-hero-grid">
            <div className="journey-intro">
              <p className="journey-eyebrow"><Route size={19} aria-hidden /> The research journey</p>
              <h1>From the first edit<br className="journey-title-break" /> to MRI One</h1>
              <p>About six months into the capstone, a second reader forced us to rethink our first promising result. Follow the checkpoints, failed experiments and fresh tests that shaped the lab.</p>
              <div className="journey-hero-actions">
                <a href="#build" className="journey-primary">Follow the journey <ArrowDown size={17} aria-hidden /></a>
                <a href={generator} className="journey-repository"><Github size={17} aria-hidden /> GitHub archive</a>
              </div>
            </div>
            <ScanPair />
          </div>
          <nav className="journey-route" aria-label="Jump to a chapter">
            <ol>
              {chapters.map(({ id, stop }, index) => (
                <li key={id} data-turn={id === "audit" || undefined}>
                  <a href={`#${id}`}><span className="journey-route-node">{String(index + 1).padStart(2, "0")}</span><strong>{stop}</strong></a>
                </li>
              ))}
            </ol>
          </nav>
        </div>
      </header>

      <div className="journey-wrap journey-story">
        <ol className="journey-timeline">
          {chapters.map((chapter, index) => (
            <li key={chapter.id} data-turn={chapter.id === "audit" || undefined}>
              <section className="journey-chapter" id={chapter.id} aria-labelledby={`${chapter.id}-heading`}>
                <span className="journey-chapter-node" aria-hidden>{String(index + 1).padStart(2, "0")}</span>
                <div className="journey-chapter-grid">
                  <div className="journey-chapter-text">
                    <p className="journey-date">{chapter.date}</p>
                    <h2 id={`${chapter.id}-heading`}>{chapter.title}</h2>
                    <p>{chapter.body}</p>
                    <p className="journey-decision">{chapter.decision}</p>
                    <Sources links={chapter.sources} />
                  </div>
                  {visuals[chapter.id]}
                </div>
                <details className="journey-details">
                  <summary>Versions, checkpoints and code <ChevronDown size={19} aria-hidden /></summary>
                  <ul className="journey-milestones">
                    {chapter.milestones.map(({ version, title, outcome, sources }) => (
                      <li key={version}>
                        <span className="journey-version">{version}</span>
                        <div><h3>{title}</h3><p>{outcome}</p><Sources links={sources} /></div>
                      </li>
                    ))}
                  </ul>
                </details>
              </section>
            </li>
          ))}
        </ol>
        <section className="journey-recap" aria-labelledby="why-months">
          <h2 id="why-months">Why it took months</h2>
          <p>Making an edit was the first milestone. When the independent readers disagreed, we had to train and check new judges, rerun failed approaches with matched controls, and assemble a fresh cohort before scoring it. Each round had to answer the question the previous one left open.</p>
        </section>
        <footer className="journey-outro">
          <div><h2>Explore the work in MRI One</h2><p>Review the reported tables, inspect saved edits or see the downstream detector’s four comparison arms.</p></div>
          <nav aria-label="Explore the research in MRI One">
            <Link href="/research">Research results <ArrowRight size={16} aria-hidden /></Link>
            <Link href="/showcase">Saved field-strength edits <ArrowRight size={16} aria-hidden /></Link>
            <Link href="/showcase/detection">Detection study <ArrowRight size={16} aria-hidden /></Link>
          </nav>
        </footer>
      </div>
    </main>
  );
}
