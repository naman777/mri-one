"use client";

import { useMemo, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, Play, X } from "lucide-react";
import Link from "next/link";
import { Card, Frame, Modal, PageHeader, Tabs } from "@/components/ui";
import { CompareSlider } from "@/components/compare-slider";
import { researchSources } from "@/data/revised-paper";
import casesData from "@/data/paper-cases.json";

const cases = casesData;
type Case = typeof cases[number];

function Wipe({ c, mode }: { c: Case; mode: "wipe" | "side" }) {
  if (mode === "side")
    return (
      <div className="grid grid-cols-2 gap-2">
        {[["a", `Source · ${c.source}`], ["b", `MRI-one edit · ${c.target}`]].map(([k, l]) => (
          <figure key={k} className="relative overflow-hidden rounded-xl bg-black ring-1 ring-white/10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={c.images[k as "a" | "b"]} alt={l} className="aspect-square w-full" />
            <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-3 pb-2 pt-8 text-xs font-medium text-white">{l}</figcaption>
          </figure>
        ))}
      </div>
    );
  return <CompareSlider key={c.id} source={c.images.a} edit={c.images.b} diff={c.images.d} ssim={c.images.s} editLabel={`edit · ${c.target}`} />;
}

function PredictorBars({ c }: { c: Case }) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">Original predictor · probability of {c.target}</h3>
      {([["Source", c.predictor.before], ["Edited", c.predictor.after]] as const).map(([label, p]) => (
        <div key={label} className="grid grid-cols-[52px_1fr_52px] items-center gap-2 text-xs text-muted">
          <span>{label}</span>
          <div className="h-1.5 overflow-hidden rounded-full bg-ink/10"><div className="h-full rounded-full bg-bright" style={{ width: `${p * 100}%` }} /></div>
          <span className="text-right font-mono">{(p * 100).toFixed(1)}%</span>
        </div>
      ))}
    </div>
  );
}

function Detail({ c, onClose, onStep }: { c: Case; onClose: () => void; onStep: (d: number) => void }) {
  const [mode, setMode] = useState<"wipe" | "side">("wipe");
  return (
    <Modal label={`Case ${c.id}`} onClose={onClose} onKeyDown={(event) => {
      if (event.key === "ArrowRight") onStep(1);
      if (event.key === "ArrowLeft") onStep(-1);
    }}>
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="eyebrow text-accent">{c.direction}</div>
            <h2 className="mt-1 text-2xl font-bold">Case {c.id}</h2>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => onStep(-1)} className="grid size-11 place-items-center rounded-md border border-hair hover:border-signal" aria-label="Previous case"><ChevronLeft className="h-4 w-4" /></button>
            <button onClick={() => onStep(1)} className="grid size-11 place-items-center rounded-md border border-hair hover:border-signal" aria-label="Next case"><ChevronRight className="h-4 w-4" /></button>
            <button onClick={onClose} className="grid size-11 place-items-center rounded-md border border-hair hover:border-signal" aria-label="Close"><X className="h-4 w-4" /></button>
          </div>
        </div>
        <div className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
          <div>
            <Tabs label="Comparison layout" value={mode} onChange={setMode} options={[{ value: "wipe", label: "Compare" }, { value: "side", label: "Side by side" }]} />
            <div className="mt-3"><Wipe c={c} mode={mode} /></div>
            {mode === "wipe" && <p className="mt-2 text-xs text-muted">Drag across the image to move the divider; switch the right side to a map of what changed.</p>}
          </div>
          <div className="space-y-5">
            <PredictorBars c={c} />
            <Link href="/#live" className="btn-primary flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold">
              <Play className="h-4 w-4" aria-hidden /> Try a live field-strength edit
            </Link>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-hair bg-field p-4 text-sm">
              <div><dt className="text-muted">Patient</dt><dd className="break-all font-mono">{c.patient}</dd></div>
              <div><dt className="text-muted">Test-split row</dt><dd className="font-mono">{c.test_row}</dd></div>
              <div className="col-span-2"><dt className="text-muted">Preset · seed</dt><dd className="font-mono">{c.preset_id} · {c.seed}</dd></div>
              <div><dt className="text-muted">SSIM to source</dt><dd className="font-mono">{c.ssim.toFixed(3)}</dd></div>
              <div className="col-span-2"><dt className="text-muted">Mean absolute change</dt><dd className="font-mono">{c.mean_abs_change.toFixed(4)} (intensity range 0–1)</dd></div>
            </dl>
          </div>
        </div>
    </Modal>
  );
}

export default function ShowcasePage() {
  const directions = useMemo(() => Array.from(new Set(cases.map((c) => c.direction))), []);
  const [filter, setFilter] = useState<string>("all");
  const [open, setOpen] = useState<number | null>(null);
  const shown = filter === "all" ? cases : cases.filter((c) => c.direction === filter);

  return (
    <Frame crumbs={[{ label: "Saved edits" }]}>
      <PageHeader title="Saved edits"
        subtitle="Browse selected field-strength edits from the revised Duke study." />
      <Card className="mb-6" title="How these cases were chosen">
        <p className="text-sm leading-relaxed text-muted">These cases reached the requested field strength according to the original predictor and gained more than 0.5 in target probability. The gallery favours higher source similarity, with up to two slices per patient and a featured example.</p>
        <div className="mt-2 flex flex-wrap gap-x-5 text-sm font-semibold text-accent">
          <Link href="/research#single-axis" className="inline-flex min-h-9 items-center hover:underline">See the study results</Link>
          <a href={researchSources.fieldRecords} className="inline-flex min-h-9 items-center gap-1 hover:underline">Saved field-strength run on GitHub <ArrowUpRight size={14} aria-hidden /></a>
        </div>
      </Card>

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Tabs label="Filter by edit direction" value={filter} onChange={setFilter} options={[{ value: "all", label: `All (${cases.length})` }, ...directions.map((d) => ({ value: d, label: `${d} (${cases.filter((c) => c.direction === d).length})` }))]} />
        <span className="text-xs text-muted">Open a case to compare images and predictor scores.</span>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
        {shown.map((c) => {
          const idx = shown.indexOf(c);
          return (
            <button key={c.id} onClick={() => setOpen(idx)}
              className="group card relative min-w-0 overflow-hidden rounded-lg border border-hair p-1.5 text-left transition-colors hover:border-signal">
              <div className="relative aspect-square overflow-hidden rounded-[4px] bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={c.images.a} alt="" className="absolute inset-0 h-full w-full" loading="lazy" />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={c.images.b} alt="" className="absolute inset-0 h-full w-full opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" loading="lazy" />
                <span className="absolute left-2 top-2 rounded bg-black/80 px-1.5 py-0.5 text-xs text-white transition-opacity group-hover:opacity-0 group-focus-visible:opacity-0">Source</span>
                <span className="absolute left-2 top-2 rounded bg-wash px-1.5 py-0.5 text-xs text-accent opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">Synthetic edit</span>
                <ArrowUpRight size={16} aria-hidden className="absolute right-2 top-2 text-white/90" />
              </div>
              <div className="px-1.5 pb-1 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold">{c.direction}</span>
                  <span className="font-mono text-[11px] text-muted">SSIM {c.ssim.toFixed(2)}</span>
                </div>
                <div className="mt-1.5 font-mono text-[10px] text-muted">{c.patient} · seed {c.seed}</div>
              </div>
            </button>
          );
        })}
      </div>

      {open !== null && (
        <Detail c={shown[open]} onClose={() => setOpen(null)} onStep={(d) => setOpen((o) => (o === null ? o : (o + d + shown.length) % shown.length))} />
      )}
    </Frame>
  );
}
