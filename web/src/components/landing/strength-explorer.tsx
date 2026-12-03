"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import sweepData from "@/data/strength-sweep.json";
import { CompareSlider } from "@/components/compare-slider";

type Rate = { rate: number; k: number; n: number; ci_patient: number[] };
type Point = { t: number; n: number; ssim_median: number; ssim_q25: number; ssim_q75: number; original_cnn: Rate; independent_majority: Rate };
type ExFrame = { t: number; ssim: number; original_cnn: number; independent: number[]; b: string; d: string };
type Sweep = {
  ts: number[]; guidance: number; operating: Record<string, number>; set: string; slices: number; patients: number;
  axes: Record<string, Point[]>; examples: Record<string, { case_id: string; direction: string; seed: number; source: string; frames: ExFrame[] }>;
};

const S = sweepData as unknown as Sweep;
const CNN = "var(--chart-original)";
const IND = "var(--chart-independent)";
const AXES: [string, string][] = [["field_strength", "Field strength"], ["manufacturer", "Manufacturer"]];
const pct = (x: number) => `${Math.round(x * 100)}%`;

const H = 170, PL = 40, PR = 14, PT = 12, PB = 26;

/** Width of an element in CSS pixels, so the chart is drawn at its real size and its labels stay readable. */
function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(215, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function Chart(props: { pts: Point[]; sel: number; onSel: (i: number) => void; kind: "rates" | "ssim"; opT: number }) {
  const [ref, w] = useWidth<HTMLDivElement>(520);
  return <div ref={ref} className="min-w-0"><ChartSvg {...props} W={w} /></div>;
}

function ChartSvg({ pts, sel, onSel, kind, opT, W }: { pts: Point[]; sel: number; onSel: (i: number) => void; kind: "rates" | "ssim"; opT: number; W: number }) {
  const tMax = Math.max(...pts.map((p) => p.t));
  const x = (t: number) => PL + (t / tMax) * (W - PL - PR);
  const y = (v: number) => PT + (1 - v) * (H - PT - PB);
  const line = (vals: number[]) => vals.map((v, i) => `${i ? "L" : "M"}${x(pts[i].t).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const band = (lo: number[], hi: number[]) =>
    `${line(hi)}${lo.map((v, i) => i).reverse().map((i) => `L${x(pts[i].t).toFixed(1)},${y(lo[i]).toFixed(1)}`).join("")}Z`;
  const series = kind === "rates"
    ? [
        { name: "Original predictor", color: CNN, v: pts.map((p) => p.original_cnn.rate), lo: pts.map((p) => p.original_cnn.ci_patient[0]), hi: pts.map((p) => p.original_cnn.ci_patient[1]) },
        { name: "Independent judges, 2 of 3", color: IND, v: pts.map((p) => p.independent_majority.rate), lo: pts.map((p) => p.independent_majority.ci_patient[0]), hi: pts.map((p) => p.independent_majority.ci_patient[1]) },
      ]
    : [{ name: "SSIM to source (median)", color: "var(--chart-similarity)", v: pts.map((p) => p.ssim_median), lo: pts.map((p) => p.ssim_q25), hi: pts.map((p) => p.ssim_q75) }];
  const nearest = (clientX: number, el: SVGSVGElement) => {
    const r = el.getBoundingClientRect();
    const t = (((clientX - r.left) / r.width) * W - PL) / (W - PL - PR) * tMax;
    let best = 0;
    pts.forEach((p, i) => { if (Math.abs(p.t - t) < Math.abs(pts[best].t - t)) best = i; });
    return best;
  };
  const p = pts[sel];
  const [hov, setHov] = useState<number | null>(null);
  const down = useRef(false);
  const h = hov === null ? null : pts[hov];
  const fmt = (v: number) => (kind === "rates" ? pct(v) : v.toFixed(2));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block max-w-full cursor-pointer touch-pan-y select-none" role="img"
      aria-label={kind === "rates" ? "Share of edits each reader accepts, by noise level t" : "Median SSIM to the source, by noise level t"}
      onPointerMove={(e) => { const i = nearest(e.clientX, e.currentTarget); setHov(i); if (down.current) onSel(i); }}
      onPointerLeave={() => { setHov(null); down.current = false; }}
      onPointerUp={() => { down.current = false; }}
      onPointerDown={(e) => { down.current = true; onSel(nearest(e.clientX, e.currentTarget)); }}>
      {[0, .5, 1].map((v) => (
        <g key={v}>
          <line x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} stroke="rgba(19,35,58,0.08)" />
          <text x={PL - 6} y={y(v) + 3.5} textAnchor="end" className="fill-muted font-mono text-[10px]">{kind === "rates" ? pct(v) : v.toFixed(1)}</text>
        </g>
      ))}
      {pts.filter((q, i) => i === 0 || x(q.t) - x(pts[i - 1].t) >= 20 || q.t === p.t).map((q) => (
        <text key={q.t} x={x(q.t)} y={H - 8} textAnchor="middle" className={`font-mono text-[10px] ${q.t === p.t ? "fill-ink" : "fill-muted"}`}>{q.t}</text>
      ))}
      <line x1={x(opT)} x2={x(opT)} y1={PT} y2={H - PB} stroke="rgba(19,35,58,0.35)" strokeDasharray="3 3" />
      {series.map((s) => <path key={s.name + "b"} d={band(s.lo, s.hi)} fill={s.color} opacity={0.14} />)}
      {series.map((s) => <path key={s.name} d={line(s.v)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />)}
      <line x1={x(p.t)} x2={x(p.t)} y1={PT} y2={H - PB} stroke="#13233a" strokeWidth={1} opacity={0.5} />
      {h && hov !== sel && <line x1={x(h.t)} x2={x(h.t)} y1={PT} y2={H - PB} stroke="rgba(19,35,58,0.3)" strokeDasharray="2 3" />}
      {h && (
        <g pointerEvents="none">
          <rect x={Math.min(x(h.t) + 8, W - PR - 150)} y={PT} width={150} height={14 + 14 * series.length} rx={6} fill="var(--surface)" stroke="var(--hair)" />
          <text x={Math.min(x(h.t) + 8, W - PR - 150) + 8} y={PT + 14} className="fill-ink font-mono text-[10px]">t = {h.t}{hov !== sel ? " · click to select" : ""}</text>
          {series.map((s, k) => (
            <text key={s.name + "tt"} x={Math.min(x(h.t) + 8, W - PR - 150) + 8} y={PT + 28 + 14 * k} className="fill-muted font-mono text-[10px]">
              <tspan fill={s.color}>■ </tspan>{fmt(s.v[hov!])}
            </text>
          ))}
        </g>
      )}
      {series.map((s) => (
        <circle key={s.name + "m"} cx={x(p.t)} cy={y(s.v[sel])} r={4.5} fill={s.color} stroke="#ffffff" strokeWidth={2} />
      ))}
    </svg>
  );
}

export function StrengthExplorer() {
  const [axis, setAxis] = useState("field_strength");
  const pts = S.axes?.[axis] ?? [];
  const ex = S.examples?.[axis];
  const opIdx = Math.max(0, pts.findIndex((p) => p.t === S.operating?.[axis]));
  const [selBy, setSelBy] = useState<Record<string, number>>({});
  const sel = selBy[axis] ?? opIdx;
  const setSel = (i: number) => setSelBy((s) => ({ ...s, [axis]: i }));
  const p = pts[sel];
  const exF = useMemo(() => ex?.frames.find((f) => f.t === p?.t), [ex, p]);
  if (!pts.length || !p) return null;
  const votes = exF ? exF.independent.filter((v) => v >= .5).length : 0;

  return (
    <div>
      <div className="mb-6 inline-flex rounded-xl border border-hair bg-field p-1" role="group" aria-label="Edit axis">
        {AXES.map(([k, l]) => (
          <button key={k} type="button" aria-pressed={axis === k} onClick={() => setAxis(k)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${axis === k ? "bg-wash text-accent" : "text-muted hover:text-ink"}`}>{l}</button>
        ))}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <div className="on-dark min-w-0 rounded-lg border border-hair bg-dark p-4 md:p-5">
          {ex && exF && (
            <>
              <CompareSlider source={ex.source} edit={exF.b} diff={exF.d} editLabel={`edit · t = ${p.t}`} />
              <div className="mt-3 text-sm text-muted">
                Best case {ex.case_id} ({ex.direction}, seed {ex.seed}) at t = {p.t}:{" "}
                <span className="font-mono text-ink">SSIM {exF.ssim.toFixed(2)}</span>, original predictor{" "}
                <span className="font-mono text-ink">{exF.original_cnn.toFixed(2)}</span>, independent judges agreeing{" "}
                <span className="font-mono text-ink">{votes} of 3</span>.
              </div>
            </>
          )}
        </div>

        <div className="card min-w-0 rounded-lg border border-hair p-4 md:p-6">
          <label className="block">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="text-sm font-semibold">Noise level t <span className="font-mono text-accent">{p.t}</span></span>
              <span className="font-mono text-[11px] text-muted">dashed line = the setting we use (t = {S.operating[axis]})</span>
            </span>
            <input type="range" min={0} max={pts.length - 1} value={sel} onChange={(e) => setSel(Number(e.target.value))}
              className="mt-2 w-full accent-bright" aria-valuetext={`t = ${p.t}`} />
          </label>

          <div className="mt-5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span className="font-semibold text-ink">Readers that see the requested setting</span>
              <span className="inline-flex items-center gap-1.5 text-muted"><i className="h-0.5 w-4 rounded" style={{ background: CNN }} /> Original predictor</span>
              <span className="inline-flex items-center gap-1.5 text-muted"><i className="h-0.5 w-4 rounded" style={{ background: IND }} /> Independent judges, 2 of 3</span>
            </div>
            <Chart pts={pts} sel={sel} onSel={setSel} kind="rates" opT={S.operating[axis]} />
            <div className="grid grid-cols-2 gap-3 font-mono text-xs">
              <div><span style={{ color: CNN }}>■</span> {pct(p.original_cnn.rate)} <span className="text-muted">[{pct(p.original_cnn.ci_patient[0])}, {pct(p.original_cnn.ci_patient[1])}]</span></div>
              <div><span style={{ color: IND }}>■</span> {pct(p.independent_majority.rate)} <span className="text-muted">[{pct(p.independent_majority.ci_patient[0])}, {pct(p.independent_majority.ci_patient[1])}]</span></div>
            </div>
          </div>

          <div className="mt-6">
            <div className="text-xs font-semibold text-ink">SSIM to the source: median, band = middle half of slices</div>
            <Chart pts={pts} sel={sel} onSel={setSel} kind="ssim" opT={S.operating[axis]} />
            <div className="font-mono text-xs">{p.ssim_median.toFixed(2)} <span className="text-muted">[{p.ssim_q25.toFixed(2)}, {p.ssim_q75.toFixed(2)}]</span></div>
          </div>

          <p className="mt-5 text-xs leading-relaxed text-muted">
            {S.set}; n = {p.n} edits at each t, guidance w = {S.guidance}. Brackets: 95% patient-clustered bootstrap intervals for the
            rates, interquartile range for SSIM. A higher t makes the independent judges accept more edits and keeps less of the source: no setting here gets both.
          </p>
          <details className="mt-3 text-xs">
            <summary className="cursor-pointer text-muted hover:text-ink">Show the numbers</summary>
            <table className="mt-2 w-full font-mono">
              <thead className="text-muted"><tr><th className="py-1 text-left font-normal">t</th><th className="text-right font-normal">SSIM</th><th className="text-right font-normal">original</th><th className="text-right font-normal">independent</th></tr></thead>
              <tbody>
                {pts.map((q) => (
                  <tr key={q.t} className={q.t === p.t ? "text-accent" : ""}>
                    <td className="py-0.5">{q.t}</td><td className="text-right">{q.ssim_median.toFixed(2)}</td>
                    <td className="text-right">{pct(q.original_cnn.rate)}</td><td className="text-right">{pct(q.independent_majority.rate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </div>
      </div>
    </div>
  );
}
