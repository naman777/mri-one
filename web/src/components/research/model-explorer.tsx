"use client";

import dynamic from "next/dynamic";
import { ArrowRight, AudioLines, Grid2X2, Pause, Play, RotateCcw } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import checkpoint from "@/data/epoch-110-ema.json";
import { weightColour } from "./model-geometry";
import "./model-explorer.css";

const ModelOrbit = dynamic(() => import("./model-orbit").then((module) => module.ModelOrbit), { ssr: false });

const stages = [
  { id: "condition", title: "Condition", radius: 1, detail: "Encode scanner manufacturer, field strength and the source echo time. The U-Net uses the condition alongside the diffusion timestep." },
  { id: "encode", title: "Encode", radius: 0.91, detail: "The downsampling path reduces spatial resolution and stores intermediate features for skip connections." },
  { id: "bottleneck", title: "Bottleneck", radius: 0.69, detail: "Residual blocks process the most compressed feature maps using the same target condition and timestep." },
  { id: "decode", title: "Decode", radius: 1.06, detail: "The upsampling path combines features from the bottleneck and encoder skips to predict the noise in the slice." },
] as const;

const { beta_start: firstBeta, beta_end: lastBeta, num_train_timesteps: numSteps } = checkpoint.schedule;
const lastStep = numSteps - 1;
const defaultStep = 100;
const betaAt = (step: number) => firstBeta + (lastBeta - firstBeta) * step / lastStep;
const alphaProducts = [1 - betaAt(0)];
for (let step = 1; step <= lastStep; step++) {
  alphaProducts.push(alphaProducts[step - 1] * (1 - betaAt(step)));
}

const matrixSize = checkpoint.layers.encode.values.length;
type WeightLayer = (typeof checkpoint.layers)[keyof typeof checkpoint.layers];

const WeightMatrix = memo(function WeightMatrix({ layer, selected, onSelect, extent }: {
  layer: WeightLayer;
  selected: number;
  onSelect: (index: number) => void;
  extent: number;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const row = Math.floor(selected / matrixSize);
  const column = selected % matrixSize;

  function move(event: KeyboardEvent<HTMLButtonElement>, y: number, x: number) {
    switch (event.key) {
      case "ArrowUp": y = Math.max(0, y - 1); break;
      case "ArrowDown": y = Math.min(matrixSize - 1, y + 1); break;
      case "ArrowLeft": x = Math.max(0, x - 1); break;
      case "ArrowRight": x = Math.min(matrixSize - 1, x + 1); break;
      default: return;
    }
    event.preventDefault();
    const next = y * matrixSize + x;
    grid.current?.querySelector<HTMLButtonElement>(`[data-index="${next}"]`)?.focus();
  }

  return (
    <div className="model-weight-panel">
      <p className="model-panel-intro">Select any cell to inspect the checkpoint weight.</p>
      <div ref={grid} role="grid" aria-label="EMA weight matrix" className="model-matrix">
        {layer.values.map((weights, y) => <div role="row" key={y}>
          {weights.map((value, x) => {
            const index = y * matrixSize + x;
            return <div role="gridcell" key={x} aria-selected={index === selected}>
              <button type="button" data-index={index} tabIndex={index === selected ? 0 : -1}
                aria-label={`Weight at row ${y}, column ${x}: ${value.toFixed(8)}`}
                onClick={() => onSelect(index)} onFocus={() => onSelect(index)} onKeyDown={(event) => move(event, y, x)}
                style={{ backgroundColor: weightColour(value, extent) }} />
            </div>;
          })}
        </div>)}
      </div>
      <p className="model-weight-readout"><code>[{row}, {column}]</code> <output>{layer.values[row][column].toFixed(8)}</output></p>
      <div className="model-weight-legend" aria-label="Colour scale from negative to positive weights">
        <span>{(-extent).toPrecision(2)}</span><span className="model-colour-ramp" /><span>+{extent.toPrecision(2)}</span>
      </div>
      <p className="model-tensor-name"><code>{layer.tensor.split(".").slice(1).join(".")}</code><span>{layer.shape.join(" × ")}</span></p>
      <p className="model-panel-intro">First {matrixSize} rows and columns{layer.kernelIndex ? ` at kernel index [${layer.kernelIndex.join(", ")}]` : ""}. Indices start at zero.</p>
    </div>
  );
});

function Schedule({ step, noise }: { step: number; noise: number }) {
  const x = 14 + 264 * step / lastStep;
  const y = 104 - 87 * step / lastStep;
  return (
    <div className="model-schedule-panel">
      <p className="model-panel-intro">The linear variance schedule sets how much noise each forward step adds.</p>
      <svg viewBox="0 0 292 126" role="img" aria-label={`Linear beta schedule at timestep ${step}`}>
        <path d="M14 16V105H278 M14 60H278" fill="none" stroke="#30475a" />
        <path d="M14 104L278 17" fill="none" stroke="#76edff" strokeWidth="2" />
        <line x1={x} x2={x} y1={y} y2="105" stroke="#9bbbd3" strokeDasharray="3 4" />
        <circle cx={x} cy={y} r="5" fill="#eaf9ff" />
        <g fill="#a1b9cd" fontSize="10" fontFamily="monospace"><text x="14" y="122">t = 0</text><text x="278" y="122" textAnchor="end">{lastStep}</text></g>
      </svg>
      <dl className="model-schedule-values">
        <div><dt>β at step {step}</dt><dd>{betaAt(step).toFixed(6)}</dd></div>
        <div><dt>Source coefficient</dt><dd>{Math.sqrt(alphaProducts[step]).toFixed(4)}</dd></div>
        <div><dt>Noise coefficient</dt><dd>{noise.toFixed(4)}</dd></div>
      </dl>
      <p className="model-panel-intro">The sphere spreads as the forward noise coefficient increases. A reverse edit starts from the chosen timestep and works back to zero.</p>
    </div>
  );
}

export function ModelExplorer() {
  const [stageIndex, setStageIndex] = useState(1);
  const [selected, setSelected] = useState(0);
  const [step, setStep] = useState(defaultStep);
  const [mode, setMode] = useState<"weights" | "schedule">("weights");
  const [moving, setMoving] = useState(true);
  const [replayFrom, setReplayFrom] = useState<number | null>(null);
  const stage = stages[stageIndex];
  const layer = checkpoint.layers[stage.id];
  const extent = Math.max(...layer.values.flat().map(Math.abs));
  const noise = Math.sqrt(1 - alphaProducts[step]);

  useEffect(() => {
    if (replayFrom === null) return;
    const startStep = replayFrom;
    const start = performance.now();
    let frameId: number;
    function frame(now: number) {
      const progress = Math.min(1, (now - start) / 3600);
      setStep(Math.round(startStep * (1 - progress)));
      if (progress < 1) frameId = requestAnimationFrame(frame);
      else setReplayFrom(null);
    }
    frameId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(frameId);
  }, [replayFrom]);

  function changeStep(value: number) {
    setReplayFrom(null);
    setStep(value);
  }

  function replay() {
    if (replayFrom !== null) {
      setReplayFrom(null);
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) changeStep(0);
    else setReplayFrom(step || defaultStep);
  }

  return (
    <section className="model-explorer on-dark" aria-label="Epoch 110 model explorer">
      <div className="model-orbit-view">
        <div className="model-orbit-header">
          <div><span>U-Net visualisation</span><strong>{stage.title}</strong></div>
          <button type="button" aria-label={moving ? "Pause sphere" : "Play sphere"} onClick={() => setMoving(!moving)}>
            {moving ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}
          </button>
        </div>
        <ModelOrbit weights={layer.values} extent={extent} selected={selected} noise={noise} contraction={stage.radius} moving={moving} />
        <p className="model-orbit-caption">Illustrated feature flow <span /> Sampled EMA weights</p>
      </div>
      <div className="model-architecture">
        <h2>Follow the U-Net</h2>
        <div className="model-pipeline" role="group" aria-label="U-Net stage">
          {stages.map(({ id, title }, index) => <button key={id} type="button" aria-pressed={index === stageIndex}
            onClick={() => { setStageIndex(index); setSelected(0); }}>
            {title}{index < stages.length - 1 && <ArrowRight size={13} aria-hidden />}
          </button>)}
        </div>
        <p aria-live="polite">{stage.detail}</p>
      </div>
      <div className="model-timeline">
        <div className="model-timestep">
          <label htmlFor="diffusion-timestep">Diffusion timestep <output htmlFor="diffusion-timestep" aria-live="off">{step}</output></label>
          <button className="model-replay" type="button" onClick={replay}>
            {replayFrom === null ? <RotateCcw size={15} aria-hidden /> : <Pause size={15} aria-hidden />}
            {replayFrom === null ? "Replay denoising" : "Pause replay"}
          </button>
        </div>
        <input id="diffusion-timestep" type="range" min={0} max={lastStep} value={step} onChange={(event) => changeStep(Number(event.target.value))} />
        <div className="model-timeline-labels"><span>0 · reverse endpoint</span><span>{lastStep} · schedule limit</span></div>
        <p>Field-strength preview starts at <button type="button" onClick={() => changeStep(defaultStep)}>t = {defaultStep}</button> with guidance 5.</p>
      </div>
      <div className="model-inspector">
        <div className="model-modes" role="group" aria-label="Model view">
          <button type="button" aria-pressed={mode === "weights"} onClick={() => setMode("weights")}><Grid2X2 size={15} aria-hidden /> Weights</button>
          <button type="button" aria-pressed={mode === "schedule"} onClick={() => setMode("schedule")}><AudioLines size={16} aria-hidden /> β schedule</button>
        </div>
        {mode === "weights" ? <WeightMatrix layer={layer} selected={selected} onSelect={setSelected} extent={extent} /> : <Schedule step={step} noise={noise} />}
      </div>
    </section>
  );
}
