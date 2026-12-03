"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ScanLine } from "lucide-react";
import { useState } from "react";

const SliceStack = dynamic(() => import("./slice-stack").then((module) => module.SliceStack), { ssr: false });
type Example = { id: string; source: string; target: string; images: { a: string; b: string } };

export function Hero({ example }: { example: Example }) {
  const [edited, setEdited] = useState(false);
  const [noGL, setNoGL] = useState(false);

  return (
    <section className="landing-wrap landing-hero">
      <div className="hero-copy">
        <p className="hero-context"><ScanLine size={18} aria-hidden /> Breast MRI research</p>
        <h1>Same patient.<br />Different scanner.</h1>
        <p className="hero-description">Explore how scanner settings change breast MRI. Compare acquired slices with synthetic edits, check how independent models read them and build reproducible research datasets.</p>
        <div className="hero-actions">
          <Link href="/datasets" className="landing-button btn-primary">Open the lab <ArrowRight size={17} aria-hidden /></Link>
          <Link href="/showcase" className="landing-button landing-button-quiet">Browse saved edits</Link>
        </div>
      </div>

      <figure className="hero-visual" aria-label="Animated stack of axial breast MRI slices being edited from the acquired setting to a synthetic one">
        <div className="hero-glow" aria-hidden />
        <div className="hero-grid" aria-hidden />
        {noGL ? (
          <div className="hero-fallback">
            <Image src={example.images.a} alt="Acquired axial breast MRI slice" width={128} height={128} unoptimized />
          </div>
        ) : (
          <SliceStack className="hero-canvas" onPhase={setEdited} onUnavailable={() => setNoGL(true)} />
        )}

        <div className={`hero-chip hero-chip-source${edited ? "" : " is-active"}`}>
          <Image src={example.images.a} alt="" width={128} height={128} unoptimized preload />
          <span>
            <strong>Acquired</strong>
            <small>{example.source}</small>
          </span>
        </div>
        <div className={`hero-chip hero-chip-edit${edited ? " is-active" : ""}`}>
          <Image src={example.images.b} alt="" width={128} height={128} unoptimized preload />
          <span>
            <strong>Synthetic edit</strong>
            <small>{example.target} requested</small>
          </span>
        </div>
        <figcaption className="hero-caption">
          <span className="hero-caption-dot" aria-hidden />
          Duke Breast Cancer MRI <span aria-hidden>·</span> Axial T1 <span aria-hidden>·</span> {edited ? "edited slices" : "acquired slices"}
        </figcaption>
      </figure>
    </section>
  );
}
