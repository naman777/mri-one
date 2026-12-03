"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Layers3, Rows2, ScanLine } from "lucide-react";
import { useState } from "react";

const SliceStack = dynamic(() => import("./slice-stack").then((module) => module.SliceStack));
type Example = { id: string; source: string; target: string; images: { a: string; b: string } };

export function Hero({ example }: { example: Example }) {
  const [stack, setStack] = useState(false);
  const [edited, setEdited] = useState(false);
  const scans = [
    { src: example.images.a, label: "Acquired scan", setting: example.source, synthetic: false },
    { src: example.images.b, label: "Synthetic edit", setting: `${example.target} requested`, synthetic: true },
  ];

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

      <figure className="hero-viewer on-dark">
        <div className="viewer-toolbar">
          <span className="viewer-title"><ScanLine size={17} aria-hidden /> Scan comparison</span>
          <div className="viewer-switch" role="group" aria-label="Scan display">
            <button type="button" aria-pressed={!stack} onClick={() => setStack(false)} title="Paired slices">
              <Rows2 size={15} aria-hidden /><span>Pair</span>
            </button>
            <button type="button" aria-pressed={stack} onClick={() => { if (!stack) setEdited(false); setStack(true); }} title="Animated slice stack">
              <Layers3 size={15} aria-hidden /><span>Stack</span>
            </button>
          </div>
        </div>
        <div className="viewer-stage">
          {stack ? (
            <div className="viewer-stack">
              <Image src={edited ? example.images.b : example.images.a}
                alt={edited ? "Synthetic axial breast MRI slice" : "Acquired axial breast MRI slice"}
                width={128} height={128} className="stack-fallback" unoptimized />
              <SliceStack className="absolute inset-0" onPhase={setEdited} />
              <span className="viewer-stack-label">{edited ? "Synthetic edit" : "Acquired slices"}</span>
            </div>
          ) : (
            <div className="viewer-pair">
              {scans.map(({ src, label, setting, synthetic }) => (
                <div key={label} className="viewer-scan">
                  <div className="scan-window">
                    <Image src={src} alt={`${label} of the same axial breast MRI slice`}
                      width={128} height={128} unoptimized preload />
                    <span className="scan-corner top-left" aria-hidden />
                    <span className="scan-corner top-right" aria-hidden />
                    <span className="scan-corner bottom-left" aria-hidden />
                    <span className="scan-corner bottom-right" aria-hidden />
                  </div>
                  <div className="scan-caption">
                    <span className={synthetic ? "scan-kind synthetic" : "scan-kind"}>{label}</span>
                    <span>{setting}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        <figcaption className="viewer-footer">
          <span>Duke Breast Cancer MRI</span>
          <span>Axial T1 <span aria-hidden className="viewer-separator">/</span> {stack ? "Slice stack" : example.id}</span>
        </figcaption>
      </figure>
    </section>
  );
}
