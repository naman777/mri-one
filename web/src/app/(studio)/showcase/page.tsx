"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Info, Sparkles, X } from "lucide-react";
import { Badge, Card, Frame, PageHeader, Tabs, cx } from "@/components/ui";
import summaryData from "@/data/showcase-summary.json";
import casesData from "@/data/showcase-cases.json";

type Reader = { id: string; name: string; independent: boolean; before: number; after: number };
type Case = {
  id: string; axis: string; direction: string; label: string; source: string; target: string; patient: string;
  test_row: number; seed: number; preset_id: string; ssim: number; mean_abs_change: number; readers: Reader[];
  images: { a: string; b: string; d: string };
};
type Rate = { rate: number; k: number; n: number; ci_patient: number[] };
type Summary = {
  ready: boolean; slices?: number; patients?: number; model_version?: string; selection_rule?: string;
  axes?: Record<string, { n: number; original_cnn: Rate; independent_majority: Rate; ssim_median: number }>;
  directions?: Record<string, { n: number; passing_rule: number }>;
};

const summary = summaryData as unknown as Summary;
const cases = casesData as unknown as Case[];
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

function Wipe({ c, mode }: { c: Case; mode: "wipe" | "side" | "diff" }) {
  const [pos, setPos] = useState(50);
  if (mode === "side")
    return (
      <div className="grid grid-cols-2 gap-2">
        {[["a", `Source · ${c.source}`], ["b", `MRI-one edit · ${c.label}`]].map(([k, l]) => (
          <figure key={k} className="relative overflow-hidden rounded-xl bg-black ring-1 ring-white/10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={c.images[k as "a" | "b"]} alt={l} className="aspect-square w-full" />
            <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-3 pb-2 pt-8 text-xs font-medium text-white">{l}</figcaption>
          </figure>
        ))}
      </div>
    );
  if (mode === "diff")
    return (
      <div className="grid grid-cols-2 gap-2">
        <figure className="relative overflow-hidden rounded-xl bg-black ring-1 ring-white/10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={c.images.b} alt="Edit" className="aspect-square w-full" />
          <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-3 pb-2 pt-8 text-xs text-white">Edit</figcaption>
        </figure>
        <figure className="relative overflow-hidden rounded-xl bg-black ring-1 ring-white/10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={c.images.d} alt="Signed difference" className="aspect-square w-full [image-rendering:pixelated]" />
          <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-3 pb-2 pt-8 text-xs text-white">
            Difference: red brighter after the edit, blue darker
          </figcaption>
        </figure>
      </div>
    );
  return (
    <div className="relative aspect-square select-none overflow-hidden rounded-xl bg-black ring-1 ring-white/10">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={c.images.a} alt={`Source ${c.source}`} className="absolute inset-0 h-full w-full" draggable={false} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={c.images.b} alt={`Edit ${c.label}`} className="absolute inset-0 h-full w-full" style={{ clipPath: `inset(0 0 0 ${pos}%)` }} draggable={false} />
      <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-bright shadow-[0_0_18px_2px_rgba(111,240,185,0.8)]" style={{ left: `${pos}%` }} />
      <span className="absolute left-3 top-3 rounded bg-black/70 px-2 py-1 font-mono text-[11px] text-white/85">source · {c.source}</span>
      <span className="absolute right-3 top-3 rounded bg-mint/90 px-2 py-1 font-mono text-[11px] text-accent">edit · {c.label}</span>
      <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))}
        aria-label="Wipe between source and edit" className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0" />
    </div>
  );
}

function ReaderBars({ readers }: { readers: Reader[] }) {
  return (
    <div className="space-y-3">
      {readers.map((r) => (
        <div key={r.id}>
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">{r.name}</span>
            <Badge tone={r.independent ? "ok" : "neutral"}>{r.independent ? "independent" : "tuned with editor"}</Badge>
          </div>
          <div className="mt-1.5 grid grid-cols-[52px_1fr_44px] items-center gap-2 font-mono text-[11px] text-muted">
            <span>before</span>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full rounded-full bg-white/35" style={{ width: `${r.before * 100}%` }} /></div>
            <span className="text-right">{r.before.toFixed(2)}</span>
            <span>after</span>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full rounded-full bg-gradient-to-r from-green to-bright shadow-[0_0_10px_rgba(111,240,185,0.6)]" style={{ width: `${r.after * 100}%` }} /></div>
            <span className="text-right text-accent">{r.after.toFixed(2)}</span>
          </div>
        </div>
      ))}
      <p className="text-xs leading-relaxed text-muted">Probability that the slice shows the requested setting, from each reader, on the source and on the edit.</p>
    </div>
  );
}

function Detail({ c, onClose, onStep }: { c: Case; onClose: () => void; onStep: (d: number) => void }) {
  const [mode, setMode] = useState<"wipe" | "side" | "diff">("wipe");
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") onStep(1);
      if (e.key === "ArrowLeft") onStep(-1);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose, onStep]);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);
  // Portal to <body>: an animated (transformed) ancestor would otherwise make "fixed" relative to the page.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md md:p-8" role="dialog" aria-modal aria-label={`Case ${c.id}`} onClick={onClose}>
      <div className="rise relative max-h-full w-full max-w-[1100px] overflow-y-auto rounded-2xl border border-green/20 bg-raised p-5 shadow-[0_40px_120px_-20px_rgba(0,0,0,0.9)] md:p-7" onClick={(e) => e.stopPropagation()}>
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="eyebrow text-accent">{c.axis === "field_strength" ? "Field strength" : "Manufacturer"} · {c.direction}</div>
            <h2 className="mt-1 text-2xl font-bold">Case {c.id}</h2>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => onStep(-1)} className="rounded-lg border border-hair p-2 hover:border-green/40" aria-label="Previous case"><ChevronLeft className="h-4 w-4" /></button>
            <button onClick={() => onStep(1)} className="rounded-lg border border-hair p-2 hover:border-green/40" aria-label="Next case"><ChevronRight className="h-4 w-4" /></button>
            <button onClick={onClose} className="rounded-lg border border-hair p-2 hover:border-green/40" aria-label="Close"><X className="h-4 w-4" /></button>
          </div>
        </div>
        <div className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
          <div>
            <Tabs value={mode} onChange={setMode} options={[{ value: "wipe", label: "Wipe" }, { value: "side", label: "Side by side" }, { value: "diff", label: "Difference" }]} />
            <div className="mt-3"><Wipe c={c} mode={mode} /></div>
            {mode === "wipe" && <p className="mt-2 text-xs text-muted">Drag across the image to move the divider.</p>}
          </div>
          <div className="space-y-5">
            <ReaderBars readers={c.readers} />
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-hair bg-white/[0.02] p-4 text-sm">
              <div><dt className="text-muted">Patient</dt><dd className="font-mono">{c.patient}</dd></div>
              <div><dt className="text-muted">Test-split row</dt><dd className="font-mono">{c.test_row}</dd></div>
              <div className="col-span-2"><dt className="text-muted">Preset · seed</dt><dd className="font-mono">{c.preset_id} · {c.seed}</dd></div>
              <div><dt className="text-muted">SSIM to source</dt><dd className="font-mono">{c.ssim.toFixed(3)}</dd></div>
              <div className="col-span-2"><dt className="text-muted">Mean absolute change</dt><dd className="font-mono">{c.mean_abs_change.toFixed(4)} (intensity range 0–1)</dd></div>
            </dl>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default function ShowcasePage() {
  const directions = useMemo(() => Array.from(new Set(cases.map((c) => c.direction))), []);
  const [filter, setFilter] = useState<string>("all");
  const [open, setOpen] = useState<number | null>(null);
  const shown = filter === "all" ? cases : cases.filter((c) => c.direction === filter);

  return (
    <Frame crumbs={[{ label: "Best cases" }]}>
      <PageHeader eyebrow="Curated from the Duke test split" title={<>Best cases</>}
        subtitle="Edits that every reader, including the three independent judges, reads as the requested scanner setting. These are the strongest results, not typical ones: the overall rates are beside them." />

      {summary.ready && summary.axes ? (
        <div className="mb-8 grid gap-4 md:grid-cols-2 2xl:grid-cols-[1fr_1fr_1.2fr]">
          {(["field_strength", "manufacturer"] as const).filter((a) => summary.axes?.[a]).map((a) => {
            const s = summary.axes![a];
            return (
              <Card key={a} dark>
                <div className="eyebrow text-accent">{a === "field_strength" ? "Field strength" : "Manufacturer"} · all {s.n} test slices</div>
                <div className="mt-4 grid grid-cols-2 gap-4">
                  <div>
                    <div className="text-3xl font-bold">{pct(s.original_cnn.rate)}</div>
                    <div className="mt-1 text-xs text-white/65">original predictor</div>
                    <div className="font-mono text-[11px] text-white/45">CI {pct(s.original_cnn.ci_patient[0])}–{pct(s.original_cnn.ci_patient[1])}</div>
                  </div>
                  <div>
                    <div className="text-3xl font-bold text-gradient">{pct(s.independent_majority.rate)}</div>
                    <div className="mt-1 text-xs text-white/65">independent judges, 2 of 3</div>
                    <div className="font-mono text-[11px] text-white/45">CI {pct(s.independent_majority.ci_patient[0])}–{pct(s.independent_majority.ci_patient[1])}</div>
                  </div>
                </div>
              </Card>
            );
          })}
          <Card className="md:col-span-2 2xl:col-span-1">
            <div className="flex gap-3">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
              <div className="text-sm leading-relaxed">
                <div className="font-semibold">How these were chosen</div>
                <p className="mt-1 text-muted">{summary.selection_rule}</p>
                <p className="mt-2 text-muted">
                  {Object.entries(summary.directions ?? {}).map(([d, v]) => `${d}: ${v.passing_rule} of ${v.n} pass`).join(" · ")}.
                  Intervals are 95% patient-clustered bootstrap intervals over {summary.patients} test patients.
                </p>
                {summary.axes.field_strength && summary.axes.manufacturer && (
                  <p className="mt-2 text-muted">
                    Median SSIM to the source is {summary.axes.field_strength.ssim_median.toFixed(2)} for field-strength edits and{" "}
                    {summary.axes.manufacturer.ssim_median.toFixed(2)} for manufacturer edits: manufacturer edits change much more of the
                    slice, and the original predictor accepts only {pct(summary.axes.manufacturer.original_cnn.rate)} of them. Treat them as weaker evidence.
                  </p>
                )}
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={filter} onChange={setFilter} options={[{ value: "all", label: `All (${cases.length})` }, ...directions.map((d) => ({ value: d, label: `${d} (${cases.filter((c) => c.direction === d).length})` }))]} />
        <span className="flex items-center gap-1.5 text-xs text-muted"><Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden /> Hover a card to see the edit; click for readers and details.</span>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
        {shown.map((c) => {
          const idx = cases.indexOf(c);
          const ind = c.readers.filter((r) => r.independent);
          return (
            <button key={c.id} onClick={() => setOpen(idx)}
              className="group card relative overflow-hidden rounded-2xl border border-hair p-2 text-left transition duration-300 hover:-translate-y-1 hover:border-green/40 hover:shadow-[0_20px_50px_-20px_rgba(47,213,159,0.45)]">
              <div className="relative aspect-square overflow-hidden rounded-xl bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={c.images.a} alt="" className="absolute inset-0 h-full w-full transition duration-700 group-hover:scale-[1.03]" loading="lazy" />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={c.images.b} alt="" className="absolute inset-0 h-full w-full opacity-0 transition duration-700 group-hover:scale-[1.03] group-hover:opacity-100" loading="lazy" />
                <span className="absolute left-2 top-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[10px] text-white/80 transition group-hover:opacity-0">source</span>
                <span className="absolute left-2 top-2 rounded bg-mint/90 px-1.5 py-0.5 font-mono text-[10px] text-accent opacity-0 transition group-hover:opacity-100">edit</span>
              </div>
              <div className="px-1.5 pb-1 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold">{c.direction}</span>
                  <span className="font-mono text-[11px] text-muted">SSIM {c.ssim.toFixed(2)}</span>
                </div>
                <div className="mt-2 flex gap-1" aria-label="Independent judges after the edit">
                  {ind.map((r) => (
                    <span key={r.id} className={cx("h-1.5 flex-1 rounded-full", r.after >= .5 ? "bg-bright shadow-[0_0_8px_rgba(111,240,185,0.7)]" : "bg-white/10")} />
                  ))}
                </div>
                <div className="mt-1.5 font-mono text-[10px] text-muted">{c.patient} · seed {c.seed}</div>
              </div>
            </button>
          );
        })}
      </div>

      {open !== null && (
        <Detail c={cases[open]} onClose={() => setOpen(null)} onStep={(d) => setOpen((o) => (o === null ? o : (o + d + cases.length) % cases.length))} />
      )}
    </Frame>
  );
}
