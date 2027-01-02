import { ROLI_RAINBOW, getKeyboardKeyGeometry, getPitchColor } from "./state.js";

export function hexToRgbTuple(hex) {
  const clean = String(hex || "#ffffff").trim().replace(/^#/, "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r)) return `${r},${g},${b}`;
  } else if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r)) return `${r},${g},${b}`;
  }
  return "255,255,255";
}

export function resolveCascadeNoteColor({
  midi,
  hand = null,
  keyTheme = "rainbow",
  getPitchColorFn = getPitchColor,
  rainbowPalette = ROLI_RAINBOW
}) {
  const pc = ((midi % 12) + 12) % 12;
  const resolvedHand = hand === "lh" || hand === "rh" ? hand : (midi < 60 ? "lh" : "rh");
  if (keyTheme === "ebony") {
    return resolvedHand === "lh" ? "#c8dcff" : "#faf3e3";
  }
  if (keyTheme === "scale") {
    return getPitchColorFn(pc);
  }
  return rainbowPalette[pc] || "#00c2ff";
}

export function mapMidiToCascadeGeometry(midi, geom) {
  if (!geom || !geom.byMidi) return null;
  if (geom.byMidi.has(midi)) return geom.byMidi.get(midi);
  let folded = midi;
  while (folded < geom.start) folded += 12;
  while (folded >= geom.start + geom.count) folded -= 12;
  return geom.byMidi.get(folded) || null;
}

export function computeCascadeBarRect({
  keyGeom,
  stageW,
  stageH,
  offsetSteps,
  stepSpacingPx,
  durBeats = 0.8,
  isSong = false
}) {
  const hitlineY = Math.max(24, stageH - 6);
  const centerX = (keyGeom.centerPct / 100) * stageW;
  const keyPxW = (keyGeom.widthPct / 100) * stageW;
  const w = Math.max(8, keyPxW * (keyGeom.isBlack ? 0.64 : 0.52));
  const isHold = Boolean(isSong && durBeats >= 1.5);
  const h = isHold
    ? Math.min(Math.max(54, stageH * 0.44), Math.max(46, Math.round(durBeats * stepSpacingPx * 0.72)))
    : Math.max(26, Math.round(stepSpacingPx * 0.68));
  const bottomY = hitlineY - offsetSteps * stepSpacingPx;
  const y = bottomY - h;
  const x = centerX - w / 2;
  const radius = Math.min(w * 0.48, isHold ? 8 : 9);

  // Smooth atmospheric top fade-in for notes entering the top 24% of the stage
  const topFadeZone = Math.max(28, stageH * 0.24);
  const visibility = bottomY <= 0 ? 0 : Math.max(0, Math.min(1, bottomY / topFadeZone));
  const depthAlpha = Math.max(0.42, 1 - Math.max(0, offsetSteps) * 0.08);
  const alpha = visibility * depthAlpha;

  return { x, y, w, h, centerX, bottomY, radius, alpha, isHold };
}

export function computeSongPlaybackBarRect({
  keyGeom,
  stageW,
  stageH,
  beatDelta,
  durBeats = 0.8,
  pxPerBeat = 58
}) {
  const hitlineY = Math.max(24, stageH - 4);
  const centerX = (keyGeom.centerPct / 100) * stageW;
  const keyPxW = (keyGeom.widthPct / 100) * stageW;
  const w = Math.max(8, keyPxW * (keyGeom.isBlack ? 0.64 : 0.52));
  const effDur = Math.max(0.28, durBeats);
  const rawBottomY = hitlineY - beatDelta * pxPerBeat;
  const rawTopY = hitlineY - (beatDelta + effDur) * pxPerBeat;
  const bottomY = Math.min(hitlineY, rawBottomY);
  const topY = Math.min(bottomY - 6, rawTopY);
  const h = Math.max(6, bottomY - topY);
  const x = centerX - w / 2;
  const isHold = durBeats >= 1.5;
  const radius = Math.min(w * 0.48, isHold ? 8 : 9);

  const topFadeZone = Math.max(28, stageH * 0.22);
  const visibility = bottomY <= 0 ? 0 : Math.max(0, Math.min(1, bottomY / topFadeZone));
  const isSounding = beatDelta <= 0.06 && (beatDelta + effDur) > 0;
  const alpha = isSounding ? 1 : visibility * Math.max(0.45, 1 - Math.max(0, beatDelta) * 0.08);

  return { x, y: topY, w, h, centerX, bottomY, radius, alpha, isHold, isSounding };
}

/**
 * Compute sequence-graduated glow intensity (0.10..1.0) for a center-key laser line
 * based on how soon the "to be played" note is in the sequence.
 * Immediate next notes glow brightest white-hot; farther notes taper smoothly.
 */
export function computeSequenceLineIntensity(seqDist) {
  const d = Math.max(0, Number(seqDist) || 0);
  return Math.max(0.10, Math.min(1, Math.exp(-d * 0.34)));
}

export function createCascadeEngine() {
  let stageEl = null;
  let canvas = null;
  let ctx = null;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let resizeObserver = null;

  // Snapshot of tutor state synced from tutor.js
  let snap = {
    steps: [],
    tutorIdx: 0,
    practiceMode: "scale",
    keyCount: 49,
    keyTheme: "rainbow",
    showFingers: true,
    onAuditionStep: null
  };

  // Smooth motion & interactive effects state
  let visualStepPos = 0;
  let playback = null; // null | { mode: "song", startBeat, startTs, msPerBeat, endBeat } | { mode: "steps", stepIdx }
  let lastTargetChangeTs = 0;
  let wrongFlashUntil = 0;
  let holdState = { stepIdx: -1, pct: 0 };
  const plumes = [];       // { midi, color, rgb, gain, t0 }
  const trails = [];       // { midi, color, rgb, t0, endTs }
  const activeTrails = new Map(); // midi -> trail
  const heldKeys = new Map();     // midi -> { color, rgb, t0 }
  const spriteCache = new Map();  // rgb -> offscreen Canvas
  let hitboxes = [];              // [{ x, y, w, h, step }]

  let rafId = null;
  let lastFrameTs = 0;

  const PLUME_RISE_PX_S = 148;
  const PLUME_DECAY_MS = 540;
  const TRAIL_SPEED_PX_S = 132;
  const TRAIL_FADE_MS = 920;
  const BREATH_WINDOW_MS = 3200;

  function nowMs() {
    return typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
  }

  function isLightTheme() {
    if (typeof document === "undefined") return false;
    return document.documentElement?.getAttribute("data-color-mode") === "light";
  }

  function getPlumeSprite(rgb) {
    if (spriteCache.has(rgb)) return spriteCache.get(rgb);
    if (typeof document === "undefined") return null;
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 256;
    const g = c.getContext("2d");
    const v = g.createLinearGradient(0, 0, 0, 256);
    v.addColorStop(0, `rgba(${rgb},0)`);
    v.addColorStop(0.46, `rgba(${rgb},0.36)`);
    v.addColorStop(0.84, `rgba(${rgb},0.78)`);
    v.addColorStop(1, `rgba(${rgb},1)`);
    g.fillStyle = v;
    g.fillRect(0, 0, 64, 256);

    g.globalCompositeOperation = "destination-in";
    const h = g.createLinearGradient(0, 0, 64, 0);
    h.addColorStop(0, "rgba(0,0,0,0)");
    h.addColorStop(0.22, "rgba(0,0,0,0.45)");
    h.addColorStop(0.5, "rgba(0,0,0,1)");
    h.addColorStop(0.78, "rgba(0,0,0,0.45)");
    h.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = h;
    g.fillRect(0, 0, 64, 256);

    if (spriteCache.size > 32) spriteCache.clear();
    spriteCache.set(rgb, c);
    return c;
  }

  function roundedRectPath(context, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    context.beginPath();
    if (typeof context.roundRect === "function") {
      context.roundRect(x, y, w, h, rr);
    } else {
      context.moveTo(x + rr, y);
      context.lineTo(x + w - rr, y);
      context.quadraticCurveTo(x + w, y, x + w, y + rr);
      context.lineTo(x + w, y + h - rr);
      context.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
      context.lineTo(x + rr, y + h);
      context.quadraticCurveTo(x, y + h, x, y + h - rr);
      context.lineTo(x, y + rr);
      context.quadraticCurveTo(x, y, x + rr, y);
      context.closePath();
    }
  }

  function resize() {
    if (!stageEl || !canvas || !ctx) return false;
    const rect = stageEl.getBoundingClientRect();
    const nextW = Math.round(rect.width);
    const nextH = Math.round(rect.height);
    if (nextW < 10 || nextH < 10) return false;
    dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    if (nextW !== width || nextH !== height || canvas.width !== Math.round(nextW * dpr) || canvas.height !== Math.round(nextH * dpr)) {
      width = nextW;
      height = nextH;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    return true;
  }

  function ensureMounted(el) {
    if (!el || typeof document === "undefined") return false;
    if (stageEl === el && canvas && ctx && el.contains(canvas)) return true;

    stageEl = el;
    canvas = el.querySelector("#cascadeCanvas");
    if (!canvas) {
      el.innerHTML = "";
      canvas = document.createElement("canvas");
      canvas.id = "cascadeCanvas";
      canvas.className = "cascade-canvas";
      el.appendChild(canvas);
    }
    ctx = canvas.getContext("2d");

    if (!canvas.dataset.clickBound) {
      canvas.dataset.clickBound = "1";
      canvas.addEventListener("click", ev => {
        if (!snap.onAuditionStep || !hitboxes.length) return;
        const rect = canvas.getBoundingClientRect();
        const px = ev.clientX - rect.left;
        const py = ev.clientY - rect.top;
        // Iterate reverse so topmost (nearest/current) bar wins overlap
        for (let i = hitboxes.length - 1; i >= 0; i--) {
          const hb = hitboxes[i];
          if (px >= hb.x - 4 && px <= hb.x + hb.w + 4 && py >= hb.y - 3 && py <= hb.y + hb.h + 3) {
            snap.onAuditionStep(hb.step);
            return;
          }
        }
      });
      canvas.addEventListener("mousemove", ev => {
        if (!hitboxes.length) return;
        const rect = canvas.getBoundingClientRect();
        const px = ev.clientX - rect.left;
        const py = ev.clientY - rect.top;
        let over = false;
        for (let i = hitboxes.length - 1; i >= 0; i--) {
          const hb = hitboxes[i];
          if (px >= hb.x - 4 && px <= hb.x + hb.w + 4 && py >= hb.y - 3 && py <= hb.y + hb.h + 3) {
            over = true;
            break;
          }
        }
        canvas.style.cursor = over ? "pointer" : "default";
      });
    }

    if (resizeObserver) {
      try { resizeObserver.disconnect(); } catch {}
    }
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        if (resize()) {
          paint(nowMs());
          if (hasActiveMotion(nowMs())) wake();
        }
      });
      resizeObserver.observe(stageEl);
    }
    resize();
    return Boolean(ctx);
  }

  function wake() {
    if (typeof requestAnimationFrame === "undefined" || !ctx) return;
    if (rafId !== null) return;
    lastFrameTs = nowMs();
    rafId = requestAnimationFrame(loop);
  }

  function hasActiveMotion(now) {
    if (playback !== null) return true;
    const targetIdx = Math.min(snap.tutorIdx, Math.max(0, snap.steps.length - 1));
    if (Math.abs(visualStepPos - targetIdx) > 0.0025) return true;
    if (plumes.length > 0) return true;
    if (trails.length > 0 || heldKeys.size > 0) return true;
    if (holdState.stepIdx >= 0 && holdState.pct > 0) return true;
    if (wrongFlashUntil > now) return true;
    if (snap.steps.length > 0 && now - lastTargetChangeTs < BREATH_WINDOW_MS) return true;
    return false;
  }

  function loop(ts) {
    rafId = null;
    if (!stageEl || stageEl.style.display === "none") return;
    if (!resize()) return;

    const dt = Math.min(0.05, Math.max(0.001, (ts - lastFrameTs) / 1000));
    lastFrameTs = ts;

    // Smooth critically-damped glide toward target step index (Wait Mode or step playback)
    const desiredIdx = (playback && playback.mode === "steps")
      ? Math.min(playback.stepIdx, Math.max(0, snap.steps.length - 1))
      : Math.min(snap.tutorIdx, Math.max(0, snap.steps.length - 1));
    const diff = desiredIdx - visualStepPos;
    if (Math.abs(diff) > 2.6 || Math.abs(diff) < 0.002) {
      visualStepPos = desiredIdx;
    } else {
      const alpha = 1 - Math.exp(-dt / 0.058);
      visualStepPos += diff * alpha;
    }

    // Prune expired plumes and trails
    for (let i = plumes.length - 1; i >= 0; i--) {
      if (ts - plumes[i].t0 > PLUME_DECAY_MS * 3.1) plumes.splice(i, 1);
    }
    for (let i = trails.length - 1; i >= 0; i--) {
      if (trails[i].endTs !== null && ts - trails[i].endTs > TRAIL_FADE_MS) trails.splice(i, 1);
    }

    paint(ts);

    if (hasActiveMotion(ts)) {
      rafId = requestAnimationFrame(loop);
    }
  }

  function paint(now) {
    if (!ctx || width < 10 || height < 10) return;
    const light = isLightTheme();
    const geom = getKeyboardKeyGeometry(snap.keyCount);
    const hitlineY = height - 4;
    const isSong = snap.practiceMode === "song";
    const isArp = snap.practiceMode === "arpeggio";
    const visibleSteps = isSong ? 7 : 6;
    const stepSpacing = Math.max(34, Math.min(54, (height - 26) / (visibleSteps + 0.35)));
    // Stage backdrop stays dark studio charcoal in both Dark & Light UI themes so additive Keylight glow pops
    const blendMode = "lighter";

    ctx.clearRect(0, 0, width, height);
    hitboxes = [];

    // 1. Clean Dimmed Center-Key Vertical Strings (Originating from exact middle of EVERY key — zero graph/grid lines!)
    ctx.save();
    for (let i = 0; i < geom.count; i++) {
      const midi = geom.start + i;
      const g = geom.byMidi.get(midi);
      if (!g) continue;
      const cx = Math.round((g.centerPct / 100) * width) + 0.5;
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, hitlineY);
      ctx.lineWidth = 1;
      ctx.strokeStyle = g.isBlack ? "rgba(255,255,255,0.032)" : "rgba(255,255,255,0.062)";
      ctx.stroke();
    }
    ctx.restore();

    const isSongPlayback = Boolean(playback && playback.mode === "song" && isSong);
    const aheadBeats = 4.6;
    const pxPerBeat = Math.max(40, Math.min(82, (height - 20) / aheadBeats));
    const playBeat = isSongPlayback
      ? (typeof playback.getPlayBeat === "function"
        ? playback.getPlayBeat()
        : playback.startBeat + Math.max(0, (now - playback.startTs) / Math.max(120, playback.msPerBeat)))
      : 0;

    // 2. Live Struck Key Glow Lines, Subtle Plumes & Contact Domes
    ctx.save();
    ctx.globalCompositeOperation = blendMode;

    // 2a. Free-play rising glowing trails from played keys
    for (const tr of trails) {
      const keyGeom = mapMidiToCascadeGeometry(tr.midi, geom);
      if (!keyGeom) continue;
      const endTs = tr.endTs === null ? now : tr.endTs;
      const topY = hitlineY - ((now - tr.t0) / 1000) * TRAIL_SPEED_PX_S;
      const bottomY = tr.endTs === null ? hitlineY : hitlineY - ((now - endTs) / 1000) * TRAIL_SPEED_PX_S;
      if (bottomY < 0 || topY > hitlineY) continue;
      const cx = (keyGeom.centerPct / 100) * width;
      const fade = tr.endTs === null ? 1 : Math.max(0, 1 - (now - endTs) / TRAIL_FADE_MS);

      ctx.globalAlpha = fade * 0.55;
      const lineGrad = ctx.createLinearGradient(0, Math.max(0, topY), 0, bottomY);
      lineGrad.addColorStop(0, `rgba(${tr.rgb},0.06)`);
      lineGrad.addColorStop(1, `rgba(${tr.rgb},0.92)`);
      ctx.strokeStyle = lineGrad;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx, Math.max(0, topY));
      ctx.lineTo(cx, bottomY);
      ctx.stroke();
    }

    // 2b. Subtle rising Keylight contact glow when a key is struck
    for (const p of plumes) {
      const age = now - p.t0;
      if (age < 0) continue;
      const keyGeom = mapMidiToCascadeGeometry(p.midi, geom);
      if (!keyGeom) continue;
      const decay = Math.exp(-age / PLUME_DECAY_MS);
      const alpha = Math.min(1, p.gain * decay) * 0.62;
      if (alpha < 0.01) continue;
      const cx = (keyGeom.centerPct / 100) * width;
      const keyPxW = (keyGeom.widthPct / 100) * width;
      const rad = Math.max(20, keyPxW * 1.45);
      const lineTop = Math.max(0, hitlineY - (74 + (age / 1000) * PLUME_RISE_PX_S));

      ctx.globalAlpha = alpha * 0.55;
      const beamG = ctx.createLinearGradient(0, hitlineY, 0, lineTop);
      beamG.addColorStop(0, `rgba(${p.rgb},0.85)`);
      beamG.addColorStop(1, `rgba(${p.rgb},0)`);
      ctx.strokeStyle = beamG;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx, hitlineY);
      ctx.lineTo(cx, lineTop);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.85;
      const bloom = ctx.createRadialGradient(cx, hitlineY, 0, cx, hitlineY, rad);
      bloom.addColorStop(0, "rgba(255,250,238,0.92)");
      bloom.addColorStop(0.28, `rgba(${p.rgb},0.56)`);
      bloom.addColorStop(1, `rgba(${p.rgb},0)`);
      ctx.fillStyle = bloom;
      ctx.fillRect(cx - rad, hitlineY - rad, rad * 2, rad * 1.15);
    }

    // 2c. Sustained held-key radial contact dome right on the key center
    for (const [midi, hk] of heldKeys.entries()) {
      const keyGeom = mapMidiToCascadeGeometry(midi, geom);
      if (!keyGeom) continue;
      const cx = (keyGeom.centerPct / 100) * width;
      const keyPxW = (keyGeom.widthPct / 100) * width;
      const rad = Math.max(22, keyPxW * 1.55);
      ctx.globalAlpha = 0.92;
      const bloom = ctx.createRadialGradient(cx, hitlineY, 0, cx, hitlineY, rad);
      bloom.addColorStop(0, "rgba(255,250,238,0.96)");
      bloom.addColorStop(0.26, `rgba(${hk.rgb},0.64)`);
      bloom.addColorStop(1, `rgba(${hk.rgb},0)`);
      ctx.fillStyle = bloom;
      ctx.fillRect(cx - rad, hitlineY - rad, rad * 2, rad * 1.15);
    }
    ctx.restore();

    // 3. Collect Visible Falling Note Bars & Active Center-Key Glow Laser Spans
    const steps = snap.steps || [];
    const activeTargetIdx = (playback && playback.mode === "steps") ? playback.stepIdx : snap.tutorIdx;
    const baseIdx = Math.floor(visualStepPos);
    const maxStepIdx = isSongPlayback ? (steps.length - 1) : Math.min(steps.length - 1, baseIdx + visibleSteps + 1);
    const minStepIdx = isSongPlayback ? 0 : Math.max(0, baseIdx);

    const targetAge = Math.max(0, now - lastTargetChangeTs);
    const breathPhase = isSongPlayback
      ? 0.65
      : (targetAge < BREATH_WINDOW_MS
        ? 0.5 - 0.5 * Math.cos((targetAge / 1550) * Math.PI * 2)
        : 0.45);
    const isWrongNow = !isSongPlayback && wrongFlashUntil > now;
    const wrongShakeX = isWrongNow ? Math.sin(((wrongFlashUntil - now) / 240) * Math.PI * 4) * 5.5 : 0;

    const railHighlights = [];
    const pendingBars = [];
    const activeKeyMidis = new Set();

    for (let idx = maxStepIdx; idx >= minStepIdx; idx--) {
      const st = steps[idx];
      if (!st) continue;

      let offsetSteps = 0;
      let beatDelta = 0;
      if (isSongPlayback) {
        const stBeat = typeof st.beat === "number" ? st.beat : idx;
        beatDelta = stBeat - playBeat;
        const maxVoiceDur = Math.max(0.35, st.dur || 1);
        if (beatDelta > aheadBeats + 0.6 || (beatDelta + maxVoiceDur) <= 0) continue;
      } else {
        offsetSteps = idx - visualStepPos;
        if (offsetSteps < -0.55 || offsetSteps > visibleSteps + 1.2) continue;
      }

      const uniqueFingers = st.fingers && st.fingers.length > 0
        ? st.fingers
        : st.notes.map(m => ({ midi: m, f: "", hand: m < 60 ? "lh" : "rh", dur: st.dur || 1 }));
      const renderItems = uniqueFingers.slice(0, 8);

      for (const fg of renderItems) {
        const keyGeom = mapMidiToCascadeGeometry(fg.midi, geom);
        if (!keyGeom) continue;

        const color = resolveCascadeNoteColor({
          midi: fg.midi,
          hand: fg.hand,
          keyTheme: snap.keyTheme
        });
        const rgb = hexToRgbTuple(color);
        const dur = fg.dur || st.dur || 0.8;

        let rect;
        let isCurrent;
        let seqDist;
        if (isSongPlayback) {
          if (beatDelta + Math.max(0.28, dur) <= 0) continue;
          rect = computeSongPlaybackBarRect({
            keyGeom,
            stageW: width,
            stageH: height,
            beatDelta,
            durBeats: dur,
            pxPerBeat
          });
          isCurrent = rect.isSounding;
          seqDist = Math.max(0, beatDelta);
        } else {
          rect = computeCascadeBarRect({
            keyGeom,
            stageW: width,
            stageH: height,
            offsetSteps: Math.max(0, offsetSteps),
            stepSpacingPx: stepSpacing,
            durBeats: dur,
            isSong
          });
          isCurrent = idx === activeTargetIdx;
          seqDist = Math.max(0, offsetSteps);
        }
        if (rect.alpha <= 0.01) continue;

        if (isCurrent) activeKeyMidis.add(keyGeom.midi);
        pendingBars.push({ idx, st, fg, keyGeom, color, rgb, rect, isCurrent, seqDist });
      }
    }

    // 3a. Sequence-Graduated Center-Key Glow Lines for ALL Upcoming "To Be Played" Notes
    // Immediate next notes glow brightest white-hot; farther notes taper smoothly; unused keys stay dimmed.
    if (pendingBars.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = blendMode;
      ctx.lineCap = "round";

      for (const item of pendingBars) {
        const lx = item.rect.centerX;
        const topY = Math.max(6, item.rect.y + item.rect.h * 0.5);
        const keyPxW = (item.keyGeom.widthPct / 100) * width;
        const intensity = computeSequenceLineIntensity(item.seqDist);
        const whiteCore = Math.pow(intensity, 1.45); // brightest white-hot for immediate next notes!
        const pulseBoost = item.isCurrent ? (0.88 + breathPhase * 0.16) : 1;

        // Soft colored outer aura originating from middle of key up to the playable note
        const auraGrad = ctx.createLinearGradient(0, hitlineY, 0, topY);
        auraGrad.addColorStop(0, `rgba(${item.rgb},${(0.62 * intensity).toFixed(3)})`);
        auraGrad.addColorStop(0.55, `rgba(${item.rgb},${(0.38 * intensity).toFixed(3)})`);
        auraGrad.addColorStop(1, `rgba(${item.rgb},${(0.16 * intensity).toFixed(3)})`);
        ctx.globalAlpha = Math.min(1, pulseBoost);
        ctx.strokeStyle = auraGrad;
        ctx.lineWidth = 2.2 + intensity * 5.6;
        ctx.beginPath();
        ctx.moveTo(lx, hitlineY);
        ctx.lineTo(lx, topY);
        ctx.stroke();

        // Crisp colored neon filament
        const filGrad = ctx.createLinearGradient(0, hitlineY, 0, topY);
        filGrad.addColorStop(0, `rgba(${item.rgb},${(0.88 * intensity).toFixed(3)})`);
        filGrad.addColorStop(1, `rgba(${item.rgb},${(0.52 * intensity).toFixed(3)})`);
        ctx.strokeStyle = filGrad;
        ctx.lineWidth = 1.0 + intensity * 2.1;
        ctx.beginPath();
        ctx.moveTo(lx, hitlineY);
        ctx.lineTo(lx, topY);
        ctx.stroke();

        // White-hot laser core (strongest for immediate current & next notes, softly fading for distant notes)
        if (whiteCore > 0.08) {
          const coreGrad = ctx.createLinearGradient(0, hitlineY, 0, topY);
          coreGrad.addColorStop(0, `rgba(255,253,248,${(0.98 * whiteCore).toFixed(3)})`);
          coreGrad.addColorStop(0.5, `rgba(255,250,240,${(0.82 * whiteCore).toFixed(3)})`);
          coreGrad.addColorStop(1, `rgba(255,250,240,${(0.45 * whiteCore).toFixed(3)})`);
          ctx.strokeStyle = coreGrad;
          ctx.lineWidth = 0.75 + whiteCore * 1.1;
          ctx.beginPath();
          ctx.moveTo(lx, hitlineY);
          ctx.lineTo(lx, topY);
          ctx.stroke();
        }

        // Warm-white key-center contact dome (prominent on immediate next notes, subtle pinpoint on upcoming)
        if (item.seqDist <= 1.6) {
          const domeFactor = item.isCurrent ? 1 : Math.max(0.28, 1 - item.seqDist * 0.45);
          const rad = Math.max(16, keyPxW * (item.isCurrent ? (1.42 + breathPhase * 0.22) : 0.95));
          const dome = ctx.createRadialGradient(lx, hitlineY, 0, lx, hitlineY, rad);
          dome.addColorStop(0, `rgba(255,252,244,${(0.94 * domeFactor).toFixed(3)})`);
          dome.addColorStop(0.28, `rgba(${item.rgb},${(0.60 * domeFactor).toFixed(3)})`);
          dome.addColorStop(1, `rgba(${item.rgb},0)`);
          ctx.globalAlpha = domeFactor * pulseBoost;
          ctx.fillStyle = dome;
          ctx.fillRect(lx - rad, hitlineY - rad, rad * 2, rad * 1.15);
          if (item.isCurrent || item.seqDist <= 1.05) {
            railHighlights.push({ cx: lx, w: Math.max(14, keyPxW * (item.isCurrent ? 1.35 : 0.85)), rgb: item.rgb });
          }
        }
      }
      ctx.restore();
    }

    // 3b. Render Falling Note Bars cleanly on top of the Center-Key Strings
    for (const item of pendingBars) {
      const { idx, st, fg, rgb, rect, isCurrent } = item;
      const drawX = rect.x + (isCurrent ? wrongShakeX : 0);
      const drawCenterX = rect.centerX + (isCurrent ? wrongShakeX : 0);

      // Keylight Falling Note Bar (Outer soft halo + glossy gradient body + crisp specular rim)
      ctx.save();
        const barAlpha = isCurrent ? 1 : rect.alpha;
        const bodyColorRgb = isCurrent && isWrongNow ? "255,59,92" : rgb;

        // Soft outer halo stroke (zero shadowBlur!)
        roundedRectPath(ctx, drawX, rect.y, rect.w, rect.h, rect.radius);
        ctx.globalAlpha = barAlpha * (isCurrent ? (0.34 + breathPhase * 0.14) : 0.18);
        ctx.strokeStyle = `rgb(${bodyColorRgb})`;
        ctx.lineWidth = isCurrent ? 8 : 5.5;
        ctx.lineJoin = "round";
        ctx.stroke();

        // Main vertical luminance gradient body
        const bodyGrad = ctx.createLinearGradient(0, rect.y, 0, rect.y + rect.h);
        bodyGrad.addColorStop(0, `rgba(${bodyColorRgb},${isCurrent ? 0.78 : 0.62})`);
        bodyGrad.addColorStop(0.68, `rgba(${bodyColorRgb},0.94)`);
        bodyGrad.addColorStop(1, isCurrent ? `rgba(255,250,240,0.96)` : `rgba(${bodyColorRgb},1)`);
        ctx.globalAlpha = barAlpha;
        ctx.fillStyle = bodyGrad;
        ctx.fill();

        // Subtle left-side glass specular highlight inside the bar
        ctx.save();
        roundedRectPath(ctx, drawX, rect.y, rect.w, rect.h, rect.radius);
        ctx.clip();
        const glassGrad = ctx.createLinearGradient(drawX, 0, drawX + rect.w, 0);
        glassGrad.addColorStop(0, "rgba(255,255,255,0.42)");
        glassGrad.addColorStop(0.28, "rgba(255,255,255,0.08)");
        glassGrad.addColorStop(0.75, "rgba(0,0,0,0.06)");
        glassGrad.addColorStop(1, "rgba(0,0,0,0.22)");
        ctx.fillStyle = glassGrad;
        ctx.fillRect(drawX, rect.y, rect.w, rect.h);

        // Real-time Hold-Note progress sweep
        if (holdState.stepIdx === idx && holdState.pct > 0) {
          const fillH = (Math.min(100, holdState.pct) / 100) * rect.h;
          const holdGrad = ctx.createLinearGradient(0, rect.y + rect.h - fillH, 0, rect.y + rect.h);
          holdGrad.addColorStop(0, "rgba(255,255,255,0.88)");
          holdGrad.addColorStop(1, "rgba(46,213,115,0.84)");
          ctx.fillStyle = holdGrad;
          ctx.fillRect(drawX, rect.y + rect.h - fillH, rect.w, fillH);
        }
        ctx.restore();

        // Crisp rim border (bright white breathing rim on active target)
        roundedRectPath(ctx, drawX + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1, Math.max(2, rect.radius - 0.5));
        ctx.lineWidth = isCurrent ? 1.6 : 1;
        ctx.strokeStyle = isCurrent
          ? `rgba(255,255,255,${0.82 + breathPhase * 0.18})`
          : `rgba(255,255,255,${light ? 0.52 : 0.45})`;
        ctx.stroke();

        // Finger number or Arpeggio sequence tag at bottom tip of bar
        const fTag = snap.showFingers && fg.f ? String(fg.f) : "";
        const seqTag = isArp && isCurrent ? `#${idx + 1}` : "";
        const tag = seqTag || fTag;
        if (tag && rect.h >= 20 && rect.w >= 10) {
          ctx.font = `900 ${Math.min(11, Math.max(9, Math.round(rect.w * 0.56)))}px "JetBrains Mono", ui-monospace, monospace`;
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.fillStyle = "rgba(9,9,11,0.92)";
          ctx.fillText(tag, drawCenterX, rect.y + rect.h - 4);
        }
        ctx.restore();

        hitboxes.push({ x: drawX, y: rect.y, w: rect.w, h: rect.h, step: st });
    }

    // 4. Key Contact Luminous Hitline Rail
    ctx.save();
    const railGrad = ctx.createLinearGradient(0, 0, width, 0);
    railGrad.addColorStop(0, "transparent");
    railGrad.addColorStop(0.08, "rgba(255,255,255,0.28)");
    railGrad.addColorStop(0.5, "rgba(255,255,255,0.48)");
    railGrad.addColorStop(0.92, "rgba(255,255,255,0.28)");
    railGrad.addColorStop(1, "transparent");
    ctx.fillStyle = railGrad;
    ctx.fillRect(0, hitlineY - 1, width, 2);

    ctx.globalCompositeOperation = blendMode;
    for (const hl of railHighlights) {
      const hg = ctx.createLinearGradient(hl.cx - hl.w, 0, hl.cx + hl.w, 0);
      hg.addColorStop(0, `rgba(${hl.rgb},0)`);
      hg.addColorStop(0.5, "rgba(255,250,240,0.95)");
      hg.addColorStop(1, `rgba(${hl.rgb},0)`);
      ctx.fillStyle = hg;
      ctx.fillRect(hl.cx - hl.w, hitlineY - 2, hl.w * 2, 3.5);
    }
    ctx.restore();

    // 5. Subtle Top-Edge Atmospheric Fog Vignette matching the dark stage backdrop
    ctx.save();
    const fogH = Math.min(48, height * 0.22);
    const fogGrad = ctx.createLinearGradient(0, 0, 0, fogH);
    if (light) {
      fogGrad.addColorStop(0, "rgba(22,24,36,0.92)");
      fogGrad.addColorStop(1, "rgba(22,24,36,0)");
    } else {
      fogGrad.addColorStop(0, "rgba(7,8,13,0.90)");
      fogGrad.addColorStop(1, "rgba(7,8,13,0)");
    }
    ctx.fillStyle = fogGrad;
    ctx.fillRect(0, 0, width, fogH);
    ctx.restore();
  }

  function frameActiveKeyInScrollWrap() {
    if (!stageEl || !snap.steps.length) return;
    const scrollWrap = stageEl.closest(".unified-highway-scroll");
    if (!scrollWrap || scrollWrap.scrollWidth <= scrollWrap.clientWidth + 4) return;
    const curStep = snap.steps[Math.min(snap.tutorIdx, snap.steps.length - 1)];
    if (!curStep || !curStep.notes?.length) return;
    const geom = getKeyboardKeyGeometry(snap.keyCount);
    const g = mapMidiToCascadeGeometry(curStep.notes[0], geom);
    if (!g) return;
    const targetX = (g.centerPct / 100) * scrollWrap.scrollWidth - scrollWrap.clientWidth * 0.5;
    scrollWrap.scrollLeft = Math.max(0, Math.min(scrollWrap.scrollWidth - scrollWrap.clientWidth, targetX));
  }

  return {
    render(el, nextSnap, { instant = false } = {}) {
      const prevIdx = snap.tutorIdx;
      const prevLen = snap.steps.length;
      const prevMode = snap.practiceMode;
      snap = { ...snap, ...nextSnap };

      if (!ensureMounted(el)) return;
      resize();

      const jumpedFar = instant || prevMode !== snap.practiceMode || prevLen !== snap.steps.length || Math.abs(snap.tutorIdx - prevIdx) > 2;
      if (jumpedFar) {
        visualStepPos = Math.min(snap.tutorIdx, Math.max(0, snap.steps.length - 1));
      }
      if (snap.tutorIdx !== prevIdx || jumpedFar) {
        lastTargetChangeTs = nowMs();
      }

      frameActiveKeyInScrollWrap();
      paint(nowMs());
      wake();
    },

    noteOn(midi, velocity = 0.78, hand = null) {
      if (!ctx) return;
      const now = nowMs();
      const color = resolveCascadeNoteColor({ midi, hand, keyTheme: snap.keyTheme });
      const rgb = hexToRgbTuple(color);
      const gain = Math.max(0.45, Math.min(1.05, 0.5 + velocity * 0.55));
      if (plumes.length > 36) plumes.shift();
      plumes.push({ midi, color, rgb, gain, t0: now });
      heldKeys.set(midi, { color, rgb, t0: now });

      // Start rising free-play light trail
      const prevTrail = activeTrails.get(midi);
      if (prevTrail && prevTrail.endTs === null) prevTrail.endTs = now;
      const trail = { midi, color, rgb, t0: now, endTs: null };
      if (trails.length > 48) trails.shift();
      trails.push(trail);
      activeTrails.set(midi, trail);
      wake();
    },

    noteOff(midi) {
      const now = nowMs();
      heldKeys.delete(midi);
      const tr = activeTrails.get(midi);
      if (tr && tr.endTs === null) {
        tr.endTs = now;
        activeTrails.delete(midi);
      }
      if (ctx) wake();
    },

    setHoldProgress(stepIdx, pct) {
      holdState = { stepIdx, pct: Math.max(0, Math.min(100, pct)) };
      if (ctx) {
        paint(nowMs());
        if (pct > 0 && pct < 100) wake();
      }
    },

    clearHold() {
      if (holdState.stepIdx !== -1 || holdState.pct !== 0) {
        holdState = { stepIdx: -1, pct: 0 };
        if (ctx) paint(nowMs());
      }
    },

    triggerWrongFlash() {
      wrongFlashUntil = nowMs() + 240;
      wake();
    },

    startPlayback(opts = {}) {
      const now = nowMs();
      if (opts.mode === "song") {
        playback = {
          mode: "song",
          startBeat: Number.isFinite(opts.startBeat) ? opts.startBeat : 0,
          startTs: now,
          msPerBeat: Math.max(120, Number(opts.msPerBeat) || 700),
          endBeat: Number.isFinite(opts.endBeat) ? opts.endBeat : 0,
          getPlayBeat: typeof opts.getPlayBeat === "function" ? opts.getPlayBeat : null
        };
      } else {
        const idx = Math.max(0, Number(opts.stepIdx) || 0);
        playback = { mode: "steps", stepIdx: idx };
        visualStepPos = idx;
      }
      if (ctx) {
        resize();
        paint(now);
        wake();
      }
    },

    setPlaybackStep(stepIdx) {
      const idx = Math.max(0, Math.min(Math.max(0, snap.steps.length - 1), Number(stepIdx) || 0));
      if (!playback || playback.mode !== "steps") {
        playback = { mode: "steps", stepIdx: idx };
      } else {
        playback.stepIdx = idx;
      }
      lastTargetChangeTs = nowMs();
      if (ctx) wake();
    },

    stopPlayback() {
      if (playback === null) return;
      playback = null;
      visualStepPos = Math.min(snap.tutorIdx, Math.max(0, snap.steps.length - 1));
      lastTargetChangeTs = nowMs();
      if (ctx) {
        resize();
        paint(nowMs());
        wake();
      }
    },

    refreshTheme() {
      if (ctx && resize()) {
        paint(nowMs());
        if (hasActiveMotion(nowMs())) wake();
      }
    }
  };
}
