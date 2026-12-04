"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { weightColour } from "./model-geometry";

type OrbitState = {
  weights: number[][];
  extent: number;
  selected: number;
  contraction: number;
  noise: number;
  moving: boolean;
};

const dotVertex = /* glsl */ `
  uniform float time;
  uniform float noise;
  uniform float scale;
  attribute float phase;
  varying float glow;

  void main() {
    float pulse = sin(time * 1.8 + phase * 6.28);
    vec3 p = position * (1.0 + noise * 0.32 * pulse);
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * view;
    gl_PointSize = scale * (1.4 + phase * phase * 2.5 + pulse * 0.55);
    glow = clamp(0.2 + 0.55 * (p.z + 1.0) / 2.0 + 0.2 * pulse, 0.18, 1.0);
  }
`;

const dotFragment = /* glsl */ `
  varying float glow;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    float spot = 1.0 - smoothstep(0.07, 0.49, d);
    vec3 colour = mix(vec3(0.17, 0.5, 0.94), vec3(0.65, 0.98, 1.0), glow);
    gl_FragColor = vec4(colour, spot * glow);
  }
`;

function pointShell() {
  const count = 2400;
  const points = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let index = 0; index < count; index++) {
    const y = 1 - (2 * (index + 0.5)) / count;
    const angle = index * goldenAngle;
    const radius = Math.sqrt(1 - y * y);
    const shell = index % 7 === 0 ? 0.65 + (index % 31) / 125 : 1;
    points.set([Math.cos(angle) * radius * shell, y * shell, Math.sin(angle) * radius * shell], index * 3);
    phases[index] = (index * 173 % 997) / 997;
  }
  return new THREE.BufferGeometry()
    .setAttribute("position", new THREE.BufferAttribute(points, 3))
    .setAttribute("phase", new THREE.BufferAttribute(phases, 1));
}

function makeRing(radius: number, x: number, y: number, colour: number, opacity: number) {
  const vertices = Array.from({ length: 120 }, (_, index) => {
    const angle = index / 120 * Math.PI * 2;
    return new THREE.Vector3(radius * Math.cos(angle), radius * Math.sin(angle), 0);
  });
  const geometry = new THREE.BufferGeometry().setFromPoints(vertices);
  const ring = new THREE.LineLoop(geometry, new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity }));
  ring.rotation.set(x, y, 0);
  return ring;
}

function paintMatrix(canvas: HTMLCanvasElement, state: OrbitState) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const size = canvas.width / state.weights.length;
  ctx.fillStyle = "#081b2a";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  state.weights.forEach((row, y) => row.forEach((value, x) => {
    ctx.fillStyle = weightColour(value, state.extent);
    ctx.fillRect(x * size, y * size, size - 2, size - 2);
  }));
  const row = Math.floor(state.selected / state.weights.length);
  const column = state.selected % state.weights.length;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.strokeRect(column * size + 1, row * size + 1, size - 4, size - 4);
}

export function ModelOrbit(state: OrbitState) {
  const host = useRef<HTMLDivElement>(null);
  const currentState = useRef(state);
  const invalidate = useRef<(() => void) | null>(null);

  useEffect(() => {
    currentState.current = state;
    invalidate.current?.();
  }, [state]);

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
    } catch {
      return;
    }

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera();
    camera.position.set(0, 0, 10);
    const rig = new THREE.Group();
    scene.add(rig);
    const orbit = new THREE.Group();
    orbit.position.x = -0.81;
    rig.add(orbit);

    const pointMaterial = new THREE.ShaderMaterial({
      vertexShader: dotVertex,
      fragmentShader: dotFragment,
      uniforms: { time: { value: 0 }, scale: { value: 1 }, noise: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const cloud = new THREE.Points(pointShell(), pointMaterial);
    orbit.add(cloud);
    const rings = new THREE.Group();
    rings.add(makeRing(1.11, 1.08, 0.42, 0x70dfff, 0.68));
    rings.add(makeRing(1.25, -0.94, 0.68, 0x5a8fdd, 0.47));
    rings.add(makeRing(1.39, 0.24, -0.29, 0x618eba, 0.27));
    orbit.add(rings);

    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(1.54, 1.54), new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }));
    sheet.position.set(1.16, 0.14, 0.28);
    sheet.rotation.set(-0.16, -0.48, -0.09);
    rig.add(sheet);
    const frame = new THREE.LineSegments(new THREE.EdgesGeometry(sheet.geometry), new THREE.LineBasicMaterial({ color: 0x78daff, transparent: true, opacity: 0.78 }));
    sheet.add(frame);

    const flowPaths = [
      new THREE.Vector3(-0.17, 0.56, 0.05), new THREE.Vector3(0.55, 0.88, 0.03),
      new THREE.Vector3(-0.13, -0.56, 0.05), new THREE.Vector3(0.54, -0.56, 0.03),
    ];
    const connector = new THREE.BufferGeometry().setFromPoints(flowPaths);
    rig.add(new THREE.LineSegments(connector, new THREE.LineBasicMaterial({ color: 0x71dcff, transparent: true, opacity: 0.47 })));
    const flowCount = 12;
    const flowPositions = new THREE.BufferAttribute(new Float32Array(flowCount * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const flowGeometry = new THREE.BufferGeometry().setAttribute("position", flowPositions);
    const flow = new THREE.Points(flowGeometry, new THREE.PointsMaterial({ color: 0x9bf5ff, size: 2.5, sizeAttenuation: false, transparent: true, opacity: 0.85 }));
    flow.frustumCulled = false;
    rig.add(flow);

    const pointer = new THREE.Vector2();
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = true;
    let animation = 0;
    let previousTime = 0;
    let time = 0;
    let radius = currentState.current.contraction;
    let lastState: OrbitState | undefined;

    function render(now: number) {
      animation = 0;
      if (!visible || document.hidden || renderer.domElement.hidden) return;
      const next = currentState.current;
      const animate = next.moving && !motion.matches;
      const delta = previousTime && animate ? Math.min(now - previousTime, 48) / 1000 : 0;
      time += delta;
      previousTime = now;
      radius = animate ? THREE.MathUtils.damp(radius, next.contraction, 9, delta) : next.contraction;

      if (lastState?.weights !== next.weights || lastState.selected !== next.selected) {
        paintMatrix(canvas, next);
        texture.needsUpdate = true;
      }
      lastState = next;
      pointMaterial.uniforms.time.value = time;
      pointMaterial.uniforms.noise.value = next.noise;
      cloud.scale.setScalar(1.1 * radius);
      cloud.rotation.set(0.15, time * 0.27, 0.17);
      rings.rotation.z = time * 0.14;
      for (let index = 0; index < flowCount; index++) {
        const path = (index % 2) * 2;
        const phase = (index / flowCount + time * 0.55) % 1;
        const from = flowPaths[path];
        const to = flowPaths[path + 1];
        flowPositions.setXYZ(index, THREE.MathUtils.lerp(from.x, to.x, phase), THREE.MathUtils.lerp(from.y, to.y, phase), 0.31);
      }
      flowPositions.needsUpdate = true;
      rig.rotation.x = motion.matches ? 0 : -pointer.y * 0.12;
      rig.rotation.y = motion.matches ? 0 : pointer.x * 0.15;
      renderer.render(scene, camera);
      if (animate) animation = requestAnimationFrame(render);
    }

    function draw() {
      if (!animation) animation = requestAnimationFrame(render);
    }
    invalidate.current = draw;

    function resize() {
      if (!container) return;
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (!width || !height) return;
      const aspect = width / height;
      const size = Math.max(3.25, 5.05 / aspect);
      camera.left = -(size * aspect) / 2;
      camera.right = -camera.left;
      camera.top = size / 2;
      camera.bottom = -camera.top;
      camera.near = 0.1;
      camera.far = 50;
      camera.updateProjectionMatrix();
      const pixelRatio = Math.min(window.devicePixelRatio, 1.7);
      pointMaterial.uniforms.scale.value = pixelRatio;
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height);
      draw();
    }

    function move(event: PointerEvent) {
      if (!container) return;
      const rect = container.getBoundingClientRect();
      pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, (event.clientY - rect.top) / rect.height * 2 - 1);
      if (currentState.current.moving) draw();
    }
    function resetPointer() {
      pointer.set(0, 0);
      draw();
    }
    function contextLost(event: Event) {
      event.preventDefault();
      renderer.domElement.hidden = true;
    }
    function contextRestored() {
      renderer.domElement.hidden = false;
      previousTime = 0;
      draw();
    }
    const observer = new ResizeObserver(resize);
    const viewport = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      previousTime = 0;
      draw();
    });
    container.appendChild(renderer.domElement);
    observer.observe(container);
    viewport.observe(container);
    renderer.domElement.addEventListener("webglcontextlost", contextLost);
    renderer.domElement.addEventListener("webglcontextrestored", contextRestored);
    container.addEventListener("pointermove", move);
    container.addEventListener("pointerleave", resetPointer);
    document.addEventListener("visibilitychange", draw);
    motion.addEventListener("change", draw);
    resize();

    return () => {
      invalidate.current = null;
      cancelAnimationFrame(animation);
      observer.disconnect();
      viewport.disconnect();
      renderer.domElement.removeEventListener("webglcontextlost", contextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", contextRestored);
      container.removeEventListener("pointermove", move);
      container.removeEventListener("pointerleave", resetPointer);
      document.removeEventListener("visibilitychange", draw);
      motion.removeEventListener("change", draw);
      scene.traverse((item) => {
        if (item instanceof THREE.Mesh || item instanceof THREE.Points || item instanceof THREE.Line) {
          item.geometry.dispose();
          if (item.material instanceof THREE.Material) item.material.dispose();
        }
      });
      texture.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={host} className="model-orbit" data-model-orbit aria-hidden="true"><div className="model-orbit-fallback" /></div>;
}
