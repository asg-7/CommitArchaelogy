"use client";

import { useEffect, useRef } from "react";

interface Particle {
  x: number;
  y: number;
  z: number;
  theta: number;
  phi: number;
  seed: number;
  ringIdx: number;
  spokeIdx: number;
  isNodeTip: boolean;
  size: number;
  alpha: number;
}

const PARTICLE_COUNT = 720;
const CYCLE_SECONDS = 36;

function fract(v: number): number {
  return v - Math.floor(v);
}

function noise3(x: number, y: number, z: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return fract(n) * 2 - 1;
}

function smoothWeight(phase: number, center: number, width: number): number {
  const d = Math.min(
    Math.abs(phase - center),
    Math.abs(phase - center + 1),
    Math.abs(phase - center - 1)
  );
  if (d >= width) return 0;
  const t = 1 - d / width;
  return t * t * (3 - 2 * t);
}

/**
 * 3D generative touch/gravity-reactive monochrome white particle cloud.
 * Continuously transforms between a hollow petal-folded spherical nebula and
 * structured orbital rings, segmented arcs, starbursts, and hex-shell forms.
 */
export function VoidNebulaCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const boneHex = getComputedStyle(document.documentElement).getPropertyValue("--bone").trim();
    const boneRgb = /^#[0-9a-f]{6}$/i.test(boneHex)
      ? `${parseInt(boneHex.slice(1, 3), 16)}, ${parseInt(boneHex.slice(3, 5), 16)}, ${parseInt(boneHex.slice(5, 7), 16)}`
      : "237, 230, 213";

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const particles: Particle[] = [];
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const u = (i + 0.5) / PARTICLE_COUNT;
      const phi = Math.acos(1 - 2 * u);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const seed = fract(Math.sin(i * 19.31 + 0.7) * 43758.5453);
      particles.push({
        x: 0,
        y: 0,
        z: 0,
        theta,
        phi,
        seed,
        ringIdx: i % 6,
        spokeIdx: i % 24,
        isNodeTip: i % 29 === 0,
        size: 0.75 + seed * 1.45,
        alpha: 0.28 + seed * 0.65,
      });
    }

    let width = 0;
    let height = 0;
    let dpr = 1;

    // Normalized tilt + local canvas gravity cursor
    let normX = 0;
    let normY = 0;
    let targetNormX = 0;
    let targetNormY = 0;
    let cursorX = -9999;
    let cursorY = -9999;
    let gravityStrength = 0;
    let pointerActive = false;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    };

    resize();
    window.addEventListener("resize", resize);

    const updatePointer = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      cursorX = clientX - rect.left;
      cursorY = clientY - rect.top;
      targetNormX = (clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      targetNormY = (clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      pointerActive = true;
    };

    const onPointerMove = (e: PointerEvent) => {
      updatePointer(e.clientX, e.clientY);
    };

    const onPointerDown = (e: PointerEvent) => {
      updatePointer(e.clientX, e.clientY);
      // Extra gravity pull on touch/press
      gravityStrength = Math.min(1.4, gravityStrength + 0.5);
    };

    const onPointerUp = () => {
      pointerActive = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        updatePointer(e.touches[0].clientX, e.touches[0].clientY);
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("pointerleave", onPointerUp, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onPointerUp, { passive: true });

    let rafId = 0;
    let isInView = true;
    const startTime = performance.now();
    let lastFrameTime = startTime;
    let particleBudget = PARTICLE_COUNT;
    let slowFrames = 0;
    let fastFrames = 0;

    const stopLoop = () => {
      if (rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const renderFrame = (now: number) => {
      rafId = 0;
      if (!reducedMotion && (document.hidden || !isInView)) {
        return;
      }

      const elapsed = reducedMotion ? 2.4 : (now - startTime) * 0.001;
      const dt = Math.min(0.05, Math.max(0, (now - lastFrameTime) * 0.001));
      lastFrameTime = now;
      // Reduce drawing work when the device cannot sustain 24 frames per second.
      if (!reducedMotion) {
        slowFrames = dt > 1 / 24 ? slowFrames + 1 : 0;
        fastFrames = dt < 1 / 40 ? fastFrames + 1 : 0;
        if (slowFrames >= 8) {
          particleBudget = Math.max(120, Math.floor(particleBudget * 0.8));
          slowFrames = 0;
        } else if (fastFrames >= 90) {
          particleBudget = Math.min(PARTICLE_COUNT, particleBudget + 30);
          fastFrames = 0;
        }
      }
      const follow = reducedMotion ? 1 : 1 - Math.exp(-5.65 * dt);
      normX += (targetNormX - normX) * (1 - Math.exp(-3.08 * dt));
      normY += (targetNormY - normY) * (1 - Math.exp(-3.08 * dt));
      gravityStrength += ((pointerActive ? 1 : 0) - gravityStrength) * (1 - Math.exp(-5 * dt));

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const isWide = width >= 960;
      const centerX = isWide ? width * 0.69 : width * 0.5;
      const centerY = height * 0.5;
      const baseRadius = Math.min(width, height) * (isWide ? 0.36 : 0.38);

      // Gentle breathing motion (non-audio, calm organic swell)
      const breathe = 1 + Math.sin(elapsed * 0.65) * 0.025;

      // Morph weights across 5 formations (0..1 cycle)
      const cycle = (elapsed / CYCLE_SECONDS) % 1;
      const wNebula = smoothWeight(cycle, 0.0, 0.24) + smoothWeight(cycle, 0.96, 0.14);
      const wArcs = smoothWeight(cycle, 0.22, 0.22);
      const wOrbital = smoothWeight(cycle, 0.44, 0.22);
      const wStarburst = smoothWeight(cycle, 0.66, 0.2);
      const wHexShell = smoothWeight(cycle, 0.84, 0.2);
      const wSum = Math.max(0.001, wNebula + wArcs + wOrbital + wStarburst + wHexShell);

      const nW = wNebula / wSum;
      const aW = wArcs / wSum;
      const oW = wOrbital / wSum;
      const sW = wStarburst / wSum;
      const hW = wHexShell / wSum;

      const rotY = elapsed * 0.16 + normX * 0.35;
      const rotX = Math.sin(elapsed * 0.11) * 0.22 + normY * 0.25;
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
      const fov = baseRadius * 3.1;
      const gravityRadius = Math.max(170, baseRadius * 0.95);

      ctx.globalCompositeOperation = "lighter";

      // Pure white/silver guide rings during structured phases
      const ringStrength = Math.max(aW, oW, hW);
      if (ringStrength > 0.08) {
        ctx.save();
        ctx.translate(centerX, centerY);
        const ringCount = 5;
        for (let rIdx = 0; rIdx < ringCount; rIdx++) {
          const rScale = (0.58 + rIdx * 0.115) * breathe;
          const tilt = (rIdx - 2) * 0.42 + elapsed * 0.08 * (rIdx % 2 === 0 ? 1 : -1);
          ctx.save();
          ctx.rotate(tilt);
          ctx.beginPath();
          const rx = baseRadius * rScale;
          const ry = baseRadius * rScale * (0.34 + 0.55 * (1 - oW * 0.55));
          const segStart = (rIdx * 1.1 + elapsed * 0.2) % (Math.PI * 2);
          const segLen = Math.PI * (1.25 + 0.5 * Math.sin(elapsed * 0.4 + rIdx));
          ctx.ellipse(0, 0, rx, ry, 0, segStart, segStart + segLen);
          ctx.strokeStyle = `rgba(${boneRgb}, ${(0.14 * ringStrength).toFixed(3)})`;
          ctx.lineWidth = rIdx === 4 ? 1.35 : 0.85;
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      }

      for (let i = 0; i < Math.min(particleBudget, width < 700 ? 360 : PARTICLE_COUNT); i++) {
        const p = particles[i];

        // 1. Hollow spherical nebula with layered petal-like folds & curl swirl
        const petalFold =
          Math.sin(p.theta * 3 + elapsed * 0.45) *
          Math.cos(p.phi * 4 - elapsed * 0.35) *
          0.19;
        const curlA = noise3(
          Math.cos(p.theta) * 1.4 + elapsed * 0.18,
          Math.sin(p.phi) * 1.4,
          p.seed * 2.0
        );
        const rNebula = baseRadius * (0.78 + petalFold + curlA * 0.09) * breathe;
        const swirlTheta = p.theta + elapsed * 0.12 + curlA * 0.25;
        const nx = rNebula * Math.sin(p.phi) * Math.cos(swirlTheta);
        const ny = rNebula * Math.cos(p.phi);
        const nz = rNebula * Math.sin(p.phi) * Math.sin(swirlTheta);

        // 2. Segmented concentric arcs + radial filaments
        const arcRing = 0.42 + (p.ringIdx / 5) * 0.62;
        const isFilament = p.seed > 0.68;
        const arcAngle = p.theta + elapsed * (p.ringIdx % 2 === 0 ? 0.22 : -0.18);
        const arcR = isFilament
          ? baseRadius * (0.28 + fract(p.seed * 7.3) * 0.68) * breathe
          : baseRadius * arcRing * breathe;
        const ax = arcR * Math.cos(arcAngle);
        const ay = arcR * Math.sin(arcAngle) * 0.92;
        const az = (p.seed - 0.5) * baseRadius * 0.22;

        // 3. Intersecting 3D orbital rings
        const oAngle = p.theta * 2 + elapsed * (0.25 + p.ringIdx * 0.05);
        const oR = baseRadius * (0.64 + p.ringIdx * 0.085) * breathe;
        const oTilt = (p.ringIdx - 2.5) * 0.52;
        const ox0 = oR * Math.cos(oAngle);
        const oy0 = oR * Math.sin(oAngle) * 0.45;
        const ox = ox0;
        const oy = oy0 * Math.cos(oTilt) - oR * 0.4 * Math.sin(oTilt) * Math.sin(oAngle);
        const oz = oy0 * Math.sin(oTilt) + oR * 0.4 * Math.cos(oTilt) * Math.sin(oAngle);

        // 4. Radial starburst spokes
        const spokePhi = ((p.spokeIdx % 12) / 12) * Math.PI + 0.15;
        const spokeTheta =
          (Math.floor(p.spokeIdx / 12) * 0.5 + p.ringIdx / 6) * Math.PI * 2 + elapsed * 0.08;
        const spokeDist = baseRadius * (0.24 + fract(p.seed * 3.7) * 0.88) * breathe;
        const sx = spokeDist * Math.sin(spokePhi) * Math.cos(spokeTheta);
        const sy = spokeDist * Math.cos(spokePhi);
        const sz = spokeDist * Math.sin(spokePhi) * Math.sin(spokeTheta);

        // 5. Fragmented spherical shell + equatorial ring
        const quantPhi = Math.round(p.phi * 5) / 5;
        const hR = baseRadius * (p.ringIdx === 0 ? 1.08 : 0.84) * breathe;
        const hAngle = p.theta + (p.ringIdx === 0 ? elapsed * 0.3 : -elapsed * 0.1);
        const hx = hR * Math.sin(p.ringIdx === 0 ? Math.PI / 2 : quantPhi) * Math.cos(hAngle);
        const hy = hR * Math.cos(p.ringIdx === 0 ? Math.PI / 2 : quantPhi);
        const hz = hR * Math.sin(p.ringIdx === 0 ? Math.PI / 2 : quantPhi) * Math.sin(hAngle);

        const tx = nx * nW + ax * aW + ox * oW + sx * sW + hx * hW;
        const ty = ny * nW + ay * aW + oy * oW + sy * sW + hy * hW;
        const tz = nz * nW + az * aW + oz * oW + sz * sW + hz * hW;

        p.x += (tx - p.x) * follow;
        p.y += (ty - p.y) * follow;
        p.z += (tz - p.z) * follow;

        const rx = p.x * cosY - p.z * sinY;
        const rz1 = p.x * sinY + p.z * cosY;
        const ry = p.y * cosX - rz1 * sinX;
        const rz = p.y * sinX + rz1 * cosX;

        const scale = fov / Math.max(40, fov + rz);
        let px = centerX + rx * scale;
        let py = centerY + ry * scale;

        // Touch / Gravity cursor attraction + subtle orbital swirl
        let gravityBoost = 0;
        if (gravityStrength > 0.01 && cursorX > -500) {
          const dx = cursorX - px;
          const dy = cursorY - py;
          const dist = Math.hypot(dx, dy);
          if (dist < gravityRadius && dist > 1) {
            const falloff = Math.pow(1 - dist / gravityRadius, 1.6) * gravityStrength;
            const pull = falloff * 0.42;
            // Radial pull toward cursor + slight tangential swirl
            px += dx * pull - dy * falloff * 0.14;
            py += dy * pull + dx * falloff * 0.14;
            gravityBoost = falloff * 0.32;
          }
        }

        if (px < -10 || px > width + 10 || py < -10 || py > height + 10) continue;

        const depthAlpha = Math.max(0.08, Math.min(1, (scale - 0.55) * 1.45));
        const finalAlpha = Math.min(1, p.alpha * depthAlpha * 0.85 + gravityBoost);

        // Warm bone monochrome at all times
        const dotRadius = p.size * scale * (1 + gravityBoost * 0.4);
        ctx.fillStyle = `rgba(${boneRgb}, ${finalAlpha.toFixed(3)})`;

        if (p.isNodeTip && (sW > 0.25 || oW > 0.25 || hW > 0.25)) {
          ctx.strokeStyle = `rgba(${boneRgb}, ${(finalAlpha * 0.85).toFixed(3)})`;
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.arc(px, py, dotRadius * 2.3, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(px, py, dotRadius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.globalCompositeOperation = "source-over";

      if (!reducedMotion) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const resumeLoop = () => {
      if (!reducedMotion && !document.hidden && isInView && rafId === 0) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden) stopLoop();
      else resumeLoop();
    };
    const observer = typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(([entry]) => {
          isInView = entry.isIntersecting;
          if (isInView) resumeLoop();
          else stopLoop();
        })
      : null;
    observer?.observe(canvas);
    document.addEventListener("visibilitychange", onVisibilityChange);
    if (reducedMotion) renderFrame(performance.now());
    else resumeLoop();

    return () => {
      stopLoop();
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointerleave", onPointerUp);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onPointerUp);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        overflow: "hidden",
        background:
          "radial-gradient(circle at 69% 50%, var(--soil-1) 0%, var(--soil-0) 68%)",
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          width: "100%",
          height: "100%",
          display: "block",
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(ellipse at 0% 50%, var(--soil-0) 0%, var(--soil-0) 30%, color-mix(in srgb, var(--soil-0) 78%, transparent) 48%, color-mix(in srgb, var(--soil-0) 22%, transparent) 67%, transparent 82%)",
        }}
      />
    </div>
  );
}
