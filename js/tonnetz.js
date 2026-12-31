import {
  state, NOTE_SHARP, NOTE_FLAT, SOLFEGE, SARGAM, DEGREES,
  getScaleMeta, getActiveRelPcs, getPitchColor
} from "./state.js";

const SVG_NS = "http://www.w3.org/2000/svg";

let tonnetzCbs = {
  onPlayNote: () => {},
  onPlayTriad: () => {}
};

// Persistent cylindrical rotation & latched musical trail (stays highlighted until manually cleared!)
export const TONNETZ_STEP_ANGLE_DEG = 30;                  // 12 exact 30° columns around 360° cylinder
export const TONNETZ_STEP_ANGLE_RAD = Math.PI / 6;         // 30° in radians
export const TONNETZ_VISIBLE_HALF_DEG = 80;                // ±80° from camera center => 160° total visible FOV

const TONNETZ_LOCK_STORAGE_KEY = "dhwani_tonnetz_lock_v1";
const TONNETZ_AUTO_SPIN_MS = 360;
const TONNETZ_LOCK_CLOSED_SVG = `<svg class="lock-svg" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><circle cx="12" cy="16" r="1.4" fill="currentColor" stroke="none"/></svg>`;
const TONNETZ_LOCK_OPEN_SVG = `<svg class="lock-svg" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 7.6-1.7"/></svg>`;

let cylinderSpinAngle = 0; // radians
let tonnetzAutoMoveLocked = false;
let spinAnimRaf = null;
let spinAnimFrom = 0;
let spinAnimTo = 0;
let spinAnimStartTs = 0;

const latchedPcs = new Set();        // 0..11 pitch classes played since last Clear
const latchedTriadKeys = new Set();  // "major:<rootPc>" | "minor:<rootPc>"
const latchedEdgeKeys = new Set();   // "pcA:pcB" sorted pitch-class pairs played together
let dragBound = false;
let compassBound = false;

export function normalizeDeg360(deg) {
  return ((deg % 360) + 360) % 360;
}

/**
 * Compute exact camera orientation and visible angular span on the 360° cylinder.
 * - `centerDeg`: azimuth angle (0°..360°) facing straight toward the viewer (`theta = 0`)
 * - `spanDeg`: total angular width visualized across the front face (default 160°)
 * - `startDeg`..`endDeg`: exact degree window visualized around the cylinder
 */
export function getTonnetzViewMetrics(spinAngle = 0, visibleHalfDeg = TONNETZ_VISIBLE_HALF_DEG) {
  const centerDeg = normalizeDeg360((-spinAngle * 180) / Math.PI);
  const spanDeg = Math.round(visibleHalfDeg * 2);
  const startDeg = normalizeDeg360(centerDeg - visibleHalfDeg);
  const endDeg = normalizeDeg360(centerDeg + visibleHalfDeg);
  const centerRounded = Math.round(centerDeg) % 360;
  const startRounded = Math.round(startDeg) % 360;
  const endRounded = Math.round(endDeg) % 360;
  const dirs = ["Front", "NE", "Right", "SE", "Back", "SW", "Left", "NW"];
  const dirLabel = dirs[Math.round(centerDeg / 45) % 8];

  return {
    centerDeg,
    centerRounded,
    spanDeg,
    halfDeg: visibleHalfDeg,
    startDeg,
    endDeg,
    startRounded,
    endRounded,
    dirLabel
  };
}

export function initTonnetzCallbacks(cbs) {
  tonnetzCbs = { ...tonnetzCbs, ...cbs };
}

export function getTonnetzSpinAngle() {
  return cylinderSpinAngle;
}

export function isTonnetzAutoMoveLocked() {
  return tonnetzAutoMoveLocked;
}

function updateTonnetzLockButtonUI() {
  const btn = typeof document !== "undefined" ? document.getElementById("btnTonnetzAutoLock") : null;
  if (!btn) return;
  const locked = Boolean(tonnetzAutoMoveLocked);
  btn.classList.toggle("is-locked", locked);
  btn.setAttribute("aria-pressed", locked ? "true" : "false");
  btn.innerHTML = locked ? TONNETZ_LOCK_CLOSED_SVG : TONNETZ_LOCK_OPEN_SVG;
  btn.title = locked
    ? "Tonnetz Auto-Move: LOCKED — Cylinder stays fixed at your chosen viewing angle. Click to unlock Auto-Move."
    : "Tonnetz Auto-Move: ON — Cylinder smoothly rotates to follow played notes & chords. Click to lock cylinder position.";
}

export function setTonnetzAutoMoveLocked(locked, { persist = true } = {}) {
  tonnetzAutoMoveLocked = Boolean(locked);
  if (tonnetzAutoMoveLocked) cancelTonnetzSpinAnim();
  updateTonnetzLockButtonUI();
  if (persist) {
    try { localStorage.setItem(TONNETZ_LOCK_STORAGE_KEY, tonnetzAutoMoveLocked ? "1" : "0"); } catch {}
  }
}

export function loadTonnetzAutoMoveLock() {
  let locked = false;
  try { locked = localStorage.getItem(TONNETZ_LOCK_STORAGE_KEY) === "1"; } catch {}
  setTonnetzAutoMoveLocked(locked, { persist: false });
}

export function getTonnetzLatchedState() {
  return {
    pcs: new Set(latchedPcs),
    triads: new Set(latchedTriadKeys),
    edges: new Set(latchedEdgeKeys)
  };
}

export function clearTonnetzLatched() {
  latchedPcs.clear();
  latchedTriadKeys.clear();
  latchedEdgeKeys.clear();
  renderTonnetz();
}

function cancelTonnetzSpinAnim() {
  if (spinAnimRaf !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(spinAnimRaf);
  }
  spinAnimRaf = null;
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

function stepTonnetzSpinAnim(ts) {
  spinAnimRaf = null;
  const elapsed = Math.max(0, ts - spinAnimStartTs);
  const t = Math.min(1, elapsed / TONNETZ_AUTO_SPIN_MS);
  const eased = 1 - Math.pow(1 - t, 3);
  cylinderSpinAngle = spinAnimFrom + (spinAnimTo - spinAnimFrom) * eased;
  renderTonnetz();
  if (t < 1 && typeof requestAnimationFrame === "function") {
    spinAnimRaf = requestAnimationFrame(stepTonnetzSpinAnim);
  } else {
    cylinderSpinAngle = spinAnimTo;
    renderTonnetz();
  }
}

function animateTonnetzSpinTo(targetRad) {
  if (!Number.isFinite(targetRad)) return;
  if (Math.abs(targetRad - cylinderSpinAngle) < 0.005) return;
  cancelTonnetzSpinAnim();

  if (prefersReducedMotion() || typeof requestAnimationFrame !== "function" || typeof document === "undefined") {
    cylinderSpinAngle = targetRad;
    renderTonnetz();
    return;
  }

  spinAnimFrom = cylinderSpinAngle;
  spinAnimTo = targetRad;
  spinAnimStartTs = nowMs();
  spinAnimRaf = requestAnimationFrame(stepTonnetzSpinAnim);
}

export function spinTonnetzCylinder(deltaRad) {
  cancelTonnetzSpinAnim();
  cylinderSpinAngle += deltaRad;
  renderTonnetz();
}

export function setTonnetzSpinAngle(rad) {
  cancelTonnetzSpinAnim();
  cylinderSpinAngle = Number.isFinite(rad) ? rad : 0;
  renderTonnetz();
}

export function resetTonnetzSpin() {
  cancelTonnetzSpinAnim();
  cylinderSpinAngle = 0;
  renderTonnetz();
}

/**
 * Compute the nearest cylinder spin angle (radians) that brings the active played triad
 * (or single played pitch class) smoothly to the front center of the Tonnetz cylinder.
 */
export function computeTonnetzAutoTargetSpin(
  centerRoot = 0,
  heldMidis = null,
  newlyPlayedMidi = null,
  currentSpinAngle = 0,
  { stepAngle = TONNETZ_STEP_ANGLE_RAD } = {}
) {
  const root = ((Math.round(centerRoot) % 12) + 12) % 12;
  const pcs = new Set();
  if (typeof newlyPlayedMidi === "number") {
    pcs.add(((newlyPlayedMidi % 12) + 12) % 12);
  }
  if (heldMidis) {
    for (const m of heldMidis) {
      if (Number.isFinite(m)) pcs.add(((m % 12) + 12) % 12);
    }
  }
  if (pcs.size === 0) return null;

  const currentM = -currentSpinAngle / stepAngle;
  const baseM = Math.round(currentM);

  // 1. If a Major or Minor triad is currently held, center the nearest matching triad triangle
  const matchedTriads = [];
  if (pcs.size >= 3) {
    for (const r of pcs) {
      if (pcs.has((r + 4) % 12) && pcs.has((r + 7) % 12)) matchedTriads.push({ quality: "major", rootPc: r });
      if (pcs.has((r + 3) % 12) && pcs.has((r + 7) % 12)) matchedTriads.push({ quality: "minor", rootPc: r });
    }
  }

  let bestM = null;
  let bestCost = Infinity;

  if (matchedTriads.length > 0) {
    for (let dm = -6; dm <= 6; dm++) {
      const m = baseM + dm;
      const pCenter = Math.round(-0.5 * m);
      for (let dp = -2; dp <= 2; dp++) {
        const p = pCenter + dp;
        const yNorm = Math.abs(p + 0.5 * m);
        if (yNorm > 1.75) continue;
        const pc = ((root + p * 7 + m * 4) % 12 + 12) % 12;
        for (const tri of matchedTriads) {
          if (tri.rootPc !== pc) continue;
          const triCenterM = tri.quality === "major" ? m + 0.5 : m - 0.5;
          const cost = Math.abs(triCenterM - currentM) * 1.0 + yNorm * 0.18;
          if (cost < bestCost) {
            bestCost = cost;
            bestM = triCenterM;
          }
        }
      }
    }
    if (bestM !== null) return -bestM * stepAngle;
  }

  // 2. Otherwise focus the nearest visible node matching the newly played (or held) pitch class
  const focusPc = typeof newlyPlayedMidi === "number"
    ? ((newlyPlayedMidi % 12) + 12) % 12
    : [...pcs][0];

  for (let dm = -6; dm <= 6; dm++) {
    const m = baseM + dm;
    const pCenter = Math.round(-0.5 * m);
    for (let dp = -2; dp <= 2; dp++) {
      const p = pCenter + dp;
      const yNorm = Math.abs(p + 0.5 * m);
      if (yNorm > 1.85) continue;
      const pc = ((root + p * 7 + m * 4) % 12 + 12) % 12;
      if (pc !== focusPc) continue;
      const cost = Math.abs(m - currentM) * 1.0 + yNorm * 0.18;
      if (cost < bestCost) {
        bestCost = cost;
        bestM = m;
      }
    }
  }

  return bestM !== null ? -bestM * stepAngle : null;
}

/**
 * Record live played note(s) into the persistent latched Tonnetz trail.
 * Any held chord (>= 3 pitch classes) automatically latches its matching Major/Minor triad(s) & edges!
 * When Auto-Move is unlocked, smoothly glides the cylinder to frame the played note/chord.
 */
export function recordTonnetzPlayedNotes(heldMidis, newlyPlayedMidi = null) {
  const pcs = new Set();
  if (typeof newlyPlayedMidi === "number") {
    const pc = ((newlyPlayedMidi % 12) + 12) % 12;
    latchedPcs.add(pc);
    pcs.add(pc);
  }
  if (heldMidis) {
    for (const m of heldMidis) {
      const pc = ((m % 12) + 12) % 12;
      latchedPcs.add(pc);
      pcs.add(pc);
    }
  }
  // Latch pairwise edges & completed Major/Minor triads from simultaneously held notes
  const pcArr = [...pcs].sort((a, b) => a - b);
  if (pcArr.length >= 2) {
    for (let i = 0; i < pcArr.length; i++) {
      for (let j = i + 1; j < pcArr.length; j++) {
        latchedEdgeKeys.add(`${pcArr[i]}:${pcArr[j]}`);
      }
    }
  }
  if (pcArr.length >= 3) {
    for (const r of pcArr) {
      if (pcs.has((r + 4) % 12) && pcs.has((r + 7) % 12)) {
        latchedTriadKeys.add(`major:${r}`);
      }
      if (pcs.has((r + 3) % 12) && pcs.has((r + 7) % 12)) {
        latchedTriadKeys.add(`minor:${r}`);
      }
    }
  }

  if (!tonnetzAutoMoveLocked) {
    const targetSpin = computeTonnetzAutoTargetSpin(state.root, heldMidis, newlyPlayedMidi, cylinderSpinAngle);
    if (targetSpin !== null) {
      animateTonnetzSpinTo(targetSpin);
    }
  }
}

export function latchTonnetzTriad(quality, rootPc) {
  const r = ((rootPc % 12) + 12) % 12;
  const third = (r + (quality === "minor" ? 3 : 4)) % 12;
  const fifth = (r + 7) % 12;
  const triPcs = [r, third, fifth];
  triPcs.forEach(p => latchedPcs.add(p));
  latchedTriadKeys.add(`${quality === "minor" ? "minor" : "major"}:${r}`);
  const sorted = [...triPcs].sort((a, b) => a - b);
  latchedEdgeKeys.add(`${sorted[0]}:${sorted[1]}`);
  latchedEdgeKeys.add(`${sorted[1]}:${sorted[2]}`);
  latchedEdgeKeys.add(`${sorted[0]}:${sorted[2]}`);

  if (!tonnetzAutoMoveLocked) {
    const targetSpin = computeTonnetzAutoTargetSpin(state.root, triPcs, r, cylinderSpinAngle);
    if (targetSpin !== null) {
      animateTonnetzSpinTo(targetSpin);
    }
  }
}

/**
 * Build a 90°-rotated Vertical 3D Cylindrical Tonnetz lattice centered on `centerRoot`.
 * - Vertical axis (p, going UP): Perfect 5ths (+7 semitones: Bb -> F -> C -> G -> D)
 * - Circumferential axis (m, wrapping around cylinder in exact 30° columns): Major 3rds (+4 semitones)
 * - Right-pointing isosceles triangles (▷): Major triads {root, root+4, root+7}
 * - Left-pointing isosceles triangles  (◁): Minor triads {root, root+3, root+7}
 * Continuous y = -(p + 0.5*m)*dy guarantees strictly equal M3/m3 legs (true isosceles) & jump-free spinning.
 */
export function buildTonnetzLattice(centerRoot = 0, {
  radius = 128,
  dy = 70,
  stepAngle = TONNETZ_STEP_ANGLE_RAD,
  visibleHalfDeg = TONNETZ_VISIBLE_HALF_DEG,
  spinAngle = 0
} = {}) {
  const root = ((Math.round(centerRoot) % 12) + 12) % 12;
  const centerM = Math.round(-spinAngle / stepAngle);
  const maxVisibleRad = (visibleHalfDeg * Math.PI) / 180;
  const viewMetrics = getTonnetzViewMetrics(spinAngle, visibleHalfDeg);

  const nodeMap = new Map();
  const nodes = [];

  for (let dm = -3; dm <= 3; dm++) {
    const m = centerM + dm;
    const theta = m * stepAngle + spinAngle;
    // Skip columns outside the exact visualized angular span (±visibleHalfDeg)
    if (Math.abs(theta) > maxVisibleRad + 0.001) continue;
    const z = Math.cos(theta);
    const x = radius * Math.sin(theta);

    // Jump-free vertical placement: y = -(p + 0.5*m)*dy guarantees apex sits at exact vertical midpoint of P5 base
    const pCenterForCol = Math.round(-0.5 * m);
    for (let dp = -3; dp <= 3; dp++) {
      const p = pCenterForCol + dp;
      const y = -(p + 0.5 * m) * dy;
      if (y < -146 || y > 146) continue;

      const key = `${p},${m}`;
      const pc = ((root + p * 7 + m * 4) % 12 + 12) % 12;
      const scale = 0.72 + 0.28 * Math.max(0, z);
      const node = {
        key, p, m, pc, x, y, z, theta, scale,
        worldDeg: normalizeDeg360((m * stepAngle * 180) / Math.PI),
        isCenter: p === 0 && m === 0
      };
      nodeMap.set(key, node);
      nodes.push(node);
    }
  }

  // Deduplicated undirected lattice edges (P5 vertical, M3 up-right, m3 down-right)
  const edgeSet = new Set();
  const edges = [];
  const addEdge = (a, b, interval) => {
    if (!a || !b) return;
    const ek = a.key < b.key ? `${a.key}|${b.key}` : `${b.key}|${a.key}`;
    if (edgeSet.has(ek)) return;
    edgeSet.add(ek);
    edges.push({ a, b, interval, zAvg: (a.z + b.z) * 0.5 });
  };

  for (const n of nodes) {
    addEdge(n, nodeMap.get(`${n.p + 1},${n.m}`), "P5");
    addEdge(n, nodeMap.get(`${n.p},${n.m + 1}`), "M3");
    addEdge(n, nodeMap.get(`${n.p + 1},${n.m - 1}`), "m3");
  }

  // Build all Major (▷ pointing right) and Minor (◁ pointing left) isosceles triad triangles
  const triangles = [];
  for (const n of nodes) {
    const upP5 = nodeMap.get(`${n.p + 1},${n.m}`);
    const rightM3 = nodeMap.get(`${n.p},${n.m + 1}`);
    const leftm3 = nodeMap.get(`${n.p + 1},${n.m - 1}`);

    // Major Triad (▷): (p,m), (p+1,m), (p,m+1) => {pc, pc+7, pc+4}
    if (upP5 && rightM3) {
      const verts = [n, upP5, rightM3];
      triangles.push({
        id: `maj_${n.key}`,
        triadKey: `major:${n.pc}`,
        quality: "major",
        rootPc: n.pc,
        pcs: [n.pc, rightM3.pc, upP5.pc], // [1, 3, 5]
        verts,
        cx: (verts[0].x + verts[1].x + verts[2].x) / 3,
        cy: (verts[0].y + verts[1].y + verts[2].y) / 3,
        zAvg: (verts[0].z + verts[1].z + verts[2].z) / 3
      });
    }

    // Minor Triad (◁): (p,m), (p+1,m), (p+1,m-1) => {pc, pc+7, pc+3}
    if (upP5 && leftm3) {
      const verts = [n, upP5, leftm3];
      triangles.push({
        id: `min_${n.key}`,
        triadKey: `minor:${n.pc}`,
        quality: "minor",
        rootPc: n.pc,
        pcs: [n.pc, leftm3.pc, upP5.pc], // [1, b3, 5]
        verts,
        cx: (verts[0].x + verts[1].x + verts[2].x) / 3,
        cy: (verts[0].y + verts[1].y + verts[2].y) / 3,
        zAvg: (verts[0].z + verts[1].z + verts[2].z) / 3
      });
    }
  }

  // Painter's order: draw back-of-cylinder elements before front center elements
  triangles.sort((a, b) => a.zAvg - b.zAvg);
  edges.sort((a, b) => a.zAvg - b.zAvg);
  nodes.sort((a, b) => a.z - b.z);

  return { root, nodes, edges, triangles, spinAngle, stepAngle, visibleHalfDeg, viewMetrics };
}

export function findMatchingTonnetzTriangles(lattice, pitchClassSet) {
  if (!lattice || !pitchClassSet || pitchClassSet.size < 3) return [];
  return lattice.triangles.filter(tri => tri.pcs.every(pc => pitchClassSet.has(pc)));
}

function getTonnetzNodeLabel(pc, useFlats) {
  const rel = (pc - state.root + 12) % 12;
  if (state.labelMode === "solfege") return SOLFEGE[rel];
  if (state.labelMode === "sargam") return SARGAM[rel];
  if (state.labelMode === "degrees") return DEGREES[rel];
  if (state.labelMode === "semitones") return String(rel);
  return (useFlats ? NOTE_FLAT : NOTE_SHARP)[pc];
}

function getTriadLabel(tri, useFlats) {
  const names = useFlats ? NOTE_FLAT : NOTE_SHARP;
  return tri.quality === "minor" ? `${names[tri.rootPc]}m` : names[tri.rootPc];
}

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

function bindCylinderDrag(svg) {
  if (dragBound || !svg || typeof svg.addEventListener !== "function") return;
  dragBound = true;
  let dragging = false;
  let startX = 0;
  let startSpin = 0;
  let moved = false;

  svg.addEventListener("pointerdown", ev => {
    if (ev.button !== 0) return;
    cancelTonnetzSpinAnim();
    dragging = true;
    moved = false;
    startX = ev.clientX;
    startSpin = cylinderSpinAngle;
    svg.classList.add("is-dragging");
  });
  window.addEventListener("pointermove", ev => {
    if (!dragging) return;
    const dx = ev.clientX - startX;
    if (Math.abs(dx) > 5) moved = true;
    if (!moved) return;
    cylinderSpinAngle = startSpin + dx * 0.011;
    renderTonnetz();
  });
  window.addEventListener("pointerup", () => {
    if (!dragging) return;
    dragging = false;
    svg.classList.remove("is-dragging");
    if (moved) {
      svg.dataset.suppressClickUntil = String(Date.now() + 120);
    }
  });
}

function updateClearButtonUI() {
  const btn = typeof document !== "undefined" ? document.getElementById("btnTonnetzClear") : null;
  if (!btn) return;
  const count = latchedPcs.size;
  btn.classList.toggle("has-latched", count > 0);
  btn.textContent = count > 0 ? `✕ Clear (${count})` : "✕ Clear";
  btn.disabled = count === 0;
}

function compassPolar(deg, r) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return { x: r * Math.cos(rad), y: r * Math.sin(rad) };
}

function bindCompassInteraction(compassSvg, resetBtn) {
  if (compassBound) return;
  if (!compassSvg || typeof compassSvg.addEventListener !== "function") return;
  compassBound = true;

  let aiming = false;
  const aimFromEvent = ev => {
    const rect = compassSvg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = ev.clientX - (rect.left + rect.width * 0.5);
    const dy = ev.clientY - (rect.top + rect.height * 0.5);
    if (Math.hypot(dx, dy) < 4) {
      resetTonnetzSpin();
      return;
    }
    const deg = normalizeDeg360((Math.atan2(dy, dx) * 180) / Math.PI + 90);
    setTonnetzSpinAngle((-deg * Math.PI) / 180);
  };

  compassSvg.addEventListener("pointerdown", ev => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    aiming = true;
    aimFromEvent(ev);
  });
  window.addEventListener("pointermove", ev => {
    if (!aiming) return;
    aimFromEvent(ev);
  });
  window.addEventListener("pointerup", () => {
    aiming = false;
  });

  if (resetBtn && typeof resetBtn.addEventListener === "function") {
    resetBtn.addEventListener("click", ev => {
      ev.stopPropagation();
      resetTonnetzSpin();
    });
  }
}

function renderTonnetzCompass(lattice, isLight, rootColor) {
  if (typeof document === "undefined" || typeof document.createElementNS !== "function") return;
  const compassSvg = document.getElementById("tonnetzCompassSvg");
  const resetBtn = document.getElementById("btnTonnetzCompassReset");
  const headingEl = document.getElementById("tonnetzCompassHeading");
  const spanEl = document.getElementById("tonnetzCompassSpan");
  const wrapEl = document.getElementById("tonnetzCompassWrap");
  if (!compassSvg) return;

  bindCompassInteraction(compassSvg, resetBtn);

  const vm = lattice.viewMetrics || getTonnetzViewMetrics(cylinderSpinAngle);
  if (headingEl) headingEl.textContent = `${vm.centerRounded}° ${vm.dirLabel}`;
  if (spanEl) spanEl.textContent = `${vm.spanDeg}° · ${vm.startRounded}°–${vm.endRounded}°`;
  if (wrapEl) {
    wrapEl.title = `Viewing ${vm.centerRounded}° (${vm.dirLabel}) · ${vm.spanDeg}° cylinder arc visualized (${vm.startRounded}° to ${vm.endRounded}°) — Click or drag dial to aim; click readout to reset to 0°`;
  }

  const R = 21;
  const accent = isLight ? "#0284c7" : "#38bdf8";
  const ringStroke = isLight ? "rgba(15,23,42,0.22)" : "rgba(255,255,255,0.22)";
  const tickStroke = isLight ? "rgba(15,23,42,0.24)" : "rgba(255,255,255,0.22)";
  const lblFill = isLight ? "rgba(15,23,42,0.68)" : "rgba(228,228,231,0.68)";
  const needleColor = isLight ? "#0f172a" : "#ffffff";

  compassSvg.innerHTML = "";

  // Outer 360° cylinder cross-section ring
  compassSvg.appendChild(svgEl("circle", {
    cx: 0, cy: 0, r: R,
    fill: isLight ? "rgba(15,23,42,0.035)" : "rgba(255,255,255,0.035)",
    stroke: ringStroke,
    "stroke-width": 1.1
  }));

  // 12×30° column tick marks around 360°
  for (let d = 0; d < 360; d += TONNETZ_STEP_ANGLE_DEG) {
    const isCardinal = d % 90 === 0;
    const p1 = compassPolar(d, isCardinal ? R - 3.6 : R - 2.1);
    const p2 = compassPolar(d, R);
    compassSvg.appendChild(svgEl("line", {
      x1: p1.x.toFixed(1), y1: p1.y.toFixed(1),
      x2: p2.x.toFixed(1), y2: p2.y.toFixed(1),
      stroke: isCardinal ? ringStroke : tickStroke,
      "stroke-width": isCardinal ? 1.15 : 0.75
    }));
  }

  // Highlighted Visible FOV Sector Wedge (exact spanDeg from startDeg -> endDeg)
  const pStart = compassPolar(vm.startDeg, R);
  const pEnd = compassPolar(vm.endDeg, R);
  const largeArc = vm.spanDeg > 180 ? 1 : 0;
  const wedgePath = `M 0 0 L ${pStart.x.toFixed(2)} ${pStart.y.toFixed(2)} A ${R} ${R} 0 ${largeArc} 1 ${pEnd.x.toFixed(2)} ${pEnd.y.toFixed(2)} Z`;
  compassSvg.appendChild(svgEl("path", {
    d: wedgePath,
    fill: accent,
    "fill-opacity": isLight ? 0.24 : 0.26,
    stroke: accent,
    "stroke-opacity": 0.62,
    "stroke-width": 0.85
  }));

  // Bright outer arc trace along the visualized cylinder surface
  const arcPath = `M ${pStart.x.toFixed(2)} ${pStart.y.toFixed(2)} A ${R} ${R} 0 ${largeArc} 1 ${pEnd.x.toFixed(2)} ${pEnd.y.toFixed(2)}`;
  compassSvg.appendChild(svgEl("path", {
    d: arcPath,
    fill: "none",
    stroke: accent,
    "stroke-width": 2.1,
    "stroke-linecap": "round"
  }));

  // Home 0° (Front Tonic) reference dot at 12 o'clock so you never lose your tonic anchor
  compassSvg.appendChild(svgEl("circle", {
    cx: 0, cy: -R, r: 2.3,
    fill: rootColor || "#ff3b5c",
    stroke: isLight ? "#ffffff" : "#0b0e18",
    "stroke-width": 0.9
  }));

  // Viewing Direction Arrow pointing to exact centerDeg
  const tip = compassPolar(vm.centerDeg, R - 2.2);
  const wingL = compassPolar(vm.centerDeg - 13, R - 7.8);
  const wingR = compassPolar(vm.centerDeg + 13, R - 7.8);
  compassSvg.appendChild(svgEl("line", {
    x1: 0, y1: 0,
    x2: tip.x.toFixed(2), y2: tip.y.toFixed(2),
    stroke: needleColor,
    "stroke-width": 1.6,
    "stroke-linecap": "round"
  }));
  compassSvg.appendChild(svgEl("polygon", {
    points: `${tip.x.toFixed(1)},${tip.y.toFixed(1)} ${wingL.x.toFixed(1)},${wingL.y.toFixed(1)} ${wingR.x.toFixed(1)},${wingR.y.toFixed(1)}`,
    fill: needleColor
  }));
  compassSvg.appendChild(svgEl("circle", {
    cx: 0, cy: 0, r: 2.0,
    fill: accent,
    stroke: needleColor,
    "stroke-width": 0.8
  }));

  // Compact cardinal degree labels (0°, 90°, 180°, 270°)
  const cardinals = [
    { deg: 0, txt: "0°", dy: -1.5 },
    { deg: 90, txt: "90", dy: 0 },
    { deg: 180, txt: "180", dy: 1.5 },
    { deg: 270, txt: "270", dy: 0 }
  ];
  for (const c of cardinals) {
    const pt = compassPolar(c.deg, R + 7.2);
    const t = svgEl("text", {
      x: pt.x.toFixed(1),
      y: (pt.y + c.dy).toFixed(1),
      "text-anchor": "middle",
      "dominant-baseline": "central",
      fill: c.deg === 0 ? (rootColor || accent) : lblFill,
      "font-size": "6.3",
      "font-weight": c.deg === 0 ? "800" : "700",
      "font-family": "var(--mono)"
    });
    t.textContent = c.txt;
    compassSvg.appendChild(t);
  }
}

export function renderTonnetz() {
  const svg = typeof document !== "undefined" && typeof document.createElementNS === "function"
    ? document.getElementById("tonnetzSvg")
    : null;
  if (!svg) return;

  bindCylinderDrag(svg);
  updateClearButtonUI();
  updateTonnetzLockButtonUI();

  const captionEl = document.getElementById("tonnetzCaption");
  const isLight = document.documentElement?.getAttribute("data-color-mode") === "light";
  const scMeta = getScaleMeta(state.scaleAId);
  const useFlats = Boolean(scMeta?.useFlats);
  const names = useFlats ? NOTE_FLAT : NOTE_SHARP;

  const lattice = buildTonnetzLattice(state.root, { spinAngle: cylinderSpinAngle });
  renderTonnetzCompass(lattice, isLight, getPitchColor(state.root));
  const relPcs = getActiveRelPcs();
  const activeScalePcs = new Set(relPcs.map(p => (p + state.root) % 12));
  const playingPcs = new Set([...state.playingMidiNotes].map(m => ((m % 12) + 12) % 12));
  const hoverPcs = state.hoverChordPcs ? new Set([...state.hoverChordPcs].map(p => (p + state.root) % 12)) : null;

  const curStep = state.tutorSteps?.[state.tutorIdx];
  const targetPcs = new Set((curStep?.notes || []).map(m => ((m % 12) + 12) % 12));

  const liveLitTris = findMatchingTonnetzTriangles(lattice, playingPcs);
  const hoverLitTris = hoverPcs ? findMatchingTonnetzTriangles(lattice, hoverPcs) : [];
  const chordTargetTris = state.practiceMode === "chord"
    ? findMatchingTonnetzTriangles(lattice, activeScalePcs)
    : findMatchingTonnetzTriangles(lattice, targetPcs);

  const liveTriIds = new Set(liveLitTris.map(t => t.id));
  const hoverTriIds = new Set(hoverLitTris.map(t => t.id));
  const chordTargetTriIds = new Set(chordTargetTris.map(t => t.id));

  // Build informative default caption
  const defaultCaption = (() => {
    if (liveLitTris.length > 0) {
      const uniq = [...new Set(liveLitTris.map(t => getTriadLabel(t, useFlats)))];
      return `Live: <strong>${uniq.join(" + ")}</strong>`;
    }
    if (latchedTriadKeys.size > 0) {
      const labels = [...latchedTriadKeys].map(k => {
        const [q, rStr] = k.split(":");
        const r = parseInt(rStr, 10) || 0;
        return q === "minor" ? `${names[r]}m` : names[r];
      });
      return `Latched: <strong>${labels.slice(-4).join(" · ")}</strong>`;
    }
    if (latchedPcs.size > 0) {
      const playedNames = [...latchedPcs].map(p => names[p]);
      return `Latched Notes: <strong>${playedNames.join(" – ")}</strong>`;
    }
    if (chordTargetTris.length > 0) {
      const uniq = [...new Set(chordTargetTris.map(t => getTriadLabel(t, useFlats)))];
      return `Target: <strong>${uniq.join(" + ")}</strong> • Drag to spin`;
    }
    return `▷ Major · ◁ Minor • Drag cylinder to spin`;
  })();
  if (captionEl) captionEl.innerHTML = defaultCaption;

  svg.innerHTML = "";

  // Layer 0: 3D Vertical Cylinder Body Shading, Elliptical Caps & Subtle Horizon Rim
  const defs = svgEl("defs");
  const bodyGrad = svgEl("linearGradient", { id: "tonnetzCylBody", x1: "0%", y1: "0%", x2: "100%", y2: "0%" });
  if (isLight) {
    bodyGrad.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#d6d9e4", "stop-opacity": "0.85" }));
    bodyGrad.appendChild(svgEl("stop", { offset: "22%", "stop-color": "#f3f4f8", "stop-opacity": "0.92" }));
    bodyGrad.appendChild(svgEl("stop", { offset: "46%", "stop-color": "#ffffff", "stop-opacity": "0.96" }));
    bodyGrad.appendChild(svgEl("stop", { offset: "78%", "stop-color": "#eceef4", "stop-opacity": "0.90" }));
    bodyGrad.appendChild(svgEl("stop", { offset: "100%", "stop-color": "#cfd3df", "stop-opacity": "0.85" }));
  } else {
    bodyGrad.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#05060a", "stop-opacity": "0.95" }));
    bodyGrad.appendChild(svgEl("stop", { offset: "24%", "stop-color": "#111524", "stop-opacity": "0.92" }));
    bodyGrad.appendChild(svgEl("stop", { offset: "48%", "stop-color": "#1a2034", "stop-opacity": "0.94" }));
    bodyGrad.appendChild(svgEl("stop", { offset: "78%", "stop-color": "#101422", "stop-opacity": "0.92" }));
    bodyGrad.appendChild(svgEl("stop", { offset: "100%", "stop-color": "#05060a", "stop-opacity": "0.95" }));
  }
  defs.appendChild(bodyGrad);

  // Subtle vertical specular glass sheen along the cylinder front curve
  const sheenGrad = svgEl("linearGradient", { id: "tonnetzCylSheen", x1: "0%", y1: "0%", x2: "100%", y2: "0%" });
  sheenGrad.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#ffffff", "stop-opacity": "0" }));
  sheenGrad.appendChild(svgEl("stop", { offset: "44%", "stop-color": "#ffffff", "stop-opacity": isLight ? "0.28" : "0.065" }));
  sheenGrad.appendChild(svgEl("stop", { offset: "56%", "stop-color": "#ffffff", "stop-opacity": "0" }));
  defs.appendChild(sheenGrad);

  const clip = svgEl("clipPath", { id: "tonnetzCylClip" });
  clip.appendChild(svgEl("rect", { x: "-132", y: "-158", width: "264", height: "316", rx: "18" }));
  defs.appendChild(clip);
  svg.appendChild(defs);

  // Cylinder silhouette & curved top/bottom elliptical rims
  const cylBg = svgEl("g", { class: "tonnetz-cylinder-shell", "pointer-events": "none" });
  cylBg.appendChild(svgEl("rect", {
    x: "-130", y: "-156", width: "260", height: "312", rx: "14",
    fill: "url(#tonnetzCylBody)",
    stroke: isLight ? "rgba(15,23,42,0.16)" : "rgba(255,255,255,0.13)",
    "stroke-width": "1.1"
  }));
  // Top elliptical cap rim (gives unmistakable 3D vertical cylinder read)
  cylBg.appendChild(svgEl("ellipse", {
    cx: "0", cy: "-156", rx: "130", ry: "13",
    fill: isLight ? "rgba(220,224,235,0.72)" : "rgba(26,32,52,0.75)",
    stroke: isLight ? "rgba(15,23,42,0.2)" : "rgba(255,255,255,0.18)",
    "stroke-width": "1"
  }));
  // Bottom elliptical base rim
  cylBg.appendChild(svgEl("path", {
    d: "M -130 156 A 130 13 0 0 0 130 156",
    fill: "none",
    stroke: isLight ? "rgba(15,23,42,0.2)" : "rgba(255,255,255,0.18)",
    "stroke-width": "1.1"
  }));
  // Curved vertical sheen strip
  cylBg.appendChild(svgEl("rect", {
    x: "-130", y: "-156", width: "260", height: "312",
    fill: "url(#tonnetzCylSheen)"
  }));
  svg.appendChild(cylBg);

  const world = svgEl("g", { "clip-path": "url(#tonnetzCylClip)" });

  // Layer 1: Major (▷) & Minor (◁) Triad Triangles wrapped onto cylinder surface
  const triGroup = svgEl("g", { class: "tonnetz-tris" });
  for (const tri of lattice.triangles) {
    const isLive = liveTriIds.has(tri.id);
    const isLatched = latchedTriadKeys.has(tri.triadKey);
    const isHover = hoverTriIds.has(tri.id);
    const isTargetTri = chordTargetTriIds.has(tri.id);
    const isDiatonic = tri.pcs.every(pc => activeScalePcs.has(pc));
    const depthFade = Math.max(0.28, Math.min(1, 0.35 + tri.zAvg * 0.75));
    const triColor = getPitchColor(tri.rootPc);
    const pts = tri.verts.map(v => `${v.x.toFixed(1)},${v.y.toFixed(1)}`).join(" ");
    const triLabel = getTriadLabel(tri, useFlats);
    const triadNotesStr = tri.pcs.map(p => names[p]).join("–");

    const g = svgEl("g", {
      class: `tonnetz-tri${isLive ? " is-live" : ""}${isLatched ? " is-latched" : ""}${isTargetTri ? " is-target" : ""}${isDiatonic ? " is-diatonic" : ""}`
    });
    const baseFillOp = isLive
      ? 0.50
      : (isLatched
        ? 0.36
        : (isHover ? 0.34 : (isTargetTri ? 0.24 : (isDiatonic ? (isLight ? 0.12 : 0.10) : 0.02))));
    const strokeColor = isLive
      ? "#ffffff"
      : (isLatched || isTargetTri || isHover ? triColor : (isDiatonic ? triColor : "transparent"));
    const strokeOpacity = isLive
      ? 0.95
      : (isLatched ? 0.88 : (isTargetTri || isHover ? 0.65 : (isDiatonic ? 0.26 : 0)));

    g.appendChild(svgEl("polygon", {
      points: pts,
      fill: triColor,
      "fill-opacity": (baseFillOp * depthFade).toFixed(3),
      stroke: strokeColor,
      "stroke-opacity": (strokeOpacity * depthFade).toFixed(3),
      "stroke-width": isLive ? 2 : (isLatched ? 1.7 : (isTargetTri ? 1.2 : 0.8))
    }));

    if (tri.zAvg > 0.25 && (isLive || isLatched || isHover || isTargetTri || isDiatonic)) {
      const lbl = svgEl("text", {
        x: tri.cx.toFixed(1),
        y: tri.cy.toFixed(1),
        "text-anchor": "middle",
        "dominant-baseline": "central",
        class: "tonnetz-tri-label",
        fill: isLive || isLatched
          ? "#ffffff"
          : (isLight ? "#18181b" : "rgba(250,248,244,0.88)"),
        "fill-opacity": ((isLive || isLatched || isTargetTri || isHover ? 1 : 0.72) * depthFade).toFixed(2),
        "font-size": ((isLive || isLatched ? 11.2 : 9.8) * (0.78 + 0.22 * tri.zAvg)).toFixed(1),
        "font-weight": isLive || isLatched || isTargetTri ? 800 : 700
      });
      lbl.textContent = triLabel;
      g.appendChild(lbl);
    }

    const titleEl = svgEl("title");
    titleEl.textContent = `${triLabel} (${tri.quality === "minor" ? "Minor ◁" : "Major ▷"}: ${triadNotesStr}) — Click to play & latch`;
    g.appendChild(titleEl);

    g.addEventListener("mouseenter", () => {
      if (captionEl) {
        captionEl.innerHTML = `${tri.quality === "major" ? "▷" : "◁"} <strong>${triLabel}</strong> (${triadNotesStr})`;
      }
    });
    g.addEventListener("mouseleave", () => {
      if (captionEl) captionEl.innerHTML = defaultCaption;
    });
    g.addEventListener("click", () => {
      if (Number(svg.dataset.suppressClickUntil || 0) > Date.now()) return;
      latchTonnetzTriad(tri.quality, tri.rootPc);
      const rootMidi = 60 + tri.rootPc;
      const intervals = tri.quality === "minor" ? [0, 3, 7] : [0, 4, 7];
      const midis = intervals.map(iv => rootMidi + iv);
      tonnetzCbs.onPlayTriad(midis, triLabel);
      renderTonnetz();
    });

    triGroup.appendChild(g);
  }
  world.appendChild(triGroup);

  // Layer 2: Curved-Surface Lattice Edges (P5 vertical, M3 ↗, m3 ↘)
  const edgeGroup = svgEl("g", { class: "tonnetz-edges", "pointer-events": "none" });
  for (const edge of lattice.edges) {
    const depthFade = Math.max(0.22, Math.min(1, 0.28 + edge.zAvg * 0.78));
    const bothPlaying = playingPcs.has(edge.a.pc) && playingPcs.has(edge.b.pc);
    const pairKey = edge.a.pc < edge.b.pc ? `${edge.a.pc}:${edge.b.pc}` : `${edge.b.pc}:${edge.a.pc}`;
    const bothLatched = latchedEdgeKeys.has(pairKey);
    const bothInScale = activeScalePcs.has(edge.a.pc) && activeScalePcs.has(edge.b.pc);

    let stroke;
    let sw;
    if (bothPlaying) {
      stroke = "#ffffff";
      sw = 2.4;
    } else if (bothLatched) {
      stroke = getPitchColor(edge.a.pc);
      sw = 2.0;
    } else if (bothInScale) {
      stroke = isLight ? "rgba(24,24,27,0.34)" : "rgba(250,248,244,0.30)";
      sw = 1.2;
    } else {
      stroke = isLight ? "rgba(24,24,27,0.12)" : "rgba(255,255,255,0.095)";
      sw = 0.85;
    }

    edgeGroup.appendChild(svgEl("line", {
      x1: edge.a.x.toFixed(1),
      y1: edge.a.y.toFixed(1),
      x2: edge.b.x.toFixed(1),
      y2: edge.b.y.toFixed(1),
      stroke,
      "stroke-opacity": depthFade.toFixed(2),
      "stroke-width": sw,
      "stroke-linecap": "round"
    }));
  }
  world.appendChild(edgeGroup);

  // Layer 3: 3D Depth-Scaled Interactive Pitch-Class Nodes
  const nodeGroup = svgEl("g", { class: "tonnetz-nodes" });
  for (const n of lattice.nodes) {
    const inScale = activeScalePcs.has(n.pc);
    const isPlaying = playingPcs.has(n.pc);
    const isLatched = latchedPcs.has(n.pc);
    const isTarget = targetPcs.has(n.pc);
    const isRoot = n.pc === state.root;
    const col = getPitchColor(n.pc);
    const depthFade = Math.max(0.32, Math.min(1, 0.36 + n.z * 0.72));
    const baseR = isPlaying ? 16 : (isLatched ? 15 : (isRoot ? 14.5 : (inScale ? 13.4 : 11.2)));
    const r = baseR * n.scale;

    const ng = svgEl("g", {
      class: `tonnetz-node${isPlaying ? " is-playing" : ""}${isLatched ? " is-latched" : ""}${inScale ? " in-scale" : ""}`,
      opacity: depthFade.toFixed(2)
    });

    // Outer luminous glow ring for Live, Latched, or Target nodes
    if (isPlaying || isLatched || isTarget) {
      ng.appendChild(svgEl("circle", {
        cx: n.x.toFixed(1),
        cy: n.y.toFixed(1),
        r: (r + 5.2).toFixed(1),
        fill: isPlaying ? "#ffffff" : col,
        "fill-opacity": isPlaying ? 0.34 : (isLatched ? 0.30 : 0.22)
      }));
    }

    // Center tonic double-ring beacon
    if (isRoot && n.isCenter) {
      ng.appendChild(svgEl("circle", {
        cx: n.x.toFixed(1),
        cy: n.y.toFixed(1),
        r: (r + 3.6).toFixed(1),
        fill: "none",
        stroke: col,
        "stroke-width": 1.6,
        "stroke-opacity": 0.9
      }));
    }

    ng.appendChild(svgEl("circle", {
      cx: n.x.toFixed(1),
      cy: n.y.toFixed(1),
      r: r.toFixed(1),
      fill: isPlaying
        ? "#ffffff"
        : (isLatched || inScale ? col : (isLight ? "#eceae4" : "#181b28")),
      "fill-opacity": isPlaying ? 1 : (isLatched ? 0.98 : (inScale ? 0.88 : 0.92)),
      stroke: isPlaying
        ? col
        : (isLatched ? "#ffffff" : (isTarget ? "#ffffff" : (inScale ? "rgba(255,255,255,0.55)" : (isLight ? "rgba(24,24,27,0.22)" : "rgba(255,255,255,0.18)")))),
      "stroke-width": isPlaying || isLatched || isTarget ? 2.2 : 1.15
    }));

    const lbl = svgEl("text", {
      x: n.x.toFixed(1),
      y: n.y.toFixed(1),
      "text-anchor": "middle",
      "dominant-baseline": "central",
      class: "tonnetz-node-label",
      fill: isPlaying || isLatched || inScale
        ? "#09090b"
        : (isLight ? "#52525b" : "rgba(228,228,231,0.62)"),
      "font-size": Math.max(8.2, r * 0.72).toFixed(1),
      "font-weight": isPlaying || isLatched || inScale ? 800 : 600
    });
    lbl.textContent = getTonnetzNodeLabel(n.pc, useFlats);
    ng.appendChild(lbl);

    const nTitle = svgEl("title");
    nTitle.textContent = `${names[n.pc]} — Click to play & latch`;
    ng.appendChild(nTitle);

    ng.addEventListener("click", ev => {
      ev.stopPropagation();
      if (Number(svg.dataset.suppressClickUntil || 0) > Date.now()) return;
      const midi = 60 + n.pc;
      recordTonnetzPlayedNotes(null, midi);
      tonnetzCbs.onPlayNote(midi);
      renderTonnetz();
    });

    nodeGroup.appendChild(ng);
  }
  world.appendChild(nodeGroup);
  svg.appendChild(world);
}
