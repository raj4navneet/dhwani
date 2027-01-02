/**
 * Dhwani SVG Grand Staff Notation Renderer & Live Learn-As-You-Go Micro-Theory Engine
 *
 * Diatonic step convention:
 *   C0 = 0, D0 = 1, E0 = 2, F0 = 3, G0 = 4, A0 = 5, B0 = 6
 *   Middle C (C4, MIDI 60) = 28
 *   Treble lines: E4(30), G4(32), B4(34), D5(36), F5(38)
 *   Bass lines:   G2(18), B2(20), D3(22), F3(24), A3(26)
 */

import { NOTE_SHARP, NOTE_FLAT, SOLFEGE, SARGAM, ROLI_RAINBOW, getPitchColor, computePressedKeyColor } from "./state.js";

const PC_TO_SHARP_DIATONIC = [
  { letter: 0, acc: "" },  // C
  { letter: 0, acc: "♯" }, // C#
  { letter: 1, acc: "" },  // D
  { letter: 1, acc: "♯" }, // D#
  { letter: 2, acc: "" },  // E
  { letter: 3, acc: "" },  // F
  { letter: 3, acc: "♯" }, // F#
  { letter: 4, acc: "" },  // G
  { letter: 4, acc: "♯" }, // G#
  { letter: 5, acc: "" },  // A
  { letter: 5, acc: "♯" }, // A#
  { letter: 6, acc: "" }   // B
];

const PC_TO_FLAT_DIATONIC = [
  { letter: 0, acc: "" },  // C
  { letter: 1, acc: "♭" }, // Db
  { letter: 1, acc: "" },  // D
  { letter: 2, acc: "♭" }, // Eb
  { letter: 2, acc: "" },  // E
  { letter: 3, acc: "" },  // F
  { letter: 4, acc: "♭" }, // Gb
  { letter: 4, acc: "" },  // G
  { letter: 5, acc: "♭" }, // Ab
  { letter: 5, acc: "" },  // A
  { letter: 6, acc: "♭" }, // Bb
  { letter: 6, acc: "" }   // B
];

const INTERVAL_NAMES = [
  "Unison (P1)", "Minor 2nd (m2)", "Major 2nd (M2)", "Minor 3rd (m3)",
  "Major 3rd (M3)", "Perfect 4th (P4)", "Tritone (♯4/♭5)", "Perfect 5th (P5)",
  "Minor 6th (m6)", "Major 6th (M6)", "Minor 7th (m7)", "Major 7th (M7)"
];

const DEGREE_FUNCTIONS = {
  0: "1 · Tonic",
  1: "♭2 · Neapolitan",
  2: "2 · Supertonic",
  3: "♭3 · Minor Mediant",
  4: "3 · Mediant",
  5: "4 · Subdominant",
  6: "♯4/♭5 · Tritone",
  7: "5 · Dominant",
  8: "♭6 · Minor Submediant",
  9: "6 · Submediant",
  10: "♭7 · Subtonic",
  11: "7 · Leading Tone"
};

const TREBLE_STAFF_LABELS = {
  28: { label: "Middle C Ledger", mnemonic: "Ledger line between Treble & Bass" },
  29: { label: "Below Treble Line 1", mnemonic: "Just under E4 (Line 1)" },
  30: { label: "Treble Line 1", mnemonic: "Every Good Boy Does Fine (E)" },
  31: { label: "Treble Space 1", mnemonic: "F–A–C–E (Space 1 = F)" },
  32: { label: "Treble Line 2", mnemonic: "G-Clef curls around Line 2 (G)" },
  33: { label: "Treble Space 2", mnemonic: "F–A–C–E (Space 2 = A)" },
  34: { label: "Treble Line 3", mnemonic: "Middle Treble line (B)" },
  35: { label: "Treble Space 3", mnemonic: "F–A–C–E (Space 3 = C5)" },
  36: { label: "Treble Line 4", mnemonic: "Every Good Boy Does Fine (D)" },
  37: { label: "Treble Space 4", mnemonic: "F–A–C–E (Space 4 = E5)" },
  38: { label: "Treble Line 5", mnemonic: "Top Treble line (F5)" },
  39: { label: "Above Treble Line 5", mnemonic: "Sitting atop Line 5 (G5)" },
  40: { label: "Ledger Line 1 Above", mnemonic: "First ledger line above Treble (A5)" }
};

const BASS_STAFF_LABELS = {
  16: { label: "Ledger Line 1 Below", mnemonic: "First ledger line below Bass (E2)" },
  17: { label: "Below Bass Line 1", mnemonic: "Just under G2 (F2)" },
  18: { label: "Bass Line 1", mnemonic: "Good Boys Do Fine Always (G2)" },
  19: { label: "Bass Space 1", mnemonic: "All Cows Eat Grass (A2)" },
  20: { label: "Bass Line 2", mnemonic: "Good Boys Do Fine Always (B2)" },
  21: { label: "Bass Space 2", mnemonic: "All Cows Eat Grass (C3)" },
  22: { label: "Bass Line 3", mnemonic: "Middle Bass line (D3)" },
  23: { label: "Bass Space 3", mnemonic: "All Cows Eat Grass (E3)" },
  24: { label: "Bass Line 4", mnemonic: "Between Bass F-Clef dots (F3)" },
  25: { label: "Bass Space 4", mnemonic: "All Cows Eat Grass (G3)" },
  26: { label: "Bass Line 5", mnemonic: "Top Bass line (A3)" },
  27: { label: "Above Bass Line 5", mnemonic: "Just below Middle C (B3)" },
  28: { label: "Middle C Ledger", mnemonic: "First ledger line above Bass (C4)" }
};

// Standard major-key sharp/flat signatures (root PC -> { count, symbol })
const MAJOR_KEY_SIGS = {
  0:  { count: 0, symbol: "" },
  7:  { count: 1, symbol: "♯" },
  2:  { count: 2, symbol: "♯" },
  9:  { count: 3, symbol: "♯" },
  4:  { count: 4, symbol: "♯" },
  11: { count: 5, symbol: "♯" },
  5:  { count: 1, symbol: "♭" },
  10: { count: 2, symbol: "♭" },
  3:  { count: 3, symbol: "♭" },
  8:  { count: 4, symbol: "♭" },
  1:  { count: 5, symbol: "♭" },
  6:  { count: 6, symbol: "♯" }
};

// Diatonic staff steps for sharp & flat key signatures in Treble & Bass
const SHARP_STEPS_TREBLE = [38, 35, 39, 36, 33, 37]; // F5 C5 G5 D5 A4 E5
const SHARP_STEPS_BASS   = [24, 21, 25, 22, 19, 23]; // F3 C3 G3 D3 A2 E3
const FLAT_STEPS_TREBLE  = [34, 37, 33, 36, 32, 35]; // B4 E5 A4 D5 G4 C5
const FLAT_STEPS_BASS    = [20, 23, 19, 22, 18, 21]; // B2 E3 A2 D3 G2 C3
const SHARP_LETTER_ORDER = [3, 0, 4, 1, 5, 2];       // F C G D A E
const FLAT_LETTER_ORDER  = [6, 2, 5, 1, 4, 0];       // B E A D G C

export function getKeySignatureInfo(root = 0, scaleId = "ionian") {
  // Minor/Aeolian uses relative major (+3 semitones)
  let majorRoot = ((root % 12) + 12) % 12;
  if (scaleId === "aeolian" || scaleId === "harmonic_minor" || scaleId === "melodic_minor") {
    majorRoot = (majorRoot + 3) % 12;
  }
  const sig = MAJOR_KEY_SIGS[majorRoot] || { count: 0, symbol: "" };
  const affectedLetters = new Set();
  const order = sig.symbol === "♯" ? SHARP_LETTER_ORDER : FLAT_LETTER_ORDER;
  for (let i = 0; i < sig.count; i++) affectedLetters.add(order[i]);
  return { ...sig, affectedLetters };
}

export function midiToStaffPosition(midi, useFlats = false, forcedClef = null) {
  const safeMidi = Math.max(21, Math.min(108, Math.round(Number(midi) || 60)));
  const pc = ((safeMidi % 12) + 12) % 12;
  const oct = Math.floor(safeMidi / 12) - 1;
  const entry = (useFlats ? PC_TO_FLAT_DIATONIC : PC_TO_SHARP_DIATONIC)[pc];
  const diatonicStep = oct * 7 + entry.letter;
  const clef = forcedClef === "treble" || forcedClef === "bass"
    ? forcedClef
    : (safeMidi < 60 ? "bass" : "treble");
  const noteName = `${(useFlats ? NOTE_FLAT : NOTE_SHARP)[pc]}${oct}`;
  const infoMap = clef === "bass" ? BASS_STAFF_LABELS : TREBLE_STAFF_LABELS;
  const posMeta = infoMap[diatonicStep] || {
    label: clef === "bass" ? (diatonicStep < 18 ? "Bass Ledger Below" : "Bass Ledger Above") : (diatonicStep > 38 ? "Treble Ledger Above" : "Treble Ledger Below"),
    mnemonic: `${noteName} (${clef === "bass" ? "Bass" : "Treble"} Clef)`
  };

  return {
    midi: safeMidi,
    pc,
    oct,
    letter: entry.letter,
    accidental: entry.acc,
    diatonicStep,
    clef,
    noteName,
    staffLabel: posMeta.label,
    mnemonic: posMeta.mnemonic
  };
}

export function describeNoteTheory(midi, root = 0, useFlats = false) {
  const pos = midiToStaffPosition(midi, useFlats);
  const rel = ((pos.pc - root) % 12 + 12) % 12;
  return {
    noteName: pos.noteName,
    clef: pos.clef,
    staffLabel: pos.staffLabel,
    mnemonic: pos.mnemonic,
    degreeLabel: DEGREE_FUNCTIONS[rel] || `${rel} st`,
    intervalLabel: `${INTERVAL_NAMES[rel]} (${rel} st)`,
    solfege: SOLFEGE[rel],
    sargam: SARGAM[rel]
  };
}

/**
 * Map diatonic step + clef -> SVG Y coordinate.
 * Staff geometry:
 *   stepSpacingY = 6.5px (so 1 line-to-line gap = 13px)
 *   Treble Line 5 (F5 = step 38) -> y = 34
 *   Treble Line 1 (E4 = step 30) -> y = 86
 *   Bass   Line 5 (A3 = step 26) -> y = 138
 *   Bass   Line 1 (G2 = step 18) -> y = 190
 */
const STEP_Y = 6.5;
const TREBLE_TOP_Y = 34;  // F5 (step 38)
const BASS_TOP_Y   = 138; // A3 (step 26)

function stepToY(diatonicStep, clef) {
  if (clef === "treble") {
    return TREBLE_TOP_Y + (38 - diatonicStep) * STEP_Y;
  }
  return BASS_TOP_Y + (26 - diatonicStep) * STEP_Y;
}

function renderLedgerLines(x, diatonicStep, clef, stroke) {
  let out = "";
  const w = 13;
  if (clef === "treble") {
    if (diatonicStep <= 28) {
      for (let s = 28; s >= diatonicStep; s -= 2) {
        const y = stepToY(s, "treble");
        out += `<line x1="${x - w}" y1="${y}" x2="${x + w}" y2="${y}" stroke="${stroke}" stroke-width="1.5" stroke-linecap="round" />`;
      }
    } else if (diatonicStep >= 40) {
      for (let s = 40; s <= diatonicStep; s += 2) {
        const y = stepToY(s, "treble");
        out += `<line x1="${x - w}" y1="${y}" x2="${x + w}" y2="${y}" stroke="${stroke}" stroke-width="1.5" stroke-linecap="round" />`;
      }
    }
  } else {
    if (diatonicStep >= 28) {
      for (let s = 28; s <= diatonicStep; s += 2) {
        const y = stepToY(s, "bass");
        out += `<line x1="${x - w}" y1="${y}" x2="${x + w}" y2="${y}" stroke="${stroke}" stroke-width="1.5" stroke-linecap="round" />`;
      }
    } else if (diatonicStep <= 16) {
      for (let s = 16; s >= diatonicStep; s -= 2) {
        const y = stepToY(s, "bass");
        out += `<line x1="${x - w}" y1="${y}" x2="${x + w}" y2="${y}" stroke="${stroke}" stroke-width="1.5" stroke-linecap="round" />`;
      }
    }
  }
  return out;
}

const STAFF_STEPS_PER_LINE = 8;
const SYSTEM_H = 220;
const SYSTEM_GAP = 14;

/**
 * Compute a non-sliding, real-sheet-music layout for the Grand Staff:
 * - Palindromic scales (<= 12 ascending steps): "reuse" mode — prints the single static
 *   ascending row once and bounces the active highlight left->right then right->left
 *   (matching Step Cards), with zero sliding.
 * - All other sequences (songs, arpeggios, chords, theory, longer scales): "sheet" mode —
 *   stacks fixed vertical Grand Staff systems of `stepsPerLine` notes per line like real
 *   printed piano sheet music, with zero horizontal sliding.
 */
export function computeStaffLayout(steps = [], currentIdx = 0, practiceMode = "scale", stepsPerLine = STAFF_STEPS_PER_LINE) {
  const total = Array.isArray(steps) ? steps.length : 0;
  if (total === 0) {
    return {
      mode: "sheet",
      systems: [[]],
      activeSystemIdx: 0,
      activeColIdx: 0,
      isDescending: false,
      isTurnaround: false
    };
  }

  const safeIdx = Math.max(0, Math.min(total - 1, Math.round(Number(currentIdx) || 0)));

  // Detect palindromic scale runs (ascending root->octave then descending octave->root)
  const ascLen = Math.floor((total + 1) / 2);
  const isPalindromicScale = practiceMode === "scale"
    && total >= 3
    && total % 2 === 1
    && ascLen <= 12
    && steps[ascLen]
    && steps[ascLen - 2]
    && Array.isArray(steps[ascLen].notes)
    && Array.isArray(steps[ascLen - 2].notes)
    && steps[ascLen].notes.join(",") === steps[ascLen - 2].notes.join(",");

  if (isPalindromicScale) {
    const isDescending = safeIdx >= ascLen;
    const isTurnaround = safeIdx === ascLen - 1;
    const activeColIdx = isDescending
      ? Math.max(0, ascLen - 2 - (safeIdx - ascLen))
      : Math.min(ascLen - 1, safeIdx);

    const slots = [];
    for (let k = 0; k < ascLen; k++) {
      const ascStep = steps[k];
      const descIdx = (k === ascLen - 1) ? -1 : (ascLen + (ascLen - 2 - k));
      const descStep = descIdx >= 0 ? steps[descIdx] : null;
      const isCurrent = k === activeColIdx;
      const displayStep = (isDescending && descStep) ? descStep : ascStep;

      let status = "pending";
      if (isCurrent) {
        status = "current";
      } else if (!isDescending && k < safeIdx) {
        status = "done-asc";
      } else if (isDescending && (k === ascLen - 1 || (descIdx >= 0 && descIdx < safeIdx))) {
        status = "done";
      } else if (isDescending) {
        status = "done-asc";
      }

      slots.push({
        step: displayStep,
        stepIdx: (isDescending && descIdx >= 0) ? descIdx : k,
        colIdx: k,
        status,
        isCurrent,
        isDone: status === "done",
        isDoneAsc: status === "done-asc",
        isDescending: isCurrent && isDescending
      });
    }

    return {
      mode: "reuse",
      systems: [slots],
      activeSystemIdx: 0,
      activeColIdx,
      isDescending,
      isTurnaround
    };
  }

  // Real sheet-paper multi-line vertical systems (fixed columns, never slides horizontally)
  const perLine = Math.max(4, Math.round(Number(stepsPerLine) || STAFF_STEPS_PER_LINE));
  const systems = [];
  for (let start = 0; start < total; start += perLine) {
    const lineSlots = [];
    const end = Math.min(total, start + perLine);
    for (let idx = start; idx < end; idx++) {
      lineSlots.push({
        step: steps[idx],
        stepIdx: idx,
        colIdx: idx - start,
        status: idx < safeIdx ? "done" : (idx === safeIdx ? "current" : "pending"),
        isCurrent: idx === safeIdx,
        isDone: idx < safeIdx,
        isDoneAsc: false,
        isDescending: false
      });
    }
    systems.push(lineSlots);
  }

  return {
    mode: "sheet",
    systems,
    activeSystemIdx: Math.floor(safeIdx / perLine),
    activeColIdx: safeIdx % perLine,
    isDescending: false,
    isTurnaround: false
  };
}

let lastScrolledStaffSystem = -1;

export function renderGrandStaff(svgEl, {
  steps = [],
  currentIdx = 0,
  practiceMode = "scale",
  playingMidis = new Set(),
  isAutomatedPlayback = false,
  root = 0,
  scaleId = "ionian",
  useFlats = false,
  showNoteNames = true,
  showFingers = true,
  keyTheme = "rainbow",
  onStepClick = null
} = {}) {
  if (!svgEl) return;

  const isLight = typeof document !== "undefined" && document.documentElement?.dataset?.colorMode === "light";
  const lineCol = isLight ? "rgba(24, 25, 32, 0.30)" : "rgba(255, 255, 255, 0.24)";
  const barCol = isLight ? "rgba(24, 25, 32, 0.20)" : "rgba(255, 255, 255, 0.14)";
  const clefCol = isLight ? "#181920" : "#e8e6e1";
  const textCol = isLight ? "#181920" : "#f4f3ef";
  const mutedCol = isLight ? "#5f6270" : "#9a9ba8";
  const activeHalo = isLight ? "rgba(24, 25, 32, 0.08)" : "rgba(255, 255, 255, 0.07)";
  const descHalo = isLight ? "rgba(0, 150, 210, 0.11)" : "rgba(0, 194, 255, 0.11)";
  const descStroke = isLight ? "rgba(0, 145, 204, 0.42)" : "rgba(0, 194, 255, 0.42)";

  const stageParent = svgEl.closest?.(".staff-stage");
  const measuredW = stageParent && stageParent.clientWidth > 0
    ? Math.max(760, Math.min(1360, Math.round(stageParent.clientWidth - 28)))
    : 760;
  const W = measuredW;
  const stepsPerLine = Math.max(STAFF_STEPS_PER_LINE, Math.round((W - 150) / 76));

  const layout = computeStaffLayout(steps, currentIdx, practiceMode, stepsPerLine);
  const sysCount = Math.max(1, layout.systems.length);
  const isMultiLine = sysCount > 1;

  const H = sysCount * SYSTEM_H + (sysCount - 1) * SYSTEM_GAP;
  svgEl.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svgEl.dataset.systems = String(sysCount);
  svgEl.dataset.layoutMode = layout.mode;

  if (stageParent) {
    stageParent.classList.toggle("is-multiline", isMultiLine);
  }

  const keySig = getKeySignatureInfo(root, scaleId);
  const sigStartX = 76;
  const sigWidth = keySig.count * 12;
  const notesStartX = sigStartX + sigWidth + 34;
  const availW = W - notesStartX - 38;

  let html = "";

  layout.systems.forEach((lineSlots, sysIdx) => {
    const yOff = sysIdx * (SYSTEM_H + SYSTEM_GAP);
    const isLastSystem = sysIdx === sysCount - 1;
    // Keep column spacing uniform across multi-line sheet systems so notes align cleanly vertically
    const colSlots = isMultiLine ? stepsPerLine : Math.max(1, lineSlots.length);
    const colW = availW / colSlots;

    html += `<g class="staff-system" data-system="${sysIdx}" transform="translate(0, ${yOff})">`;

    // Subtle system separator / line number for multi-line sheet paper
    if (isMultiLine) {
      if (sysIdx > 0) {
        html += `<line x1="28" y1="${-Math.round(SYSTEM_GAP * 0.5)}" x2="${W - 18}" y2="${-Math.round(SYSTEM_GAP * 0.5)}" stroke="${barCol}" stroke-width="0.75" stroke-opacity="0.55" />`;
      }
      html += `<text x="12" y="${TREBLE_TOP_Y - 12}" font-size="9.5" font-weight="800" font-family="JetBrains Mono,monospace" fill="${mutedCol}">${sysIdx + 1}</text>`;
    }

    // Subtle ascending/descending pass label positioned cleanly above the Treble Clef (never collides with note names)
    if (layout.mode === "reuse" && sysIdx === 0 && lineSlots.length > 0) {
      const passLabel = layout.isDescending
        ? "↓ Descending"
        : layout.isTurnaround
          ? "↺ Turnaround"
          : "↑ Ascending";
      const passCol = layout.isDescending ? (isLight ? "#0284c7" : "#38bdf8") : mutedCol;
      html += `<text x="30" y="18" text-anchor="start" font-size="10" font-weight="800" font-family="JetBrains Mono,monospace" fill="${passCol}">${passLabel}</text>`;
    }

    // 1. Grand Staff curly brace & left vertical barline
    html += `<line x1="28" y1="${TREBLE_TOP_Y}" x2="28" y2="${BASS_TOP_Y + 52}" stroke="${clefCol}" stroke-width="2" />`;
    html += `<path d="M 24 ${TREBLE_TOP_Y} C 12 ${TREBLE_TOP_Y + 26}, 20 ${TREBLE_TOP_Y + 62}, 10 ${TREBLE_TOP_Y + 78} C 20 ${TREBLE_TOP_Y + 94}, 12 ${BASS_TOP_Y + 26}, 24 ${BASS_TOP_Y + 52}" fill="none" stroke="${clefCol}" stroke-width="2.2" stroke-linecap="round" />`;

    // 2. Five Treble lines & Five Bass lines
    for (let i = 0; i < 5; i++) {
      const yt = TREBLE_TOP_Y + i * (STEP_Y * 2);
      const yb = BASS_TOP_Y + i * (STEP_Y * 2);
      html += `<line x1="28" y1="${yt}" x2="${W - 18}" y2="${yt}" stroke="${lineCol}" stroke-width="1.15" />`;
      html += `<line x1="28" y1="${yb}" x2="${W - 18}" y2="${yb}" stroke="${lineCol}" stroke-width="1.15" />`;
    }

    // Right barline (final double barline on last system; clean single barline on continuing lines)
    if (isLastSystem) {
      html += `<line x1="${W - 24}" y1="${TREBLE_TOP_Y}" x2="${W - 24}" y2="${BASS_TOP_Y + 52}" stroke="${barCol}" stroke-width="1.2" />`;
      html += `<line x1="${W - 18}" y1="${TREBLE_TOP_Y}" x2="${W - 18}" y2="${BASS_TOP_Y + 52}" stroke="${clefCol}" stroke-width="2.8" />`;
    } else {
      html += `<line x1="${W - 18}" y1="${TREBLE_TOP_Y}" x2="${W - 18}" y2="${BASS_TOP_Y + 52}" stroke="${clefCol}" stroke-width="1.6" />`;
    }

    // 3. Treble (𝄞) and Bass (𝄢) Clef glyphs
    html += `<text x="36" y="${TREBLE_TOP_Y + 47}" font-size="60" fill="${clefCol}" font-family="'Bravura','Noto Music','Apple Symbols','Segoe UI Symbol',serif" aria-hidden="true">𝄞</text>`;
    html += `<text x="36" y="${BASS_TOP_Y + 42}" font-size="44" fill="${clefCol}" font-family="'Bravura','Noto Music','Apple Symbols','Segoe UI Symbol',serif" aria-hidden="true">𝄢</text>`;

    // 4. Key Signature sharps/flats
    if (keySig.count > 0) {
      const tSteps = keySig.symbol === "♯" ? SHARP_STEPS_TREBLE : FLAT_STEPS_TREBLE;
      const bSteps = keySig.symbol === "♯" ? SHARP_STEPS_BASS : FLAT_STEPS_BASS;
      for (let i = 0; i < keySig.count; i++) {
        const sx = sigStartX + i * 11;
        const yt = stepToY(tSteps[i], "treble") + 5;
        const yb = stepToY(bSteps[i], "bass") + 5;
        html += `<text x="${sx}" y="${yt}" font-size="16" font-weight="700" fill="${clefCol}">${keySig.symbol}</text>`;
        html += `<text x="${sx}" y="${yb}" font-size="16" font-weight="700" fill="${clefCol}">${keySig.symbol}</text>`;
      }
    }

    // 5. Render static printed notes for this system line
    lineSlots.forEach((slot, offset) => {
      const st = slot.step;
      const isCurrent = slot.isCurrent;
      const isDone = slot.isDone;
      const isDoneAsc = slot.isDoneAsc;
      const cx = notesStartX + offset * colW + colW * 0.5;

      // Measure divider every 4 steps
      if (offset > 0 && offset % 4 === 0) {
        const bx = notesStartX + offset * colW;
        html += `<line x1="${bx}" y1="${TREBLE_TOP_Y}" x2="${bx}" y2="${BASS_TOP_Y + 52}" stroke="${barCol}" stroke-width="1" stroke-dasharray="3 3" />`;
      }

      // Active target highlight column
      if (isCurrent) {
        const boxFill = slot.isDescending ? descHalo : activeHalo;
        const boxStroke = slot.isDescending
          ? descStroke
          : (isLight ? "rgba(24,25,32,0.18)" : "rgba(255,255,255,0.18)");
        html += `<rect x="${cx - Math.min(34, colW * 0.44)}" y="14" width="${Math.min(68, colW * 0.88)}" height="${SYSTEM_H - 24}" rx="12" fill="${boxFill}" stroke="${boxStroke}" stroke-width="1.2" />`;
      }

      const stepOpacity = isCurrent
        ? 1
        : isDone
          ? 0.36
          : isDoneAsc
            ? 0.62
            : 0.88;

      const fingers = (st.fingers && st.fingers.length > 0)
        ? st.fingers
        : st.notes.map(m => ({ midi: m, f: "", hand: m < 60 ? "lh" : "rh", dur: st.dur || 1 }));

      html += `<g class="staff-step-group" data-step="${slot.stepIdx}" opacity="${stepOpacity.toFixed(2)}" style="cursor:pointer;">`;

      const byClef = { treble: [], bass: [] };
      fingers.forEach(fg => {
        const forcedClef = fg.hand === "lh" && fg.midi <= 62 ? "bass" : (fg.hand === "rh" && fg.midi >= 58 ? "treble" : null);
        const pos = midiToStaffPosition(fg.midi, useFlats, forcedClef);
        byClef[pos.clef].push({ fg, pos, y: stepToY(pos.diatonicStep, pos.clef) });
      });

      for (const clef of ["treble", "bass"]) {
        const list = byClef[clef].sort((a, b) => a.pos.diatonicStep - b.pos.diatonicStep);
        if (list.length === 0) continue;

        const avgStep = list.reduce((acc, it) => acc + it.pos.diatonicStep, 0) / list.length;
        const stemUp = clef === "treble" ? avgStep < 34 : avgStep < 22;
        const maxDur = Math.max(...list.map(it => it.fg.dur || st.dur || 1));
        const isWhole = maxDur >= 3.5;
        const isHollow = maxDur >= 1.5;

        if (!isWhole) {
          const lowY = Math.max(...list.map(it => it.y));
          const highY = Math.min(...list.map(it => it.y));
          const stemX = stemUp ? cx + 6.5 : cx - 6.5;
          const stemEnd = stemUp ? highY - 28 : lowY + 28;
          const stemStart = stemUp ? lowY - 1 : highY + 1;
          const stemColor = isCurrent ? textCol : mutedCol;
          html += `<line x1="${stemX}" y1="${stemStart}" x2="${stemX}" y2="${stemEnd}" stroke="${stemColor}" stroke-width="1.6" stroke-linecap="round" />`;
        }

        list.forEach((it, j) => {
          const prev = j > 0 ? list[j - 1] : null;
          const nx = (prev && Math.abs(it.pos.diatonicStep - prev.pos.diatonicStep) === 1) ? cx + (stemUp ? 11 : -11) : cx;
          const color = keyTheme === "ebony"
            ? (isCurrent ? textCol : mutedCol)
            : (keyTheme === "scale" ? getPitchColor(it.pos.pc) : ROLI_RAINBOW[it.pos.pc]);
          const pressedCol = computePressedKeyColor(color);
          const hollowBg = isLight ? "#ffffff" : "#11121a";

          html += renderLedgerLines(nx, it.pos.diatonicStep, clef, isCurrent ? textCol : lineCol);

          const needsAcc = it.pos.accidental && !(keySig.symbol === it.pos.accidental && keySig.affectedLetters.has(it.pos.letter));
          if (needsAcc) {
            html += `<text x="${nx - 17}" y="${it.y + 5}" font-size="14" font-weight="800" fill="${color}">${it.pos.accidental}</text>`;
          }

          if (isCurrent) {
            // Consistent with keyboard illumination:
            // - About to be played: crisp white notehead (or crisp white-stroked hollow notehead)
            // - Currently pressed: lighter saturated tint of the note's resting color
            const isPressedNow = Boolean(playingMidis && playingMidis.has(it.fg.midi));
            const targetFill = isHollow ? hollowBg : (isLight ? "#ffffff" : "#ffffff");
            const targetStroke = isHollow ? (isLight ? "#181920" : "#ffffff") : color;
            const targetSw = isHollow ? "2.6" : "1.8";
            const pressedFill = pressedCol;
            const pressedStroke = textCol;
            const pressedSw = "1.6";
            const curFill = isPressedNow ? pressedFill : targetFill;
            const curStroke = isPressedNow ? pressedStroke : targetStroke;
            const curSw = isPressedNow ? pressedSw : targetSw;

            html += `<ellipse class="staff-notehead is-current-note${isPressedNow ? " is-pressed" : ""}" data-midi="${it.fg.midi}" data-target-fill="${targetFill}" data-target-stroke="${targetStroke}" data-target-sw="${targetSw}" data-pressed-fill="${pressedFill}" data-pressed-stroke="${pressedStroke}" data-pressed-sw="${pressedSw}" cx="${nx}" cy="${it.y}" rx="7.6" ry="5.6" transform="rotate(-18 ${nx} ${it.y})" fill="${curFill}" stroke="${curStroke}" stroke-width="${curSw}" />`;
          } else {
            html += `<ellipse class="staff-notehead" cx="${nx}" cy="${it.y}" rx="7.2" ry="5.3" transform="rotate(-18 ${nx} ${it.y})" fill="${isHollow ? hollowBg : color}" stroke="${color}" stroke-width="${isHollow ? 2.4 : 1.2}" />`;
          }

          const labelY = clef === "treble" ? (it.y - 11) : (it.y + 18);
          if (showFingers && it.fg.f && list.length <= 2) {
            html += `<text x="${nx}" y="${labelY}" text-anchor="middle" font-size="9.5" font-weight="800" font-family="JetBrains Mono,monospace" fill="${isCurrent ? textCol : mutedCol}">${it.fg.f}</text>`;
          }
          if (showNoteNames && j === (clef === "treble" ? list.length - 1 : 0)) {
            const nameY = clef === "treble" ? 21 : SYSTEM_H - 6;
            html += `<text x="${cx}" y="${nameY}" text-anchor="middle" font-size="9.5" font-weight="700" font-family="JetBrains Mono,monospace" fill="${isCurrent ? color : mutedCol}">${it.pos.noteName}</text>`;
          }
        });
      }

      html += `</g>`;
    });

    // 6. During live manual play ONLY (never during automated Demo/Loop), show translucent ghost noteheads
    //    for non-target pitches pressed by the user so they can see where their fingers landed.
    if (!isAutomatedPlayback && sysIdx === layout.activeSystemIdx && playingMidis && playingMidis.size > 0) {
      const activeSlot = lineSlots[layout.activeColIdx];
      const targetMidiSet = new Set(activeSlot?.step?.notes || []);
      const liveX = notesStartX + layout.activeColIdx * colW + colW * 0.5;
      playingMidis.forEach(m => {
        if (targetMidiSet.has(m)) return; // Already highlighted directly on the exact printed notehead!
        const pos = midiToStaffPosition(m, useFlats);
        const y = stepToY(pos.diatonicStep, pos.clef);
        const baseColor = keyTheme === "ebony"
          ? textCol
          : (keyTheme === "scale" ? getPitchColor(pos.pc) : ROLI_RAINBOW[pos.pc]);
        const pressedCol = computePressedKeyColor(baseColor);

        html += renderLedgerLines(liveX, pos.diatonicStep, pos.clef, lineCol);
        html += `<ellipse class="staff-ghost-note" cx="${liveX}" cy="${y}" rx="7.2" ry="5.3" transform="rotate(-18 ${liveX} ${y})" fill="${pressedCol}" fill-opacity="0.34" stroke="${pressedCol}" stroke-width="1.6" pointer-events="none" />`;
      });
    }

    html += `</g>`;
  });

  svgEl.innerHTML = html;

  // Smoothly scroll vertically to the active line on multi-line sheet scores when advancing to a new line
  if (isMultiLine && stageParent && layout.activeSystemIdx !== lastScrolledStaffSystem) {
    lastScrolledStaffSystem = layout.activeSystemIdx;
    const activeSysEl = svgEl.querySelector(`.staff-system[data-system="${layout.activeSystemIdx}"]`);
    if (activeSysEl && typeof activeSysEl.scrollIntoView === "function") {
      try {
        activeSysEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
      } catch {}
    }
  } else if (!isMultiLine) {
    lastScrolledStaffSystem = -1;
  }

  if (typeof onStepClick === "function") {
    svgEl.querySelectorAll(".staff-step-group").forEach(g => {
      g.addEventListener("click", () => {
        const idx = parseInt(g.dataset.step, 10);
        if (Number.isFinite(idx)) onStepClick(idx);
      });
    });
  }
}

/**
 * Lightweight 0.05ms in-place Staff notehead highlight sync (no full SVG rebuild).
 * Keeps active target noteheads synced in real time during Demo, Loop, and live playback.
 */
export function syncStaffPlayingNotes(svgEl, playingMidis = new Set()) {
  if (!svgEl || typeof svgEl.querySelectorAll !== "function") return;
  const activeNotes = svgEl.querySelectorAll(".staff-notehead.is-current-note");
  activeNotes.forEach(el => {
    const midi = parseInt(el.dataset.midi || "", 10);
    const pressed = Number.isFinite(midi) && playingMidis.has(midi);
    el.classList.toggle("is-pressed", pressed);
    el.setAttribute("fill", pressed ? el.dataset.pressedFill : el.dataset.targetFill);
    el.setAttribute("stroke", pressed ? el.dataset.pressedStroke : el.dataset.targetStroke);
    el.setAttribute("stroke-width", pressed ? el.dataset.pressedSw : el.dataset.targetSw);
  });
}
