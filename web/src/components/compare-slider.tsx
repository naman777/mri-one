"use client";

import { useCallback, useRef, useState } from "react";
import { MoveHorizontal } from "lucide-react";

export type CompareLayer = "edit" | "diff" | "ssim";

const LAYER_LABEL: Record<CompareLayer, string> = { edit: "Edit", diff: "Difference", ssim: "Structure change" };

/**
 * Before/after wipe: the source on the left of the handle, the edit (or one of its maps) on the right.
 * Drag, click or use the arrow keys. Map layers: signed difference (red brighter, blue darker) and
 * 1 - local SSIM (dark kept, amber to white changed).
 */
export function CompareSlider({
  source, edit, diff, ssim, editLabel = "edit", className = "", initial = 50, showControls = true,
}: {
  source: string; edit: string; diff?: string; ssim?: string; editLabel?: string; className?: string; initial?: number;
  showControls?: boolean;
}) {
  const [pos, setPos] = useState(initial);
  const [layer, setLayer] = useState<CompareLayer>("edit");
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const move = useCallback((clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setPos(Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100)));
  }, []);

  const right = layer === "diff" && diff ? diff : layer === "ssim" && ssim ? ssim : edit;
  const rightLabel = layer === "edit" ? editLabel : LAYER_LABEL[layer].toLowerCase();
  const layers = (["edit", "diff", "ssim"] as CompareLayer[]).filter((l) => l === "edit" || (l === "diff" ? diff : ssim));

  return (
    <div className={className}>
      <div
        ref={box}
        role="slider"
        tabIndex={0}
        aria-label={`Compare the source and ${rightLabel}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pos)}
        aria-valuetext={`${Math.round(pos)}% source, ${100 - Math.round(pos)}% ${rightLabel}`}
        className="relative aspect-square cursor-ew-resize touch-pan-y select-none overflow-hidden rounded-md bg-black ring-1 ring-white/10"
        onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); move(e.clientX); }}
        onPointerMove={(e) => dragging.current && move(e.clientX)}
        onPointerUp={() => { dragging.current = false; }}
        onPointerCancel={() => { dragging.current = false; }}
        onKeyDown={(e) => {
          if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.key === "Home") setPos(0);
          else if (e.key === "End") setPos(100);
          else setPos((p) => Math.max(0, Math.min(100, p + (e.key === "ArrowLeft" || e.key === "ArrowDown" ? -5 : 5))));
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={right} alt={`${rightLabel} of the slice`} loading="lazy" draggable={false} className="absolute inset-0 h-full w-full object-contain" />
        <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={source} alt="Source slice" loading="lazy" draggable={false} className="absolute inset-0 h-full w-full object-contain" />
        </div>
        <div className="pointer-events-none absolute inset-y-0 w-px bg-white/90" style={{ left: `${pos}%` }}>
          <div className="absolute left-1/2 top-1/2 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/70 bg-deep text-white">
            <MoveHorizontal size={18} aria-hidden />
          </div>
        </div>
        <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/85 px-2 py-1 text-xs font-semibold text-white">Source</span>
        <span className="pointer-events-none absolute right-2 top-2 rounded bg-black/85 px-2 py-1 text-xs font-semibold text-soft">{rightLabel}</span>
      </div>
      {showControls && layers.length > 1 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-0.5 rounded-md border border-hair bg-field p-0.5" role="group" aria-label="Right side shows">
            {layers.map((l) => (
              <button key={l} type="button" onClick={() => setLayer(l)} aria-pressed={layer === l}
                className={`min-h-10 rounded px-2.5 py-1 text-xs font-semibold transition-colors ${layer === l ? "bg-wash text-accent" : "text-muted hover:bg-raised hover:text-ink"}`}>
                {LAYER_LABEL[l]}
              </button>
            ))}
          </div>
          {layer === "diff" && (
            <span className="flex items-center gap-1.5 text-[11px] text-muted">
              <i className="h-2.5 w-2.5 rounded-sm bg-[#ff2a2a]" /> brighter after the edit
              <i className="ml-2 h-2.5 w-2.5 rounded-sm bg-[#2a4bff]" /> darker
            </span>
          )}
          {layer === "ssim" && (
            <span className="flex items-center gap-1.5 text-[11px] text-muted">
              kept <i className="h-2.5 w-16 rounded-sm bg-[linear-gradient(90deg,#050d0d,#1a473d,#f29e26,#fff7d9)]" /> changed
              <span className="text-muted">(1 − local SSIM)</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
