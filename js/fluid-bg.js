/**
 * Optical 3D Chromatic-Aberration Silk Sheet + Ambient Prism Glow Engine
 *
 * Visual Architecture:
 * - Soft ambient blurred prism glow blobs (reading theme --chroma-a/b/c tokens) gently
 *   illuminate the deep canvas with ruby-magenta, electric cyan, and deep violet tone.
 * - A fine, densely woven 3D undulating silk micro-dot sheet drapes across the prism field,
 *   composited through 3 radially sheared optical-lens RGB channels (`screen` in Dark Mode,
 *   `multiply` in Light Mode) so folds reveal vivid chromatic aberration rather than white.
 *
 * Ultra-Subtle Sound-Only Physics:
 * - 100% still and 0% CPU/GPU when silent (requestAnimationFrame stops completely).
 * - Wakes immediately when ANY note plays (physical MIDI, REAPER Bridge, virtual/computer
 *   keys, Demo, Melody Loop, Songs, Browse previews, Diatonic chords).
 * - Uses a gentle low-pass smoothed energy envelope and whisper-subtle wave displacement so
 *   motion is calm, silky, and never distracting, settling smoothly back to stillness.
 */

const FLUID_STORAGE_KEY = "dhwani_fluid_bg_v1";

let canvas = null;
let ctx = null;
let bufMask = null;
let ctxMask = null;
let bufR = null;
let ctxR = null;
let bufG = null;
let ctxG = null;
let bufB = null;
let ctxB = null;

let rafId = null;
let intensity = "subtle"; // "off" | "subtle" | "vivid"
let wavePhase = 0.85;     // Advances strictly while sound/notes are active
let lastFramePerfMs = 0;
let reducedMotion = false;
let initialized = false;

let targetEnergy = 0;
let smoothedEnergy = 0;
let heldNoteCount = 0;
let lastNoteNormX = 0.5;
let smoothedNoteX = 0.5;

let themeColors = {
  a: [255, 52, 108],
  b: [0, 198, 255],
  c: [139, 92, 246]
};

/** @type {Array<{ u: number, v: number, bornMs: number, strength: number, pitchRatio: number }>} */
const ripples = [];

function parseHexToRgb(str, fallback) {
  if (!str) return fallback;
  const s = String(str).trim();
  const hex = s.startsWith("#") ? s.slice(1) : "";
  if (hex.length === 6) {
    const n = parseInt(hex, 16);
    if (Number.isFinite(n)) return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return fallback;
}

function readThemeChroma() {
  if (typeof document === "undefined" || typeof getComputedStyle === "undefined") return;
  const cs = getComputedStyle(document.documentElement);
  themeColors = {
    a: parseHexToRgb(cs.getPropertyValue("--chroma-a"), [255, 52, 108]),
    b: parseHexToRgb(cs.getPropertyValue("--chroma-b"), [0, 198, 255]),
    c: parseHexToRgb(cs.getPropertyValue("--chroma-c"), [139, 92, 246])
  };
}

function createOffscreen(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function resizeCanvas() {
  if (!canvas || typeof window === "undefined") return;
  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  const w = Math.max(480, Math.round(window.innerWidth * dpr));
  const h = Math.max(320, Math.round(window.innerHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const bw = Math.max(420, Math.min(900, Math.round(window.innerWidth * 0.6)));
  const bh = Math.max(260, Math.round(bw * (window.innerHeight / Math.max(1, window.innerWidth))));
  if (!bufMask || bufMask.width !== bw || bufMask.height !== bh) {
    bufMask = createOffscreen(bw, bh);
    ctxMask = bufMask.getContext("2d");
    bufR = createOffscreen(bw, bh);
    ctxR = bufR.getContext("2d");
    bufG = createOffscreen(bw, bh);
    ctxG = bufG.getContext("2d");
    bufB = createOffscreen(bw, bh);
    ctxB = bufB.getContext("2d");
  }
}

function evaluateSheet(u, v, phase, nowMs) {
  // Gentle 3D cloth wave folds & diagonal silk creases (strictly still until phase advances from sound)
  const w1 = Math.sin(u * 4.2 + v * 2.7 - phase * 0.42) * 0.54;
  const w2 = Math.cos(u * 2.8 - v * 5.0 + phase * 0.31) * 0.42;
  const creaseArg = (u * 3.6 + v * 3.0) - 2.55 + Math.sin(phase * 0.24) * 0.48;
  const crease = Math.exp(-creaseArg * creaseArg * 1.15) * Math.sin(creaseArg * 3.0) * 0.6;

  let z = w1 + w2 + crease;
  let rippleGlow = 0;

  // Whisper-subtle expanding acoustic ripples from played notes
  for (let i = 0; i < ripples.length; i++) {
    const rp = ripples[i];
    const age = (nowMs - rp.bornMs) * 0.001;
    if (age < 0 || age > 1.75) continue;

    const dx = u - rp.u;
    const dy = (v - rp.v) * 0.7;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const speed = 0.44 + rp.pitchRatio * 0.1;
    const front = age * speed;
    const delta = dist - front;

    const ringEnv = Math.exp(-(delta * delta) * 26) * Math.exp(-age * 1.65);
    const amp = ringEnv * rp.strength;

    // Very subtle physical lift & soft ring highlight (never jarring)
    z += Math.sin(delta * 15) * amp * 0.34;
    rippleGlow += amp * 0.38;
  }

  return { z, rippleGlow };
}

function tintChannel(targetCtx, sourceCanvas, colorStyle, w, h) {
  targetCtx.globalCompositeOperation = "copy";
  targetCtx.drawImage(sourceCanvas, 0, 0);
  targetCtx.globalCompositeOperation = "source-in";
  targetCtx.fillStyle = colorStyle;
  targetCtx.fillRect(0, 0, w, h);
  targetCtx.globalCompositeOperation = "source-over";
}

function drawAmbientPrismBlobs(targetCtx, w, h, phase, energy, isLight, vividMult) {
  const [ra, ga, ba] = themeColors.a;
  const [rb, gb, bb] = themeColors.b;
  const [rc, gc, bc] = themeColors.c;

  // Soft blurred atmospheric prism blobs layered gently beneath the optical dot-sheet
  const baseA = (isLight ? 0.10 : 0.14) * vividMult * (1 + energy * 0.18);
  const drift = Math.sin(phase * 0.35) * 0.025;
  const driftY = Math.cos(phase * 0.28) * 0.02;

  const blobs = [
    { x: (0.76 + drift) * w,  y: (0.18 + driftY) * h, r: Math.max(w, h) * 0.48, rgb: [ra, ga, ba], a: baseA * 1.05 },
    { x: (0.28 - drift) * w,  y: (0.22 - driftY) * h, r: Math.max(w, h) * 0.44, rgb: [rb, gb, bb], a: baseA * 0.95 },
    { x: (0.82 - driftY) * w, y: (0.74 + drift) * h,  r: Math.max(w, h) * 0.46, rgb: [rc, gc, bc], a: baseA * 0.9 }
  ];

  targetCtx.globalCompositeOperation = isLight ? "multiply" : "screen";
  for (const bl of blobs) {
    const g = targetCtx.createRadialGradient(bl.x, bl.y, 0, bl.x, bl.y, bl.r);
    g.addColorStop(0, `rgba(${bl.rgb[0]}, ${bl.rgb[1]}, ${bl.rgb[2]}, ${bl.a.toFixed(4)})`);
    g.addColorStop(0.52, `rgba(${bl.rgb[0]}, ${bl.rgb[1]}, ${bl.rgb[2]}, ${(bl.a * 0.42).toFixed(4)})`);
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    targetCtx.fillStyle = g;
    targetCtx.fillRect(0, 0, w, h);
  }
}

function hasActiveMotion() {
  return !reducedMotion && (ripples.length > 0 || heldNoteCount > 0 || targetEnergy > 0.003 || smoothedEnergy > 0.003);
}

function renderFrame(forceImmediate = false) {
  if (!canvas || !ctx || !bufMask || !ctxMask) return;
  if (intensity === "off") {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    rafId = null;
    return;
  }

  const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
  if (!forceImmediate && lastFramePerfMs && (nowMs - lastFramePerfMs) < 30 && !reducedMotion) {
    rafId = requestAnimationFrame(() => renderFrame(false));
    return;
  }
  const dtSec = lastFramePerfMs ? Math.min(0.08, Math.max(0.001, (nowMs - lastFramePerfMs) * 0.001)) : 0.033;
  lastFramePerfMs = nowMs;

  // Prune finished ripples
  while (ripples.length > 0 && (nowMs - ripples[0].bornMs) > 1800) {
    ripples.shift();
  }

  // Ultra-smooth, subtle low-pass energy envelope (never jerky or strong!)
  const heldFloor = Math.min(0.32, heldNoteCount * 0.09);
  targetEnergy = Math.max(heldFloor, targetEnergy * Math.exp(-dtSec * 2.8));
  if (targetEnergy < 0.003 && heldNoteCount === 0 && ripples.length === 0) {
    targetEnergy = 0;
  }
  smoothedEnergy += (targetEnergy - smoothedEnergy) * Math.min(1, dtSec * 3.0);
  if (smoothedEnergy < 0.002 && targetEnergy === 0) {
    smoothedEnergy = 0;
  }
  smoothedNoteX += (lastNoteNormX - smoothedNoteX) * Math.min(1, dtSec * 2.2);

  // Very subtle cloth glide strictly while sound is active
  if (smoothedEnergy > 0) {
    wavePhase += dtSec * (smoothedEnergy * 0.28);
  }

  const phase = wavePhase;
  const w = canvas.width;
  const h = canvas.height;
  const bw = bufMask.width;
  const bh = bufMask.height;
  const isLight = typeof document !== "undefined" && document.documentElement?.dataset?.colorMode === "light";
  const vividMult = intensity === "vivid" ? 1.32 : 1.0;

  // 1. Render dense fine 3D micro-dot silk mesh into offscreen luminance buffer
  ctxMask.clearRect(0, 0, bw, bh);

  const cols = bw >= 760 ? 114 : (bw >= 560 ? 86 : 62);
  const rows = Math.max(36, Math.round(cols * (bh / bw)));
  const stepX = bw / (cols - 4);
  const stepY = bh / (rows - 4);
  const baseR = Math.max(0.85, Math.min(1.5, stepX * 0.195));
  const warpAmp = Math.min(bw, bh) * (0.032 + smoothedEnergy * 0.006);
  const eps = 0.022;

  const buckets = [
    { min: 0.05, max: 0.20, a: 0.16, pts: [] },
    { min: 0.20, max: 0.42, a: 0.34, pts: [] },
    { min: 0.42, max: 0.68, a: 0.56, pts: [] },
    { min: 0.68, max: 9.99, a: 0.78, pts: [] }
  ];

  for (let r = -1; r <= rows + 1; r++) {
    const v = r / rows;
    for (let c = -1; c <= cols + 1; c++) {
      const u = c / cols;

      const s0 = evaluateSheet(u, v, phase, nowMs);
      const diagSwell = Math.sin(u * 2.1 - v * 1.5 + phase * 0.16) * 0.14;
      const baseMask = Math.max(0, Math.min(1, (u * 0.78 + (1 - v) * 0.62 + diagSwell) - 0.26));
      const mask = Math.min(1, baseMask + s0.rippleGlow * 0.55);
      if (mask < 0.05) continue;

      const sx1 = evaluateSheet(u + eps, v, phase, nowMs).z;
      const sy1 = evaluateSheet(u, v + eps, phase, nowMs).z;
      const zx = (sx1 - s0.z) / eps;
      const zy = (sy1 - s0.z) / eps;

      const px = (c - 1) * stepX + zx * warpAmp * 0.25 + Math.sin(v * Math.PI) * s0.z * warpAmp * 0.36;
      const py = (r - 1) * stepY + s0.z * warpAmp * 0.92 + zy * warpAmp * 0.15;
      if (px < -6 || px > bw + 6 || py < -6 || py > bh + 6) continue;

      const slope = Math.min(2.0, Math.sqrt(zx * zx + zy * zy) * 0.24);
      const spec = Math.max(0, Math.min(1.1, 0.32 + s0.z * 0.32 + slope * 0.36 + s0.rippleGlow * 0.42));
      const lum = mask * spec * (0.64 + smoothedEnergy * 0.14) * vividMult;
      if (lum < 0.05) continue;

      const rad = baseR * (0.74 + Math.min(0.95, spec) * 0.42 + Math.min(0.18, s0.rippleGlow * 0.18));

      for (let bi = 0; bi < buckets.length; bi++) {
        const b = buckets[bi];
        if (lum >= b.min && lum < b.max) {
          b.pts.push(px, py, rad);
          break;
        }
      }
    }
  }

  for (let bi = 0; bi < buckets.length; bi++) {
    const b = buckets[bi];
    if (b.pts.length === 0) continue;
    ctxMask.fillStyle = `rgba(255, 255, 255, ${b.a})`;
    ctxMask.beginPath();
    const arr = b.pts;
    for (let i = 0; i < arr.length; i += 3) {
      const px = arr[i];
      const py = arr[i + 1];
      const rad = arr[i + 2];
      ctxMask.moveTo(px + rad, py);
      ctxMask.arc(px, py, rad, 0, Math.PI * 2);
    }
    ctxMask.fill();
  }

  // 2. Rich Saturated Prism Channel Tinting (prevents clipping to flat white -> vivid chromatic aberration!)
  const [ra, ga, ba] = themeColors.a;
  const [rb, gb, bb] = themeColors.b;
  if (isLight) {
    tintChannel(ctxR, bufMask, `rgba(${ra}, ${ga}, ${ba}, 0.46)`, bw, bh);
    tintChannel(ctxG, bufMask, "rgba(24, 158, 118, 0.36)", bw, bh);
    tintChannel(ctxB, bufMask, `rgba(${rb}, ${gb}, ${bb}, 0.50)`, bw, bh);
  } else {
    // Rich ruby-magenta, restrained emerald-teal center, electric prism blue/cyan — stays chromatic instead of white!
    tintChannel(ctxR, bufMask, `rgba(${ra}, ${Math.round(ga * 0.55)}, ${Math.round(ba * 0.85)}, 0.74)`, bw, bh);
    tintChannel(ctxG, bufMask, "rgba(42, 214, 148, 0.46)", bw, bh);
    tintChannel(ctxB, bufMask, `rgba(${Math.round(rb * 0.72)}, ${Math.round(gb * 0.86)}, ${bb}, 0.78)`, bw, bh);
  }

  // 3. Composite ambient soft prism blobs + optical chromatic-aberration silk sheet onto main canvas
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  drawAmbientPrismBlobs(ctx, w, h, phase, smoothedEnergy, isLight, vividMult);

  // Use 'screen' in Dark Mode (never blows out overlapping channels into harsh clipped white!)
  ctx.globalCompositeOperation = isLight ? "multiply" : "screen";

  // Noticeable, refined optical-lens radial chromatic aberration + very subtle sound-driven breathing
  const caScale = (0.0115 + smoothedEnergy * 0.0032) * vividMult;
  const dirBiasX = (smoothedNoteX - 0.5) * (1.2 + smoothedEnergy * 1.8);
  const shiftX = (3.4 + dirBiasX) * vividMult;
  const shiftY = (2.1 + smoothedEnergy * 0.85) * vividMult;

  // Red/Magenta prism channel (radially magnified + offset upper-left)
  const rW = w * (1 + caScale);
  const rH = h * (1 + caScale);
  ctx.drawImage(bufR, (w - rW) * 0.5 - shiftX, (h - rH) * 0.5 - shiftY, rW, rH);

  // Emerald-Green center anchor
  ctx.drawImage(bufG, 0, 0, w, h);

  // Cyan/Blue prism channel (radially contracted + offset lower-right)
  const bW = w * (1 - caScale);
  const bH = h * (1 - caScale);
  ctx.drawImage(bufB, (w - bW) * 0.5 + shiftX, (h - bH) * 0.5 + shiftY, bW, bH);

  ctx.globalCompositeOperation = "source-over";

  if (!document.hidden && intensity !== "off" && hasActiveMotion()) {
    rafId = requestAnimationFrame(() => renderFrame(false));
  } else {
    rafId = null;
    lastFramePerfMs = 0;
  }
}

function ensureAnimating() {
  if (!canvas || !ctx || intensity === "off" || reducedMotion) return;
  if (typeof document !== "undefined" && document.hidden) return;
  if (!rafId) {
    lastFramePerfMs = 0;
    rafId = requestAnimationFrame(() => renderFrame(false));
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
    readThemeChroma();
    lastFramePerfMs = 0;
    renderFrame(true);
  } else if (ctx && canvas) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  return next;
}

export function getFluidBgIntensity() {
  return intensity;
}

/**
 * Trigger a very subtle expanding chromatic ripple whenever a note is played
 * (physical MIDI, REAPER Bridge, virtual/computer keys, Demo, Loop, Songs, Auditions, Chords).
 */
export function pulseFluidBg(strength = 0.5, normX = null) {
  if (intensity === "off" || reducedMotion) return;
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  const u = typeof normX === "number" && Number.isFinite(normX)
    ? Math.max(0.06, Math.min(0.94, normX))
    : (0.2 + Math.random() * 0.6);
  const v = 0.24 + (1 - Math.abs(u - 0.5)) * 0.32 + (Math.random() - 0.5) * 0.14;
  const clampedStrength = Math.max(0.25, Math.min(0.85, (Number(strength) || 0.5) * 0.85));

  lastNoteNormX = u;
  targetEnergy = Math.min(0.9, targetEnergy + clampedStrength * 0.32);
  ripples.push({
    u,
    v: Math.max(0.1, Math.min(0.85, v)),
    bornMs: now,
    strength: clampedStrength,
    pitchRatio: u
  });
  if (ripples.length > 10) ripples.shift();

  ensureAnimating();
}

export function setFluidBgActiveNotes(count = 0) {
  heldNoteCount = Math.max(0, Number(count) || 0);
  if (heldNoteCount > 0) {
    ensureAnimating();
  }
}

export function refreshFluidBgTheme() {
  readThemeChroma();
  if (!canvas || !ctx || intensity === "off") return;
  if (!rafId) {
    renderFrame(true);
  }
}

export function initFluidBackground() {
  if (initialized || typeof document === "undefined" || typeof window === "undefined") return;
  canvas = document.getElementById("fluidBgCanvas");
  if (!canvas) return;
  ctx = canvas.getContext("2d");
  if (!ctx) return;

  initialized = true;
  reducedMotion = Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  readThemeChroma();
  resizeCanvas();

  window.addEventListener("resize", () => {
    resizeCanvas();
    if (intensity !== "off" && !rafId) renderFrame(true);
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    } else if (intensity !== "off" && hasActiveMotion()) {
      ensureAnimating();
    }
  });

  setFluidBgIntensity(loadFluidBgPreference(), { persist: false });
}
