"use client";

import { useState } from "react";
import Link from "next/link";
import sweep from "@/data/strength-sweep.json";
import { CompareSlider } from "@/components/compare-slider";

const frames = sweep.frames;
const initial = frames.find((frame) => frame.t === 100 && frame.w === 3)!;
const guides = [...new Set(frames.map((frame) => frame.w))];
const ss = (n: number) => n.toFixed(3);
const hit = (n: number) => `${(n / sweep.count) * 100}%`;

function SweepChart({ points, selected, onSelect }: {
  points: typeof frames; selected: typeof initial; onSelect: (point: typeof initial) => void;
}) {
  if (points.length < 2) return null;
  return (
    <div className="mt-4">
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span><span className="mr-1 text-accent" aria-hidden>■</span>Predictor hit rate</span>
        <span><span className="mr-1 text-muted" aria-hidden>■</span>Mean SSIM</span>
      </div>
      <div className="sweep-chart">
        {points.map((p) => (
          <button key={p.t} type="button" onClick={() => onSelect(p)} aria-pressed={p === selected}
            aria-label={`t = ${p.t}, predictor hit rate ${hit(p.hits)}, mean SSIM ${ss(p.ssim)}`}>
            <span className="sweep-bars" aria-hidden>
              <span style={{ height: hit(p.hits) }} />
              <span style={{ height: `${100 * p.ssim}%` }} />
            </span>
            <span className="font-mono text-xs" aria-hidden>{p.t}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function StrengthExplorer() {
  const [point, setPoint] = useState(initial);
  const points = frames.filter(({ w }) => w === point.w);
  const index = points.indexOf(point);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
      <div className="on-dark min-w-0 rounded-lg border border-hair bg-dark p-4 md:p-5">
        <CompareSlider source={sweep.source} edit={point.example.edit} diff={point.example.diff} editLabel={`Edit · t = ${point.t}`} />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
          <strong>{sweep.direction}</strong>
          <span className="font-mono text-xs text-muted">Case {sweep.caseId} · seed {sweep.seed}</span>
        </div>
        <p className="mt-2 text-sm text-muted">Example SSIM <strong className="font-mono text-ink">{ss(point.example.ssim)}</strong> · Original predictor target probability <strong className="font-mono text-ink">{(point.example.probability * 100).toFixed(1)}%</strong></p>
      </div>

      <div className="card min-w-0 rounded-lg border border-hair p-4 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold">Noise and guidance</h3>
          <div className="inline-flex rounded-md border border-hair bg-field p-1" role="group" aria-label="Guidance">
            {guides.map((w) => (
              <button key={w} type="button" aria-pressed={w === point.w}
                onClick={() => {
                  const available = frames.filter((frame) => frame.w === w);
                  setPoint(available.find((frame) => frame.t === point.t) ?? available[0]);
                }}
                className={`min-h-9 rounded px-3 font-mono text-xs ${w === point.w ? "bg-wash font-semibold text-accent" : "text-muted hover:text-ink"}`}>
                w = {w}
              </button>
            ))}
          </div>
        </div>
        <label className="mt-5 block">
          <span className="text-sm font-semibold">Starting timestep <span className="font-mono text-accent">{point.t}</span></span>
          {points.length > 1 && (
            <input type="range" min={0} max={points.length - 1} value={index} onChange={(e) => setPoint(points[Number(e.target.value)])}
              className="mt-3 w-full accent-bright" aria-valuetext={String(point.t)} />
          )}
        </label>
        <SweepChart points={points} selected={point} onSelect={setPoint} />
        <div className="mt-6 border-t border-hair pt-5">
          <h4 className="text-sm font-semibold">Paper sensitivity sweep · {sweep.count} slices</h4>
          <dl className="sweep-metrics">
            <div><dt>Original predictor hits</dt><dd>{hit(point.hits)}</dd></div>
            <div><dt>Mean SSIM</dt><dd>{ss(point.ssim)}</dd></div>
            <div><dt>Mean target gain</dt><dd>+{ss(point.gain)}</dd></div>
            <div><dt>Mean pixel change</dt><dd>{ss(point.mad)}</dd></div>
            <div><dt>Reported time per slice</dt><dd>{point.seconds.toFixed(1)} s</dd></div>
          </dl>
          <p className="mt-4 text-sm leading-relaxed text-muted">
            At guidance 5, source similarity falls as the starting timestep rises. The original predictor’s hit rate peaks at t = 200 among the reported settings.
            The main 100-slice evaluation used t = 100 and w = 3.
          </p>
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer font-semibold text-accent">Compare all reported settings</summary>
            <div className="study-table-scroll" role="region" aria-label="Reported noise and guidance sensitivity" tabIndex={0}>
              <table className="study-table">
                <thead><tr>{["t", "w", "SSIM", "MAD", "Gain", "Hits", "s/slice"].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
                <tbody>{frames.map((p) => <tr key={`${p.t}-${p.w}`} aria-current={p === point ? "true" : undefined}>
                  <th scope="row">{p.t}</th><td>{p.w}</td><td>{ss(p.ssim)}</td><td>{ss(p.mad)}</td>
                  <td>+{ss(p.gain)}</td><td>{hit(p.hits)}</td><td>{p.seconds.toFixed(1)}</td>
                </tr>)}</tbody>
              </table>
            </div>
          </details>
          <p className="study-source">Revised paper v2, Table 5. The image illustrates the settings on one slice. <Link href="/research#sweep" className="font-semibold text-accent hover:underline">Sweep evidence and runner</Link></p>
        </div>
      </div>
    </div>
  );
}
