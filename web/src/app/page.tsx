import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, Boxes, CheckCircle2, FileArchive, FlaskConical, Layers, ScanLine, ShieldCheck, Shuffle, Upload, Microscope } from "lucide-react";
import { Hero } from "@/components/landing/hero";
import { CountUp, Reveal } from "@/components/landing/reveal";
import { LiveEdit } from "@/components/landing/live-edit";
import { StrengthExplorer } from "@/components/landing/strength-explorer";
import summary from "@/data/showcase-summary.json";
import cases from "@/data/showcase-cases.json";

export const metadata: Metadata = { title: { absolute: "MRI-one · Same patient. Different scanner." } };

type Rate = { rate: number; ci_patient: number[] };
type AxisSummary = { n: number; patients: number; original_cnn: Rate; independent_majority: Rate; ssim_median: number };
type Summary = { ready: boolean; slices?: number; patients?: number; axes?: Record<string, AxisSummary> };
type Case = { id: string; axis: string; label: string; images: { a: string; b: string } };

const pct = (x: number) => `${(x * 100).toFixed(0)}%`;

function Nav() {
  return (
    <header className="fixed inset-x-0 top-0 z-40">
      <div className="mx-auto mt-4 flex max-w-[1280px] items-center justify-between rounded-2xl border border-white/[0.06] bg-paper/55 px-4 py-3 backdrop-blur-xl md:mx-6 lg:mx-auto lg:px-6">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#123d30] to-[#06140f] text-bright ring-1 ring-green/30 shadow-[0_0_24px_-4px_rgba(47,213,159,0.55)]">
            <Layers className="h-[18px] w-[18px]" aria-hidden />
          </span>
          <span className="font-[family-name:var(--font-display)] text-lg font-bold tracking-tight">MRI-one</span>
        </Link>
        <nav className="hidden items-center gap-7 text-sm text-muted md:flex" aria-label="Sections">
          <a href="#problem" className="hover:text-ink">Problem</a>
          <a href="#how" className="hover:text-ink">How it works</a>
          <a href="#live" className="hover:text-ink">Live edit</a>
          <a href="#evidence" className="hover:text-ink">Evidence</a>
          <a href="#impact" className="hover:text-ink">Impact</a>
          <Link href="/integrations" className="hover:text-ink">API</Link>
        </nav>
        <Link href="/datasets" className="btn-primary inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-4 text-sm font-semibold">
          Open the lab <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
    </header>
  );
}

function SectionHead({ eyebrow, title, children }: { eyebrow: string; title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <Reveal className="max-w-3xl">
      <div className="eyebrow mb-4 text-accent">{eyebrow}</div>
      <h2 className="font-[family-name:var(--font-display)] text-4xl font-bold leading-[1.02] tracking-[-0.035em] md:text-[56px]">{title}</h2>
      {children && <p className="mt-5 text-lg leading-relaxed text-muted">{children}</p>}
    </Reveal>
  );
}

function Problem() {
  const points = [
    { icon: ScanLine, title: "Scanners leave fingerprints", text: "Field strength and vendor change contrast, noise and texture. A model can learn those cues along with the anatomy." },
    { icon: Shuffle, title: "Models meet scanners they never saw", text: "A network trained on one hospital's machines is often used on another's. Its errors there are hard to predict." },
    { icon: Microscope, title: "Matched scans are rare", text: "Scanning the same patient twice on different machines is costly and seldom done, so robustness is hard to test." },
  ];
  return (
    <section id="problem" className="relative mx-auto max-w-[1280px] px-6 py-28 md:px-10 md:py-36">
      <SectionHead eyebrow="The problem" title={<>Models learn the scanner,<br /><span className="text-muted">not only the patient.</span></>} />
      <div className="mt-16 grid gap-5 md:grid-cols-3">
        {points.map((p, i) => (
          <Reveal key={p.title} delay={i * 120}>
            <div className="card group h-full rounded-2xl border border-hair p-7 transition duration-500 hover:-translate-y-1 hover:border-green/30">
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-mint text-accent ring-1 ring-green/25 transition group-hover:shadow-[0_0_30px_-4px_rgba(47,213,159,0.6)]">
                <p.icon className="h-5 w-5" aria-hidden />
              </span>
              <h3 className="mt-6 text-xl font-bold">{p.title}</h3>
              <p className="mt-3 leading-relaxed text-muted">{p.text}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function CompareCard({ c }: { c: Case }) {
  return (
    <div className="relative aspect-square overflow-hidden rounded-2xl bg-black ring-1 ring-white/10">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={c.images.a} alt="Source slice" className="absolute inset-0 h-full w-full object-cover" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={c.images.b} alt="MRI-one edit of the same slice" className="wipe-b absolute inset-0 h-full w-full object-cover" />
      <div className="wipe-line absolute inset-y-0 w-px bg-bright shadow-[0_0_16px_2px_rgba(111,240,185,0.8)]" />
      <div className="absolute inset-x-0 bottom-0 flex justify-between bg-gradient-to-t from-black/90 to-transparent px-4 pb-3 pt-10 font-mono text-[11px] text-white/85">
        <span>source</span><span className="text-accent">{c.label}</span>
      </div>
    </div>
  );
}

function How() {
  const steps = [
    { icon: Upload, title: "Drop scans", text: "DICOM, PNG or NumPy slices with a CSV of patient, split and scanner. Headers win over the CSV." },
    { icon: ShieldCheck, title: "Check", text: "Unsupported sequences, missing scanner details, duplicates and split leaks are flagged before anything runs." },
    { icon: FlaskConical, title: "Preview one edit", text: "Pick a target setting and see one slice edited, with four readers' verdicts, before spending compute." },
    { icon: FileArchive, title: "Batch and export", text: "Edited copies, originals, a per-item CSV and a manifest with model, preset and seeds, in one ZIP." },
  ];
  const c = (cases as unknown as Case[]).find((x) => x.axis === "field_strength") ?? (cases as unknown as Case[])[0];
  return (
    <section id="how" className="relative border-y border-hair/60 bg-[linear-gradient(180deg,rgba(10,17,20,0.6),rgba(4,8,10,0))]">
      <div className="mx-auto grid max-w-[1280px] gap-16 px-6 py-28 md:px-10 md:py-36 lg:grid-cols-[1.1fr_1fr] lg:items-center">
        <div>
          <SectionHead eyebrow="How it works" title="From a folder of scans to a dataset you can cite.">
            SDEdit-style editing: the slice is partly noised, then denoised by a conditional diffusion model told to produce
            the requested scanner setting. EchoTime stays at the source value.
          </SectionHead>
          <ol className="mt-12 space-y-3">
            {steps.map((s, i) => (
              <Reveal key={s.title} delay={i * 100}>
                <li className="card flex gap-5 rounded-2xl border border-hair p-5 transition hover:border-green/30">
                  <span className="font-mono text-sm text-accent/70">0{i + 1}</span>
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-mint text-accent ring-1 ring-green/25"><s.icon className="h-[18px] w-[18px]" aria-hidden /></span>
                  <div>
                    <div className="font-semibold">{s.title}</div>
                    <p className="mt-1 text-sm leading-relaxed text-muted">{s.text}</p>
                  </div>
                </li>
              </Reveal>
            ))}
          </ol>
        </div>
        {c && (
          <Reveal delay={150}>
            <div className="relative mx-auto max-w-[520px]">
              <div className="absolute -inset-10 rounded-full bg-[radial-gradient(circle,rgba(47,213,159,0.25),transparent_65%)] blur-2xl" />
              <div className="relative rounded-[28px] border border-green/20 bg-deep/80 p-4 shadow-[0_40px_80px_-30px_rgba(0,0,0,0.9)]">
                <CompareCard c={c} />
                <div className="mt-4 flex items-center justify-between px-1 text-sm">
                  <span className="text-muted">A best case from the Duke test split</span>
                  <Link href="/showcase" className="font-semibold text-accent hover:underline">All best cases →</Link>
                </div>
              </div>
            </div>
          </Reveal>
        )}
      </div>
    </section>
  );
}

function Live() {
  return (
    <section id="live" className="relative mx-auto max-w-[1280px] scroll-mt-24 px-6 py-28 md:px-10 md:py-36">
      <SectionHead eyebrow="Live" title={<>Watch an edit happen.<br /><span className="text-muted">Noise in, a different scanner out.</span></>}>
        Pick a slice from the Duke test split and press Edit. The diffusion model runs now, on a GPU, and you see every stage:
        the slice is noised, then denoised under the requested scanner setting. Four readers then score the result.
      </SectionHead>
      <Reveal delay={120} className="mt-14">
        <LiveEdit />
      </Reveal>
    </section>
  );
}

function Strength() {
  return (
    <section id="strength" className="relative scroll-mt-24 border-t border-hair/60 bg-[linear-gradient(180deg,rgba(10,17,20,0.6),rgba(4,8,10,0))]">
      <div className="mx-auto max-w-[1280px] px-6 py-28 md:px-10 md:py-36">
        <SectionHead eyebrow="The trade-off" title={<>How hard to push.<br /><span className="text-muted">More noise moves the scanner style and the anatomy.</span></>}>
          The noise level t decides how much of the slice the model may redraw. Slide it and watch the example change, while the
          charts show what happens over 100 test slices.
        </SectionHead>
        <Reveal delay={120} className="mt-14">
          <StrengthExplorer />
        </Reveal>
      </div>
    </section>
  );
}

function Evidence() {
  const s = summary as unknown as Summary;
  if (!s.ready || !s.axes) return null;
  const rows: [string, string, AxisSummary][] = [
    ["field_strength", "Field strength", s.axes.field_strength],
    ["manufacturer", "Manufacturer", s.axes.manufacturer],
  ].filter((r) => r[2]) as [string, string, AxisSummary][];
  return (
    <section id="evidence" className="mx-auto max-w-[1280px] px-6 py-28 md:px-10 md:py-36">
      <SectionHead eyebrow="Evidence, not adjectives" title={<>Every edit is read twice:<br /><span className="text-muted">by the model it was tuned with, and by judges that never saw it.</span></>}>
        We edited all {s.slices} slices of the {s.patients}-patient Duke test split on both axes. A reader &ldquo;sees the target&rdquo;
        when it calls the edited slice the requested setting. Intervals are 95% patient-clustered bootstrap intervals.
      </SectionHead>
      <div className="mt-16 grid gap-5 lg:grid-cols-2">
        {rows.map(([k, name, a], i) => (
          <Reveal key={k} delay={i * 140}>
            <div className="card-glow relative overflow-hidden rounded-3xl border border-green/20 p-8">
              <div className="eyebrow text-accent">{name} edits · n = {a.n}</div>
              <div className="mt-7 grid grid-cols-2 gap-6">
                <div>
                  <div className="font-[family-name:var(--font-display)] text-6xl font-bold tracking-tight text-white"><CountUp value={a.original_cnn.rate * 100} suffix="%" /></div>
                  <div className="mt-2 text-sm text-white/70">Original predictor sees the target</div>
                  <div className="mt-1 font-mono text-xs text-white/50">95% CI {pct(a.original_cnn.ci_patient[0])}–{pct(a.original_cnn.ci_patient[1])}</div>
                </div>
                <div>
                  <div className="font-[family-name:var(--font-display)] text-6xl font-bold tracking-tight text-gradient"><CountUp value={a.independent_majority.rate * 100} suffix="%" /></div>
                  <div className="mt-2 text-sm text-white/70">Independent judges (2 of 3) agree</div>
                  <div className="mt-1 font-mono text-xs text-white/50">95% CI {pct(a.independent_majority.ci_patient[0])}–{pct(a.independent_majority.ci_patient[1])}</div>
                </div>
              </div>
              <div className="mt-7 flex items-center gap-2 border-t border-white/10 pt-5 text-sm text-white/65">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-accent" aria-hidden /> Median SSIM to the source {a.ssim_median.toFixed(2)}
                {k === "field_strength" ? ": most structure is kept while the scanner style moves." : ": these edits change much more of the slice."}
              </div>
            </div>
          </Reveal>
        ))}
      </div>
      <Reveal delay={200}>
        <p className="mt-8 max-w-3xl text-sm leading-relaxed text-muted">
          For field strength, the gap between the two readers is the honest result: the original predictor was trained on the same
          split as the editor and can be satisfied by cues the independent judges do not accept. Manufacturer edits are weaker on
          both readers and change more of the image. The best-cases page shows edits that convince every reader, with the selection
          rule stated.
        </p>
      </Reveal>
    </section>
  );
}

function Impact() {
  const items = [
    { icon: ShieldCheck, title: "Stress-test a model", text: "Run a frozen cancer or segmentation model on the source and on the edit of the same slice. If its answer flips, the scanner changed it, not the patient." },
    { icon: Boxes, title: "Augment training data", text: "Keep every original and add edited copies in the training split only. Validation and test stay untouched, so evaluation stays clean." },
    { icon: Shuffle, title: "Harmonise a cohort", text: "Move a set toward one scanner setting for comparison studies, with each copy linked to its source in the export." },
  ];
  return (
    <section id="impact" className="relative overflow-hidden border-t border-hair/60">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(800px_400px_at_50%_0%,rgba(47,213,159,0.10),transparent_70%)]" />
      <div className="relative mx-auto max-w-[1280px] px-6 py-28 md:px-10 md:py-36">
        <SectionHead eyebrow="Impact" title="Built for the questions a hospital asks before it trusts a model.">
          From the web app, the Python client, the CLI, a notebook or a 3D Slicer panel: the same plan, job and record.
        </SectionHead>
        <div className="mt-16 grid gap-5 md:grid-cols-3">
          {items.map((p, i) => (
            <Reveal key={p.title} delay={i * 120}>
              <div className="card h-full rounded-2xl border border-hair p-7 transition duration-500 hover:-translate-y-1 hover:border-green/30">
                <p.icon className="h-6 w-6 text-accent" aria-hidden />
                <h3 className="mt-5 text-xl font-bold">{p.title}</h3>
                <p className="mt-3 leading-relaxed text-muted">{p.text}</p>
              </div>
            </Reveal>
          ))}
        </div>
        <Reveal delay={150}>
          <div className="mt-20 overflow-hidden rounded-3xl border border-green/20 card-glow p-10 md:p-14">
            <div className="flex flex-col gap-8 md:flex-row md:items-center md:justify-between">
              <div className="max-w-xl">
                <h3 className="font-[family-name:var(--font-display)] text-3xl font-bold tracking-tight md:text-4xl">Try it on the saved Duke cohort.</h3>
                <p className="mt-3 text-white/70">160 slices from 32 patients are ready in the public workspace. Preview an edit in seconds; nothing to install.</p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Link href="/datasets" className="btn-primary inline-flex min-h-[48px] items-center gap-2 rounded-xl px-6 font-semibold">Open the lab <ArrowRight className="h-4 w-4" aria-hidden /></Link>
                <Link href="/integrations" className="inline-flex min-h-[48px] items-center rounded-xl border border-white/15 px-6 font-semibold text-white/90 hover:border-white/30">Python &amp; API</Link>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-hair/60">
      <div className="mx-auto flex max-w-[1280px] flex-col gap-6 px-6 py-12 text-sm text-muted md:flex-row md:items-start md:justify-between md:px-10">
        <div className="max-w-md">
          <div className="font-[family-name:var(--font-display)] text-base font-bold text-ink">MRI-one</div>
          <p className="mt-2 leading-relaxed">
            Thapar Institute capstone CPG-328: Naman Kundra, Kshitiz Jain, Vidyt Bhudolia, Kavya Aggarwal and Snehil Jhawar,
            mentored by Dr. Rahul Nijhawan. Builds on Morão et al., MIDL 2025.
          </p>
        </div>
        <p className="max-w-sm leading-relaxed">
          Synthetic research images from the public Duke Breast Cancer MRI collection (TCIA). Not acquired scans and not for diagnosis.
        </p>
      </div>
    </footer>
  );
}

export default function Landing() {
  return (
    <div className="relative bg-paper">
      <Nav />
      <main>
        <Hero />
        <Problem />
        <How />
        <Live />
        <Evidence />
        <Strength />
        <Impact />
      </main>
      <Footer />
    </div>
  );
}
