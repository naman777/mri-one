import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ArrowUpRight, Github, Orbit, Route } from "lucide-react";
import Link from "next/link";
import { Frame, PageHeader } from "@/components/ui";
import { baselineGroups, citedRevision, cqsRows, researchRepository, researchSources as sources, savedSweepOnGithub, singleAxisRows } from "@/data/revised-paper";
import sweep from "@/data/strength-sweep.json";

export const metadata: Metadata = {
  title: "Research results",
  description: "Revised paper v2 results with the saved records, model code and weights in the Counterfactual MRI Generation repository.",
};

const sections = [
  ["single-axis", "Single-axis edits"], ["baselines", "Baselines"], ["sweep", "Sensitivity sweep"],
  ["metrics", "CQS and CADI"], ["other-results", "Other results"], ["models", "Models and data"],
  ["run", "Run locally"],
];

function SourceLinks({ links }: { links: [label: string, href: string][] }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
      {links.map(([label, href]) => (
        <li key={label}>
          <a href={href} className="inline-flex min-h-9 items-center gap-1 font-semibold text-accent hover:underline">
            {label} <ArrowUpRight size={14} className="shrink-0" aria-hidden />
          </a>
        </li>
      ))}
    </ul>
  );
}

function ResultTable({ title, columns, rows, highlight }: {
  title: string;
  columns: string[];
  rows: string[][];
  highlight?: number;
}) {
  return (
    <div className="study-table-scroll rounded-md border border-hair" role="region" aria-label={title} tabIndex={0}>
      <table className="study-table">
        <caption className="sr-only">{title}</caption>
        <thead><tr>{columns.map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
        <tbody>{rows.map(([label, ...values], index) => (
          <tr key={`${label}-${index}`} className={index === highlight ? "bg-wash font-semibold text-accent" : undefined}>
            <th scope="row">{label}</th>
            {values.map((value, valueIndex) => <td key={columns[valueIndex + 1]}>{value}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function StudySection({ id, title, paper, children }: { id: string; title: string; paper: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="space-y-4 border-t border-hair pt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={`${id}-heading`} className="text-2xl font-semibold">{title}</h2>
        <span className="text-sm text-muted">{paper}</span>
      </div>
      {children}
    </section>
  );
}

export default function ResearchPage() {
  return (
    <Frame crumbs={[{ label: "Research results" }]}>
      <div className="mx-auto max-w-5xl">
        <PageHeader title="Research results"
          subtitle="Revised paper v2 results from the original acquisition predictor on held-out Duke breast MRI slices."
          actions={<>
            <Link href="/research/model" className="landing-button btn-primary"><Orbit size={17} aria-hidden /> Explore the model</Link>
            <Link href="/research/journey" className="landing-button landing-button-quiet bg-surface"><Route size={17} aria-hidden /> Research journey</Link>
            <a href={researchRepository} className="landing-button landing-button-quiet bg-surface"><Github size={17} aria-hidden /> Research code on GitHub</a>
          </>} />

        <nav aria-label="Research results sections" className="mb-5 flex flex-wrap gap-x-5 gap-y-1 text-sm font-semibold text-accent">
          {sections.map(([id, label]) => <a key={id} href={`#${id}`} className="inline-flex min-h-10 items-center hover:underline">{label}</a>)}
        </nav>

        <div className="space-y-8">
          <StudySection id="single-axis" title="Single-axis edits" paper="Tables 2–3 and Figure 2">
            <p className="text-sm leading-relaxed text-muted">Each task used 100 Duke test slices sampled with seed 42. The editor kept the other acquisition settings, including echo time, at their source values. The paper reports hit rates as point estimates. Lesion-level fidelity remains unverified.</p>
            <ResultTable title="Single-axis edit results" columns={["Measure", "Field strength", "Manufacturer"]} rows={singleAxisRows} highlight={1} />
            <SourceLinks links={[["Field-strength summary", sources.fieldSummary], ["Field-strength slice records", sources.fieldRecords], ["Manufacturer summary", sources.manufacturerSummary], ["Manufacturer slice records", sources.manufacturerRecords]]} />
            <p className="text-sm leading-relaxed text-muted">These files come from <code className="text-ink">{citedRevision.slice(0, 7)}</code>, the GitHub revision cited in the paper.</p>
            <ResultTable title="Figure 2 examples" columns={["Requested edit", "Original predictor outcome", "SSIM", "Target gain"]} rows={[
              ["1.5 T → 3.0 T", "1.5 T → 3.0 T", "0.742", "+1.000"],
              ["Siemens → GE", "Siemens → Siemens", "0.496", "+0.181"],
            ]} />
            <p className="text-sm leading-relaxed text-muted">The field-strength example has a CQS of approximately 0.914 using the paper’s rounded inputs.</p>
            <Link href="/showcase" className="inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-accent hover:underline">Explore saved field-strength edits <ArrowUpRight size={14} aria-hidden /></Link>
          </StudySection>

          <StudySection id="baselines" title="Conventional editing baselines" paper="Table 4">
            {baselineGroups.map(({ axis, rows }) => (
              <div key={axis} className="space-y-2">
                <h3 className="text-base font-semibold">{axis}</h3>
                <ResultTable title={`${axis} baseline comparison`} columns={["Method", "SSIM", "MAD", "Gain", "Predictor hit", "CQS", "CADI"]} rows={rows} highlight={0} />
              </div>
            ))}
            <p className="text-sm leading-relaxed text-muted">All methods use the same source cases within each task. Gaussian noise alone produced a 45% field-strength hit rate under the original predictor. Identity leaves pixels unchanged and has undefined CADI.</p>
            <SourceLinks links={[["Paired baseline records", sources.baselineRecords], ["Baseline runner", sources.baselines]]} />
          </StudySection>

          <StudySection id="sweep" title="Field-strength sensitivity" paper="Table 5">
            <p className="text-sm leading-relaxed text-muted">The sweep evaluated 25 slices. The highlighted settings were also used in the main 100-slice evaluation. The runtimes are from the original sweep.</p>
            <ResultTable title="Reported noise and guidance sweep" columns={["Timestep", "Guidance", "SSIM", "MAD", "Gain", "Predictor hit", "Seconds per slice"]}
              rows={sweep.frames.map(({ t, w, ssim, mad, gain, hits, seconds }) => [String(t), String(w), ssim.toFixed(3), mad.toFixed(3), `+${gain.toFixed(3)}`, `${hits * 100 / sweep.count}%`, seconds.toFixed(1)])}
              highlight={sweep.frames.findIndex(({ t, w }) => t === 100 && w === 3)} />
            <p className="text-sm leading-relaxed text-muted">The seven reported rows match the local sweep archive and MRI One’s published data. The committed sweep export in the research repository contains different values.</p>
            <div className="flex flex-wrap gap-x-5">
              <SourceLinks links={[["Saved sweep data on GitHub", savedSweepOnGithub], ["Sweep runner on GitHub", sources.sweep]]} />
              <Link href="/#strength" className="inline-flex min-h-9 items-center text-sm font-semibold text-accent hover:underline">Open the sweep explorer</Link>
            </div>
          </StudySection>

          <StudySection id="metrics" title="CQS and CADI" paper="Equations 14–15 and Table 6">
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-md border border-hair bg-surface p-4">
                <h3 className="font-semibold">Counterfactual Quality Score (CQS)</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted">CQS averages SSIM, normalised target gain and untargeted prediction stability with equal weights. Each omission below averages the two remaining terms.</p>
              </div>
              <div className="rounded-md border border-hair bg-surface p-4">
                <h3 className="font-semibold">Control Axis Difficulty Index (CADI)</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted">CADI divides the product of the original predictor’s hit rate and mean target gain by mean MAD. The paper uses the archived precision before rounding.</p>
              </div>
            </div>
            <ResultTable title="CQS component ablation" columns={["Axis and method", "Full CQS", "No SSIM", "No gain", "No stability"]} rows={cqsRows} />
            <SourceLinks links={[["Scoring implementation", sources.scorer], ["SSIM implementation", sources.ssim], ["Paired records for identity and CQS", sources.baselineRecords]]} />
          </StudySection>

          <StudySection id="other-results" title="Feature distances, joint edits and segmentation" paper="Sections 4.3, 5.4–5.5 and Table 7">
            <h3 className="text-base font-semibold">Source-to-edit feature distances</h3>
            <p className="text-sm leading-relaxed text-muted">Distances compare each edited set with its own sources in the predictor’s 256-dimensional feature space. The values match the local run summary.</p>
            <ResultTable title="Distances from source features" columns={["Distance", "Field strength", "Manufacturer"]} rows={[
              ["Fréchet distance", "6.363", "34.736"], ["Maximum mean discrepancy (MMD)", "0.0730", "0.0792"],
            ]} />
            <SourceLinks links={[["Feature-distance runner on GitHub", sources.featureDistance]]} />

            <h3 className="text-base font-semibold">Joint manufacturer and field-strength edits</h3>
            <p className="text-sm leading-relaxed text-muted">One reverse sequence targeted both labels on 50 slices at timestep 300 and guidance 5. The local joint-edit records yield 23 hits on both labels, and mean source-to-edit SSIM was 0.414. CQS is undefined because both categorical settings were edited.</p>
            <ResultTable title="Joint edit results" columns={["Target", "Original predictor hit", "Mean gain"]} rows={[
              ["Manufacturer", "56%", "0.579"], ["Field strength", "90%", "0.889"], ["Both targets", "46%", "—"],
            ]} />
            <SourceLinks links={[["Joint-edit runner on GitHub", sources.joint]]} />

            <h3 className="text-base font-semibold">Exploratory downstream segmentation</h3>
            <p className="text-sm leading-relaxed text-muted">Mean Dice on foreground test slices, checked against the local segmentation report. The pilot used masks derived from bounding boxes and small, unequal test sets.</p>
            <ResultTable title="Downstream segmentation pilot" columns={["Test manufacturer", "Foreground slices", "Without augmentation", "With augmentation"]} rows={[
              ["GE", "46", "0.000", "0.035"], ["Siemens", "16", "0.000", "0.000"],
            ]} />
            <SourceLinks links={[["Residual U-Net", sources.segmentationModel], ["Training script", sources.segmentationTraining], ["Evaluation script", sources.segmentationEvaluation], ["Archived segmentation weights", sources.segmentationWeights]]} />
            <details className="text-sm leading-relaxed text-muted">
              <summary className="min-h-9 py-2 font-semibold text-accent">Local run evidence</summary>
              <p>GitHub provides the runners for these results. The matching records are in the local Counterfactual MRI Generation archive.</p>
              <ul className="mt-2 space-y-2">
                <li>Feature distances <code className="block break-all text-ink">reports/phase12/fid_mmd/fid_mmd_results.json</code></li>
                <li>Joint edits <code className="block break-all text-ink">reports/multiaxis/mfg_plus_fs/mfg_plus_fs_results.csv</code></li>
                <li>Segmentation <code className="block break-all text-ink">reports/segmentation/segmentation_summary.json</code></li>
              </ul>
            </details>
          </StudySection>

          <StudySection id="models" title="Models, weights and Duke cohort" paper="Sections 3.2–3.3, 4.1–4.2 and Tables 1–2">
            <p className="rounded-md border border-hair bg-surface p-4 text-sm leading-relaxed text-muted">The paper verifies the edit settings and identifies the historical configuration defaults. The exact checkpoint identifiers and complete training settings for those runs remain unverified. The links below open the weights available in the repository.</p>
            <ResultTable title="Historical model settings" columns={["Setting", "Conditional diffusion U-Net", "Original acquisition predictor"]} rows={[
              ["Training epochs", "10", "30"], ["Batch size", "4", "32"], ["Learning rate", "10⁻⁴", "3 × 10⁻⁴"],
              ["U-Net channels", "64, 128, 256", "—"], ["Timestep and condition widths", "128 each", "—"],
              ["Condition dropout probability", "0.10", "—"], ["Variance schedule", "1,000 linear steps, 10⁻⁴ to 0.02", "—"],
              ["Predictor parameter count", "—", "About 455,000"], ["Predictor feature width", "—", "256"],
              ["Echo-time loss weight", "—", "0.5"],
            ]} />
            <h3 className="text-base font-semibold">Conditional denoiser</h3>
            <SourceLinks links={[["Model code", sources.diffModel], ["Configuration", sources.diffConfig], ["Training script", sources.diffTraining], ["Archived diffusion weights (latest.pt)", sources.diffWeights]]} />
            <h3 className="text-base font-semibold">Original acquisition predictor</h3>
            <p className="text-sm leading-relaxed text-muted">On 934 acquired test slices, accuracy was 99.6% for field strength and above 99% for manufacturer. Normalised echo-time mean absolute error was 0.055.</p>
            <SourceLinks links={[["Model code", sources.predictorModel], ["Configuration", sources.predictorConfig], ["Training script", sources.predictorTraining], ["Training summary", sources.predictorSummary], ["Archived predictor weights (best.pt)", sources.predictorWeights], ["Test metrics", sources.predictorMetrics], ["Test predictions", sources.predictorPredictions]]} />
            <h3 className="text-base font-semibold">Duke axial pre-contrast T1 slices</h3>
            <p className="text-sm leading-relaxed text-muted">6,355 slices from 103 patients. Images were resized to 128 × 128 and normalised to [0, 1] after clipping at the 1st and 99th percentiles. Echo time was min–max scaled to [0, 1] for conditioning.</p>
            <ResultTable title="Duke acquisition variables and patient-level split" columns={["Measure", "Slices or range"]} rows={[
              ["GE Medical Systems", "4,837"], ["Siemens", "1,518"], ["1.5 T", "3,399"], ["3.0 T", "2,956"],
              ["Echo time (conditioning)", "7.88–12.27 ms"], ["Training slices", "4,434"], ["Validation slices", "987"], ["Test slices", "934"],
            ]} />
            <SourceLinks links={[["Split sanity report", sources.splitReport], ["Preprocessing code", sources.preprocessing], ["Duke collection at TCIA", "https://doi.org/10.7937/TCIA.e3sv-re93"]]} />
          </StudySection>

          <StudySection id="run" title="Run the editor locally" paper="Algorithm 1 and historical evaluation code">
            <p className="text-sm leading-relaxed text-muted">Run from a checkout of Counterfactual MRI Generation with its dependencies, processed Duke test manifest, label maps and weights. Use a new output directory for each attempt. The commands use the paper’s single-axis edit settings with the repository defaults for the input files.</p>
            <SourceLinks links={[["Requirements", sources.requirements], ["Editor code", sources.editor], ["Evaluation runner", sources.evaluation]]} />
            <pre tabIndex={0} aria-label="Single-axis evaluation commands" className="overflow-auto rounded-md border border-hair bg-dark p-4 font-mono text-xs leading-relaxed text-white">
              <code>{[
                "python scripts/run_phase12_evaluation.py --control field_strength --n_examples 100 --seed 42 --edit_timestep 100 --guidance_scale 3.0 --output_dir reports/replay_field_strength --no_panels",
                "python scripts/run_phase12_evaluation.py --control manufacturer --n_examples 100 --seed 42 --edit_timestep 300 --guidance_scale 5.0 --output_dir reports/replay_manufacturer --no_panels",
              ].join("\n\n")}</code>
            </pre>
            <p className="text-sm leading-relaxed text-muted">To check the paper’s aggregates on a CPU, use the saved per-slice CSVs above. Average the hit indicators, gains, SSIM and MAD by task and method, then apply the CQS and CADI formulas. Exact generation replay depends on recovering the original inputs and weights.</p>
          </StudySection>
        </div>
      </div>
    </Frame>
  );
}
