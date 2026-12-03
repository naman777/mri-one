"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Cpu, Play, RotateCcw, Shuffle, Zap } from "lucide-react";
import casesData from "@/data/showcase-cases.json";
import { CompareSlider } from "@/components/compare-slider";

type Case = { id: string; axis: string; direction: string; label: string; source: string; target: string; seed: number; images: { a: string; b: string } };
type Verdict = { reader_id: string; reader_name: string; independent: boolean; source_score: number; edited_score: number; agrees: boolean };
type Result = {
  case_id: string; seed: number; preset_id: string; timestep: number; guidance: number; backend: string; elapsed_s: number;
  ran_at: string; model_version: string; cached: boolean; metrics: { ssim: number; mean_abs_change: number }; readers: Verdict[];
  images: { source: string; edited: string; diff: string; ssim: string };
  forward: string[]; reverse: { t: number; x: string; x0: string }[];
};
type Frame = { img: string; x0?: string; t: number; phase: "source" | "noise" | "denoise" | "edit"; ms: number };

const CASES = casesData as unknown as Case[];
const BACKEND: Record<string, string> = { modal_gpu: "Modal GPU (T4)", local_gpu: "local GPU", cpu: "CPU" };

function frames(r: Result): Frame[] {
  const T = r.timestep;
  const fwdT = r.forward.map((_, i) => Math.round(((i + 1) * T) / r.forward.length));
  return [
    { img: r.images.source, t: 0, phase: "source", ms: 900 },
    ...r.forward.map((img, i) => ({ img, t: fwdT[i], phase: "noise" as const, ms: 120 })),
    ...r.reverse.map((f) => ({ img: f.x, x0: f.x0, t: f.t, phase: "denoise" as const, ms: 130 })),
    { img: r.images.edited, x0: r.images.edited, t: 0, phase: "edit", ms: 600 },
  ];
}

/** Calls back with the seconds elapsed, ten times a second; returns a stop function. */
function startClock(cb: (s: number) => void) {
  const t0 = performance.now();
  const id = window.setInterval(() => cb((performance.now() - t0) / 1000), 100);
  return () => window.clearInterval(id);
}

function phaseText(f: Frame, target: string) {
  if (f.phase === "source") return "Source slice";
  if (f.phase === "noise") return `Adding noise · t = ${f.t}`;
  if (f.phase === "denoise") return `Denoising toward ${target} · t = ${f.t}`;
  return `Edit · ${target} requested`;
}

export function LiveEdit() {
  const directions = useMemo(() => Array.from(new Set(CASES.map((c) => c.direction))), []);
  const [dir, setDir] = useState(directions[0]);
  const [caseId, setCaseId] = useState(CASES[0]?.id);
  const [status, setStatus] = useState<"idle" | "running" | "playing" | "done" | "error">("idle");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [fi, setFi] = useState(0);
  const [wait, setWait] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  const c = CASES.find((x) => x.id === caseId) ?? CASES[0];
  const seq = useMemo(() => (result ? frames(result) : []), [result]);

  // ?case=FS-0299#live preselects a case (link from the best-cases page)
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("case");
    const pick = CASES.find((x) => x.id === id);
    if (pick) window.setTimeout(() => { setCaseId(pick.id); setDir(pick.direction); }, 0);
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const play = useCallback((fr: Frame[], from = 0) => {
    window.clearTimeout(timer.current);
    setStatus("playing");
    const step = (i: number) => {
      setFi(i);
      if (i >= fr.length - 1) { timer.current = window.setTimeout(() => setStatus("done"), fr[i]?.ms ?? 400); return; }
      timer.current = window.setTimeout(() => step(i + 1), fr[i].ms);
    };
    step(from);
  }, []);

  async function run(seed?: number) {
    window.clearTimeout(timer.current);
    setStatus("running"); setError(""); setResult(null); setWait(0);
    const stop = startClock(setWait);
    try {
      const r = await fetch("/api/v1/demo/edits", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(seed === undefined ? { case_id: c.id } : { case_id: c.id, seed }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.message ?? "The edit did not run. Try again.");
      await Promise.all([...body.forward, ...body.reverse.flatMap((f: { x: string; x0: string }) => [f.x, f.x0])].map((src: string) =>
        new Promise((ok) => { const im = new Image(); im.onload = im.onerror = ok; im.src = src; })));
      setResult(body as Result);
      play(frames(body as Result), 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus("error");
    } finally {
      stop();
    }
  }

  const f = seq[fi];
  const target = c.label.replace(" requested", "");
  const progress = seq.length ? fi / (seq.length - 1) : 0;
  const choose = (id: string) => { window.clearTimeout(timer.current); setCaseId(id); setResult(null); setStatus("idle"); setError(""); };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      {/* viewer */}
      <div className="card-glow relative rounded-3xl border border-green/20 p-4 md:p-5">
        {status === "done" && result ? (
          <CompareSlider source={result.images.source} edit={result.images.edited} diff={result.images.diff} ssim={result.images.ssim}
            editLabel={`edit · ${target}`} initial={50} />
        ) : (
          <div className="relative aspect-square overflow-hidden rounded-xl bg-black ring-1 ring-white/10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={f?.img ?? c.images.a} alt={f ? phaseText(f, target) : "Source slice"} className="absolute inset-0 h-full w-full object-cover" />
            {status === "running" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 backdrop-blur-[2px]">
                <div className="scan-beam absolute inset-x-0 h-24 bg-gradient-to-b from-transparent via-green/25 to-transparent" />
                <div className="relative font-mono text-sm text-bright">{wait < 6 ? "Sending the slice to the GPU…" : "Starting a GPU container (the first run can take ~40 s)…"}</div>
                <div className="relative mt-2 font-mono text-3xl font-bold text-white tabular-nums">{wait.toFixed(1)} s</div>
              </div>
            )}
            {f && status === "playing" && (
              <>
                {f.phase === "denoise" && <div className="scan-beam pointer-events-none absolute inset-x-0 h-16 bg-gradient-to-b from-transparent via-green/20 to-transparent" />}
                <div className="absolute left-3 top-3 rounded-md bg-black/70 px-2 py-1 font-mono text-xs text-bright backdrop-blur">{phaseText(f, target)}</div>
              </>
            )}
            <div className="absolute inset-x-0 bottom-0 h-1 bg-white/10"><div className="h-full bg-gradient-to-r from-green to-bright transition-[width] duration-100" style={{ width: `${progress * 100}%` }} /></div>
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => run()} disabled={status === "running" || status === "playing"}
            className="btn-primary inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-sm font-semibold disabled:opacity-50">
            <Play className="h-4 w-4" aria-hidden /> {result ? "Run again" : "Edit this slice"}
          </button>
          <button type="button" onClick={() => run(Math.floor(Math.random() * 1_000_000))} disabled={status === "running" || status === "playing"}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-hair bg-raised/60 px-4 text-sm font-semibold transition hover:border-green/40 disabled:opacity-50">
            <Shuffle className="h-4 w-4 text-accent" aria-hidden /> New random seed
          </button>
          {result && status === "done" && (
            <button type="button" onClick={() => play(seq, 0)} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-hair px-4 text-sm font-semibold hover:border-green/40">
              <RotateCcw className="h-4 w-4" aria-hidden /> Replay
            </button>
          )}
        </div>
        {result && (status === "done" || status === "playing") && (
          <label className="mt-4 block">
            <span className="sr-only">Scrub through the edit</span>
            <input type="range" min={0} max={seq.length - 1} value={fi}
              onChange={(e) => { window.clearTimeout(timer.current); setStatus("playing"); setFi(Number(e.target.value)); }}
              onPointerUp={() => { if (fi >= seq.length - 1) setStatus("done"); }}
              className="w-full accent-[#2fd59f]" />
            <span className="mt-1 flex justify-between font-mono text-[10px] uppercase tracking-wider text-muted">
              <span>source</span><span>noise to t = {result.timestep}</span><span>edit</span>
            </span>
          </label>
        )}
        {status === "error" && <p className="mt-3 rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
      </div>

      {/* side panel */}
      <div className="flex flex-col gap-5">
        <div>
          <div className="eyebrow mb-2 text-muted">1 · Pick a slice</div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Edit direction">
            {directions.map((d) => (
              <button key={d} type="button" aria-pressed={dir === d} onClick={() => { setDir(d); choose(CASES.find((x) => x.direction === d)!.id); }}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${dir === d ? "border-green/50 bg-mint text-accent" : "border-hair text-muted hover:text-ink"}`}>
                {d}
              </button>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-8 gap-1.5">
            {CASES.filter((x) => x.direction === dir).map((x) => (
              <button key={x.id} type="button" onClick={() => choose(x.id)} aria-pressed={x.id === c.id} aria-label={`Case ${x.id}`}
                className={`relative aspect-square overflow-hidden rounded-md ring-1 transition ${x.id === c.id ? "ring-2 ring-bright" : "ring-white/10 opacity-70 hover:opacity-100"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={x.images.a} alt="" className="h-full w-full object-cover" loading="lazy" />
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-hair bg-raised/50 p-4">
          <div className="eyebrow mb-3 text-muted">2 · Model&apos;s estimate of the clean slice</div>
          <div className="flex gap-4">
            <div className="relative aspect-square w-32 shrink-0 overflow-hidden rounded-lg bg-black ring-1 ring-white/10 md:w-40">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={f?.x0 ?? f?.img ?? c.images.a} alt="The model's estimate of the clean slice at this step" className="h-full w-full object-cover" />
            </div>
            <p className="text-sm leading-relaxed text-muted">
              At each denoising step the diffusion model predicts what the finished slice looks like, conditioned on <span className="text-ink">{target}</span>.
              The noisy image on the left is the actual state; this is its guess.
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-hair bg-raised/50 p-4">
          <div className="eyebrow mb-3 text-muted">3 · Do the readers see {target}?</div>
          {result && status === "done" ? (
            <div className="space-y-2.5">
              {result.readers.map((r) => (
                <div key={r.reader_id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-sm">
                  <span className="truncate">{r.reader_name}{!r.independent && <span className="text-muted"> · tuned with editor</span>}</span>
                  <span className={`font-mono text-xs ${r.agrees ? "text-accent" : "text-danger"}`}>{r.source_score.toFixed(2)} → {r.edited_score.toFixed(2)}</span>
                  <div className="col-span-2 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                    <div className={`h-full rounded-full ${r.agrees ? "bg-gradient-to-r from-green to-bright" : "bg-danger/70"}`} style={{ width: `${r.edited_score * 100}%` }} />
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-white/10 pt-3 font-mono text-[11px] text-muted">
                <span>SSIM {result.metrics.ssim.toFixed(3)}</span>
                <span>seed {result.seed}</span>
                <span>t = {result.timestep}, w = {result.guidance}</span>
                <span className="inline-flex items-center gap-1">{result.backend === "cpu" ? <Cpu className="h-3 w-3" /> : <Zap className="h-3 w-3 text-accent" />}
                  {result.cached ? `stored run (${BACKEND[result.backend] ?? result.backend}, ${result.elapsed_s} s)` : `ran just now on ${BACKEND[result.backend] ?? result.backend} in ${result.elapsed_s} s`}</span>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted">Scores from the original predictor and three independent ResNet-18 judges appear when the edit finishes.</p>
          )}
        </div>
      </div>
    </div>
  );
}
