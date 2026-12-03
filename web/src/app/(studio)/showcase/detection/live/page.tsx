"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ArrowRight, CheckCircle2, Circle, Loader2, Play, ScanLine } from "lucide-react";
import { Badge, Button, Card, Frame, LinkButton, Notice, PageHeader, Tabs, cx } from "@/components/ui";
import demo from "@/data/detection-demo.json";

type Reading = { image: string; heat: string; score: number; threshold: number; flagged: boolean };
type Box = (typeof demo.cases)[number]["box"];
type Stage = "original" | "editing" | "edited";
type EditSetup = { timestep: number; guidance: number; seed: number; source: { manufacturer: string; echo_time_ms: number } };
type Completed = { type: "completed"; result: Reading; ssim: number; detector: string; editor: string };
type RunEvent =
  | { type: "stage"; stage: "original" | "edited" }
  | ({ type: "stage"; stage: "editing" } & EditSetup)
  | { type: "frame"; t: number; image: string }
  | { type: "original"; result: Reading }
  | { type: "error"; message: string }
  | Completed;

const stages: { id: Stage; label: string }[] = [
  { id: "original", label: "Score original" },
  { id: "editing", label: "Edit towards 3.0 T" },
  { id: "edited", label: "Score edited slice" },
];

function ScanView({ title, image, imageLabel, reading, box, showHeat }: {
  title: string; image?: string; imageLabel: string; reading?: Reading; box?: Box; showHeat: boolean;
}) {
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 text-sm font-semibold text-ink">{title}</figcaption>
      <div className="relative grid aspect-square place-items-center overflow-hidden rounded-lg bg-black text-white/65">
        {image ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={image} alt={imageLabel} className="absolute inset-0 h-full w-full" />
            {showHeat && reading && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={reading.heat} alt="Detector Grad-CAM overlay" className="pointer-events-none absolute inset-0 h-full w-full" />
            )}
            {box && <div aria-label="Mapped radiologist annotation" role="img" className="pointer-events-none absolute rounded-sm border-2 border-annotation"
              style={{ left: `${box.c0 * 100}%`, top: `${box.r0 * 100}%`, width: `${(box.c1 - box.c0) * 100}%`, height: `${(box.r1 - box.r0) * 100}%` }} />}
          </>
        ) : <span className="grid max-w-[19ch] justify-items-center gap-2 px-3 text-center text-xs"><ScanLine size={23} aria-hidden />{imageLabel}</span>}
      </div>
      {reading && (
        <div className="mt-3 rounded-lg border border-hair bg-raised/60 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge tone={reading.flagged ? "ok" : "neutral"}>{reading.flagged ? "Tumour flagged" : "Below threshold"}</Badge>
            <span className="font-mono text-sm font-semibold tabular-nums" aria-label={`Detector score ${reading.score.toFixed(3)}`}>{reading.score.toFixed(3)}</span>
          </div>
          <div className="relative mt-3 h-1.5 rounded-full bg-ink/10" aria-hidden="true">
            <div className={cx("h-full rounded-full", reading.flagged ? "bg-bright" : "bg-muted")} style={{ width: `${reading.score * 100}%` }} />
            <div className="absolute -top-1 h-3.5 w-px bg-ink" style={{ left: `${reading.threshold * 100}%` }} />
          </div>
        </div>
      )}
    </figure>
  );
}

export default function LiveDetectionPage() {
  const [mode, setMode] = useState<"example" | "upload">("example");
  const [caseId, setCaseId] = useState(demo.cases[0]?.id ?? "");
  const [isDicom, setIsDicom] = useState(false);
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState<Stage | null>(null);
  const [original, setOriginal] = useState<Reading>();
  const [setup, setSetup] = useState<EditSetup>();
  const [frame, setFrame] = useState<{ t: number; image: string }>();
  const [result, setResult] = useState<Completed>();
  const [error, setError] = useState("");
  const [showHeat, setShowHeat] = useState(false);
  const [showBox, setShowBox] = useState(true);
  const active = useRef<AbortController | null>(null);
  const selected = mode === "example" ? demo.cases.find((c) => c.id === caseId) : undefined;
  const box = showBox ? selected?.box : undefined;

  useEffect(() => () => active.current?.abort(), []);

  function reset() {
    setStage(null);
    setOriginal(undefined);
    setSetup(undefined);
    setFrame(undefined);
    setResult(undefined);
    setError("");
  }

  async function run(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (active.current) return;
    const input = new FormData(e.currentTarget);
    if (mode === "example") input.set("case_id", caseId);
    for (const [key, value] of [...input.entries()]) {
      if (value === "") input.delete(key);
    }
    reset();
    setRunning(true);
    const controller = new AbortController();
    active.current = controller;
    try {
      const response = await fetch("/api/v1/demo/detection", { method: "POST", body: input, signal: controller.signal });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        throw new Error(failure?.message ?? "The live service could not start the run. Try again.");
      }
      if (!response.body || !response.headers.get("content-type")?.includes("application/x-ndjson")) {
        throw new Error("The live service returned an unexpected response.");
      }
      let pending = "";
      let completed = false;
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
        pending += chunk.value;
        const lines = pending.split("\n");
        pending = lines.pop() ?? "";
        for (const line of lines) {
          if (!line) continue;
          const update: RunEvent = JSON.parse(line);
          switch (update.type) {
            case "stage":
              setStage(update.stage);
              if (update.stage === "editing") setSetup(update);
              break;
            case "original": setOriginal(update.result); break;
            case "frame": setFrame(update); break;
            case "completed": setResult(update); completed = true; break;
            case "error": throw new Error(update.message);
          }
        }
      }
      if (!completed) throw new Error("The connection ended before the edited slice was scored. Run it again to get both results.");
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "The run failed.");
    } finally {
      controller.abort();
      active.current = null;
      setRunning(false);
    }
  }

  const step = result ? stages.length : stages.findIndex(({ id }) => id === stage);
  const status = result ? "Run complete" : running ? stages[step]?.label ?? "Preparing the slice" : error ? "Run stopped" : "Ready to run";
  const changed = original && result && original.flagged !== result.result.flagged;

  return (
    <Frame crumbs={[{ label: "Detection demo", href: "/showcase/detection" }, { label: "Live detection" }]}>
      <PageHeader title="Live tumour detection"
        subtitle="Run the same frozen detector on a 1.5 T breast MRI slice and its synthetic 3.0 T edit. Watch the edit take shape between scores."
        actions={<LinkButton kind="secondary" href="/showcase/detection">View saved results</LinkButton>} />

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(250px,.44fr)_minmax(0,1fr)]">
        <Card title="Choose a 1.5 T slice" subtitle="Use a saved example or supply a compatible scan.">
          <form onSubmit={run}>
            <fieldset disabled={running} className="space-y-4">
              <Tabs label="Slice source" value={mode} onChange={(value) => { reset(); setMode(value); setIsDicom(false); }}
                options={[{ value: "example", label: "Showcase slice" }, { value: "upload", label: "Upload" }]} />
              {mode === "example" ? (
                <>
                  <div className="grid grid-cols-3 gap-2" role="group" aria-label="Showcase slices">
                    {demo.cases.map((c) => (
                      <button key={c.id} type="button" aria-pressed={caseId === c.id} onClick={() => { reset(); setCaseId(c.id); }}
                        className={cx("overflow-hidden rounded-md border bg-raised/70 text-xs font-semibold transition hover:border-signal/60",
                          caseId === c.id ? "border-signal ring-1 ring-signal/50" : "border-hair text-muted")}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={c.images.a} alt="" className="block aspect-square w-full bg-black" />
                        <span className="block py-1.5">{c.id}</span>
                      </button>
                    ))}
                  </div>
                  <p className="text-xs leading-relaxed text-muted">
                    {caseId ? "Selected Siemens slices with mapped tumour annotations." : "Choose Upload to run your own slice."}
                  </p>
                </>
              ) : (
                <div className="space-y-3 text-sm">
                  <label className="block">
                    <span className="mb-1.5 block font-semibold">De-identified axial T1 slice</span>
                    <input name="file" type="file" required accept=".png,.dcm,.dicom,.npy" aria-describedby="slice-formats"
                      onChange={(e) => { reset(); setIsDicom(/\.dicom$|\.dcm$/i.test(e.target.files?.[0]?.name ?? "")); }}
                      className="block w-full min-w-0 rounded-md border border-hair bg-field p-2 text-xs file:mr-2 file:rounded file:border-0 file:bg-raised file:px-2 file:py-1 file:font-semibold file:text-ink" />
                  </label>
                  <p id="slice-formats" className="text-xs text-muted">PNG, DICOM or NumPy (.npy). DICOM can supply both scanner fields.</p>
                  <label className="block">
                    <span className="mb-1 block font-semibold">Manufacturer</span>
                    <select name="manufacturer" required={!isDicom} defaultValue="" className="min-h-11 w-full rounded-md border border-hair bg-field p-2">
                      <option value="">{isDicom ? "Read DICOM header" : "Select manufacturer"}</option>
                      <option>GE</option><option>Siemens</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold">Echo time (ms)</span>
                    <input name="echo_time_ms" type="number" min="0.001" step="any" required={!isDicom}
                      placeholder={isDicom ? "Read DICOM header" : "Enter source echo time"} className="min-h-11 w-full rounded-md border border-hair bg-field p-2" />
                  </label>
                </div>
              )}
              <Button type="submit" disabled={mode === "example" && !caseId} loading={running} icon={<Play className="h-4 w-4" aria-hidden />} className="w-full">
                {running ? "Running detection" : result ? "Run again" : "Run live detection"}
              </Button>
            </fieldset>
          </form>
        </Card>

        <Card dark>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-xl font-semibold"><ScanLine size={19} className="text-bright" aria-hidden /> Detector workspace</h2>
            <span role="status" className="text-sm font-semibold text-muted">{status}</span>
          </div>
          <ol className="my-4 grid gap-1.5 sm:grid-cols-3">
            {stages.map(({ id, label }, index) => {
              const done = step > index;
              const current = running && stage === id;
              const Icon = done ? CheckCircle2 : current ? Loader2 : Circle;
              return <li key={id} aria-current={current ? "step" : undefined} className={cx("flex items-center gap-2 rounded-md border px-2.5 py-2 text-xs font-semibold",
                done || current ? "border-signal/25 bg-wash text-accent" : "border-hair text-muted")}>
                <Icon aria-hidden className={cx("h-3.5 w-3.5 shrink-0", current && "motion-safe:animate-spin")} />{label}
              </li>;
            })}
          </ol>
          {error && <div className="mb-4" role="alert"><Notice tone="danger">{error}</Notice></div>}

          <div className="grid gap-4 sm:grid-cols-2">
            <ScanView title="Original · 1.5 T" image={original?.image ?? selected?.images.a} imageLabel={original || selected ? "Original 1.5 T MRI slice" : "Original preview appears after upload"}
              reading={original} showHeat={showHeat} box={box} />
            <ScanView title="Synthetic edit · 3.0 T requested" image={result?.result.image ?? frame?.image}
              imageLabel={result ? "Synthetic 3.0 T edit" : frame ? `Denoising frame at timestep ${frame.t}` : "Edit appears during the run"}
              reading={result?.result} showHeat={showHeat} box={result ? box : undefined} />
          </div>

          {running && stage === "editing" && setup && (
            <div className="mt-4">
              <div className="mb-1 flex justify-between gap-2 text-xs text-muted">
                <span>{frame ? frame.t === setup.timestep ? "Partial noising complete" : "Denoising towards 3.0 T" : "Preparing diffusion model"}</span>
                {frame && <span className="font-mono">t = {frame.t}</span>}
              </div>
              <progress aria-label="Denoising progress" value={frame ? setup.timestep - frame.t : 0} max={setup.timestep + 1} className="block h-2 w-full accent-bright" />
            </div>
          )}

          {(original || selected) && (
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-hair pt-2 text-xs font-semibold text-muted">
              {selected && <label className="flex min-h-10 items-center gap-2"><input type="checkbox" className="accent-bright" checked={showBox} onChange={(e) => setShowBox(e.target.checked)} /> Radiologist box</label>}
              {original && <label className="flex min-h-10 items-center gap-2"><input type="checkbox" className="accent-bright" checked={showHeat} onChange={(e) => setShowHeat(e.target.checked)} /> Detector heat map</label>}
              {original && <span>Fixed threshold {original.threshold.toFixed(3)}</span>}
            </div>
          )}
          {showHeat && original && <p className="mt-2 text-xs text-muted">Grad-CAM highlights regions that contributed to the slice score.</p>}

          {original && result && (
            <div className={cx("mt-4 rounded-lg border p-3 text-sm", changed ? "border-signal/25 bg-wash/60" : "border-hair bg-raised/60")}>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
                {original.flagged ? "Flagged" : "Below threshold"} <ArrowRight className="h-3.5 w-3.5" aria-label="to" /> {result.result.flagged ? "Flagged" : "Below threshold"}
              </p>
              <p className="mt-1 text-xs text-muted">Score {original.score.toFixed(3)} → {result.result.score.toFixed(3)} · SSIM {result.ssim.toFixed(3)}</p>
            </div>
          )}
          {setup && (
            <p className="mt-4 text-xs text-muted">{setup.source.manufacturer} · echo time held at {setup.source.echo_time_ms} ms · t = {setup.timestep}, w = {setup.guidance} · seed {setup.seed}</p>
          )}
          {result && <p className="mt-1 break-words font-mono text-[11px] text-muted">{result.detector} · {result.editor}</p>}
        </Card>
      </div>

      <p className="mt-5 flex items-start gap-2 text-xs leading-relaxed text-muted">
        <ScanLine className="h-4 w-4 shrink-0" aria-hidden /> Results vary by slice. The edit is synthetic, and the detector scores are for research use only.
      </p>
      <p className="mt-2 text-xs text-muted">Example slices and boxes are adapted from the <a className="underline" href="https://doi.org/10.7937/TCIA.e3sv-re93">Duke Breast Cancer MRI dataset</a> under <a className="underline" href="https://creativecommons.org/licenses/by-nc/4.0/">CC BY-NC 4.0</a>.</p>
    </Frame>
  );
}
