/**
 * Moving Fluid Chromatic-Aberration Background Engine (Gemini Nano Banana 3–inspired)
 *
 * Renders smooth, slow-drifting liquid prism waves behind translucent glass surfaces,
 * splitting each organic fluid lobe into offset Red/Pink, Cyan/Blue, and Violet/Amber
 * spectral channels so edges exhibit luminous optical chromatic aberration without
 * distracting from note reading.
 *
 * Performance & Accessibility:
 * - Renders at low internal resolution (0.45x DPR, CSS scaled smoothly) -> < 1% GPU/CPU
 * - Automatically pauses when document.hidden === true
 * - Respects prefers-reduced-motion: reduce (renders one static prism frame)
 * - Softly responds to live played MIDI notes with an organic energy pulse
 */

const FLUID_STORAGE_KEY = "dhwani_fluid_bg_v1";

let canvas = null;
let ctx = null;
let rafId = null;
let intensity = "subtle"; // "off" | "subtle" | "vivid"
let energy = 0;
let startTs = 0;
let lastFrameTs = 0;
let reducedMotion = false;
let initialized = false;

const LOBES = [
  { x: 0.22, y: 0.26, rx: 0.34, ry: 0.24, sx: 0.00021, sy: 0.00017, phase: 0.4,  aberration: 1.0 },
  { x: 0.78, y: 0.22, rx: 0.36, ry: 0.26, sx: 0.00018, sy: 0.00023, phase: 2.1,  aberration: 1.2 },
  { x: 0.52, y: 0.78, rx: 0.42, ry: 0.25, sx: 0.00015, sy: 0.00019, phase: 4.0,  aberration: 0.9 },
  { x: 0.16, y: 0.76, rx: 0.28, ry: 0.22, sx: 0.00024, sy: 0.00014, phase: 5.2,  aberration: 1.1 }
];

function hexToRgba(hex, alpha) {
  const clean = (hex || "#00c2ff").trim().replace("#", "");
  if (clean.length !== 6) return `rgba(0, 194, 255, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(4)})`;
}

function readThemePrismColors() {
  if (typeof getComputedStyle === "undefined" || !document?.documentElement) {
    return { a: "#ff3b6b", b: "#00c8ff", c: "#8b5cf6", isLight: false };
  }
  const cs = getComputedStyle(document.documentElement);
  const a = cs.getPropertyValue("--chroma-a").trim() || "#ff3b6b";
  const b = cs.getPropertyValue("--chroma-b").trim() || "#00c8ff";
  const c = cs.getPropertyValue("--chroma-c").trim() || "#8b5cf6";
  const isLight = document.documentElement.dataset.colorMode === "light";
  return { a, b, c, isLight };
}

function resizeCanvas() {
  if (!canvas || typeof window === "undefined") return;
  const scale = 0.38;
  const w = Math.max(320, Math.round(window.innerWidth * scale));
  const h = Math.max(200, Math.round(window.innerHeight * scale));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

function drawFluidRibbon(c, cx, cy, rad, angle, colorHex, alpha) {
  c.save();
  c.translate(cx, cy);
  c.rotate(angle);
  c.scale(1.45, 0.78);
  const grad = c.createRadialGradient(0, 0, rad * 0.04, 0, 0, rad);
  grad.addColorStop(0, hexToRgba(colorHex, alpha));
  grad.addColorStop(0.42, hexToRgba(colorHex, alpha * 0.52));
  grad.addColorStop(0.78, hexToRgba(colorHex, alpha * 0.12));
  grad.addColorStop(1, hexToRgba(colorHex, 0));
  c.fillStyle = grad;
  c.beginPath();
  c.arc(0, 0, rad, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

function renderFrame(ts) {
  if (!canvas || !ctx) return;
  if (intensity === "off") {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }

  // Throttle to ~30fps for buttery silk motion at minimal GPU cost
  if (lastFrameTs && (ts - lastFrameTs) < 32 && !reducedMotion) {
    rafId = requestAnimationFrame(renderFrame);
    return;
  }
  lastFrameTs = ts;

  const t = ts - startTs;
  const w = canvas.width;
  const h = canvas.height;
  const { a, b, c: colC, isLight } = readThemePrismColors();

  // Smooth energy decay from played MIDI notes
  energy *= 0.94;
  if (energy < 0.002) energy = 0;

  const mult = intensity === "vivid" ? 1.55 : 1.0;
  const baseAlpha = (isLight ? 0.16 : 0.20) * mult * (1 + energy * 0.42);
  const shiftBase = Math.min(w, h) * (0.026 + energy * 0.018) * mult;

  ctx.clearRect(0, 0, w, h);
  ctx.globalCompositeOperation = isLight ? "multiply" : "screen";

  for (let i = 0; i < LOBES.length; i++) {
    const lobe = LOBES[i];
    const driftX = Math.sin(t * lobe.sx + lobe.phase) * 0.12 + Math.cos(t * lobe.sy * 0.7 + i) * 0.05;
    const driftY = Math.cos(t * lobe.sy + lobe.phase * 1.3) * 0.11 + Math.sin(t * lobe.sx * 0.8 + i) * 0.05;
    const cx = (lobe.x + driftX) * w;
    const cy = (lobe.y + driftY) * h;
    const rad = Math.min(w, h) * (lobe.rx + Math.sin(t * 0.0003 + lobe.phase) * 0.035) * (1 + energy * 0.08);
    const angle = Math.sin(t * 0.00018 + lobe.phase) * 0.9 + i * 0.7;

    // Chromatic Aberration Dispersion: 3 slightly offset spectral passes (Red, Cyan, Violet)
    const disp = shiftBase * lobe.aberration;
    const dx = Math.cos(angle + 0.5) * disp;
    const dy = Math.sin(angle + 0.5) * disp;

    drawFluidRibbon(ctx, cx - dx, cy - dy * 0.6, rad, angle, a, baseAlpha);
    drawFluidRibbon(ctx, cx + dx, cy + dy * 0.6, rad * 1.04, angle + 0.12, b, baseAlpha * 0.95);
    drawFluidRibbon(ctx, cx + dy * 0.45, cy - dx * 0.45, rad * 0.92, angle - 0.15, colC, baseAlpha * 0.85);
  }

  // Soft liquid prism sweep ribbon across center horizon
  const waveY = h * (0.48 + Math.sin(t * 0.00022) * 0.08);
  const waveX = w * (0.5 + Math.cos(t * 0.00016) * 0.18);
  const waveRad = Math.max(w, h) * 0.32;
  drawFluidRibbon(ctx, waveX - shiftBase * 1.4, waveY, waveRad, 0.25, a, baseAlpha * 0.55);
  drawFluidRibbon(ctx, waveX + shiftBase * 1.4, waveY + shiftBase * 0.3, waveRad, 0.28, b, baseAlpha * 0.55);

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
    canvas.style.opacity = next === "off" ? "0" : (next === "vivid" ? "1" : "0.82");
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

export function pulseFluidBg(strength = 0.45) {
  if (intensity === "off" || reducedMotion) return;
  energy = Math.min(1.0, energy + Math.max(0.05, Math.min(0.6, strength)));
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
