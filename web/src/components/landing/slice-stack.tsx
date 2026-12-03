"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

/*
 * Landing hero: real Duke axial T1 slices stacked in 3D. A scanner ring sweeps along the stack; each slice it
 * passes turns from the source scan into MRI-one's edit of that slice (requested 3.0 T), then the ring returns
 * and the stack turns back. Images are the service's own saved outputs (public/landing/sNNa.png = source,
 * sNNb.png = edit). The pointer tilts the stack.
 */

const N = 24;
const GAP = 0.2;
const SIZE = 2.5;

const sliceVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const sliceFrag = /* glsl */ `
  uniform sampler2D texA;
  uniform sampler2D texB;
  uniform float uMix;
  uniform float uGlow;
  uniform float uOpacity;
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    float a = texture2D(texA, vUv).r;
    float b = texture2D(texB, vUv).r;
    float lum = mix(a, b, uMix);
    // source slices read cool white, edited slices pick up a light blue cast
    vec3 cool = vec3(0.80, 0.90, 0.95);
    vec3 mint = vec3(0.62, 0.82, 1.00);
    vec3 col = lum * mix(cool, mint, uMix * 0.85);
    // scan band: a bright line that runs across the slice while the ring crosses it
    float band = smoothstep(0.035, 0.0, abs(vUv.y - fract(uTime * 0.35))) * uGlow;
    col += vec3(0.55, 0.78, 1.0) * band * 0.9;
    col += vec3(0.32, 0.58, 1.0) * uGlow * lum * 0.9;
    // thin frame so empty slices still read as planes
    float edge = max(smoothstep(0.012, 0.0, min(vUv.x, 1.0 - vUv.x)), smoothstep(0.012, 0.0, min(vUv.y, 1.0 - vUv.y)));
    col += vec3(0.45, 0.65, 1.0) * edge * (0.12 + uGlow * 0.6);
    float alpha = clamp(smoothstep(0.04, 0.35, lum) + edge * 0.5 + band * 0.4, 0.0, 1.0) * uOpacity;
    gl_FragColor = vec4(col * alpha, alpha);
  }
`;

const ringFrag = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv - 0.5;
    float r = length(p) * 2.0;
    float ring = smoothstep(0.05, 0.0, abs(r - 0.92)) + 0.35 * smoothstep(0.02, 0.0, abs(r - 0.80));
    float ticks = step(0.5, fract(atan(p.y, p.x) * 18.0 / 6.28318 + uTime * 0.2)) * smoothstep(0.03, 0.0, abs(r - 0.86));
    float fill = smoothstep(0.92, 0.0, r) * 0.06;
    vec3 col = vec3(0.55, 0.78, 1.0) * (ring + ticks * 0.6) + vec3(0.25, 0.8, 1.0) * fill;
    float a = clamp(ring + ticks * 0.6 + fill, 0.0, 1.0);
    gl_FragColor = vec4(col * a, a);
  }
`;

export function SliceStack({ className, onPhase }: { className?: string; onPhase?: (edited: boolean) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const phaseCb = useRef(onPhase);
  useEffect(() => {
    phaseCb.current = onPhase;
  }, [onPhase]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      return; // no WebGL: the hero falls back to the static image behind the canvas
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    el.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    camera.position.set(0, 0.35, 10);

    const rig = new THREE.Group();
    scene.add(rig);
    const stack = new THREE.Group();
    stack.rotation.set(0.24, -0.86, 0.03);
    rig.add(stack);

    const loader = new THREE.TextureLoader();
    const load = (url: string) => {
      const t = loader.load(url);
      t.colorSpace = THREE.NoColorSpace;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.anisotropy = 4;
      return t;
    };

    const geo = new THREE.PlaneGeometry(SIZE, SIZE);
    const slices: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; z: number; mix: number }[] = [];
    for (let i = 0; i < N; i++) {
      const id = String(i).padStart(2, "0");
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          texA: { value: load(`/landing/s${id}a.png`) },
          texB: { value: load(`/landing/s${id}b.png`) },
          uMix: { value: 0 }, uGlow: { value: 0 }, uOpacity: { value: 0.62 }, uTime: { value: 0 },
        },
        vertexShader: sliceVert, fragmentShader: sliceFrag,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      const z = (i - (N - 1) / 2) * GAP;
      mesh.position.z = z;
      stack.add(mesh);
      slices.push({ mesh, mat, z, mix: 0 });
    }

    // Scanner ring (the "bore") and its light sheet.
    const ringMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } }, vertexShader: sliceVert, fragmentShader: ringFrag,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(SIZE * 1.55, SIZE * 1.55), ringMat);
    stack.add(ring);
    const torus = new THREE.Mesh(
      new THREE.TorusGeometry(SIZE * 0.78, 0.018, 12, 160),
      new THREE.MeshBasicMaterial({ color: 0x8fbaf5, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending }),
    );
    stack.add(torus);
    const light = new THREE.PointLight(0x8fbaf5, 6, 6);
    stack.add(light);

    // Dust field.
    const P = 1400;
    const pos = new Float32Array(P * 3);
    for (let i = 0; i < P; i++) {
      const r = 3 + Math.random() * 9;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      pos.set([r * Math.sin(ph) * Math.cos(th), r * Math.sin(ph) * Math.sin(th) * 0.6, r * Math.cos(ph) - 2], i * 3);
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const dust = new THREE.Points(pg, new THREE.PointsMaterial({
      color: 0xa9c8f2, size: 0.022, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    scene.add(dust);

    const pointer = { x: 0, y: 0 };
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      pointer.y = ((e.clientY - r.top) / r.height) * 2 - 1;
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = `${w}px`;
      renderer.domElement.style.height = `${h}px`;
      camera.aspect = w / Math.max(h, 1);
      // the stack fills its viewport panel; pull back a little when the panel is tall
      camera.position.z = w / Math.max(h, 1) < 1 ? 11 : 9;
      rig.position.x = 0;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let visible = true;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { threshold: 0 });
    io.observe(el);

    const clock = new THREE.Timer();
    const half = (N - 1) / 2 * GAP + 0.25;
    const PERIOD = 9; // seconds for one sweep forward and back
    let lastEdited = false;
    let raf = 0;

    const frame = () => {
      raf = requestAnimationFrame(frame);
      if (!visible) return;
      clock.update();
      const t = reduce ? 2.2 : clock.getElapsed();
      // Ring position: ease forward (source -> edit), pause, ease back (edit -> source), pause.
      const ph = (t % PERIOD) / PERIOD;
      const ease = (x: number) => x * x * (3 - 2 * x);
      let s: number, forward: boolean;
      if (ph < 0.42) { s = ease(ph / 0.42); forward = true; }
      else if (ph < 0.5) { s = 1; forward = true; }
      else if (ph < 0.92) { s = 1 - ease((ph - 0.5) / 0.42); forward = false; }
      else { s = 0; forward = false; }
      const beamZ = -half + s * 2 * half;
      ring.position.z = beamZ;
      torus.position.z = beamZ;
      light.position.z = beamZ;
      ringMat.uniforms.uTime.value = t;
      for (const sl of slices) {
        const target = forward ? (sl.z < beamZ ? 1 : sl.mix > 0.5 ? 1 : 0) : (sl.z > beamZ ? 0 : sl.mix < 0.5 ? 0 : 1);
        sl.mix += (target - sl.mix) * 0.12;
        const d = Math.abs(sl.z - beamZ);
        sl.mat.uniforms.uMix.value = sl.mix;
        sl.mat.uniforms.uGlow.value = Math.max(0, 1 - d / 0.38);
        sl.mat.uniforms.uTime.value = t;
        sl.mat.uniforms.uOpacity.value = 0.13 + 0.87 * Math.max(0, 1 - d / 0.45);
      }
      const edited = s > 0.5;
      if (edited !== lastEdited) {
        lastEdited = edited;
        phaseCb.current?.(edited);
      }
      if (!reduce) {
        rig.rotation.y += ((pointer.x * 0.35) - rig.rotation.y) * 0.04;
        rig.rotation.x += ((pointer.y * 0.18) - rig.rotation.x) * 0.04;
      }
      stack.position.y = Math.sin(t * 0.6) * 0.06;
      dust.rotation.y = t * 0.015;
      renderer.render(scene, camera);
    };
    frame();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      ro.disconnect();
      io.disconnect();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => {
          Object.values((x as THREE.ShaderMaterial).uniforms ?? {}).forEach((u) => (u.value as THREE.Texture)?.dispose?.());
          x.dispose();
        });
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={host} className={className} aria-hidden />;
}
