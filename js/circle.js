import {
  state, NOTE_SHARP, NOTE_FLAT, SOLFEGE, SARGAM, DEGREES, CHINESE_PENT,
  getScaleMeta, getActiveRelPcs, getPitchColor
} from "./state.js";

let circleCbs = {
  getTitle: () => "",
  onPlayMidi: () => {},
  onToggleCustomPc: () => {}
};

const ROT_ANIM_DURATION_MS = 580;
const rotAnim = {
  active: false,
  rafId: null,
  startTs: 0,
  startDeg: 0,
  currentDeg: 0,
  progress: 1
};

export function initCircleCallbacks(cbs) {
  circleCbs = { ...circleCbs, ...cbs };
}

/**
 * Compute exact rigid-body mode rotation on the 12-tone pitch-class clock.
 * - dir < 0 (⟲ CCW / Left):  brings pcs[1] to 0 -> rotates polygon counter-clockwise by -pcs[1] * 30°
 * - dir > 0 (⟳ CW / Right):  brings pcs[last] to 0 -> rotates polygon clockwise by +(12 - pcs[last]) * 30°
 */
export function computeModeRotation(prevPcs, dir) {
  const pcs = [...(prevPcs || [])].sort((a, b) => a - b);
  if (pcs.length < 2) return { nextPcs: pcs, shift: 0, visualDeltaDeg: 0 };
  const shift = dir < 0 ? pcs[1] : pcs[pcs.length - 1];
  const nextPcs = pcs.map(p => (p - shift + 12) % 12).sort((a, b) => a - b);
  const visualDeltaDeg = dir < 0 ? -shift * 30 : (12 - shift) * 30;
  return { nextPcs, shift, visualDeltaDeg };
}

export function getCircleRotationAnimState() {
  return {
    active: rotAnim.active,
    startDeg: rotAnim.startDeg,
    currentDeg: rotAnim.currentDeg,
    progress: rotAnim.progress
  };
}

function nowMs() {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function prefersReducedMotion() {
  return typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function applyCircleRotationFrame() {
  if (typeof document === "undefined") return;
  const svg = document.getElementById("circleSvg");
  if (!svg) return;
  const rotator = svg.querySelector("#circlePolyRotator");
  if (rotator) {
    rotator.setAttribute("transform", `rotate(${rotAnim.currentDeg.toFixed(2)})`);
  }
  const fade = Math.max(0, 1 - rotAnim.progress);
  const pips = svg.querySelector("#circlePolyRotPips");
  if (pips) {
    pips.setAttribute("opacity", (fade * 0.95).toFixed(3));
  }
  const ghost = svg.querySelector("#circlePolyRotGhost");
  if (ghost) {
    ghost.setAttribute("opacity", (fade * 0.42).toFixed(3));
  }
  const sweep = svg.querySelector("#circlePolyRotSweep");
  if (sweep) {
    sweep.setAttribute("opacity", (fade * 0.85).toFixed(3));
  }
}

function stepCircleRotationAnim(ts) {
  rotAnim.rafId = null;
  if (!rotAnim.active) return;
  const elapsed = Math.max(0, ts - rotAnim.startTs);
  const t = Math.min(1, elapsed / ROT_ANIM_DURATION_MS);
  const eased = 1 - Math.pow(1 - t, 2.2); // responsive start, legible mid-sweep, silky settle
  rotAnim.progress = t;
  rotAnim.currentDeg = rotAnim.startDeg * (1 - eased);
  applyCircleRotationFrame();

  if (t < 1 && typeof requestAnimationFrame === "function") {
    rotAnim.rafId = requestAnimationFrame(stepCircleRotationAnim);
  } else {
    rotAnim.active = false;
    rotAnim.startDeg = 0;
    rotAnim.currentDeg = 0;
    rotAnim.progress = 1;
    applyCircleRotationFrame();
  }
}

/**
 * Trigger a smooth rigid-body SVG rotation animation of the 12-tone polygon.
 * `visualDeltaDeg` is the signed visual rotation applied (negative = CCW ⟲, positive = CW ⟳).
 * Accumulates smoothly if clicked repeatedly mid-animation!
 */
export function animateCirclePolygonRotation(visualDeltaDeg) {
  if (!Number.isFinite(visualDeltaDeg) || Math.abs(visualDeltaDeg) < 0.1) return;
  if (prefersReducedMotion() || typeof requestAnimationFrame !== "function") {
    rotAnim.active = false;
    rotAnim.startDeg = 0;
    rotAnim.currentDeg = 0;
    rotAnim.progress = 1;
    return;
  }

  // Destination polygon is drawn at 0°; the old polygon sits at -visualDeltaDeg relative to it.
  // If already mid-spin, accumulate seamlessly so rapid clicks turn continuously!
  const remaining = rotAnim.active ? rotAnim.currentDeg : 0;
  rotAnim.startDeg = remaining - visualDeltaDeg;
  rotAnim.currentDeg = rotAnim.startDeg;
  rotAnim.progress = 0;
  rotAnim.startTs = nowMs();
  rotAnim.active = true;

  if (rotAnim.rafId !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(rotAnim.rafId);
    rotAnim.rafId = null;
  }
  applyCircleRotationFrame();
  rotAnim.rafId = requestAnimationFrame(stepCircleRotationAnim);
}

function buildSweepArcPath(startDeg, r) {
  if (Math.abs(startDeg) < 1) return "";
  // Clock coordinates: 0° at 12 o'clock (-90° standard trig), positive clockwise
  const toXY = deg => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return { x: Math.cos(rad) * r, y: Math.sin(rad) * r };
  };
  const clamped = Math.max(-330, Math.min(330, startDeg));
  const p0 = toXY(clamped);
  const p1 = toXY(0);
  const largeArc = Math.abs(clamped) > 180 ? 1 : 0;
  // Moving from clamped -> 0°: if clamped > 0 we sweep CCW (0), if clamped < 0 we sweep CW (1)
  const sweepFlag = clamped > 0 ? 0 : 1;
  return `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} A ${r} ${r} 0 ${largeArc} ${sweepFlag} ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
}

function getNodeLabel(relPc) {
  const absPc = (state.root + relPc) % 12;
  const meta = getScaleMeta(state.scaleAId);
  if (state.labelMode === "solfege") {
    if (state.practiceMode === "scale" && meta.chinese && CHINESE_PENT[relPc]) return CHINESE_PENT[relPc].split(" ")[0];
    return SOLFEGE[relPc];
  }
  if (state.labelMode === "sargam") return SARGAM[relPc];
  if (state.labelMode === "degrees") return DEGREES[relPc];
  if (state.labelMode === "semitones") return String(relPc);
  return (meta.useFlats ? NOTE_FLAT : NOTE_SHARP)[absPc];
}

function polar(relPc, radius) {
  const angle = (relPc / 12) * Math.PI * 2 - Math.PI / 2;
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
}

function octRadius(oct, baseR) {
  if (oct <= 5) return 32 + (oct + 1) * 17; // C-1 (32) .. C5 (134)
  return baseR + 30 + (oct - 6) * 18;       // C6 (192), C7 (210), ...
}

function buildWebPath(pts, bend = 0.28, closed = true) {
  if (pts.length < 2) return "";
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  const count = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < count; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    const cx = ((p1.x + p2.x) * 0.5) * (1 - bend);
    const cy = ((p1.y + p2.y) * 0.5) * (1 - bend);
    d += ` Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return closed ? `${d} Z` : d;
}

export function renderCircle() {
  const svg = document.getElementById("circleSvg");
  if (!svg) return;
  const R = 162;
  const spider = Boolean(state.spiderMode);
  const pcsA = getActiveRelPcs();
  const setA = new Set(pcsA);
  const pcsB = [...state.scaleBPcs].sort((a, b) => a - b);
  const setB = new Set(pcsB);

  const curStep = (state.tutorIdx > 0 && state.tutorIdx < state.tutorSteps.length) ? state.tutorSteps[state.tutorIdx] : null;
  const targetMidis = curStep ? curStep.notes : [];

  const activeOcts = new Set();
  let maxOct = 5;
  state.playingMidiNotes.forEach(m => {
    const oct = Math.floor(m / 12) - 1;
    activeOcts.add(oct);
    if (oct > maxOct) maxOct = oct;
  });
  targetMidis.forEach(m => {
    const oct = Math.floor(m / 12) - 1;
    if (oct > maxOct) maxOct = oct;
  });

  const outermostR = maxOct > 5 ? octRadius(maxOct, R) : R;
  const halfBox = Math.max(210, outermostR + 26);
  svg.setAttribute("viewBox", `${-halfBox} ${-halfBox} ${halfBox * 2} ${halfBox * 2}`);

  const isLight = typeof document !== "undefined" && document.documentElement?.dataset?.colorMode === "light";
  const dialFill = isLight ? "var(--stage-bg, #f4f3ee)" : "var(--stage-bg, #0d0e14)";
  const dialStroke = isLight ? "rgba(18,22,34,0.16)" : "rgba(255,255,255,0.12)";
  const spokeActive = isLight
    ? (spider ? "rgba(18,22,34,0.22)" : "rgba(18,22,34,0.15)")
    : (spider ? "rgba(255,255,255,0.2)" : "rgba(255,255,255,0.14)");
  const spokeMuted = isLight ? "rgba(18,22,34,0.06)" : "rgba(255,255,255,0.045)";
  const ringActiveCol = isLight ? "#181920" : "#faf8f4";
  const ringExtCol = isLight ? "rgba(24,25,32,0.45)" : "rgba(250,248,244,0.45)";
  const ringRefCol = isLight ? "rgba(24,25,32,0.24)" : "rgba(255,255,255,0.22)";
  const ringBaseCol = isLight ? "rgba(24,25,32,0.10)" : "rgba(255,255,255,0.08)";
  const octTxtActive = isLight ? "#111218" : "#ffffff";
  const octTxtExt = isLight ? "#2a2d3a" : "#faf8f4";
  const octTxtMuted = isLight ? "#525666" : "#9ca3af";
  const octTxtHalo = isLight ? "#f4f3ee" : "#0d0e14";
  const polyFillA = isLight ? "rgba(24,25,32,0.045)" : "rgba(250,248,244,0.05)";
  const polyStroke = state.keyTheme === "scale" ? state.scaleColor : (isLight ? "#181920" : "#faf8f4");
  const playCol = state.playColor;
  const playStrokeContrast = isLight ? "#ffffff" : "#09090b";

  let html = `
    <defs>
      <filter id="glowSoft" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="3.2" result="blur"/>
        <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
    </defs>
    <circle cx="0" cy="0" r="${R}" fill="${dialFill}" stroke="${dialStroke}" stroke-width="1.8" />
  `;

  const innerR = octRadius(-1, R);
  for (let i = 0; i < 12; i++) {
    const p1 = polar(i, innerR);
    const p2 = polar(i, outermostR);
    const inScale = setA.has(i);
    html += `<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="${inScale ? spokeActive : spokeMuted}" stroke-width="${inScale ? 1.15 : 0.85}" />`;
  }

  for (let oct = -1; oct <= maxOct; oct++) {
    const rOct = octRadius(oct, R);
    const isActiveOct = activeOcts.has(oct);
    const isExtended = oct >= 6;
    const isRef = oct === 4;
    const strokeCol = isActiveOct
      ? ringActiveCol
      : isExtended ? ringExtCol : isRef ? ringRefCol : ringBaseCol;
    const dash = isExtended ? 'stroke-dasharray="5 4"' : "";

    if (spider) {
      const webRingPts = Array.from({ length: 12 }, (_, i) => polar(i, rOct));
      html += `<path d="${buildWebPath(webRingPts, 0.18, true)}" fill="none" stroke="${strokeCol}" stroke-width="${isActiveOct ? 1.7 : isRef ? 1.2 : 0.9}" ${dash} />`;
    } else {
      html += `<circle cx="0" cy="0" r="${rOct}" fill="none" stroke="${strokeCol}" stroke-width="${isActiveOct ? 1.7 : isRef ? 1.2 : 0.9}" ${dash} />`;
    }
    const lblPt = polar(0.5, rOct);
    html += `<text x="${lblPt.x.toFixed(1)}" y="${(lblPt.y + 3.5).toFixed(1)}" text-anchor="middle" fill="${isActiveOct ? octTxtActive : isExtended ? octTxtExt : octTxtMuted}" stroke="${octTxtHalo}" stroke-width="2.6" paint-order="stroke" font-size="11" font-weight="${isActiveOct || isRef ? 800 : 700}" pointer-events="none">C${oct}</text>`;

    for (const relPc of pcsA) {
      const absPc = (state.root + relPc) % 12;
      const midi = (oct + 1) * 12 + absPc;
      if (midi < 0 || midi > 127) continue;
      const dotPt = polar(relPc, rOct);
      const dotCol = getPitchColor(absPc);
      html += `<circle class="ring-dot" data-midi="${midi}" cx="${dotPt.x.toFixed(1)}" cy="${dotPt.y.toFixed(1)}" r="${relPc === 0 ? 3.5 : 2.6}" fill="${dotCol}" opacity="${isActiveOct ? 0.92 : (isLight ? 0.62 : 0.45)}" />`;
    }
  }

  if (state.compareOpen && pcsB.length >= 2) {
    const rawPtsB = pcsB.map(p => polar(p, R));
    if (spider) {
      html += `<path d="${buildWebPath(rawPtsB, 0.28, true)}" fill="rgba(255,176,32,0.10)" stroke="#d97706" stroke-width="2" stroke-dasharray="7 5" stroke-linejoin="round" pointer-events="none" />`;
    } else {
      const ptsB = rawPtsB.map(pt => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ");
      html += `<polygon points="${ptsB}" fill="rgba(255,176,32,0.10)" stroke="#d97706" stroke-width="2" stroke-dasharray="7 5" stroke-linejoin="round" pointer-events="none" />`;
    }
  }
  if (pcsA.length >= 2) {
    const rawPtsA = pcsA.map(p => polar(p, R));
    const polyShape = spider
      ? `<path d="${buildWebPath(rawPtsA, 0.28, true)}" fill="${polyFillA}" stroke="${polyStroke}" stroke-opacity="0.86" stroke-width="2.4" stroke-linejoin="round" ${isLight ? "" : 'filter="url(#glowSoft)"'} pointer-events="none" />`
      : `<polygon points="${rawPtsA.map(pt => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ")}" fill="${polyFillA}" stroke="${polyStroke}" stroke-opacity="0.82" stroke-width="2.4" stroke-linejoin="round" ${isLight ? "" : 'filter="url(#glowSoft)"'} pointer-events="none" />`;

    const isRotating = rotAnim.active;
    const rotDeg = isRotating ? rotAnim.currentDeg : 0;
    const fade = isRotating ? Math.max(0, 1 - rotAnim.progress) : 0;

    // Faint origin ghost of the exact same rigid polygon before rotation (fades out cleanly)
    if (isRotating && Math.abs(rotAnim.startDeg) >= 1) {
      const ghostShape = spider
        ? `<path d="${buildWebPath(rawPtsA, 0.28, true)}" fill="none" stroke="${polyStroke}" stroke-width="1.5" stroke-dasharray="5 4" stroke-linejoin="round" />`
        : `<polygon points="${rawPtsA.map(pt => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ")}" fill="none" stroke="${polyStroke}" stroke-width="1.5" stroke-dasharray="5 4" stroke-linejoin="round" />`;
      html += `<g id="circlePolyRotGhost" transform="rotate(${rotAnim.startDeg.toFixed(2)})" opacity="${(fade * 0.42).toFixed(3)}" pointer-events="none">${ghostShape}</g>`;

      // Subtle outer rotation sweep arc showing exact rotation direction & angle
      const sweepD = buildSweepArcPath(rotAnim.startDeg, R + 27);
      if (sweepD) {
        const tipAngle = rotAnim.startDeg > 0 ? 1 : -1;
        html += `<g id="circlePolyRotSweep" opacity="${(fade * 0.85).toFixed(3)}" pointer-events="none">
          <path d="${sweepD}" fill="none" stroke="${polyStroke}" stroke-width="2.1" stroke-linecap="round" stroke-dasharray="4 3" />
          <polygon points="0,${-(R + 27)} ${(tipAngle * 7).toFixed(1)},${-(R + 31)} ${(tipAngle * 7).toFixed(1)},${-(R + 23)}" fill="${polyStroke}" />
        </g>`;
      }
    }

    // Rigid rotating polygon + glowing vertex anchor pips that glide together as one shape
    const rotPips = rawPtsA.map((pt, idx) => {
      const isRootVertex = pcsA[idx] === 0;
      return `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${isRootVertex ? 6.2 : 4.2}" fill="${isRootVertex ? (getPitchColor(state.root) || polyStroke) : polyStroke}" stroke="${isLight ? "#ffffff" : "#09090b"}" stroke-width="1.4" />`;
    }).join("");

    html += `<g id="circlePolyRotator" transform="rotate(${rotDeg.toFixed(2)})" pointer-events="none">
      ${polyShape}
      <g id="circlePolyRotPips" opacity="${isRotating ? (fade * 0.95).toFixed(3) : "0"}">${rotPips}</g>
    </g>`;
  }
  if (state.hoverChordPcs && state.hoverChordPcs.length >= 3) {
    const rawPtsC = state.hoverChordPcs.map(p => polar(p, R));
    if (spider) {
      html += `<path d="${buildWebPath(rawPtsC, 0.28, true)}" fill="rgba(139,92,246,0.22)" stroke="#8b5cf6" stroke-width="2.4" stroke-linejoin="round" pointer-events="none" />`;
    } else {
      const ptsC = rawPtsC.map(pt => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ");
      html += `<polygon points="${ptsC}" fill="rgba(139,92,246,0.22)" stroke="#8b5cf6" stroke-width="2.4" stroke-linejoin="round" pointer-events="none" />`;
    }
  }

  targetMidis.forEach(m => {
    const rel = ((m - state.root) % 12 + 12) % 12;
    const oct = Math.floor(m / 12) - 1;
    const pt = polar(rel, octRadius(oct, R));
    html += `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="10.5" fill="${isLight ? "rgba(24,25,32,0.12)" : "rgba(255,255,255,0.2)"}" stroke="${isLight ? "#181920" : playCol}" stroke-width="2.2" pointer-events="none" />`;
  });

  const activeRelPcs = new Set();
  const sortedPlaying = [...state.playingMidiNotes].sort((a, b) => a - b);
  if (sortedPlaying.length >= 2) {
    const rawLivePts = sortedPlaying.map(m => {
      const rel = ((m - state.root) % 12 + 12) % 12;
      const oct = Math.floor(m / 12) - 1;
      return polar(rel, octRadius(oct, R));
    });
    const liveStroke = isLight ? "#181920" : playCol;
    if (spider) {
      html += `<path d="${buildWebPath(rawLivePts, 0.24, false)}" fill="none" stroke="${liveStroke}" stroke-width="1.6" stroke-opacity="0.65" pointer-events="none" />`;
    } else {
      const livePts = rawLivePts.map(pt => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ");
      html += `<polyline points="${livePts}" fill="none" stroke="${liveStroke}" stroke-width="1.6" stroke-opacity="0.65" pointer-events="none" />`;
    }
  }
  sortedPlaying.forEach(m => {
    const rel = ((m - state.root) % 12 + 12) % 12;
    const oct = Math.floor(m / 12) - 1;
    activeRelPcs.add(rel);
    const pt = polar(rel, octRadius(oct, R));
    html += `
      <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="9" fill="none" stroke="${isLight ? "#181920" : playCol}" stroke-width="1.8" opacity="0.78" pointer-events="none" />
      <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="5.5" fill="${isLight ? "#181920" : playCol}" stroke="${playStrokeContrast}" stroke-width="1.4" pointer-events="none" />
    `;
  });

  for (let i = 0; i < 12; i++) {
    const pt = polar(i, R);
    const absPc = (state.root + i) % 12;
    const inA = setA.has(i);
    const inB = state.compareOpen && setB.has(i);
    const isRoot = i === 0;
    const isSounding = activeRelPcs.has(i);

    let fill = isLight ? "#ebe9e2" : "#18181d";
    let stroke = isLight ? "rgba(18,22,34,0.18)" : "rgba(255,255,255,0.14)";
    let textCol = isLight ? "#525666" : "#9ca3af";
    let r = 20.5;
    if (inA) {
      fill = getPitchColor(absPc);
      stroke = isRoot ? (isLight ? "#181920" : "#ffffff") : (isLight ? "rgba(18,22,34,0.45)" : "rgba(255,255,255,0.75)");
      textCol = "#09090b";
      r = isRoot ? 24.5 : 22;
    } else if (inB) {
      fill = "rgba(217,119,6,0.18)";
      stroke = "#d97706";
      textCol = isLight ? "#92400e" : "#fde68a";
    }

    const label = getNodeLabel(i);
    const len = [...label].length;
    const fontSize = isRoot
      ? (len >= 3 ? 13.5 : len === 2 ? 16 : 18)
      : inA
        ? (len >= 3 ? 13 : len === 2 ? 15 : 16.5)
        : (len >= 3 ? 12 : len === 2 ? 14 : 15);

    html += `<g class="node-group" data-pc="${i}" transform="translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})">`;
    if (isSounding) html += `<circle r="${r + 7}" fill="none" stroke="${isLight ? "#181920" : playCol}" stroke-width="2.2" opacity="0.9"/>`;
    if (inA && inB) html += `<circle r="${r + 4}" fill="none" stroke="#d97706" stroke-width="2" stroke-dasharray="4 3"/>`;
    html += `
      <circle class="node-ring" r="${r}" fill="${isSounding ? (isLight ? "#181920" : playCol) : fill}" stroke="${stroke}" stroke-width="${isRoot ? 2.5 : inA ? 1.9 : 1.35}" />
      <text y="0.5" dominant-baseline="central" text-anchor="middle" fill="${isSounding ? (isLight ? "#ffffff" : "#09090b") : textCol}" font-size="${fontSize}" font-weight="800" pointer-events="none">${label}</text>
    </g>`;
  }

  svg.innerHTML = html;

  const titleEl = document.getElementById("circleTitle");
  if (titleEl) {
    titleEl.innerHTML = `<strong>${circleCbs.getTitle()}</strong><span>${pcsA.length} pitch classes • Rings C-1–C${maxOct}${maxOct > 5 ? " (Extended)" : ""}${spider ? " • Spider Mode" : ""}</span>`;
  }

  svg.querySelectorAll(".ring-dot").forEach(dot => {
    dot.addEventListener("click", () => circleCbs.onPlayMidi(parseInt(dot.dataset.midi, 10), 380));
  });
  svg.querySelectorAll(".node-group").forEach(g => {
    g.addEventListener("click", () => circleCbs.onToggleCustomPc(parseInt(g.dataset.pc, 10)));
  });
}
