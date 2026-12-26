export const NOTE_SHARP = ["C","C♯","D","D♯","E","F","F♯","G","G♯","A","A♯","B"];
export const NOTE_FLAT  = ["C","D♭","D","E♭","E","F","G♭","G","A♭","A","B♭","B"];
export const SOLFEGE    = ["Do","Re♭","Re","Mi♭","Mi","Fa","Fa♯","Sol","La♭","La","Si♭","Si"];
export const DEGREES    = ["1","♭2","2","♭3","3","4","♯4","5","♭6","6","♭7","7"];
export const CHINESE_PENT = { 0: "Gōng 宫", 2: "Shāng 商", 4: "Jué 角", 7: "Zhǐ 徵", 9: "Yǔ 羽" };
export const BLACK_PCS  = new Set([1, 3, 6, 8, 10]);

// ROLI Brightkey™ full-spectrum pitch-class colors (C..B)
export const ROLI_RAINBOW = [
  "#ff3b5c", // C  - Ruby Red
  "#ff6438", // C# - Coral
  "#ff8a1f", // D  - Orange
  "#ffb320", // D# - Gold
  "#ffd60a", // E  - Yellow
  "#2ed573", // F  - Emerald
  "#00d2a8", // F# - Mint
  "#00c2ff", // G  - Sky Cyan
  "#2f8bff", // G# - Azure
  "#4f6bff", // A  - Cobalt Blue
  "#8b5cf6", // A# - Indigo
  "#d946ef"  // B  - Electric Violet
];

export const library = {
  roliFirmwareScales: [],
  scales: [],
  chords: [],
  arpeggios: [],
  history: { scales: {}, chords: {}, arpeggios: {} },
  wikipedia: { scales: {}, chords: {}, arpeggios: {} },
  songs: { byKey: {}, scales: {}, chords: {}, arpeggios: {} },
  palettes: [],
  citations: {}
};

export const state = {
  activeView: "practice",
  practiceMode: "scale", // "scale" | "chord" | "arpeggio"
  root: 0,
  scaleAId: "ionian",
  scaleAPcs: [0,2,4,5,7,9,11],
  chordAId: "maj7",
  inversion: 0,
  arpId: "triad_updown",
  compareOpen: false,
  spiderMode: false,
  scaleBId: "dorian",
  scaleBPcs: [0,2,3,5,7,9,10],
  labelMode: "notes",
  timbre: "piano",
  bpm: 84,
  keyCount: 49,
  paletteId: "roli_neon",
  useCustomColors: false,
  rootColor: "#ff3b5c",
  scaleColor: "#00c2ff",
  playColor: "#ffffff",
  luminosity: 100,
  keyTheme: "rainbow",     // "rainbow" | "scale" | "ebony"
  notationView: "cascade", // "cascade" | "steps"
  uiTheme: "ebony",        // "ebony" | "classic-blue"
  hoverChordPcs: null,
  hoverChordMidis: null,
  playingMidiNotes: new Set(),
  // Tutor (always listening, dynamic edge/middle octave targeting)
  hand: "rh",
  lhBaseOct: 48,
  rhBaseOct: 60,
  tutorActive: true,
  tutorSteps: [],
  tutorIdx: 0,
  tutorHits: 0,
  tutorMisses: 0,
  metroOn: false,
  metroTimer: null,
  metroBeat: 0,
  loopRunning: false,
  loopTimer: null,
  loopStep: 0,
  demoTimers: [],
  // Browse view
  libType: "scale",
  libCat: "All",
  libQuery: "",
  // Hardware
  midiAccess: null,
  midiIn: null,
  midiOut: null,
  bleDevice: null,
  bleChar: null,
  blocksdWs: null,
  sustainDown: false,
  sustainedNotes: new Set(),
  syncDebounceTimer: null,
  syncSeq: 0,
  // Progress & File Handle
  progress: null,
  fileHandle: null,
  fileName: null
};

export const getScaleMeta = id => library.scales.find(s => s.id === id) || library.scales[0];
export const getChordMeta = id => library.chords.find(c => c.id === id) || library.chords[0];
export const getArpMeta   = id => library.arpeggios.find(a => a.id === id) || library.arpeggios[0];

export function getKeyboardBounds() {
  return state.keyCount === 49 ? { start: 36, count: 49 } : { start: 48, count: 24 };
}

export function getActiveRelPcs() {
  if (state.practiceMode === "chord") {
    const ch = getChordMeta(state.chordAId);
    return [...new Set(ch.intervals.map(iv => iv % 12))].sort((a, b) => a - b);
  }
  return [...state.scaleAPcs].sort((a, b) => a - b);
}

export function scaleHexLuminosity(hex, lumPct = state.luminosity) {
  const clean = (hex || "#ffffff").replace("#", "");
  if (clean.length !== 6) return hex;
  const factor = Math.max(0.05, Math.min(1, lumPct / 100));
  const r = Math.round(parseInt(clean.slice(0, 2), 16) * factor);
  const g = Math.round(parseInt(clean.slice(2, 4), 16) * factor);
  const b = Math.round(parseInt(clean.slice(4, 6), 16) * factor);
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

export function getPitchColor(absPc) {
  const pc = ((absPc % 12) + 12) % 12;
  if (state.keyTheme === "rainbow") return ROLI_RAINBOW[pc];
  if (state.keyTheme === "ebony") return pc === state.root ? "#ff3b5c" : "#faf8f4";
  return pc === state.root ? state.rootColor : state.scaleColor;
}

export function noteNameMidi(midi, useFlats = false) {
  return `${(useFlats ? NOTE_FLAT : NOTE_SHARP)[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

export function scaleDegreeToMidi(pcs, root, deg, baseOctMidi) {
  const n = pcs.length;
  let d = deg, octShift = 0;
  while (d < 0) { d += n; octShift -= 12; }
  while (d >= n) { d -= n; octShift += 12; }
  return baseOctMidi + root + pcs[d] + octShift;
}

let toastTimer = null;
export function showToast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}
