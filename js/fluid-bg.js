/**
 * Optical 3D Chromatic-Aberration Particle-Sheet Disturbance Engine
 *
 * Renders a fine, densely woven 3D undulating silk dot-matrix sheet onto an offscreen
 * luminance buffer, then optically composites separated Red, Green, and Blue/Cyan
 * lens-sheared channels (radial magnification + wave-reactive chromatic aberration).
 *
 * Music-Reactive Physics:
 * - Calm, low-contrast silky sheen at rest with gentle traveling cloth creases.
 * - Every note played (physical MIDI, REAPER Bridge, virtual/computer keys, Demo,
 *   Melody Loop, Song playback, Browse auditions, Diatonic chords) launches a traveling
 *   acoustic ripple wave from that key's horizontal position, lifting the 3D sheet,
 *   illuminating the expanding ring, and widening the optical chromatic-aberration fringe.
 * - Holding chords sustains gentle harmonic energy across the sheet until release.
 * - Automatically pauses when hidden and respects prefers-reduced-motion.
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
let wavePhase = 0.85;     // Advances ONLY when sound/notes are playing!
let lastFramePerfMs = 0;
let reducedMotion = false;
let initialized = false;

let activeEnergy = 0;
let heldNoteCount = 0;
let lastNoteNormX = 0.5;

/** @type {Array<{ u: number, v: number, bornMs: number, strength: number, pitchRatio: number }>} */
const ripples = [];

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

  // Offscreen luminance + RGB aberration buffers at crisp half-to-full resolution (~860px wide)
  const bw = Math.max(420, Math.min(920, Math.round(window.innerWidth * 0.62)));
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
  // Smooth organic 3D cloth wave folds & diagonal silk creases (still until phase advances from sound!)
  const w1 = Math.sin(u * 4.4 + v * 2.8 - phase * 0.42) * 0.56;
  const w2 = Math.cos(u * 2.9 - v * 5.2 + phase * 0.31) * 0.44;
  // Diagonal crease fold running across the sheet
  const creaseArg = (u * 3.8 + v * 3.1) - 2.6 + Math.sin(phase * 0.24) * 0.55;
  const crease = Math.exp(-creaseArg * creaseArg * 1.15) * Math.sin(creaseArg * 3.2) * 0.65;

  let z = w1 + w2 + crease;
  let rippleGlow = 0;

  // Expanding acoustic disturbance waves from every played note (live MIDI, Demo, Loop, Song, Chords)
  for (let i = 0; i < ripples.length; i++) {
    const rp = ripples[i];
    const age = (nowMs - rp.bornMs) * 0.001;
    if (age < 0 || age > 1.85) continue;

    const dx = u - rp.u;
    const dy = (v - rp.v) * 0.68;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const speed = 0.54 + rp.pitchRatio * 0.16;
    const front = age * speed;
    const delta = dist - front;

    // Smooth wave packet with bright leading crest & crisp acoustic decay
    const ringEnv = Math.exp(-(delta * delta) * 34) * Math.exp(-age * 1.55);
    const wakeEnv = dist < front ? Math.exp(-(front - dist) * 6.0) * Math.exp(-age * 1.85) * 0.35 : 0;
    const amp = (ringEnv + wakeEnv) * rp.strength;

    z += Math.sin(delta * 22) * amp * 1.45;
    rippleGlow += amp * 1.1;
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

function hasActiveMotion() {
  return !reducedMotion && (ripples.length > 0 || heldNoteCount > 0 || activeEnergy > 0.004);
}

function renderFrame(forceImmediate = false) {
  if (!canvas || !ctx || !bufMask || !ctxMask) return;
  if (intensity === "off") {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    rafId = null;
    return;
  }

  const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
  // Smooth ~30fps cap while actively animating
  if (!forceImmediate && lastFramePerfMs && (nowMs - lastFramePerfMs) < 30 && !reducedMotion) {
    rafId = requestAnimationFrame(() => renderFrame(false));
    return;
  }
  const dtSec = lastFramePerfMs ? Math.min(0.08, Math.max(0.001, (nowMs - lastFramePerfMs) * 0.001)) : 0.033;
  lastFramePerfMs = nowMs;

  // Prune finished acoustic ripples
  while (ripples.length > 0 && (nowMs - ripples[0].bornMs) > 1900) {
    ripples.shift();
  }

  // Advance musical energy envelope & cloth phase STRICTLY when sound/notes are playing!
  const heldFloor = Math.min(0.55, heldNoteCount * 0.16);
  activeEnergy = Math.max(heldFloor, activeEnergy * Math.exp(-dtSec * 2.9));
  if (activeEnergy < 0.004 && heldNoteCount === 0 && ripples.length === 0) {
    activeEnergy = 0;
  }
  if (activeEnergy > 0) {
    wavePhase += dtSec * (activeEnergy * 1.55);
  }

  const tSec = wavePhase;
  const w = canvas.width;
  const h = canvas.height;
  const bw = bufMask.width;
  const bh = bufMask.height;
  const isLight = typeof document !== "undefined" && document.documentElement?.dataset?.colorMode === "light";
  const vividMult = intensity === "vivid" ? 1.38 : 1.0;

  // 1. Render fine, densely packed 3D warped micro-dot silk mesh into offscreen luminance buffer
  ctxMask.clearRect(0, 0, bw, bh);

  // Dense micro-dot lattice (~116 x 72 on desktop) — reads as fine woven silk mesh, NOT coarse balls
  const cols = bw >= 760 ? 116 : (bw >= 560 ? 88 : 64);
  const rows = Math.max(36, Math.round(cols * (bh / bw)));
  const stepX = bw / (cols - 4);
  const stepY = bh / (rows - 4);
  const baseR = Math.max(0.85, Math.min(1.55, stepX * 0.205));
  const warpAmp = Math.min(bw, bh) * (0.034 + activeEnergy * 0.022);
  const eps = 0.022;

  // Bucket micro-dots into 4 luminance tiers for fast batched rendering
  const buckets = [
    { min: 0.05, max: 0.20, a: 0.15, pts: [] },
    { min: 0.20, max: 0.42, a: 0.34, pts: [] },
    { min: 0.42, max: 0.68, a: 0.58, pts: [] },
    { min: 0.68, max: 9.99, a: 0.88, pts: [] }
  ];

  for (let r = -1; r <= rows + 1; r++) {
    const v = r / rows;
    for (let c = -1; c <= cols + 1; c++) {
      const u = c / cols;

      const s0 = evaluateSheet(u, v, tSec, nowMs);
      // Organic vignette mask: calm velvet shadow in lower-left, luminous folded silk across upper/right & anywhere a music ripple travels!
      const diagSwell = Math.sin(u * 2.1 - v * 1.5 + tSec * 0.16) * 0.15;
      const baseMask = Math.max(0, Math.min(1, (u * 0.78 + (1 - v) * 0.62 + diagSwell) - 0.26));
      const mask = Math.min(1, baseMask + s0.rippleGlow * 0.95);
      if (mask < 0.05) continue;

      const sx1 = evaluateSheet(u + eps, v, tSec, nowMs).z;
      const sy1 = evaluateSheet(u, v + eps, tSec, nowMs).z;
      const zx = (sx1 - s0.z) / eps;
      const zy = (sy1 - s0.z) / eps;

      // Project 3D cloth fold + musical wave displacement onto 2D lattice coordinates
      const px = (c - 1) * stepX + zx * warpAmp * 0.26 + Math.sin(v * Math.PI) * s0.z * warpAmp * 0.38;
      const py = (r - 1) * stepY + s0.z * warpAmp * 0.95 + zy * warpAmp * 0.16;
      if (px < -6 || px > bw + 6 || py < -6 || py > bh + 6) continue;

      // Specular silk lighting along wave ridges & crease slopes + expanding musical ripple flash
      const slope = Math.min(2.2, Math.sqrt(zx * zx + zy * zy) * 0.24);
      const spec = Math.max(0, Math.min(1.25, 0.34 + s0.z * 0.34 + slope * 0.38 + s0.rippleGlow * 0.88));
      const lum = mask * spec * (0.62 + activeEnergy * 0.36) * vividMult;
      if (lum < 0.05) continue;

      const rad = baseR * (0.72 + Math.min(1, spec) * 0.48 + Math.min(0.35, s0.rippleGlow * 0.32));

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

  // 2. Optical Chromatic-Aberration Channel Tinting (overlapping R + G + B -> authentic lens dispersion!)
  if (isLight) {
    tintChannel(ctxR, bufMask, "rgba(218, 52, 102, 0.44)", bw, bh);
    tintChannel(ctxG, bufMask, "rgba(28, 152, 118, 0.42)", bw, bh);
    tintChannel(ctxB, bufMask, "rgba(44, 116, 224, 0.46)", bw, bh);
  } else {
    tintChannel(ctxR, bufMask, "rgba(255, 84, 134, 0.72)", bw, bh);
    tintChannel(ctxG, bufMask, "rgba(96, 242, 178, 0.68)", bw, bh);
    tintChannel(ctxB, bufMask, "rgba(88, 158, 255, 0.76)", bw, bh);
  }

  // 3. Composite onto main canvas with true radial optical-lens chromatic aberration + musical wave dispersion!
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // Subtle ambient chromatic aura behind active musical ripples so notes feel alive beneath the glass cards
  if (ripples.length > 0 && !isLight) {
    ctx.globalCompositeOperation = "screen";
    for (let i = 0; i < ripples.length; i++) {
      const rp = ripples[i];
      const age = (nowMs - rp.bornMs) * 0.001;
      if (age < 0 || age > 2.2) continue;
      const rx = rp.u * w;
      const ry = rp.v * h;
      const radius = (0.08 + age * 0.42) * Math.max(w, h);
      const a = Math.exp(-age * 1.45) * rp.strength * 0.11 * vividMult;
      if (a < 0.004) continue;
      const g = ctx.createRadialGradient(rx, ry, radius * 0.35, rx, ry, radius);
      g.addColorStop(0, "rgba(0, 0, 0, 0)");
      g.addColorStop(0.55, `rgba(120, 170, 255, ${a.toFixed(4)})`);
      g.addColorStop(0.76, `rgba(255, 86, 148, ${(a * 0.85).toFixed(4)})`);
      g.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  }

  ctx.globalCompositeOperation = isLight ? "multiply" : "lighter";

  // Optical chromatic aberration: tiny radial lens magnification + wave-reactive directional shift
  // Subtle at rest (~1.5px fringe), expanding dynamically up to ~5px when playing / Demo / Loop!
  const caScale = (0.0042 + activeEnergy * 0.0075) * vividMult;
  const dirBiasX = (lastNoteNormX - 0.5) * (1.8 + activeEnergy * 5.0);
  const shiftX = (Math.cos(tSec * 0.45) * 1.2 + dirBiasX) * vividMult;
  const shiftY = (Math.sin(tSec * 0.38) * 1.0 + activeEnergy * 2.4) * vividMult;

  // Red channel (slightly expanded radially + shifted left/up)
  const rW = w * (1 + caScale);
  const rH = h * (1 + caScale);
  ctx.drawImage(bufR, (w - rW) * 0.5 - shiftX, (h - rH) * 0.5 - shiftY, rW, rH);

  // Green channel (optical center anchor — keeps core mesh crisp & unified!)
  ctx.drawImage(bufG, 0, 0, w, h);

  // Blue/Cyan channel (slightly contracted radially + shifted right/down)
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
    canvas.style.opacity = next === "off" ? "0" : (next === "vivid" ? "1" : "0.84");
  }
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (next !== "off" && canvas && ctx) {
    // Draw one crisp still frame immediately; only animate continuously while notes are playing!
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
 * Trigger an expanding optical chromatic-aberration ripple across the sheet whenever
 * a note is played by the user (MIDI/keyboard/mouse) OR by Dhwani (Demo/Loop/Song/Audition/Chord).
 */
export function pulseFluidBg(strength = 0.5, normX = null) {
  if (intensity === "off" || reducedMotion) return;
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  const u = typeof normX === "number" && Number.isFinite(normX)
    ? Math.max(0.06, Math.min(0.94, normX))
    : (0.2 + Math.random() * 0.6);
  // Launch ripples across the visible upper/mid sheet band aligned with the played key X
  const v = 0.22 + (1 - Math.abs(u - 0.5)) * 0.34 + (Math.random() - 0.5) * 0.16;
  const clampedStrength = Math.max(0.35, Math.min(1.0, (Number(strength) || 0.5) * 1.28));

  lastNoteNormX = u;
  activeEnergy = Math.min(1.2, activeEnergy + clampedStrength * 0.58);
  ripples.push({
    u,
    v: Math.max(0.1, Math.min(0.85, v)),
    bornMs: now,
    strength: clampedStrength,
    pitchRatio: u
  });
  if (ripples.length > 12) ripples.shift();

  ensureAnimating();
}

/**
 * Inform the sheet how many notes are currently held (user or Demo/Loop) so sustained
 * chords maintain gentle motion until released — then settle completely still.
 */
export function setFluidBgActiveNotes(count = 0) {
  heldNoteCount = Math.max(0, Number(count) || 0);
  if (heldNoteCount > 0) {
    ensureAnimating();
  }
}

export function refreshFluidBgTheme() {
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
