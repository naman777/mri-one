"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import { SliceStack } from "./slice-stack";

export function Hero() {
  const [edited, setEdited] = useState(false);
  return (
    <section className="relative overflow-hidden bg-[linear-gradient(180deg,#e8eff9_0%,#f4f6f9_100%)]">
      <div className="relative mx-auto grid min-h-[100svh] max-w-[1280px] items-center gap-10 px-6 pb-16 pt-28 md:px-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-14">
        <div className="max-w-[620px]">
          <div className="rise mb-6 inline-flex items-center gap-2 rounded-full border border-green/25 bg-white px-3 py-1.5 text-xs font-semibold text-accent" style={{ animationDelay: "80ms" }}>
            <span className="live-dot h-1.5 w-1.5 rounded-full bg-bright" /> Conditional diffusion · breast MRI · research preview
          </div>
          <h1 className="rise text-[44px] font-bold leading-[1.02] tracking-[-0.035em] text-ink sm:text-[58px] lg:text-[68px]" style={{ animationDelay: "160ms" }}>
            Same patient.<br />
            <span className="text-gradient">Different scanner.</span>
          </h1>
          <p className="rise mt-7 max-w-[540px] text-lg leading-relaxed text-ink/80" style={{ animationDelay: "260ms" }}>
            MRI-one edits a breast MRI slice so it looks as if another scanner took it: 1.5 T to 3.0 T, or GE to Siemens.
            Every edit is checked by independent readers and every export carries the seed, model and plan that made it.
          </p>
          <div className="rise mt-9 flex flex-wrap gap-3" style={{ animationDelay: "360ms" }}>
            <Link href="/datasets" className="btn-primary inline-flex min-h-[48px] items-center gap-2 rounded-lg px-6 text-[15px] font-semibold">
              Open the lab <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <Link href="/showcase" className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-hair bg-white px-6 text-[15px] font-semibold text-ink shadow-sm transition hover:border-green/50">
              <Sparkles className="h-4 w-4 text-accent" aria-hidden /> See best cases
            </Link>
          </div>
        </div>

        {/* Scanner viewport: imaging stays on a dark field, as in clinical viewers. */}
        <div className="rise relative" style={{ animationDelay: "300ms" }}>
          <div className="relative aspect-square overflow-hidden rounded-2xl sm:aspect-[5/4] bg-[radial-gradient(120%_90%_at_60%_40%,#123a6b_0%,#0b2240_55%,#071629_100%)] shadow-[0_30px_70px_-30px_rgba(11,34,64,0.6)] ring-1 ring-[#0b2240]/20">
            <SliceStack className="absolute inset-0" onPhase={setEdited} />
            <div className="pointer-events-none absolute left-4 top-4 font-mono text-[10px] uppercase tracking-[0.18em] text-white/55">
              Duke breast MRI · axial T1 · 24 slices
            </div>
            <div className="pointer-events-none absolute inset-x-4 bottom-4 flex flex-wrap items-center gap-2" aria-live="polite">
              <span className={`rounded-full border px-3 py-1 font-mono text-[11px] transition-all duration-500 ${!edited ? "border-white/40 bg-white/15 text-white" : "border-white/15 text-white/55"}`}>
                Source · scanned at 1.5 T
              </span>
              <span className="h-px w-6 bg-white/30" />
              <span className={`rounded-full border px-3 py-1 font-mono text-[11px] transition-all duration-500 ${edited ? "border-[#9cc2f5]/70 bg-[#9cc2f5]/20 text-white" : "border-white/15 text-white/55"}`}>
                MRI-one edit · 3.0 T requested
              </span>
            </div>
          </div>
          <p className="mt-3 hidden font-mono text-[11px] uppercase tracking-[0.16em] text-muted md:block">
            Real Duke slices and their saved edits · move the pointer to tilt
          </p>
        </div>
      </div>
    </section>
  );
}
