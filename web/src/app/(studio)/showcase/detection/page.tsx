"use client";

import { useState } from "react";
import { ScanSearch, Wand2, Cpu, Scale, CheckCircle2, XCircle, Info } from "lucide-react";
import { Badge, Card, Frame, Notice, PageHeader, Tabs, Table, Th, Td } from "@/components/ui";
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
  original: ["As scanned (1.5 T)", "The slice the hospital has."],
  histmatch: ["Brightness matched", "A simple fix: match the intensity histogram to 3.0 T scans."],
  replay: ["Same-setting replay", "MRI-one edit that keeps 1.5 T, same seed. Tests whether denoising alone helps."],
  target: ["MRI-one 3.0 T edit", "A synthetic edit of the same slice, conditioned on 3.0 T."],
};

const STEPS = [
  { icon: ScanSearch, title: "1.5 T slice with cancer", text: "Siemens 1.5 T scan. A radiologist marked the tumour; the cancer is biopsy-confirmed." },
  { icon: Cpu, title: "Score the original", text: `Apply the frozen 3.0 T detector at its fixed threshold (${THR.toFixed(3)}).` },
  { icon: Wand2, title: "MRI-one: 1.5 T → 3.0 T", text: "Generate a synthetic edit conditioned on the target field strength." },
  { icon: Scale, title: "Score the edit", text: "Apply the same detector weights and threshold to the edited slice." },
];

function ScoreBar({ p, label }: { p: number; label: string }) {
  const hit = p >= THR;
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="text-white/70">{label}</span>
        <span className={`flex items-center gap-1 font-semibold ${hit ? "text-[#7fd6a8]" : "text-[#ff9b8f]"}`}>
          {hit ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
          {hit ? "Tumour flagged" : "Missed"} · {p.toFixed(2)}
        </span>
      </div>
      <div className="relative h-2 rounded-full bg-white/10">
        <div className={`h-2 rounded-full ${hit ? "bg-[#3fb47a]" : "bg-[#e0695c]"}`} style={{ width: `${Math.max(2, p * 100)}%` }} />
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
        <div className="pointer-events-none absolute rounded-sm border-2 border-[#ffd166] shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
          style={{ left: `${c.box.c0 * 100}%`, top: `${c.box.r0 * 100}%`, width: `${(c.box.c1 - c.box.c0) * 100}%`, height: `${(c.box.r1 - c.box.r0) * 100}%` }} />
      )}
      <figcaption className="absolute left-2 top-2 rounded bg-black/60 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-white/85">{label}</figcaption>
    </figure>
  );
}

function CaseView({ c }: { c: Case }) {
  const [showBox, setShowBox] = useState(true);
  const [showHeat, setShowHeat] = useState(false);
  const toggle = (on: boolean, set: (v: boolean) => void, text: string) => (
    <button type="button" onClick={() => set(!on)} aria-pressed={on}
      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${on ? "border-white bg-white text-[#0b2240]" : "border-white/30 text-white/80 hover:border-white/60"}`}>
      {text}
    </button>
  );
  return (
    <Card dark>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="eyebrow text-bright">Case {c.id} · patient {c.patient.replace("Breast_MRI_", "Duke ")}</div>
        <div className="flex flex-wrap gap-2">
          {toggle(showBox, setShowBox, "Radiologist box")}
          {toggle(showHeat, setShowHeat, "Detector heat map")}
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-3">
            <Slice src={c.images.a} heat={c.images.ha} c={c} showBox={showBox} showHeat={showHeat} label="As scanned · Siemens 1.5 T" />
            <ScoreBar p={c.scores.original} label="Detector on the original" />
          </div>
          <div className="space-y-3">
            <Slice src={c.images.b} heat={c.images.hb} c={c} showBox={showBox} showHeat={showHeat} label="MRI-one edit · 3.0 T requested" />
            <ScoreBar p={c.scores.target} label="Same detector on the edit" />
          </div>
        </div>
        <div className="space-y-3 text-sm">
          <div className="rounded-md border border-white/15 bg-white/5 p-3">
            <div className="eyebrow mb-1 text-white/60">Known answer</div>
            <div className="font-semibold">Tumour in this slice</div>
            <p className="text-xs text-white/70">Duke Breast Cancer MRI: biopsy-confirmed invasive cancer; tumour box drawn by radiologists on the contrast series and mapped to this slice by scanner coordinates.</p>
          </div>
          <div className="rounded-md border border-white/15 bg-white/5 p-3">
            <div className="eyebrow mb-2 text-white/60">Did something simpler do it?</div>
            <div className="space-y-2">
              <ScoreBar p={c.scores.histmatch} label="Brightness matched to 3.0 T" />
              <ScoreBar p={c.scores.replay} label="MRI-one edit keeping 1.5 T" />
            </div>
          </div>
          <div className="rounded-md border border-white/15 bg-white/5 p-3">
            <div className="eyebrow mb-1 text-white/60">Edit checks</div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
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
      <thead><tr><Th>Input to the detector</Th><Th>Tumour slices found</Th><Th>Tumour-free slices cleared</Th><Th>AUC</Th><Th>Missed → found</Th><Th>Found → missed</Th><Th>New false alarms</Th></tr></thead>
      <tbody>
        {Object.entries(ARM_TEXT).map(([k, [name, hint]]) => {
          const a = g.arms[k];
          const ch = a.changes_vs_original;
          return (
            <tr key={k} className={k === "target" ? "bg-mint/40" : ""}>
              <Td><div className="font-semibold">{name}</div><div className="text-xs text-muted">{hint}</div></Td>
              <Td className="tabular-nums">{ci(a.sensitivity)}</Td>
              <Td className="tabular-nums">{ci(a.specificity)}</Td>
              <Td className="tabular-nums">{a.auc.value.toFixed(2)} ({a.auc.ci95[0].toFixed(2)}–{a.auc.ci95[1].toFixed(2)})</Td>
              <Td className="tabular-nums">{ch ? ch.missed_to_found : "–"}</Td>
              <Td className="tabular-nums">{ch ? ch.found_to_missed : "–"}</Td>
              <Td className="tabular-nums">{ch ? ch.new_false_alarms : "–"}</Td>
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
  const c = cases.find((x) => x.id === sel);

  return (
    <Frame crumbs={[{ label: "Showcase" }, { label: "Detection demo" }]} badge={<Badge tone="ok">Real run · frozen detector</Badge>}>
      <PageHeader eyebrow="Showcase" title={cases.length ? "Tumour slices flagged after a synthetic 3.0 T edit" : "Same detector, 1.5 T scan and 3.0 T edit"}
        subtitle="A tumour detector trained only on 3.0 T scans is run on a Siemens 1.5 T slice as scanned and on MRI-one's 3.0 T edit of the same slice. The weights and threshold never change." />

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map(({ icon: Icon, title, text }, i) => (
          <div key={title} className="rounded-lg border border-hair bg-surface p-4">
            <div className="flex items-center gap-2"><span className="flex h-7 w-7 items-center justify-center rounded bg-mint text-accent"><Icon className="h-4 w-4" /></span><span className="eyebrow text-muted">Step {i + 1}</span></div>
            <div className="mt-2 font-semibold">{title}</div>
            <p className="text-sm text-muted">{text}</p>
          </div>
        ))}
      </div>

      {cases.length > 1 && (
        <div className="mb-3"><Tabs value={sel} onChange={setSel} options={cases.map((x) => ({ value: x.id, label: x.id }))} /></div>
      )}
      {c ? <CaseView c={c} /> : (
        <Notice tone="pending" title="No slice met the demo rule">No Siemens 1.5 T tumour slice was missed on the original and flagged on the 3.0 T edit under the fixed rule below. The cohort numbers are still shown.</Notice>
      )}

      <Notice tone="info" icon={<Info className="h-4 w-4" />} title="How this case was picked">
        Rule fixed before any 1.5 T score was seen: Siemens 1.5 T slice inside the radiologist box; detector misses the original and flags the 3.0 T edit;
        the edit that keeps 1.5 T does not flag it; SSIM ≥ 0.60; one slice per patient. {cases.length} slice{cases.length === 1 ? " was" : "s were"} selected,
        out of {s["siemens_1.5T"].tumour_slices} Siemens 1.5 T tumour slices from {s["siemens_1.5T"].patients} held-out patients. A single case shows that the detector&apos;s answer changed; the table below shows how often that happens.
      </Notice>

      <div className="mt-5">
        <Card title="Across all held-out 1.5 T slices" subtitle={`Same detector and threshold (${THR}) on every slice of patients it never saw. 95% intervals from 10,000 patient-level bootstrap resamples.`}
          actions={<Tabs value={group} onChange={(v) => setGroup(v)} options={[{ value: "siemens_1.5T", label: "Siemens 1.5 T" }, { value: "all_1.5T", label: "All 1.5 T" }]} />}>
          <p className="mb-3 text-sm text-muted">{g.slices} slices ({g.tumour_slices} with tumour) from {g.patients} patients.
            For reference, on 3.0 T test slices (its own setting) the detector finds {ci(ref.sensitivity)} of tumour slices and clears {ci(ref.specificity)} of tumour-free ones ({ref.patients} patients).</p>
          <CohortTable g={g} />
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card title="The detector">
          <ul className="space-y-2 text-sm">
            <li><b>Task:</b> does this axial T1 slice contain the tumour? (slice-level ResNet-18)</li>
            <li><b>Trained on:</b> {demo.detector.train_slices} slices from {demo.detector.train_patients} patients, all 3.0 T. It stands in for a site model built on one scanner setting.</li>
            <li><b>Threshold:</b> {THR}, chosen on 3.0 T validation patients (Youden&apos;s J; validation AUC {demo.detector.val_auc.toFixed(2)}) and never changed afterwards.</li>
            <li><b>Heat map:</b> Grad-CAM of the tumour score. It shows where the detector&apos;s evidence sits, not a segmentation.</li>
          </ul>
        </Card>
        <Card title="How to interpret the results">
          <ul className="space-y-2 text-sm">
            <li>The comparison measures how the edit changes one frozen detector&apos;s decisions. Use the cohort table to compare gains, missed tumour slices and new false alarms.</li>
            <li>This research demo uses synthetic edits and {s["all_1.5T"].patients} held-out patients. The intervals reflect uncertainty in this cohort.</li>
            <li>Tumour labels come from radiologist boxes drawn on the contrast series, mapped to axial T1; slices near the box edge are left out.</li>
          </ul>
        </Card>
      </div>

      <p className="mt-5 text-xs text-muted">
        MRI slices and mapped tumour boxes are adapted from Saha, A., Harowicz, M. R., Grimm, L. J., Weng, J., Cain, E. H., Kim, C. E., Ghate, S. V., Walsh, R., &amp; Mazurowski, M. A. (2021).
        {" "}<a className="underline" href="https://doi.org/10.7937/TCIA.e3sv-re93">Dynamic contrast-enhanced magnetic resonance images of breast cancer patients with tumor locations</a> [Data set]. The Cancer Imaging Archive.
        {" "}Source material is licensed under <a className="underline" href="https://creativecommons.org/licenses/by-nc/4.0/">CC BY-NC 4.0</a>.
      </p>
    </Frame>
  );
}
