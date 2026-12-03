"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import { SliceStack } from "./slice-stack";

export function Hero() {
  const [edited, setEdited] = useState(false);
  return (
    <section className="relative min-h-[100svh] overflow-hidden">
      {/* backdrop glows */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(900px_600px_at_70%_45%,rgba(47,213,159,0.16),transparent_65%),radial-gradient(700px_500px_at_15%_90%,rgba(56,189,248,0.10),transparent_60%)]" />
      <div className="pointer-events-none absolute inset-0 opacity-[0.35] [background-image:linear-gradient(rgba(124,242,198,0.06)_1px,transparent_1px),linear-gradient(90deg,rgba(124,242,198,0.06)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:radial-gradient(ellipse_at_65%_45%,black_10%,transparent_70%)]" />

      <SliceStack className="absolute inset-0 opacity-40 sm:opacity-60 lg:left-[34%] lg:opacity-100" onPhase={setEdited} />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-paper/80 via-paper/40 to-paper/10 lg:from-paper/60 lg:via-transparent lg:to-transparent" />

      <div className="relative z-10 mx-auto flex min-h-[100svh] max-w-[1280px] flex-col justify-center px-6 pb-24 pt-28 md:px-10">
        <div className="max-w-[620px]">
          <div className="rise mb-6 inline-flex items-center gap-2 rounded-full border border-green/25 bg-mint/50 px-3 py-1.5 text-xs font-semibold text-accent backdrop-blur" style={{ animationDelay: "80ms" }}>
            <span className="live-dot h-1.5 w-1.5 rounded-full bg-bright" /> Conditional diffusion · breast MRI · research preview
          </div>
          <h1 className="rise font-[family-name:var(--font-display)] text-[46px] font-bold leading-[0.98] tracking-[-0.04em] sm:text-[64px] lg:text-[84px]" style={{ animationDelay: "160ms" }}>
            Same patient.<br />
            <span className="text-gradient">Different scanner.</span>
          </h1>
          <p className="rise mt-7 max-w-[540px] text-lg leading-relaxed text-ink/80" style={{ animationDelay: "260ms" }}>
            MRI-one edits a breast MRI slice so it looks as if another scanner took it: 1.5 T to 3.0 T, or GE to Siemens.
            Every edit is checked by independent readers and every export carries the seed, model and plan that made it.
          </p>
          <div className="rise mt-9 flex flex-wrap gap-3" style={{ animationDelay: "360ms" }}>
            <Link href="/datasets" className="btn-primary inline-flex min-h-[48px] items-center gap-2 rounded-xl px-6 text-[15px] font-semibold">
              Open the lab <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <Link href="/showcase" className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-hair bg-raised/60 px-6 text-[15px] font-semibold backdrop-blur transition hover:border-green/40">
              <Sparkles className="h-4 w-4 text-accent" aria-hidden /> See best cases
            </Link>
          </div>
        </div>

        <div className="pointer-events-none absolute bottom-10 right-6 hidden items-center gap-3 md:right-10 lg:flex" aria-live="polite">
          <span className={`rounded-full border px-3 py-1.5 font-mono text-xs transition-all duration-500 ${!edited ? "border-white/30 bg-white/10 text-white" : "border-hair text-muted"}`}>
            Source · scanned at 1.5 T
          </span>
          <span className="h-px w-10 bg-gradient-to-r from-white/30 to-bright" />
          <span className={`rounded-full border px-3 py-1.5 font-mono text-xs transition-all duration-500 ${edited ? "border-green/50 bg-mint text-accent shadow-[0_0_24px_-4px_rgba(47,213,159,0.7)]" : "border-hair text-muted"}`}>
            MRI-one edit · 3.0 T requested
          </span>
        </div>
        <div className="absolute bottom-10 left-6 hidden font-mono text-[11px] uppercase tracking-[0.18em] text-muted md:left-10 md:block">
          24 real Duke slices · move the pointer to tilt
        </div>
      </div>
    </section>
  );
}
