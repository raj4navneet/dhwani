/**
 * Crisp 3D Chromatic Particle-Sheet Disturbance Background Engine (Gemini Nano Banana 3–inspired)
 *
 * Renders an undulating high-resolution lattice of crisp circular particles draped like a
 * flexible 3D sheet with traveling wave folds, diagonal creases, and optical per-particle
 * RGB chromatic aberration (splitting each dot into offset Red/Rose, Green/Mint, and
 * Blue/Cyan sub-dots proportional to wave curvature).
 *
 * Live MIDI notes inject smooth traveling ripple waves across the particle sheet.
 * Automatically pauses when hidden and respects prefers-reduced-motion.
 */

const FLUID_STORAGE_KEY = "dhwani_fluid_bg_v1";

let canvas = null;
let ctx = null;
let rafId = null;
let intensity = "subtle"; // "off" | "subtle" | "vivid"
let startTs = 0;
let lastFrameTs = 0;
let reducedMotion = false;
let initialized = false;

/** @type {Array<{ u: number, v: number, bornTs: number, strength: number }>} */
const ripples = [];

function resizeCanvas() {
  if (!canvas || typeof window === "undefined") return;
  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  const w = Math.max(480, Math.round(window.innerWidth * dpr));
  const h = Math.max(320, Math.round(window.innerHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

function evaluateSheetHeight(u, v, t, nowMs) {
  // Primary slow diagonal cloth swell
  const w1 = Math.sin(u * 5.2 + v * 3.1 - t * 0.00055) * 0.55;
  // Secondary cross-wave producing realistic organic folds/creases
  const w2 = Math.cos(u * 3.4 - v * 6.0 + t * 0.00042) * 0.42;
  // Subtle harmonic ridge
  const w3 = Math.sin((u * 8.5 - v * 4.2) + Math.sin(t * 0.00028) * 2.2) * 0.22;

  let z = w1 + w2 + w3;

  // Interactive MIDI note ripples traveling outward across the particle sheet
  for (let i = 0; i < ripples.length; i++) {
    const rp = ripples[i];
    const age = (nowMs - rp.bornTs) * 0.001;
    if (age > 2.8) continue;
    const dx = u - rp.u;
    const dy = (v - rp.v) * 0.65;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const front = age * 0.52;
    const envelope = Math.exp(-Math.pow((dist - front) * 7.5, 2)) * Math.exp(-age * 1.15);
    z += Math.sin((dist - front) * 26) * envelope * rp.strength * 1.15;
  }
  return z;
}

function renderFrame(ts) {
  if (!canvas || !ctx) return;
  if (intensity === "off") {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }

  // Smooth ~30fps cap for silky wave motion with low CPU/GPU usage
  if (lastFrameTs && (ts - lastFrameTs) < 32 && !reducedMotion) {
    rafId = requestAnimationFrame(renderFrame);
    return;
  }
  lastFrameTs = ts;

  const nowMs = ts;
  const t = ts - startTs;
  const w = canvas.width;
  const h = canvas.height;
  const isLight = typeof document !== "undefined" && document.documentElement?.dataset?.colorMode === "light";

  // Prune expired MIDI ripples
  while (ripples.length > 0 && (nowMs - ripples[0].bornTs) > 2900) {
    ripples.shift();
  }

  ctx.clearRect(0, 0, w, h);

  // Crisp regular dot-matrix lattice dimensions scaled cleanly to viewport aspect
  const cols = w >= 1600 ? 78 : (w >= 1000 ? 60 : 42);
  const rows = Math.max(24, Math.round(cols * (h / w)));
  const spacingX = w / (cols - 4);
  const spacingY = h / (rows - 4);
  const baseDotR = Math.max(1.25, Math.min(2.35, spacingX * 0.135));
  const vividMult = intensity === "vivid" ? 1.45 : 1.0;

  // Compute sheet displacements once, then batch draw R, G, B chromatic channels
  const points = [];
  const eps = 0.018;

  for (let r = -1; r <= rows + 1; r++) {
    const v = r / rows;
    for (let c = -1; c <= cols + 1; c++) {
      const u = c / cols;

      // Diagonal organic vignette mask (keeps lower-left calm while upper/right/ridge shimmers like reference)
      const diagWave = Math.sin(u * 2.2 - v * 1.6 + t * 0.00018) * 0.18;
      const ridgeMask = Math.max(0, Math.min(1, (u * 0.72 + (1 - v) * 0.58 + diagWave) - 0.14));
      if (ridgeMask < 0.04) continue;

      const z = evaluateSheetHeight(u, v, t, nowMs);
      const zx = (evaluateSheetHeight(u + eps, v, t, nowMs) - z) / eps;
      const zy = (evaluateSheetHeight(u, v + eps, t, nowMs) - z) / eps;

      // Project 3D cloth warp onto 2D screen coordinates
      const warpAmp = Math.min(w, h) * 0.028;
      const sx = (c - 1) * spacingX + zx * warpAmp * 0.22 + Math.sin(v * Math.PI) * z * warpAmp * 0.35;
      const sy = (r - 1) * spacingY + z * warpAmp + zy * warpAmp * 0.14;

      if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) continue;

      // Specular lighting along wave crests & crease slopes
      const slopeMag = Math.min(2.4, Math.sqrt(zx * zx + zy * zy) * 0.26);
      const crest = Math.max(0, Math.min(1, 0.45 + z * 0.38 + slopeMag * 0.32));
      const alpha = ridgeMask * crest * (isLight ? 0.34 : 0.44) * vividMult;
      if (alpha < 0.03) continue;

      // Per-particle optical RGB chromatic aberration offset vector along the wave slope!
      const dispScale = (1.15 + slopeMag * 2.15) * (baseDotR * 0.78) * vividMult;
      const angle = Math.atan2(zy, zx);
      const dx = Math.cos(angle) * dispScale;
      const dy = Math.sin(angle) * dispScale;

      const rad = baseDotR * (0.72 + crest * 0.58);
      points.push({ sx, sy, dx, dy, rad, alpha: Math.min(0.82, alpha) });
    }
  }

  // Group into 3 alpha buckets so crisp particles render fast with clean depth & optical RGB split
  ctx.globalCompositeOperation = isLight ? "multiply" : "lighter";
  const channels = isLight
    ? [
        { col: "230, 52, 98",  ox: -1, oy: -0.6 }, // Crimson-Red
        { col: "22, 168, 108", ox: 0,  oy: 0.7  }, // Emerald-Green
        { col: "36, 118, 235", ox: 1,  oy: -0.3 }  // Cobalt-Blue
      ]
    : [
        { col: "255, 68, 118", ox: -1, oy: -0.6 }, // Prism Red/Pink
        { col: "64, 240, 152", ox: 0,  oy: 0.75 }, // Prism Green/Mint
        { col: "66, 154, 255", ox: 1,  oy: -0.3 }  // Prism Blue/Cyan
      ];

  const buckets = [
    { min: 0.03, max: 0.18, a: isLight ? 0.14 : 0.18 },
    { min: 0.18, max: 0.36, a: isLight ? 0.28 : 0.36 },
    { min: 0.36, max: 1.00, a: isLight ? 0.46 : 0.62 }
  ];

  for (const ch of channels) {
    for (const b of buckets) {
      ctx.fillStyle = `rgba(${ch.col}, ${b.a})`;
      ctx.beginPath();
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        if (p.alpha < b.min || p.alpha >= b.max) continue;
        const px = p.sx + p.dx * ch.ox;
        const py = p.sy + p.dy * ch.oy;
        ctx.moveTo(px + p.rad, py);
        ctx.arc(px, py, p.rad, 0, Math.PI * 2);
      }
      ctx.fill();
    }
  }

  ctx.globalCompositeOperation = "source-over";

  if (!reducedMotion && !document.hidden && intensity !== "off") {
    rafId = requestAnimationFrame(renderFrame);
  } else {
    rafId = null;
  }
}

export function loadFluidBgPreference() {
  try {
    if (typeof localStorage === "undefined") return "subtle";
    const saved = localStorage.getItem(FLUID_STORAGE_KEY);
    if (saved === "off" || saved === "subtle" || saved === "vivid") return saved;
  } catch {}
  return "subtle";
}

export function setFluidBgIntensity(mode, { persist = true } = {}) {
  const next = (mode === "off" || mode === "subtle" || mode === "vivid") ? mode : "subtle";
  intensity = next;
  if (persist) {
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(FLUID_STORAGE_KEY, next);
    } catch {}
  }
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.dataset.fluidBg = next;
  }
  if (canvas) {
    canvas.style.opacity = next === "off" ? "0" : (next === "vivid" ? "1" : "0.86");
  }
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (next !== "off" && canvas && ctx) {
    lastFrameTs = 0;
    rafId = requestAnimationFrame(renderFrame);
  } else if (ctx && canvas) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  return next;
}

export function getFluidBgIntensity() {
  return intensity;
}

export function pulseFluidBg(strength = 0.45, normX = null) {
  if (intensity === "off" || reducedMotion) return;
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  const u = typeof normX === "number" ? Math.max(0.08, Math.min(0.92, normX)) : (0.25 + Math.random() * 0.55);
  const v = 0.25 + Math.random() * 0.48;
  ripples.push({ u, v, bornTs: now, strength: Math.max(0.25, Math.min(1.0, strength * 1.4)) });
  if (ripples.length > 8) ripples.shift();
}

export function refreshFluidBgTheme() {
  if (!canvas || !ctx || intensity === "off") return;
  if (reducedMotion || !rafId) {
    renderFrame(performance.now());
  }
}

export function initFluidBackground() {
  if (initialized || typeof document === "undefined" || typeof window === "undefined") return;
  canvas = document.getElementById("fluidBgCanvas");
  if (!canvas) return;
  ctx = canvas.getContext("2d");
  if (!ctx) return;

  initialized = true;
  startTs = performance.now();
  reducedMotion = Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  resizeCanvas();

  window.addEventListener("resize", () => {
    resizeCanvas();
    if (reducedMotion && intensity !== "off") renderFrame(performance.now());
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    } else if (intensity !== "off" && !reducedMotion && !rafId) {
      lastFrameTs = 0;
      rafId = requestAnimationFrame(renderFrame);
    }
  });

  setFluidBgIntensity(loadFluidBgPreference(), { persist: false });
}
