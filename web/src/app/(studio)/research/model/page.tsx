import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { Frame, PageHeader } from "@/components/ui";
import { ModelExplorer } from "@/components/research/model-explorer";
import checkpoint from "@/data/epoch-110-ema.json";

export const metadata: Metadata = {
  title: "Model explorer",
  description: "Explore the epoch-110 EMA diffusion editor, its checkpoint weights and the DDPM noise schedule used in MRI One.",
};

const research = "https://github.com/naman777/counterfactual-mri-generation/blob/3e961527d34e41e9d7e96f7ba32a81db72869c4d";
const protocol = `${research}/reports/v22_duke_replication/replication_20261118_02`;
const sources = [
  ["MRI One serving code", "https://github.com/naman777/mri-one/blob/399845258c684c26d71f9f6de8e82cbe7391e24e/server/mrione/engine.py"],
  ["U-Net architecture", `${research}/src/models/diffusion_unet.py`],
  ["Variance configuration", `${research}/configs/diffusion.yaml`],
  ["Recorded checkpoint checksum", `${protocol}/protocol.json`],
  ["Saved run receipt", `${protocol}/epoch110_field_strength/complete.json`],
];

export default function ModelPage() {
  return (
    <Frame crumbs={[{ label: "Research results", href: "/research" }, { label: "Model explorer" }]}>
      <div className="mx-auto max-w-6xl">
        <PageHeader title="Inside the diffusion editor"
          subtitle="Follow the U-Net, inspect weights from the serving checkpoint and move through the noise schedule."
          actions={<Link href="/#live" className="landing-button landing-button-quiet bg-surface">Try a live edit <ArrowRight size={16} aria-hidden /></Link>} />

        <dl className="mb-4 flex flex-wrap items-baseline gap-x-6 gap-y-2 text-sm">
          <div className="flex items-baseline gap-2"><dt className="text-muted">Checkpoint</dt><dd className="font-semibold">Epoch {checkpoint.epoch} EMA</dd></div>
          <div className="flex items-baseline gap-2"><dt className="text-muted">Input</dt><dd className="font-semibold">{checkpoint.imageSize} × {checkpoint.imageSize} axial T1 slice</dd></div>
          <div className="flex items-baseline gap-2"><dt className="text-muted">SHA-256 prefix</dt><dd className="font-mono text-xs">{checkpoint.sha256.slice(0, 12)}</dd></div>
        </dl>

        <ModelExplorer />

        <section className="mt-7 border-t border-hair pt-5" aria-labelledby="model-sources">
          <h2 id="model-sources" className="text-xl font-semibold">Checkpoint evidence</h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">The weight tiles come from the checkpoint whose checksum matches the serving model. The sphere illustrates feature flow. The archived experiments used for the revised paper are documented on the research results page.</p>
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm font-semibold text-accent">
            {sources.map(([label, href]) => <li key={label}><a href={href} className="inline-flex min-h-10 items-center gap-1 hover:underline">{label} <ArrowUpRight size={14} aria-hidden /></a></li>)}
          </ul>
          <details className="mt-2 text-sm text-muted">
            <summary className="min-h-9 py-2 font-semibold text-accent">Checkpoint file and full checksum</summary>
            <p className="mt-1 break-all font-mono text-xs">{checkpoint.checkpoint}</p>
            <p className="mt-1 break-all font-mono text-xs">{checkpoint.sha256}</p>
          </details>
        </section>
      </div>
    </Frame>
  );
}
