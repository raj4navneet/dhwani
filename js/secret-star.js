/**
 * Dhwani — The Secret Pattern of Music: Six-Pointed Chromatic Hexagonal Star
 *
 * Faithful mathematical & interactive implementation of:
 *   Puerta Carreño, Á. (2026). "The Secret Pattern of Music: The chromatic scale
 *   wound into a six-pointed star: construction, mother sequences, the cycle of
 *   fourths and fifths, chords and chained scales" (v1.0).
 *   DOI: 10.5281/zenodo.24096984 (CC BY-NC 4.0)
 *   Reference lab: https://thesecretpatternofmusic.com/research-lab-beta/
 *
 * Zero external dependencies — pure ES Module SVG lattice & geometry engine.
 */

import { NOTE_SHARP, NOTE_FLAT, SOLFEGE, SARGAM, getPitchColor, computePressedKeyColor } from "./state.js";

const SQRT3 = Math.sqrt(3);

/**
 * The 12 ray unit vectors V_0..V_11 in flat-top hexagonal cube coordinates (q, r, s)
 * with q + r + s = 0, ordered clockwise from top (12 o'clock):
 *   - Even rays (0, 2, 4, 6, 8, 10) -> inner star joints (0°, 60°, ..., 300°)
 *   - Odd rays  (1, 3, 5, 7, 9, 11) -> outer star tips   (30°, 90°, ..., 330°)
 */
export const STAR_RAY_VECTORS = Object.freeze([
  Object.freeze([0, -1, 1]),   // Ray 0:  12 o'clock (unison, joint)
  Object.freeze([1, -2, 1]),   // Ray 1:   1 o'clock (chromatic ↑, tip)
  Object.freeze([1, -1, 0]),   // Ray 2:   2 o'clock (whole tone ↑, joint)
  Object.freeze([2, -1, -1]),  // Ray 3:   3 o'clock (diminished ↑, tip)
  Object.freeze([1, 0, -1]),   // Ray 4:   4 o'clock (augmented ↑, joint)
  Object.freeze([1, 1, -2]),   // Ray 5:   5 o'clock (fourths, tip)
  Object.freeze([0, 1, -1]),   // Ray 6:   6 o'clock (tritone, joint)
  Object.freeze([-1, 2, -1]),  // Ray 7:   7 o'clock (fifths, tip)
  Object.freeze([-1, 1, 0]),   // Ray 8:   8 o'clock (augmented ↓, joint)
  Object.freeze([-2, 1, 1]),   // Ray 9:   9 o'clock (diminished ↓, tip)
  Object.freeze([-1, 0, 1]),   // Ray 10: 10 o'clock (whole tone ↓, joint)
  Object.freeze([-1, -1, 2])   // Ray 11: 11 o'clock (chromatic ↓, tip)
]);

/**
 * Table 1 from the paper: The twelve mother sequences leaving the empty center.
 */
export const MOTHER_SEQUENCES = Object.freeze([
  { ray: 0,  name: "Unison",       short: "0 Unison",  step: 0,  stepLabel: "0",  parity: "even", mirrorRay: 0 },
  { ray: 1,  name: "Chromatic ↑",  short: "1 Chrom ↑", step: 1,  stepLabel: "+1", parity: "odd",  mirrorRay: 11 },
  { ray: 2,  name: "Whole Tone ↑", short: "2 Whole ↑", step: 2,  stepLabel: "+2", parity: "even", mirrorRay: 10 },
  { ray: 3,  name: "Diminished ↑", short: "3 Dim ↑",   step: 3,  stepLabel: "+3", parity: "odd",  mirrorRay: 9 },
  { ray: 4,  name: "Augmented ↑",  short: "4 Aug ↑",   step: 4,  stepLabel: "+4", parity: "even", mirrorRay: 8 },
  { ray: 5,  name: "Fourths",      short: "5 Fourths", step: 5,  stepLabel: "+5", parity: "odd",  mirrorRay: 7 },
  { ray: 6,  name: "Tritone",      short: "6 Tritone", step: 6,  stepLabel: "+6", parity: "even", mirrorRay: 6 },
  { ray: 7,  name: "Fifths",       short: "7 Fifths",  step: 7,  stepLabel: "+7", parity: "odd",  mirrorRay: 5 },
  { ray: 8,  name: "Augmented ↓",  short: "8 Aug ↓",   step: -4, stepLabel: "−4", parity: "even", mirrorRay: 4 },
  { ray: 9,  name: "Diminished ↓", short: "9 Dim ↓",   step: -3, stepLabel: "−3", parity: "odd",  mirrorRay: 3 },
  { ray: 10, name: "Whole Tone ↓", short: "10 Whole ↓",step: -2, stepLabel: "−2", parity: "even", mirrorRay: 2 },
  { ray: 11, name: "Chromatic ↓",  short: "11 Chrom ↓",step: -1, stepLabel: "−1", parity: "odd",  mirrorRay: 1 }
]);

/**
 * 8-cell Major Scale figure in Harmony Zone relative coordinates (dm, dj) from tonic (m0, j0).
 * Produces [0, 2, 4, 5, 7, 9, 11, 12] wherever placed inside the Harmony Zone (0 <= j <= m).
 */
export const MAJOR_SCALE_ZONE_OFFSETS = Object.freeze([
  Object.freeze([0, 0]),  // 1 (tonic)
  Object.freeze([0, 2]),  // 2
  Object.freeze([1, 0]),  // 3
  Object.freeze([1, 1]),  // 4
  Object.freeze([2, -1]), // 5 (start of upper tetrachord)
  Object.freeze([2, 1]),  // 6
  Object.freeze([3, -1]), // 7
  Object.freeze([3, 0])   // 8 (octave)
]);

const CHAIN_COLORS = Object.freeze([
  { stroke: "#eab308", fill: "rgba(234, 179, 8, 0.34)", solid: "#eab308" },   // Gold
  { stroke: "#38bdf8", fill: "rgba(56, 189, 248, 0.34)", solid: "#38bdf8" }, // Sky
  { stroke: "#fb7185", fill: "rgba(251, 113, 133, 0.34)", solid: "#fb7185" },// Coral
  { stroke: "#34d399", fill: "rgba(52, 211, 153, 0.34)", solid: "#34d399" }  // Emerald
]);

export function cubeKey(q, r, s) {
  return `${q},${r},${s}`;
}

/**
 * Ring equation from Section 2: min(max(q,r,s), -min(q,r,s)) = m.
 */
export function starRingOfCube(q, r, s) {
  return Math.min(Math.max(q, r, s), -Math.min(q, r, s));
}

/**
 * Flat-top hexagonal cube-to-pixel projection.
 */
export function cubeToPixel(q, r, hexR = 16) {
  return {
    x: hexR * 1.5 * q,
    y: hexR * SQRT3 * (r + q * 0.5)
  };
}

/**
 * Flat-top hexagon polygon vertices centered at (cx, cy).
 */
export function hexPolygonPoints(cx, cy, hexR) {
  const pts = [];
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    pts.push(`${(cx + hexR * Math.cos(a)).toFixed(2)},${(cy + hexR * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(" ");
}

/**
 * Vertical mirror reflection across the star's central axis (x -> -x, y -> y).
 * Sends index i -> (12m - i) mod 12m and pitch class p -> (2*s0 - p) mod 12.
 */
export function mirrorCellCube(q, r, s) {
  return [-q, -s, -r];
}

export function mirrorPitchClass(pc, s0 = 0) {
  return ((2 * (((s0 % 12) + 12) % 12) - (((pc % 12) + 12) % 12)) % 12 + 12) % 12;
}

/**
 * Build the complete six-pointed chromatic star lattice for rings 1..rings.
 */
export function buildStarCells(rings = 4, s0 = 0) {
  const maxRings = Math.max(1, Math.min(18, Math.round(Number(rings) || 4)));
  const startPc = ((Math.round(Number(s0) || 0) % 12) + 12) % 12;
  const cells = [];
  const byKey = new Map();
  const byRingAndIndex = new Map();

  for (let m = 1; m <= maxRings; m++) {
    const ringLen = 12 * m;
    for (let i = 0; i < ringLen; i++) {
      const seg = Math.floor(i / m);
      const offset = i % m;
      const v0 = STAR_RAY_VECTORS[seg];
      const v1 = STAR_RAY_VECTORS[(seg + 1) % 12];
      const q = m * v0[0] + offset * (v1[0] - v0[0]);
      const r = m * v0[1] + offset * (v1[1] - v0[1]);
      const s = m * v0[2] + offset * (v1[2] - v0[2]);
      const n = 6 * m * (m - 1) + i + 1;
      const pc = (startPc + i) % 12;
      const ray = offset === 0 ? seg : -1;
      const isTip = ray >= 0 && ray % 2 === 1;
      const isJoint = ray >= 0 && ray % 2 === 0;
      const isHarmonyZone = i >= 4 * m && i <= 5 * m;
      const isMirrorHarmonyZone = i >= 7 * m && i <= 8 * m;
      const zoneJ = isHarmonyZone ? (i - 4 * m) : null;

      const cell = {
        m,
        i,
        n,
        q,
        r,
        s,
        key: cubeKey(q, r, s),
        pc,
        ray,
        isTip,
        isJoint,
        isHarmonyZone,
        isMirrorHarmonyZone,
        zoneJ
      };
      cells.push(cell);
      byKey.set(cell.key, cell);
      byRingAndIndex.set(`${m}:${i}`, cell);
    }
  }

  return { rings: maxRings, s0: startPc, cells, byKey, byRingAndIndex };
}

/**
 * Return the ordered cells along Mother Sequence ray r (0..11) from ring 1..rings.
 */
export function getMotherRayCells(star, ray) {
  const rIdx = ((ray % 12) + 12) % 12;
  const out = [];
  for (let m = 1; m <= star.rings; m++) {
    const c = star.byRingAndIndex.get(`${m}:${rIdx * m}`);
    if (c) out.push(c);
  }
  return out;
}

/**
 * Section 4 (Figure 3): Three cells in a straight line crossing the fifths ray (Ray 7)
 * at ring m, forming a Major triad with its 5th on the ray (order of sharps).
 */
export function getFifthsMajorTriad(star, m) {
  const v7 = STAR_RAY_VECTORS[7];
  const q = m * v7[0];
  const r = m * v7[1];
  const s = m * v7[2];
  const rootCell = star.byKey.get(cubeKey(q + 1, r, s - 1));
  const fifthCell = star.byKey.get(cubeKey(q, r, s));
  const thirdCell = star.byKey.get(cubeKey(q - 1, r, s + 1));
  if (!rootCell || !thirdCell || !fifthCell) return null;
  return {
    m,
    quality: "major",
    rootPc: rootCell.pc,
    cells: [rootCell, thirdCell, fifthCell], // Root, Major 3rd, Perfect 5th
    lineOrder: [thirdCell, fifthCell, rootCell]
  };
}

/**
 * Section 4 (Figure 3): Mirror image across the vertical axis — three cells in a
 * straight line crossing the fourths ray (Ray 5) at ring m, forming a Minor triad
 * (order of flats).
 */
export function getFourthsMinorTriad(star, m) {
  const v5 = STAR_RAY_VECTORS[5];
  const q = m * v5[0];
  const r = m * v5[1];
  const s = m * v5[2];
  const rootCell = star.byKey.get(cubeKey(q, r, s)); // Wait: verify root vs 5th!
  const cA = star.byKey.get(cubeKey(q - 1, r + 1, s));
  const cB = star.byKey.get(cubeKey(q + 1, r - 1, s));
  if (!rootCell || !cA || !cB) return null;
  // Determine which of the 3 cells is the minor triad root (root, root+3, root+7)
  const trio = [cA, rootCell, cB];
  const pcs = trio.map(c => c.pc);
  let ordered = trio;
  for (const cand of trio) {
    const third = trio.find(c => c.pc === (cand.pc + 3) % 12);
    const fifth = trio.find(c => c.pc === (cand.pc + 7) % 12);
    if (third && fifth) {
      ordered = [cand, third, fifth];
      break;
    }
  }
  return {
    m,
    quality: "minor",
    rootPc: ordered[0].pc,
    cells: ordered,
    lineOrder: [cA, rootCell, cB]
  };
}

/**
 * Lookup a Harmony Zone cell (m, j) where index i = 4m + j (strictly inside 0 <= j <= m).
 */
export function getHarmonyZoneCell(star, m, j) {
  if (m < 1 || j < 0 || j > m) return null;
  return star.byRingAndIndex.get(`${m}:${4 * m + j}`) || null;
}

/**
 * Section 5 (Figure 4): Canonical fixed chord shapes inside the Harmony Zone.
 * - "major":  (m, j), (m+1, j), (m+2, j-1)             [Major Elbow]
 * - "minor":  (m, j), (m+1, j-1), (m+2, j-1)           [Reversed Elbow]
 * - "dim7":   (m, j), (m+1, j-1), (m+2, j-2), (m+3, j-3) [Minor-3rd Line]
 * - "aug":    (m, j), (m+1, j), (m+2, j)               [Major-3rd Line]
 */
export function getHarmonyZoneShape(star, kind, m, j) {
  const offsetsByKind = {
    major: [[0, 0], [1, 0], [2, -1]],
    minor: [[0, 0], [1, -1], [2, -1]],
    dim7:  [[0, 0], [1, -1], [2, -2], [3, -3]],
    aug:   [[0, 0], [1, 0], [2, 0]]
  };
  const offs = offsetsByKind[kind];
  if (!offs) return null;
  const cells = [];
  for (const [dm, dj] of offs) {
    const c = getHarmonyZoneCell(star, m + dm, j + dj);
    if (!c) return null;
    cells.push(c);
  }
  return { kind, rootPc: cells[0].pc, m, j, cells };
}

/**
 * Find the smallest valid (m, j) inside the Harmony Zone whose pitch class equals targetPc
 * and where all offsets of a shape remain strictly inside 0 <= j <= m and m <= star.rings.
 */
export function findHarmonyAnchorForPc(star, targetPc, offsets, { minM = 2, minJ = 1 } = {}) {
  const want = ((targetPc % 12) + 12) % 12;
  for (let m = minM; m <= star.rings; m++) {
    for (let j = minJ; j <= m; j++) {
      if ((star.s0 + 4 * m + j) % 12 !== want) continue;
      let ok = true;
      for (const [dm, dj] of offsets) {
        const nm = m + dm;
        const nj = j + dj;
        if (nm < 1 || nm > star.rings || nj < 0 || nj > nm) { ok = false; break; }
      }
      if (ok) return { m, j };
    }
  }
  return null;
}

/**
 * Section 6 (Figure 5): Build a chain of `count` 8-cell Major Scale figures inside the
 * Harmony Zone, each translated by (+2, -1) (sharps / +7 st) or (-2, +1) (flats / +5 st)
 * so consecutive keys share exactly 4 cells (a tetrachord).
 */
export function getChainedMajorScales(star, targetRootPc, count = 4, dir = "sharps") {
  const stepM = dir === "flats" ? -2 : 2;
  const stepJ = dir === "flats" ? 1 : -1;
  const want = ((targetRootPc % 12) + 12) % 12;

  // Build combined offset list for all `count` chained scales so every cell fits inside 0 <= j <= m
  const allOffsets = [];
  for (let k = 0; k < count; k++) {
    for (const [dm, dj] of MAJOR_SCALE_ZONE_OFFSETS) {
      allOffsets.push([k * stepM + dm, k * stepJ + dj]);
    }
  }

  let anchor = findHarmonyAnchorForPc(star, want, allOffsets, { minM: 3, minJ: 1 });
  // If user chose fewer rings than needed for 4 scales, fall back to fewer chained scales that fit
  let actualCount = count;
  while (!anchor && actualCount > 1) {
    actualCount--;
    const subOffs = [];
    for (let k = 0; k < actualCount; k++) {
      for (const [dm, dj] of MAJOR_SCALE_ZONE_OFFSETS) {
        subOffs.push([k * stepM + dm, k * stepJ + dj]);
      }
    }
    anchor = findHarmonyAnchorForPc(star, want, subOffs, { minM: 3, minJ: 1 });
  }
  if (!anchor) return [];

  const scales = [];
  for (let k = 0; k < actualCount; k++) {
    const m0 = anchor.m + k * stepM;
    const j0 = anchor.j + k * stepJ;
    const cells = [];
    for (const [dm, dj] of MAJOR_SCALE_ZONE_OFFSETS) {
      const c = getHarmonyZoneCell(star, m0 + dm, j0 + dj);
      if (c) cells.push(c);
    }
    if (cells.length === 8) {
      scales.push({
        index: k,
        m0,
        j0,
        rootPc: cells[0].pc,
        color: CHAIN_COLORS[k % CHAIN_COLORS.length],
        cells
      });
    }
  }
  return scales;
}

function noteLabelForPc(pc, { labelMode = "notes", useFlats = false, root = 0 } = {}) {
  const p = ((pc % 12) + 12) % 12;
  const rel = (p - (((root % 12) + 12) % 12) + 12) % 12;
  if (labelMode === "solfege") return SOLFEGE[rel];
  if (labelMode === "sargam") return SARGAM[rel];
  return (useFlats ? NOTE_FLAT : NOTE_SHARP)[p];
}

function cellDisplayLabel(cell, opts) {
  if (opts.labelMode === "ring") return String(cell.m);
  if (opts.labelMode === "spiral") return String(cell.n);
  return noteLabelForPc(cell.pc, opts);
}

/**
 * Compute a pleasant playable MIDI note for clicking a hexagon at ring m and pitch class pc.
 */
export function starCellToMidi(cell) {
  const oct = Math.max(2, Math.min(6, 2 + Math.floor((cell.m - 1) / 2) + 1));
  return oct * 12 + cell.pc;
}

/**
 * Render the Secret Pattern of Music Six-Pointed Chromatic Star into an SVG element.
 * Supports both full-stage Studio view (zoom/pan, full overlays, clickable cells) and
 * compact Left Sidebar view.
 */
export function renderSecretStar(svgEl, {
  rings = 6,
  s0 = 0,
  mode = "live",          // "live" | "rays" | "triads" | "harmony" | "chained"
  root = 0,
  scalePcs = [0, 2, 4, 5, 7, 9, 11],
  playingMidis = new Set(),
  targetMidis = new Set(),
  mirror = false,
  chainDir = "sharps",
  labelMode = "notes",    // "notes" | "solfege" | "sargam" | "ring" | "spiral"
  useFlats = false,
  keyTheme = "scale",
  compact = false,
  zoom = 1,
  panX = 0,
  panY = 0,
  selectedRay = -1,
  onCellClick = null,
  onRayClick = null
} = {}) {
  if (!svgEl) return null;

  const isLight = typeof document !== "undefined" && document.documentElement?.dataset?.colorMode === "light";
  const palette = isLight ? {
    hexBg: "#f2ece1",
    hexStroke: "rgba(24, 25, 32, 0.18)",
    hexMutedText: "rgba(24, 25, 32, 0.48)",
    hexText: "#181920",
    centerStroke: "rgba(24, 25, 32, 0.35)",
    rayGold: "#b45309",
    rayGoldFill: "rgba(217, 119, 6, 0.24)",
    rayBlue: "#0369a1",
    rayBlueFill: "rgba(2, 132, 199, 0.22)",
    zoneBg: "rgba(16, 185, 129, 0.10)",
    mirrorZoneBg: "rgba(99, 102, 241, 0.08)",
    axisStroke: "rgba(180, 83, 9, 0.72)",
    spiralStroke: "rgba(24, 25, 32, 0.32)",
    labelBg: "rgba(255, 252, 246, 0.90)"
  } : {
    hexBg: "rgba(255, 255, 255, 0.035)",
    hexStroke: "rgba(255, 255, 255, 0.13)",
    hexMutedText: "rgba(232, 230, 225, 0.42)",
    hexText: "#f4f3ef",
    centerStroke: "rgba(255, 255, 255, 0.28)",
    rayGold: "#fbbf24",
    rayGoldFill: "rgba(251, 191, 36, 0.24)",
    rayBlue: "#38bdf8",
    rayBlueFill: "rgba(56, 189, 248, 0.24)",
    zoneBg: "rgba(46, 213, 115, 0.11)",
    mirrorZoneBg: "rgba(129, 140, 248, 0.09)",
    axisStroke: "rgba(251, 191, 36, 0.65)",
    spiralStroke: "rgba(255, 255, 255, 0.28)",
    labelBg: "rgba(12, 15, 24, 0.86)"
  };

  // Ensure enough rings for Chained Scales (needs ~10-15 rings for 3-4 chains) or Harmony Zone (needs >=9 for all 4 shapes)
  let effectiveRings = Math.max(1, Math.min(16, Math.round(Number(rings) || 6)));
  if (mode === "chained" && effectiveRings < 11) effectiveRings = compact ? 9 : 13;
  if (mode === "harmony" && effectiveRings < 9) effectiveRings = compact ? 7 : 9;
  if (mode === "triads" && effectiveRings < 6) effectiveRings = compact ? 5 : 8;

  const star = buildStarCells(effectiveRings, s0);
  const hexR = 16;
  const drawR = hexR * 0.93;

  // Compute bounding box of the entire star (or focused region for Chained/Harmony if needed)
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const coords = new Map();
  for (const c of star.cells) {
    const pt = cubeToPixel(c.q, c.r, hexR);
    coords.set(c.key, pt);
    if (pt.x - hexR < minX) minX = pt.x - hexR;
    if (pt.x + hexR > maxX) maxX = pt.x + hexR;
    if (pt.y - hexR < minY) minY = pt.y - hexR;
    if (pt.y + hexR > maxY) maxY = pt.y + hexR;
  }

  // Extra margin for outer ray labels in "rays" mode
  const pad = mode === "rays" ? (compact ? 42 : 64) : (compact ? 16 : 24);
  const baseW = (maxX - minX) + pad * 2;
  const baseH = (maxY - minY) + pad * 2;
  const baseCx = (minX + maxX) / 2;
  const baseCy = (minY + maxY) / 2;

  // Focus camera gently onto the active mathematical region in full-stage study modes
  let focusX = baseCx;
  let focusY = baseCy;
  let autoZoom = 1;
  let chainedScales = [];
  let harmonyShapes = [];
  let triadPairs = [];

  const frameCells = (cellList, maxAutoZoom = 3.8, marginHex = 2.0) => {
    if (!cellList.length || compact) return;
    let fMinX = Infinity, fMaxX = -Infinity, fMinY = Infinity, fMaxY = -Infinity;
    for (const c of cellList) {
      const p = coords.get(c.key);
      if (!p) continue;
      fMinX = Math.min(fMinX, p.x - hexR * marginHex);
      fMaxX = Math.max(fMaxX, p.x + hexR * marginHex);
      fMinY = Math.min(fMinY, p.y - hexR * marginHex);
      fMaxY = Math.max(fMaxY, p.y + hexR * marginHex);
    }
    if (Number.isFinite(fMinX)) {
      focusX = (fMinX + fMaxX) / 2;
      focusY = (fMinY + fMaxY) / 2;
      const spanW = Math.max(120, fMaxX - fMinX);
      const spanH = Math.max(100, fMaxY - fMinY);
      autoZoom = Math.min(maxAutoZoom, Math.max(1.1, Math.min(baseW / spanW, baseH / spanH) * 0.92));
    }
  };

  if (mode === "triads") {
    const maxTriadM = Math.min(12, star.rings - 1);
    for (let m = 1; m <= maxTriadM; m++) {
      const maj = getFifthsMajorTriad(star, m);
      const min = getFourthsMinorTriad(star, m);
      if (maj) triadPairs.push(maj);
      if (min) triadPairs.push(min);
    }
    frameCells(triadPairs.flatMap(t => t.cells), 2.1, 3.0);
  } else if (mode === "harmony") {
    const majAnchor = findHarmonyAnchorForPc(star, root, [[0, 0], [1, 0], [2, -1]], { minM: 2, minJ: 1 });
    const minAnchor = findHarmonyAnchorForPc(star, (root + 9) % 12, [[0, 0], [1, -1], [2, -1]], { minM: 3, minJ: 1 });
    const dimAnchor = findHarmonyAnchorForPc(star, (root + 11) % 12, [[0, 0], [1, -1], [2, -2], [3, -3]], { minM: 3, minJ: 3 })
      || findHarmonyAnchorForPc(star, (root + 2) % 12, [[0, 0], [1, -1], [2, -2], [3, -3]], { minM: 3, minJ: 3 });
    const augAnchor = findHarmonyAnchorForPc(star, (root + 4) % 12, [[0, 0], [1, 0], [2, 0]], { minM: 4, minJ: 1 })
      || findHarmonyAnchorForPc(star, (root + 2) % 12, [[0, 0], [1, 0], [2, 0]], { minM: 2, minJ: 1 });
    if (majAnchor) harmonyShapes.push({ ...getHarmonyZoneShape(star, "major", majAnchor.m, majAnchor.j), label: "Major Elbow", stroke: "#38bdf8", fill: "rgba(56, 189, 248, 0.34)" });
    if (minAnchor) harmonyShapes.push({ ...getHarmonyZoneShape(star, "minor", minAnchor.m, minAnchor.j), label: "Minor Elbow", stroke: "#fb7185", fill: "rgba(251, 113, 133, 0.34)" });
    if (dimAnchor) harmonyShapes.push({ ...getHarmonyZoneShape(star, "dim7", dimAnchor.m, dimAnchor.j), label: "Dim7 Line", stroke: "#c084fc", fill: "rgba(192, 132, 252, 0.34)" });
    if (augAnchor) harmonyShapes.push({ ...getHarmonyZoneShape(star, "aug", augAnchor.m, augAnchor.j), label: "Aug Line", stroke: "#34d399", fill: "rgba(52, 211, 153, 0.34)" });
    frameCells(harmonyShapes.flatMap(s => s.cells), 2.5, 2.2);
  } else if (mode === "chained") {
    chainedScales = getChainedMajorScales(star, root, compact ? 3 : 4, chainDir);
    frameCells(chainedScales.flatMap(s => s.cells), 4.4, 1.5);
  }

  const effZoom = Math.max(0.55, Math.min(6, (Number(zoom) || 1) * autoZoom));
  const vbW = baseW / effZoom;
  const vbH = baseH / effZoom;
  const vbX = focusX - vbW / 2 - (Number(panX) || 0) / effZoom;
  const vbY = focusY - vbH / 2 - (Number(panY) || 0) / effZoom;

  svgEl.setAttribute("viewBox", `${vbX.toFixed(1)} ${vbY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}`);
  svgEl.dataset.rings = String(star.rings);
  svgEl.dataset.s0 = String(star.s0);
  svgEl.dataset.mode = mode;

  // Build lookup sets for live notes, scale, targets, and mirrors
  const scaleSet = new Set((scalePcs || []).map(p => ((p % 12) + 12) % 12));
  const activeScaleAbs = new Set([...scaleSet].map(rel => (root + rel) % 12));
  const playingPcs = new Set();
  for (const m of playingMidis || []) playingPcs.add(((m % 12) + 12) % 12);
  const targetPcs = new Set();
  if (mode === "live") {
    for (const m of targetMidis || []) targetPcs.add(((m % 12) + 12) % 12);
  }

  const mirrorPlayingPcs = new Set();
  if (mirror) {
    for (const pc of playingPcs) mirrorPlayingPcs.add(mirrorPitchClass(pc, star.s0));
  }

  // Cell overlays from special study modes
  const triadCellMap = new Map();
  for (const tr of triadPairs) {
    for (const c of tr.cells) {
      triadCellMap.set(c.key, tr);
    }
  }
  const harmonyCellMap = new Map();
  for (const sh of harmonyShapes) {
    for (const c of sh.cells) {
      harmonyCellMap.set(c.key, sh);
    }
  }
  const chainCellMap = new Map(); // cell.key -> array of scale entries (length 2 = shared tetrachord!)
  for (const sc of chainedScales) {
    for (const c of sc.cells) {
      if (!chainCellMap.has(c.key)) chainCellMap.set(c.key, []);
      chainCellMap.get(c.key).push(sc);
    }
  }

  let html = "";

  // 1. Optional defs (clipPaths for half-colored shared tetrachord cells!)
  if (mode === "chained" && chainCellMap.size > 0) {
    html += "<defs>";
    for (const [key, list] of chainCellMap.entries()) {
      if (list.length < 2) continue;
      const pt = coords.get(key);
      if (!pt) continue;
      const safeId = `clip_${key.replace(/[^a-z0-9]/gi, "_")}`;
      html += `<clipPath id="${safeId}"><polygon points="${hexPolygonPoints(pt.x, pt.y, drawR)}" /></clipPath>`;
    }
    html += "</defs>";
  }

  // 2. Empty Center Hexagon (0,0,0) — origin of the spiral & 12 rays
  html += `<polygon class="star-center-hex" points="${hexPolygonPoints(0, 0, drawR)}" fill="none" stroke="${palette.centerStroke}" stroke-width="1.4" stroke-dasharray="3 2.5" />`;
  html += `<circle cx="0" cy="0" r="2.6" fill="${palette.axisStroke}" opacity="0.85" />`;

  // 3. Subtle Ring-1 Star of David spiral guide (Figure 1)
  if (mode === "live" || mode === "rays") {
    const r1Pts = [];
    for (let i = 0; i < 12; i++) {
      const c = star.byRingAndIndex.get(`1:${i}`);
      if (c) {
        const p = coords.get(c.key);
        r1Pts.push(`${p.x.toFixed(1)},${p.y.toFixed(1)}`);
      }
    }
    if (r1Pts.length === 12) {
      html += `<polygon class="star-ring1-guide" points="${r1Pts.join(" ")}" fill="none" stroke="${palette.spiralStroke}" stroke-width="1.2" stroke-dasharray="3 3" />`;
    }
  }

  // 4. Render every hexagon cell in rings 1..effectiveRings
  const fontSize = effectiveRings >= 12 ? 8.2 : (effectiveRings >= 8 ? 9.0 : 10.2);

  for (const c of star.cells) {
    const pt = coords.get(c.key);
    const pts = hexPolygonPoints(pt.x, pt.y, drawR);
    const inScale = activeScaleAbs.has(c.pc);
    const isRoot = c.pc === (((root % 12) + 12) % 12);
    const isPressed = playingPcs.has(c.pc);
    const isTarget = targetPcs.has(c.pc);
    const isMirrorHit = mirror && mirrorPlayingPcs.has(c.pc) && !isPressed;
    const baseCol = getPitchColor(c.pc, root, scaleSet, keyTheme);

    let fill = palette.hexBg;
    let stroke = palette.hexStroke;
    let strokeW = 1.05;
    let textFill = palette.hexMutedText;
    let fontWeight = 600;
    let splitHtml = "";

    if (mode === "live") {
      if (inScale) {
        fill = `${baseCol}${isRoot ? "44" : "26"}`;
        stroke = isRoot ? baseCol : `${baseCol}99`;
        strokeW = isRoot ? 1.8 : 1.25;
        textFill = palette.hexText;
        fontWeight = isRoot ? 800 : 700;
      }
      if (c.m === 1 && c.i === 0) {
        stroke = palette.axisStroke;
        strokeW = Math.max(strokeW, 1.8);
      }
    } else if (mode === "rays") {
      if (c.ray >= 0) {
        const isSel = selectedRay === c.ray;
        const isOdd = c.ray % 2 === 1;
        fill = isOdd ? palette.rayGoldFill : palette.rayBlueFill;
        stroke = isOdd ? palette.rayGold : palette.rayBlue;
        strokeW = isSel ? 2.4 : 1.55;
        textFill = palette.hexText;
        fontWeight = isSel ? 800 : 700;
      } else {
        fill = "transparent";
        stroke = palette.hexStroke;
        strokeW = 0.65;
        textFill = "transparent";
      }
    } else if (mode === "triads") {
      const tr = triadCellMap.get(c.key);
      if (tr) {
        const isMaj = tr.quality === "major";
        fill = isMaj ? palette.rayGoldFill : palette.rayBlueFill;
        stroke = isMaj ? palette.rayGold : palette.rayBlue;
        strokeW = 1.65;
        textFill = palette.hexText;
        fontWeight = 800;
      } else if (c.ray === 5 || c.ray === 7) {
        fill = c.ray === 7 ? "rgba(251, 191, 36, 0.08)" : "rgba(56, 189, 248, 0.08)";
        stroke = c.ray === 7 ? `${palette.rayGold}66` : `${palette.rayBlue}66`;
        textFill = palette.hexMutedText;
      }
    } else if (mode === "harmony") {
      if (c.isHarmonyZone) {
        fill = palette.zoneBg;
        stroke = isLight ? "rgba(16, 185, 129, 0.32)" : "rgba(46, 213, 115, 0.28)";
        textFill = palette.hexText;
      } else if (mirror && c.isMirrorHarmonyZone) {
        fill = palette.mirrorZoneBg;
        stroke = "rgba(129, 140, 248, 0.26)";
      }
      const sh = harmonyCellMap.get(c.key);
      if (sh) {
        fill = sh.fill;
        stroke = sh.stroke;
        strokeW = 2.0;
        textFill = palette.hexText;
        fontWeight = 800;
      }
    } else if (mode === "chained") {
      if (c.isHarmonyZone) {
        fill = palette.zoneBg;
        stroke = isLight ? "rgba(16, 185, 129, 0.24)" : "rgba(46, 213, 115, 0.20)";
      }
      const chains = chainCellMap.get(c.key);
      if (chains && chains.length === 1) {
        fill = chains[0].color.fill;
        stroke = chains[0].color.stroke;
        strokeW = 1.9;
        textFill = palette.hexText;
        fontWeight = 800;
      } else if (chains && chains.length >= 2) {
        // Half-colored shared tetrachord cell (Figure 5)!
        const safeId = `clip_${c.key.replace(/[^a-z0-9]/gi, "_")}`;
        const c1 = chains[0].color.fill;
        const c2 = chains[1].color.fill;
        fill = "transparent";
        stroke = palette.hexText;
        strokeW = 1.8;
        textFill = palette.hexText;
        fontWeight = 800;
        splitHtml = `<g clip-path="url(#${safeId})" class="star-tetrachord-split">
          <rect x="${(pt.x - hexR).toFixed(1)}" y="${(pt.y - hexR).toFixed(1)}" width="${(hexR * 2).toFixed(1)}" height="${hexR.toFixed(1)}" fill="${c1}" />
          <rect x="${(pt.x - hexR).toFixed(1)}" y="${pt.y.toFixed(1)}" width="${(hexR * 2).toFixed(1)}" height="${hexR.toFixed(1)}" fill="${c2}" />
        </g>`;
      }
    }

    // Live playback / target / mirror overrides (always visible on top of any study mode!)
    const pressedFill = computePressedKeyColor(baseCol);
    let liveCls = "";
    let activeFill = fill;
    let activeStroke = stroke;
    let activeSw = strokeW;
    let activeTextFill = textFill;

    if (isPressed) {
      liveCls = " is-pressed";
      activeFill = pressedFill;
      activeStroke = "#ffffff";
      activeSw = 2.2;
      activeTextFill = "#0c0f17";
      fontWeight = 900;
    } else if (isTarget) {
      liveCls = " is-target";
      activeFill = "#ffffff";
      activeStroke = baseCol;
      activeSw = 2.1;
      activeTextFill = "#0c0f17";
      fontWeight = 900;
    } else if (isMirrorHit) {
      liveCls = " is-mirror";
      activeFill = "rgba(192, 132, 252, 0.45)";
      activeStroke = "#c084fc";
      activeSw = 2.0;
      activeTextFill = palette.hexText;
      fontWeight = 800;
    }

    const label = cellDisplayLabel(c, { labelMode, useFlats, root });
    const showText = !(mode === "rays" && c.ray < 0 && !isPressed && !isTarget);
    const midi = starCellToMidi(c);

    html += `<g class="star-cell${liveCls}${c.isHarmonyZone ? " in-harmony-zone" : ""}" data-key="${c.key}" data-m="${c.m}" data-i="${c.i}" data-pc="${c.pc}" data-midi="${midi}" data-ray="${c.ray}" data-base-fill="${fill}" data-base-stroke="${stroke}" data-base-sw="${strokeW}" data-base-text="${textFill}" data-pressed-fill="${pressedFill}">`;
    if (splitHtml) html += splitHtml;
    html += `<polygon class="star-hex" points="${pts}" fill="${activeFill}" stroke="${activeStroke}" stroke-width="${activeSw}" />`;
    if (showText) {
      html += `<text class="star-lbl" x="${pt.x.toFixed(1)}" y="${(pt.y + fontSize * 0.35).toFixed(1)}" text-anchor="middle" font-size="${fontSize}" font-weight="${fontWeight}" fill="${activeTextFill}">${label}</text>`;
    }
    html += "</g>";
  }

  // 5. Mode-specific geometric connector lines (Figure 3 triad bars, Figure 4 chord polylines)
  if (mode === "triads" && triadPairs.length > 0) {
    for (const tr of triadPairs) {
      const p0 = coords.get(tr.lineOrder[0].key);
      const p2 = coords.get(tr.lineOrder[2].key);
      if (!p0 || !p2) continue;
      const isMaj = tr.quality === "major";
      const col = isMaj ? palette.rayGold : palette.rayBlue;
      html += `<line class="star-triad-line" x1="${p0.x.toFixed(1)}" y1="${p0.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="${col}" stroke-width="2.1" stroke-linecap="round" opacity="0.72" pointer-events="none" />`;
      if (!compact) {
        const chordName = `${(useFlats ? NOTE_FLAT : NOTE_SHARP)[tr.rootPc]}${isMaj ? "" : "m"}`;
        const lx = isMaj ? Math.min(p0.x, p2.x) - 22 : Math.max(p0.x, p2.x) + 22;
        const ly = (p0.y + p2.y) / 2 + 3;
        html += `<text class="star-triad-tag" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${isMaj ? "end" : "start"}" font-size="9.5" font-weight="800" fill="${col}" pointer-events="none">${chordName}</text>`;
      }
    }
  } else if (mode === "harmony" && harmonyShapes.length > 0) {
    for (const sh of harmonyShapes) {
      const poly = sh.cells.map(c => coords.get(c.key)).filter(Boolean).map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
      html += `<polyline class="star-shape-path" points="${poly}" fill="none" stroke="${sh.stroke}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.9" pointer-events="none" />`;
    }
  }

  // 6. Vertical Mirror Symmetry Axis (Section 2 & 3)
  if (mirror || mode === "triads" || mode === "rays") {
    const topY = minY - 10;
    const botY = maxY + 10;
    html += `<line class="star-mirror-axis" x1="0" y1="${topY.toFixed(1)}" x2="0" y2="${botY.toFixed(1)}" stroke="${palette.axisStroke}" stroke-width="1.35" stroke-dasharray="5 4" pointer-events="none" />`;
  }

  // 7. Outer Ray Labels in "rays" mode (Figure 2)
  if (mode === "rays") {
    for (const seq of MOTHER_SEQUENCES) {
      const tipCell = star.byRingAndIndex.get(`${star.rings}:${seq.ray * star.rings}`);
      if (!tipCell) continue;
      const pt = coords.get(tipCell.key);
      const len = Math.hypot(pt.x, pt.y) || 1;
      const outDist = compact ? 22 : 34;
      const lx = pt.x + (pt.x / len) * outDist;
      const ly = pt.y + (pt.y / len) * outDist;
      const col = seq.parity === "odd" ? palette.rayGold : palette.rayBlue;
      const text = compact ? `${seq.ray}` : seq.short;
      html += `<g class="star-ray-label" data-ray="${seq.ray}" style="cursor:pointer;">
        <text x="${lx.toFixed(1)}" y="${(ly + 3.5).toFixed(1)}" text-anchor="middle" font-size="${compact ? 9 : 10.2}" font-weight="800" fill="${col}">${text}</text>
      </g>`;
    }
  }

  svgEl.innerHTML = html;

  // Bind click-to-play hexagons & rays
  if (typeof onCellClick === "function") {
    svgEl.querySelectorAll(".star-cell").forEach(g => {
      g.addEventListener("click", e => {
        e.stopPropagation();
        const m = parseInt(g.dataset.m, 10);
        const i = parseInt(g.dataset.i, 10);
        const cell = star.byRingAndIndex.get(`${m}:${i}`);
        if (cell) onCellClick(cell, Number(g.dataset.midi));
      });
    });
  }
  if (typeof onRayClick === "function") {
    svgEl.querySelectorAll(".star-ray-label").forEach(g => {
      g.addEventListener("click", e => {
        e.stopPropagation();
        onRayClick(parseInt(g.dataset.ray, 10));
      });
    });
  }

  return { star, chainedScales, harmonyShapes, triadPairs };
}

/**
 * Ultra-fast (<0.1ms) in-place playing-note & mirror highlight update on an already-rendered Star SVG.
 */
export function syncSecretStarPlaying(svgEl, playingMidis = new Set(), { mirror = false } = {}) {
  if (!svgEl) return;
  const s0 = parseInt(svgEl.dataset?.s0 || "0", 10) || 0;
  const playingPcs = new Set();
  for (const m of playingMidis || []) playingPcs.add(((m % 12) + 12) % 12);
  const mirrorPcs = new Set();
  if (mirror) {
    for (const pc of playingPcs) mirrorPcs.add(mirrorPitchClass(pc, s0));
  }

  svgEl.querySelectorAll(".star-cell").forEach(g => {
    const pc = parseInt(g.dataset.pc, 10);
    const hex = g.querySelector(".star-hex");
    const lbl = g.querySelector(".star-lbl");
    if (!hex) return;

    const isPressed = playingPcs.has(pc);
    const isMirror = mirror && mirrorPcs.has(pc) && !isPressed;
    g.classList.toggle("is-pressed", isPressed);
    g.classList.toggle("is-mirror", isMirror);

    if (isPressed) {
      hex.setAttribute("fill", g.dataset.pressedFill || "#69f7c2");
      hex.setAttribute("stroke", "#ffffff");
      hex.setAttribute("stroke-width", "2.2");
      if (lbl) lbl.setAttribute("fill", "#0c0f17");
    } else if (isMirror) {
      hex.setAttribute("fill", "rgba(192, 132, 252, 0.45)");
      hex.setAttribute("stroke", "#c084fc");
      hex.setAttribute("stroke-width", "2.0");
      if (lbl) lbl.setAttribute("fill", "#f4f3ef");
    } else if (!g.classList.contains("is-target")) {
      hex.setAttribute("fill", g.dataset.baseFill || "transparent");
      hex.setAttribute("stroke", g.dataset.baseStroke || "rgba(255,255,255,0.13)");
      hex.setAttribute("stroke-width", g.dataset.baseSw || "1.05");
      if (lbl) lbl.setAttribute("fill", g.dataset.baseText || "rgba(232,230,225,0.42)");
    }
  });
}
