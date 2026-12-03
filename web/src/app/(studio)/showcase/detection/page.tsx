"use client";

import { useState } from "react";
import { CheckCircle2, Play, XCircle } from "lucide-react";
import { Badge, Card, Frame, LinkButton, Notice, PageHeader, Tabs, Table, Th, Td } from "@/components/ui";
import { CompareSlider } from "@/components/compare-slider";
import demo from "@/data/detection-demo.json";

/*
 * Detection demo: one frozen tumour detector, trained only on 3.0 T scans, is run on a Siemens 1.5 T slice as
 * scanned and on MRI-one's 3.0 T edit of the same slice. Every number and image comes from
 * counterfactual-mri-generation/reports/v32_detection_demo (built by server/scripts/build_detection_demo.py).
 */

type CI = { value: number; ci95: [number, number] };
type ArmStats = { sensitivity: CI; specificity: CI; auc: CI; median_ssim?: number;
  changes_vs_original?: { missed_to_found: number; found_to_missed: number; new_false_alarms: number; false_alarms_removed: number } };
type Group = { slices: number; tumour_slices: number; patients: number; arms: Record<string, ArmStats> };
type Case = (typeof demo.cases)[number];

const THR = demo.detector.threshold;
const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
const ci = (c: CI) => `${pct(c.value)} (${pct(c.ci95[0])}–${pct(c.ci95[1])})`;

const ARM_TEXT: Record<string, [string, string]> = {
  original: ["Original 1.5 T", "As scanned"],
  histmatch: ["Histogram match", "Intensity matched to 3.0 T training scans"],
  replay: ["Same-setting edit", "1.5 T target with the same seed"],
  target: ["Synthetic 3.0 T edit", "MRI One with 3.0 T conditioning"],
};

function ScoreBar({ p, label }: { p: number; label: string }) {
  const hit = p >= THR;
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs">
        <span className="text-muted">{label}</span>
        <span className={`flex items-center gap-1 font-semibold tabular-nums ${hit ? "text-success" : "text-danger"}`}>
          {hit ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
          {hit ? "Tumour flagged" : "Missed"} · {p.toFixed(3)}
        </span>
      </div>
      <div className="relative h-2 rounded-full bg-white/10">
        <div className={`h-2 rounded-full ${hit ? "bg-success" : "bg-danger"}`} style={{ width: `${Math.max(2, p * 100)}%` }} />
        <div className="absolute -top-1 h-4 w-0.5 bg-white" style={{ left: `${THR * 100}%` }} title={`threshold ${THR}`} />
      </div>
    </div>
  );
}

function Slice({ src, heat, c, showBox, showHeat, label }: { src: string; heat: string; c: Case; showBox: boolean; showHeat: boolean; label: string }) {
  return (
    <figure className="relative overflow-hidden rounded-md bg-black">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={label} className="block aspect-square w-full" />
      {showHeat && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={heat} alt="" className="pointer-events-none absolute inset-0 h-full w-full" />
      )}
      {showBox && (
        <div className="pointer-events-none absolute rounded-sm border-2 border-annotation shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
          style={{ left: `${c.box.c0 * 100}%`, top: `${c.box.r0 * 100}%`, width: `${(c.box.c1 - c.box.c0) * 100}%`, height: `${(c.box.r1 - c.box.r0) * 100}%` }} />
      )}
      <figcaption className="absolute left-2 top-2 rounded bg-black/85 px-2 py-1 text-xs font-semibold text-white">{label}</figcaption>
    </figure>
  );
}

function CaseView({ c }: { c: Case }) {
  const [showBox, setShowBox] = useState(true);
  const [showHeat, setShowHeat] = useState(false);
  const toggle = (on: boolean, set: (v: boolean) => void, text: string) => (
    <button type="button" onClick={() => set(!on)} aria-pressed={on}
      className={`min-h-10 rounded-[5px] border px-3 text-xs font-semibold transition-colors ${on ? "border-signal/60 bg-wash text-accent" : "border-hair bg-field text-muted hover:text-ink"}`}>
      {text}
    </button>
  );
  return (
    <Card dark>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">{c.patient.replace("Breast_MRI_", "Duke ")} <span className="ml-1 text-sm font-medium text-muted">{c.id}</span></h2>
        <div className="flex flex-wrap gap-2">
          {toggle(showBox, setShowBox, "Radiologist box")}
          {toggle(showHeat, setShowHeat, "Detector heat map")}
        </div>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(260px,.5fr)]">
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <div className="space-y-3">
            <Slice src={c.images.a} heat={c.images.ha} c={c} showBox={showBox} showHeat={showHeat} label="As scanned · Siemens 1.5 T" />
            <ScoreBar p={c.scores.original} label="Detector on the original" />
          </div>
          <div className="space-y-3">
            <Slice src={c.images.b} heat={c.images.hb} c={c} showBox={showBox} showHeat={showHeat} label="Synthetic edit · 3.0 T requested" />
            <ScoreBar p={c.scores.target} label="Same detector on the edit" />
          </div>
        </div>
        <div className="min-w-0 space-y-3 text-sm">
          <div className="rounded-md border border-white/15 bg-white/5 p-3">
            <div className="font-semibold">Known tumour location</div>
            <p className="text-xs text-white/70">The yellow box maps the Duke radiologist’s annotation to this slice from a patient with biopsy-confirmed cancer.</p>
          </div>
          <div className="rounded-md border border-white/15 bg-white/5 p-3">
            <div className="eyebrow mb-2 text-white/60">Control edits</div>
            <div className="space-y-2">
              <ScoreBar p={c.scores.histmatch} label="Brightness matched to 3.0 T" />
              <ScoreBar p={c.scores.replay} label="MRI-one edit keeping 1.5 T" />
            </div>
          </div>
          <div className="rounded-md border border-white/15 bg-white/5 p-3">
            <div className="eyebrow mb-1 text-white/60">Edit checks</div>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs [&_dd]:break-words">
              <dt className="text-white/60">Image similarity</dt><dd>SSIM {c.ssim.toFixed(2)}</dd>
              <dt className="text-white/60">Reads as 3.0 T</dt><dd>{c.judges_confirm_3t} of 3 independent judges</dd>
              <dt className="text-white/60">Editor</dt><dd className="font-mono">{demo.editor.model.split("@")[0]}</dd>
              <dt className="text-white/60">Preset · seed</dt><dd className="font-mono">{c.preset} · {c.seed}</dd>
              <dt className="text-white/60">Detector</dt><dd className="font-mono">{demo.detector.id}</dd>
            </dl>
          </div>
        </div>
      </div>
      <details className="mt-5 rounded-md border border-white/15 bg-white/5 p-3">
        <summary className="cursor-pointer text-sm font-semibold">What did the edit change? Compare, difference and structure maps</summary>
        <div className="mx-auto mt-3 max-w-[460px]">
          <CompareSlider source={c.images.a} edit={c.images.b} diff={c.images.d} ssim={c.images.s} editLabel="3.0 T edit" />
        </div>
      </details>
    </Card>
  );
}

function CohortTable({ g }: { g: Group }) {
  return (
    <Table>
      <thead><tr><Th>Input to the detector</Th><Th>Tumour slices flagged</Th><Th>Negative slices cleared</Th><Th>AUC</Th><Th>Missed → flagged</Th></tr></thead>
      <tbody>
        {Object.entries(ARM_TEXT).map(([k, [name, hint]]) => {
          const a = g.arms[k];
          const ch = a.changes_vs_original;
          return (
            <tr key={k} className={k === "target" ? "bg-wash/40" : ""}>
              <Td><div className="font-semibold">{name}</div><div className="text-xs text-muted">{hint}</div></Td>
              <Td className="tabular-nums">{ci(a.sensitivity)}</Td>
              <Td className="tabular-nums">{ci(a.specificity)}</Td>
              <Td className="tabular-nums">{a.auc.value.toFixed(2)} ({a.auc.ci95[0].toFixed(2)}–{a.auc.ci95[1].toFixed(2)})</Td>
              <Td className="tabular-nums">{ch ? ch.missed_to_found : "–"}</Td>

            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}

export default function DetectionDemo() {
  const cases = demo.cases as Case[];
  const [sel, setSel] = useState(cases[0]?.id ?? "");
  const [group, setGroup] = useState<"siemens_1.5T" | "all_1.5T">("siemens_1.5T");
  const s = demo.summary as unknown as Record<string, Group> & { reference_test_3T?: never };
  const ref = (demo.summary as unknown as Record<string, { slices: number; patients: number; tumour_slices: number; sensitivity: CI; specificity: CI; auc: CI }>)["reference_test_3.0T"];
  const g = s[group];
  const changes = g.arms.target.changes_vs_original;
  const c = cases.find((x) => x.id === sel);

  return (
    <Frame crumbs={[{ label: "Saved edits", href: "/showcase" }, { label: "Detection demo" }]} badge={<Badge tone="info">Research demo</Badge>}>
      <PageHeader title="Tumour detection showcase"
        subtitle={`Compare a Siemens 1.5 T slice with its synthetic 3.0 T edit. The same frozen ResNet-18 scores both at a fixed threshold of ${THR.toFixed(3)}.`}
        actions={<LinkButton href="/showcase/detection/live" icon={<Play className="h-4 w-4" aria-hidden />}>Run live detection</LinkButton>} />

      <div className="mb-5">
        <Notice tone="info" title={`Why ${THR.toFixed(3)} is fixed`}>
          We chose the cutoff that maximised sensitivity plus specificity (Youden’s J) on a separate set of acquired 3.0 T validation scans.
          We fixed it before scoring any 1.5 T slices and used it for the originals and every edit so each comparison applies the same rule.
          This cutoff is for research use only.
        </Notice>
      </div>

      {cases.length > 1 && (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold">Selected examples</span>
          <Tabs label="Selected example" value={sel} onChange={setSel} options={cases.map((x) => ({ value: x.id, label: x.id }))} />
        </div>
      )}
      {c ? <CaseView c={c} /> : (
        <Notice tone="pending" title="No slice met the demo rule">No Siemens 1.5 T tumour slice was missed on the original and flagged on the 3.0 T edit under the fixed rule below. The cohort numbers are still shown.</Notice>
      )}

      <div className="mt-5">
        <Card title="What changed across the cohort" subtitle="The same detector scored all four inputs. The table shows 95% patient-bootstrap intervals."
          actions={<Tabs label="Evaluation cohort" value={group} onChange={(v) => setGroup(v)} options={[{ value: "siemens_1.5T", label: "Siemens 1.5 T" }, { value: "all_1.5T", label: "All 1.5 T" }]} />}>
          <p className="mb-3 text-sm text-muted">{g.slices} slices ({g.tumour_slices} with tumour) from {g.patients} held-out patients.</p>
          {changes && (
            <dl className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-hair bg-hair lg:grid-cols-4">
              {[
                { label: "Previously missed, now flagged", value: changes.missed_to_found },
                { label: "Previously flagged, now missed", value: changes.found_to_missed },
                { label: "New false alarms", value: changes.new_false_alarms },
                { label: "False alarms removed", value: changes.false_alarms_removed },
              ].map(({ label, value }) => (
                <div key={label} className="bg-field p-3">
                  <dt className="text-xs font-medium text-muted">{label}</dt>
                  <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          <CohortTable g={g} />
        </Card>
      </div>

      <details className="mt-5 rounded-md border border-hair bg-surface p-4 text-sm">
        <summary className="cursor-pointer font-semibold">Case selection and detector details</summary>
        <div className="mt-3 space-y-2 text-muted">
          <p>The selection rule was fixed before scoring 1.5 T slices. A case had to contain a mapped tumour box, be missed on the Siemens 1.5 T original and same-setting edit, and be flagged on the 3.0 T edit with SSIM ≥ 0.60. The first example has the largest score increase among the selected cases. The selection keeps one slice per patient.</p>
          <p>The frozen detector was trained on {demo.detector.train_slices} slices from {demo.detector.train_patients} patients scanned at 3.0 T. Its AUC on the 3.0 T validation scans was {demo.detector.val_auc.toFixed(2)}. On held-out 3.0 T scans, it flagged {ci(ref.sensitivity)} of tumour slices and cleared {ci(ref.specificity)} of negative slices.</p>
          <p>The Grad-CAM heat map shows image regions that contributed to the detector score. Radiologists drew the tumour boxes on the contrast series. The study mapped those boxes to axial T1 slices and excluded slices near the box edges. Intervals use 10,000 patient-level bootstrap resamples.</p>
        </div>
      </details>

      <p className="mt-5 text-xs text-muted">
        MRI slices and mapped tumour boxes are adapted from Saha, A., Harowicz, M. R., Grimm, L. J., Weng, J., Cain, E. H., Kim, C. E., Ghate, S. V., Walsh, R., &amp; Mazurowski, M. A. (2021).
        {" "}<a className="underline" href="https://doi.org/10.7937/TCIA.e3sv-re93">Dynamic contrast-enhanced magnetic resonance images of breast cancer patients with tumor locations</a> [Data set]. The Cancer Imaging Archive.
        {" "}Source material is licensed under <a className="underline" href="https://creativecommons.org/licenses/by-nc/4.0/">CC BY-NC 4.0</a>.
      </p>
    </Frame>
  );
}
