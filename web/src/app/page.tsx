import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Database, FileArchive, FileChartColumn, ScanLine, ScanSearch, Terminal, Upload } from "lucide-react";
import { Brand } from "@/components/brand";
import { CompareSlider } from "@/components/compare-slider";
import { Hero } from "@/components/landing/hero";
import { LiveEdit } from "@/components/landing/live-edit";
import { StrengthExplorer } from "@/components/landing/strength-explorer";
import { Evidence } from "@/components/landing/evidence";
import cases from "@/data/paper-cases.json";

export const metadata: Metadata = { title: { absolute: "MRI One | Scanner shift in breast MRI" } };

const example = cases[0];

const destinations = [
  { href: "/datasets", icon: Database, label: "Dataset lab", detail: "Import slices and plan a batch" },
  { href: "/research", icon: FileChartColumn, label: "Research results", detail: "Find the paper’s results, code and weights" },
  { href: "/showcase/detection", icon: ScanSearch, label: "Tumour detection", detail: "Compare a frozen detector’s scores" },
  { href: "/integrations", icon: Terminal, label: "Integrations", detail: "Connect with Python, CLI or 3D Slicer" },
];

const workflow = [
  { icon: Upload, heading: "Import and validate", body: "Add de-identified DICOM, PNG or NumPy slices with scanner metadata. Check for unsupported sequences, duplicates and patient split conflicts." },
  { icon: ScanLine, heading: "Preview a scanner edit", body: "Choose the requested field strength. The editor partially noises the image and denoises it under the requested setting. Echo time stays at the source value." },
  { icon: FileArchive, heading: "Run a batch and export", body: "Add copies to the training split or harmonise slices towards a single scanner setting. The ZIP links the originals and edits and records the model, plan and seeds." },
];

function SiteHeader() {
  return (
    <header className="site-header">
      <div className="landing-wrap site-navigation">
        <Brand />
        <nav aria-label="Main navigation">
          <a href="#how">Workflow</a>
          <a href="#live">Live edit</a>
          <a href="#evidence">Evidence</a>
          <Link href="/research/journey">Research journey</Link>
        </nav>
        <Link href="/datasets" className="landing-button landing-button-quiet">Open the lab <ArrowRight size={16} aria-hidden /></Link>
      </div>
    </header>
  );
}

function WorkspaceLinks() {
  return (
    <nav className="landing-wrap workspace-links" aria-label="Research tools">
      {destinations.map(({ href, icon: Icon, label, detail }) => (
        <Link href={href} key={href}>
          <span className="destination-icon"><Icon size={20} aria-hidden /></span>
          <span className="destination-text"><strong>{label}</strong><span>{detail}</span></span>
          <ArrowRight size={17} className="destination-arrow" aria-hidden />
        </Link>
      ))}
    </nav>
  );
}

function Workflow() {
  return (
    <section id="how" className="landing-section workflow-section">
      <div className="landing-wrap landing-split">
        <div>
          <h2>From slices to a reusable dataset</h2>
          <p id="problem" className="section-description">
            Field strength can change contrast, noise and texture. When matched scans are scarce, a synthetic edit lets researchers test how a model responds to those changes on the same slice.
          </p>
          <ol className="workflow-list">
            {workflow.map(({ icon: Icon, heading, body }) => (
              <li key={heading}>
                <Icon size={22} aria-hidden />
                <div><h3>{heading}</h3><p>{body}</p></div>
              </li>
            ))}
          </ol>
        </div>
        <div className="landing-inspector on-dark">
          <div className="landing-inspector-title"><ScanLine size={18} aria-hidden /> Inspect an edit</div>
          <CompareSlider source={example.images.a} edit={example.images.b} diff={example.images.d} ssim={example.images.s} editLabel={`${example.target} edit`} />
          <div className="landing-inspector-footer">
            <span>Saved case {example.id}</span>
            <Link href="/showcase">Explore saved cases <ArrowRight size={15} aria-hidden /></Link>
          </div>
        </div>
      </div>
    </section>
  );
}

export default function Landing() {
  return (
    <div className="landing">
      <a href="#main-content" className="skip-link">Skip to content</a>
      <SiteHeader />
      <main id="main-content" tabIndex={-1}>
        <Hero example={example} />
        <WorkspaceLinks />
        <Workflow />
        <section id="live" className="landing-section">
          <div className="landing-wrap">
            <div className="section-heading">
              <h2>Watch a scanner edit run</h2>
              <p className="section-description">Pick a Duke slice, follow the noising and denoising stages, then compare the original predictor’s scores. The live demo uses the platform’s existing edit preset.</p>
            </div>
            <LiveEdit />
          </div>
        </section>
        <Evidence />
        <section id="strength" className="landing-section">
          <div className="landing-wrap">
            <div className="section-heading">
              <h2>What changes as noise increases?</h2>
              <p className="section-description">Move the noise control to inspect one edited slice and compare the reported effects of noise and guidance.</p>
            </div>
            <StrengthExplorer />
          </div>
        </section>
        <section id="impact" className="landing-section callout-section on-dark">
          <div className="landing-wrap landing-callout">
            <div>
              <h2>Start with the saved Duke cohort</h2>
              <p className="section-description">Preview a scan edit, inspect the predictor scores and see what a batch export contains.</p>
            </div>
            <Link href="/datasets" className="landing-button btn-primary">Open the dataset lab <ArrowRight size={17} aria-hidden /></Link>
          </div>
        </section>
      </main>
      <footer className="site-footer">
        <div className="landing-wrap footer-content">
          <Brand />
          <p>Thapar Institute capstone CPG-328. Naman Kundra, Kshitiz Jain, Vidyt Bhudolia, Kavya Aggarwal and Snehil Jhawar, mentored by Dr. Rahul Nijhawan. Based on Morão et al., MIDL 2025.</p>
          <div><p>Synthetic research images from the Duke Breast Cancer MRI collection (TCIA). For research use only.</p><div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 font-semibold text-accent"><Link href="/research" className="hover:underline">Research results</Link><Link href="/research/journey" className="hover:underline">Research journey</Link></div></div>
        </div>
      </footer>
    </div>
  );
}
