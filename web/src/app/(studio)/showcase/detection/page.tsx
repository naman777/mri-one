"use client";

import { ScanSearch, Wand2, Cpu, Scale, CircleDashed } from "lucide-react";
import { api, type Dataset, type Job, type JobItem, useLoad, fmtSource, fmtTarget } from "@/lib/api";
import { Badge, Card, Frame, MriImage, Notice, PageHeader } from "@/components/ui";

const STEPS = [
  { icon: ScanSearch, title: "Original MRI", text: "A compatible case with a verified answer." },
  { icon: Wand2, title: "MRI-one edit", text: "Request the scanner setting the detector expects." },
  { icon: Cpu, title: "Same detector", text: "Same weights, input steps and threshold on both." },
  { icon: Scale, title: "Compare", text: "Check both predictions against the known answer." },
];

const ARMS = [
  ["Original", "Run the frozen detector on the incoming scans."],
  ["Simple edit", "Compare against a brightness match."],
  ["Same-setting replay", "Keep the original setting and use the same noise seed."],
  ["Target edit", "Run the detector on the requested scanner edit."],
];

export default function DetectionDemo() {
  const { data } = useLoad(async () => {
    const ds = (await api<{ items: Dataset[] }>("/datasets?limit=100")).items.find((d) => d.sample);
    if (!ds) return null;
    const job = (await api<{ items: Job[] }>(`/jobs?dataset_id=${ds.id}&status=succeeded&limit=5`)).items.find((j) => j.mode === "batch");
    if (!job) return null;
    const item = (await api<{ items: JobItem[] }>(`/jobs/${job.id}/items?status=edited&limit=1`)).items[0];
    return item ? { job, item } : null;
  }, []);

  return (
    <Frame crumbs={[{ label: "Showcase" }, { label: "Detection demo" }]} badge={<Badge tone="pending">Proposed screen · results pending</Badge>}>
      <PageHeader eyebrow="Showcase" title="Same detector, two inputs"
        subtitle="Run one frozen cancer detector on the original MRI and on the MRI-one edit, with the known answer visible. This screen is ready; the detector study it needs has not been run, so no detection results are shown." />
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map(({ icon: Icon, title, text }, i) => (
          <div key={title} className="rounded-lg border border-hair bg-surface p-4">
            <div className="flex items-center gap-2"><span className="flex h-7 w-7 items-center justify-center rounded bg-mint text-accent"><Icon className="h-4 w-4" /></span><span className="eyebrow text-muted">Step {i + 1}</span></div>
            <div className="mt-2 font-semibold">{title}</div>
            <p className="text-sm text-muted">{text}</p>
          </div>
        ))}
      </div>

      <Card dark>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="eyebrow text-bright">MRI-one / Detection demo</div>
          <Badge tone="pending">Images from the saved Duke scanner-edit run</Badge>
        </div>
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="grid grid-cols-2 gap-1 rounded-md bg-black p-1">
            {data ? (
              <>
                <MriImage src={`/api/v1/jobs/${data.job.id}/items/${data.item.id}/artifacts/original_png`} label={`Original · ${fmtSource(data.item.source)}`} />
                <MriImage src={`/api/v1/jobs/${data.job.id}/items/${data.item.id}/artifacts/edited_png`} label={`Synthetic · ${fmtTarget(data.item.requested_target)} requested`} />
              </>
            ) : (
              <><div className="aspect-square rounded bg-white/10" /><div className="aspect-square rounded bg-white/10" /></>
            )}
          </div>
          <div className="space-y-3">
            <div className="eyebrow text-white/70">Compare to the reference</div>
            {[["Original prediction", "Pending detector run"], ["Edited prediction", "Pending detector run"], ["Known answer", "Needs a verified label or outline"]].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-3 rounded-md border border-white/15 bg-white/5 px-4 py-3">
                <span className="text-sm">{k}</span>
                <span className="flex items-center gap-1.5 text-sm text-white/75"><CircleDashed className="h-4 w-4" /> {v}</span>
              </div>
            ))}
            <p className="text-xs text-white/65">When a verified detector and labels exist, this panel shows the model ID, the score with its fixed threshold (or aligned tumour outlines), the case reference and the MRI-one job ID.</p>
          </div>
        </div>
      </Card>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card title="Prove the improvement first" subtitle="A higher score on one image shows that the model's answer changed. Only a comparison across real patients shows whether detection improved.">
          <ul className="space-y-3 text-sm">
            <li><b>Compatible detector.</b> It must take the same pre-contrast axial T1 slices. A public breast MRI detector (Hirsch et al.) takes three contrast-enhancement volumes, which this editor does not produce.</li>
            <li><b>Correct reference.</b> Verified cancer-present and cancer-absent evidence at the unit the model predicts. The local audit found no matching segmentation references for these slices, and every Duke patient has confirmed cancer, so negatives need careful definition.</li>
            <li><b>Fixed test.</b> Choose the target and threshold on validation data, test on new patients, keep weights, preprocessing and thresholds fixed for all arms.</li>
          </ul>
        </Card>
        <Card title="Four test arms on the same patients">
          <ol className="space-y-2 text-sm">
            {ARMS.map(([t, d], i) => <li key={t} className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-mint text-xs font-bold text-accent">{i + 1}</span><span><b>{t}.</b> {d}</span></li>)}
          </ol>
          <p className="mt-3 text-sm text-muted">Report cancers found and false alarms per scanner group with patient-level intervals (or overlap with expert outlines), including cases that got worse.</p>
        </Card>
      </div>
      <div className="mt-5">
        <Notice tone="pending" title="Evidence today">
          The saved MRI-one evaluation measures how often scanner classifiers see the requested field strength; in the paper the independent judge confirms far fewer field-strength edits than the original predictor. The cancer study is a separate, pending experiment. Until it runs, use the scanner-edit result and the live integration.
        </Notice>
      </div>
    </Frame>
  );
}
