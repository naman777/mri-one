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
  float roundBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
  void main() {
    float a = texture2D(texA, vUv).r;
    float b = texture2D(texB, vUv).r;
    float lum = mix(a, b, uMix);
    // Drawn for a light page: tissue reads as navy ink; edited slices shift to clinical blue.
    vec3 navy = vec3(0.075, 0.137, 0.227);
    vec3 blue = vec3(0.114, 0.388, 0.769);
    vec3 beam = vec3(0.36, 0.62, 1.0);
    vec3 tissue = mix(navy, blue, uMix * 0.9);
    tissue = mix(tissue, beam, uGlow * 0.35);
    float ta = smoothstep(0.06, 0.6, lum) * 0.94;
    // frosted-glass plate with rounded corners so each slice reads as a card
    float d = roundBox(vUv - 0.5, vec2(0.5), 0.06);
    float inside = smoothstep(0.004, -0.004, d);
    float edge = smoothstep(0.012, 0.0, abs(d + 0.004));
    vec3 glass = vec3(0.93, 0.96, 1.0);
    float ga = 0.16 + uGlow * 0.22;
    vec3 col = mix(glass, tissue, ta);
    float alpha = max(ta, ga) * inside;
    // scan band: a line that runs across the slice while the ring crosses it
    float band = smoothstep(0.03, 0.0, abs(vUv.y - fract(uTime * 0.35))) * uGlow * inside;
    col = mix(col, beam, band * 0.8);
    alpha = max(alpha, band * 0.7);
    col = mix(col, blue, edge * 0.85);
    alpha = max(alpha, edge * (0.28 + uGlow * 0.6));
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0) * uOpacity);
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
    float fill = smoothstep(0.92, 0.0, r) * 0.05;
    vec3 blue = vec3(0.114, 0.388, 0.769);
    vec3 sky = vec3(0.45, 0.68, 1.0);
    float line = clamp(ring + ticks * 0.6, 0.0, 1.0);
    vec3 col = mix(sky, blue, line);
    float a = clamp(line * 0.85 + fill, 0.0, 1.0);
    gl_FragColor = vec4(col, a);
  }
`;

export function SliceStack({ className, onPhase, onUnavailable }: {
  className?: string;
  onPhase?: (edited: boolean) => void;
  onUnavailable?: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const phaseCb = useRef(onPhase);
  const failCb = useRef(onUnavailable);
  useEffect(() => {
    phaseCb.current = onPhase;
    failCb.current = onUnavailable;
  }, [onPhase, onUnavailable]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      failCb.current?.(); // no WebGL: the hero shows a static slice instead
      return;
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
        transparent: true, depthWrite: false, blending: THREE.NormalBlending, side: THREE.DoubleSide,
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
      transparent: true, depthWrite: false, blending: THREE.NormalBlending, side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(SIZE * 1.55, SIZE * 1.55), ringMat);
    stack.add(ring);
    const torus = new THREE.Mesh(
      new THREE.TorusGeometry(SIZE * 0.78, 0.018, 12, 160),
      new THREE.MeshBasicMaterial({ color: 0x1d63c4, transparent: true, opacity: 0.75, depthWrite: false }),
    );
    stack.add(torus);

    // Floating particles around the stack.
    const P = 700;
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
      color: 0x2f74d0, size: 0.03, transparent: true, opacity: 0.32, depthWrite: false,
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
      camera.position.z = w / Math.max(h, 1) < 1 ? 12 : 10.4;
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
      ringMat.uniforms.uTime.value = t;
      for (const sl of slices) {
        const target = forward ? (sl.z < beamZ ? 1 : sl.mix > 0.5 ? 1 : 0) : (sl.z > beamZ ? 0 : sl.mix < 0.5 ? 0 : 1);
        sl.mix += (target - sl.mix) * 0.12;
        const d = Math.abs(sl.z - beamZ);
        sl.mat.uniforms.uMix.value = sl.mix;
        sl.mat.uniforms.uGlow.value = Math.max(0, 1 - d / 0.38);
        sl.mat.uniforms.uTime.value = t;
        sl.mat.uniforms.uOpacity.value = 0.2 + 0.8 * Math.max(0, 1 - d / 0.45);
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
      // gentle float: bob and sway so the stack hangs in the page
      stack.position.y = Math.sin(t * 0.6) * 0.12;
      stack.rotation.z = 0.03 + Math.sin(t * 0.35) * 0.025;
      stack.rotation.y = -0.86 + Math.sin(t * 0.25) * 0.06;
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
