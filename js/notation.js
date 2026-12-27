/**
 * Dhwani SVG Grand Staff Notation Renderer & Live Learn-As-You-Go Micro-Theory Engine
 *
 * Diatonic step convention:
 *   C0 = 0, D0 = 1, E0 = 2, F0 = 3, G0 = 4, A0 = 5, B0 = 6
 *   Middle C (C4, MIDI 60) = 28
 *   Treble lines: E4(30), G4(32), B4(34), D5(36), F5(38)
 *   Bass lines:   G2(18), B2(20), D3(22), F3(24), A3(26)
 */

import { NOTE_SHARP, NOTE_FLAT, SOLFEGE, ROLI_RAINBOW, getPitchColor } from "./state.js";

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
    solfege: SOLFEGE[rel]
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

export function renderGrandStaff(svgEl, {
  steps = [],
  currentIdx = 0,
  playingMidis = new Set(),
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

  const W = 760;
  const H = 224;
  svgEl.setAttribute("viewBox", `0 0 ${W} ${H}`);

  const keySig = getKeySignatureInfo(root, scaleId);
  const sigStartX = 76;
  const sigWidth = keySig.count * 12;
  const notesStartX = sigStartX + sigWidth + 34;

  let html = "";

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
  // Right double barline
  html += `<line x1="${W - 24}" y1="${TREBLE_TOP_Y}" x2="${W - 24}" y2="${BASS_TOP_Y + 52}" stroke="${barCol}" stroke-width="1.2" />`;
  html += `<line x1="${W - 18}" y1="${TREBLE_TOP_Y}" x2="${W - 18}" y2="${BASS_TOP_Y + 52}" stroke="${clefCol}" stroke-width="2.8" />`;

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

  // 5. Render visible window of upcoming target steps (up to 8 steps horizontally)
  const visibleCount = 8;
  const winStart = Math.max(0, Math.min(Math.max(0, steps.length - visibleCount), currentIdx - 1));
  const availW = W - notesStartX - 38;
  const colW = availW / Math.max(1, Math.min(visibleCount, Math.max(steps.length, 1)));

  for (let offset = 0; offset < visibleCount; offset++) {
    const idx = winStart + offset;
    if (idx >= steps.length) break;
    const st = steps[idx];
    const isCurrent = idx === currentIdx;
    const isDone = idx < currentIdx;
    const cx = notesStartX + offset * colW + colW * 0.5;

    // Measure divider every 4 steps
    if (offset > 0 && idx % 4 === 0) {
      const bx = notesStartX + offset * colW;
      html += `<line x1="${bx}" y1="${TREBLE_TOP_Y}" x2="${bx}" y2="${BASS_TOP_Y + 52}" stroke="${barCol}" stroke-width="1" stroke-dasharray="3 3" />`;
    }

    // Active target highlight column
    if (isCurrent) {
      html += `<rect x="${cx - Math.min(34, colW * 0.44)}" y="14" width="${Math.min(68, colW * 0.88)}" height="${H - 26}" rx="12" fill="${activeHalo}" stroke="${isLight ? "rgba(24,25,32,0.16)" : "rgba(255,255,255,0.16)"}" stroke-width="1" />`;
    }

    const stepOpacity = isDone ? 0.34 : isCurrent ? 1 : Math.max(0.45, 0.92 - (idx - currentIdx) * 0.08);
    const fingers = (st.fingers && st.fingers.length > 0)
      ? st.fingers
      : st.notes.map(m => ({ midi: m, f: "", hand: m < 60 ? "lh" : "rh", dur: st.dur || 1 }));

    html += `<g class="staff-step-group" data-step="${idx}" opacity="${stepOpacity.toFixed(2)}" style="cursor:pointer;">`;

    // Group notes by clef so simultaneous chord stems connect cleanly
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

      // Connected stem for non-whole notes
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
        // Offset adjacent 2nds slightly horizontally so noteheads never collide
        const nx = (prev && Math.abs(it.pos.diatonicStep - prev.pos.diatonicStep) === 1) ? cx + (stemUp ? 11 : -11) : cx;
        const color = keyTheme === "ebony"
          ? (isCurrent ? textCol : mutedCol)
          : (keyTheme === "scale" ? getPitchColor(it.pos.pc) : ROLI_RAINBOW[it.pos.pc]);

        html += renderLedgerLines(nx, it.pos.diatonicStep, clef, isCurrent ? textCol : lineCol);

        // Draw accidental if note isn't already altered by key signature
        const needsAcc = it.pos.accidental && !(keySig.symbol === it.pos.accidental && keySig.affectedLetters.has(it.pos.letter));
        if (needsAcc) {
          html += `<text x="${nx - 17}" y="${it.y + 5}" font-size="14" font-weight="800" fill="${color}">${it.pos.accidental}</text>`;
        }

        // Glow ring on current target
        if (isCurrent) {
          html += `<ellipse cx="${nx}" cy="${it.y}" rx="10.5" ry="8" fill="none" stroke="${color}" stroke-width="2" opacity="0.72" />`;
        }

        // Notehead (hollow for half/whole holds, filled oval for quarter/eighth)
        html += `<ellipse cx="${nx}" cy="${it.y}" rx="7.2" ry="5.3" transform="rotate(-18 ${nx} ${it.y})" fill="${isHollow ? (isLight ? "#ffffff" : "#11121a") : color}" stroke="${color}" stroke-width="${isHollow ? 2.4 : 1.2}" />`;

        // Optional finger badge & note name label
        const labelY = clef === "treble" ? (it.y - 11) : (it.y + 18);
        if (showFingers && it.fg.f && list.length <= 2) {
          html += `<text x="${nx}" y="${labelY}" text-anchor="middle" font-size="9.5" font-weight="800" font-family="JetBrains Mono,monospace" fill="${isCurrent ? textCol : mutedCol}">${it.fg.f}</text>`;
        }
        if (showNoteNames && j === (clef === "treble" ? list.length - 1 : 0)) {
          const nameY = clef === "treble" ? 21 : H - 6;
          html += `<text x="${cx}" y="${nameY}" text-anchor="middle" font-size="9.5" font-weight="700" font-family="JetBrains Mono,monospace" fill="${isCurrent ? color : mutedCol}">${it.pos.noteName}</text>`;
        }
      });
    }

    html += `</g>`;
  }

  // 6. Live played MIDI notes glowing directly at the current cursor column!
  if (playingMidis && playingMidis.size > 0) {
    const activeOffset = Math.max(0, Math.min(visibleCount - 1, currentIdx - winStart));
    const liveX = notesStartX + activeOffset * colW + colW * 0.5;
    playingMidis.forEach(m => {
      const pos = midiToStaffPosition(m, useFlats);
      const y = stepToY(pos.diatonicStep, pos.clef);
      html += renderLedgerLines(liveX, pos.diatonicStep, pos.clef, "#2ed573");
      html += `<circle cx="${liveX}" cy="${y}" r="8.5" fill="rgba(46,213,115,0.28)" stroke="#2ed573" stroke-width="2.2" pointer-events="none" />`;
    });
  }

  svgEl.innerHTML = html;

  if (typeof onStepClick === "function") {
    svgEl.querySelectorAll(".staff-step-group").forEach(g => {
      g.addEventListener("click", () => {
        const idx = parseInt(g.dataset.step, 10);
        if (Number.isFinite(idx)) onStepClick(idx);
      });
    });
  }
}
