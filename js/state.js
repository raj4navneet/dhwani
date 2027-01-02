export const NOTE_SHARP = ["C","C♯","D","D♯","E","F","F♯","G","G♯","A","A♯","B"];
export const NOTE_FLAT  = ["C","D♭","D","E♭","E","F","G♭","G","A♭","A","B♭","B"];
export const SOLFEGE    = ["Do","Re♭","Re","Mi♭","Mi","Fa","Fa♯","Sol","La♭","La","Si♭","Si"];
export const SARGAM     = ["Sa","re","Re","ga","Ga","Ma","Ma♯","Pa","dha","Dha","ni","Ni"];
export const DEGREES    = ["1","♭2","2","♭3","3","4","♯4","5","♭6","6","♭7","7"];
export const CHINESE_PENT = { 0: "Gōng 宫", 2: "Shāng 商", 4: "Jué 角", 7: "Zhǐ 徵", 9: "Yǔ 羽" };
export const BLACK_PCS  = new Set([1, 3, 6, 8, 10]);

// Full-spectrum pitch-class colors (C..B)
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
  pieces: [],
  theoryDrills: [],
  history: { scales: {}, chords: {}, arpeggios: {} },
  wikipedia: { scales: {}, chords: {}, arpeggios: {} },
  songs: { byKey: {}, scales: {}, chords: {}, arpeggios: {} },
  palettes: [],
  citations: {}
};

export const state = {
  activeView: "practice",  // "practice" | "library" | "progress" | "settings"
  settingsSection: "hardware", // "hardware" | "audio" | "reaper" | "appearance" | "storage"
  practiceMode: "scale",   // "scale" | "chord" | "arpeggio" | "song" | "theory"
  root: 0,
  scaleAId: "ionian",
  scaleAPcs: [0,2,4,5,7,9,11],
  chordAId: "maj7",
  inversion: 0,
  arpId: "triad_updown",
  pieceId: "ode_to_joy",
  theoryDrillId: "treble_landmarks",
  theoryHints: true,
  lessonLocked: false,     // false = Auto Lesson Switch active; true = Lock current scale/chord/arpeggio/song/theory
  circleCollapsed: false,
  infoCollapsed: false,
  badgeFilter: "all",      // "all" | "scale" | "chord" | "arpeggio" | "song" | "theory"
  badgeKeyFilter: "all",   // "all" | 0..11 (specific tonic key)
  compareOpen: false,
  spiderMode: false,
  scaleBId: "dorian",
  scaleBPcs: [0,2,3,5,7,9,10],
  labelMode: "notes",
  timbre: "grand_piano",
  humanizePreset: "natural", // "natural" | "expressive" | "subtle" | "strict"
  bpm: 84,
  keyCount: 49,
  paletteId: "emerald_ember",
  useCustomColors: false,
  rootColor: "#ff6b2b",
  scaleColor: "#2ed573",
  scaleAltColor: "#22c488",
  playColor: "#ffffff",
  luminosity: 100,
  keyTheme: "scale",       // "rainbow" | "scale" | "ebony"
  notationView: "cascade", // "cascade" | "staff" | "steps" | "star"
  starMode: "live",        // "live" | "rays" | "triads" | "harmony" | "chained"
  starRings: 6,            // 1..12 rings in full-stage Star Lab
  starAxisMode: "root",    // "root" | "C" | "Ab" (G#/D) | "0".."11"
  starMirror: false,       // Show vertical mirror symmetry axis & live reflections
  starChainDir: "sharps",  // "sharps" | "flats"
  starLabelMode: "notes",  // "notes" | "solfege" | "sargam" | "ring" | "spiral"
  starSelectedRay: -1,     // Highlighted mother sequence ray (-1 = all)
  uiTheme: "ebony",        // built-in or custom theme ID
  fluidBg: "subtle",       // "off" | "subtle" | "vivid"
  hoverChordPcs: null,
  hoverChordMidis: null,
  playingMidiNotes: new Set(),
  // Tutor (always listening, spotless auto-hand + dynamic octave targeting)
  handMode: "auto",        // "auto" | "lh" | "rh" | "both"
  hand: "rh",              // effective active hand ("lh" | "rh" | "both")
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
  libType: "scale",        // "scale" | "chord" | "arpeggio" | "song" | "theory"
  libCat: "All",
  libQuery: "",
  libLevel: "All",         // "All" | "Beginner" | "Intermediate" | "Advanced" | "Virtuoso"
  libSource: "All",        // "All" | "ROLI Classics" | "Mutopia" | "OpenScore" | "MuseScore PD" | "My Imports"
  libFits49: false,        // Filter songs to 49-key playable range (C2–C6, MIDI 36–84)
  libOnlineEnabled: true,  // Live search across OpenScore, ASAP, BitMidi & Mutopia (via router)
  libOnlineSources: { openscore: true, asap: true, mutopia: true, freemidi: true, bitmidi: true },
  localRouterConnected: false,
  localRouterInboxDir: "",
  // Hardware
  midiAccess: null,
  midiIn: null,
  midiOut: null,
  dawMidiOut: null,
  dawMidiChannel: 1,
  dawMidiThru: false,
  dawAutoMute: true,
  bridgeConnected: false,
  bridgeAutoConnect: true,
  bridgeAutoMute: true,
  bridgeBpmSync: true,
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
export const getPieceMeta = id => library.pieces.find(p => p.id === id) || library.pieces[0];
export const getTheoryDrillMeta = id => library.theoryDrills.find(t => t.id === id) || library.theoryDrills[0];

const scoreCache = new Map();
const scoreInflight = new Map();

/**
 * Lazy-load a piece's note events from piece.scoreUrl once and cache them in memory.
 * Inline pieces (e.g. the original 22 ROLI Learn Classics) and imported songs return immediately.
 */
export async function ensurePieceEventsLoaded(piece) {
  if (!piece) return [];
  if (Array.isArray(piece.events) && piece.events.length > 0) return piece.events;
  if (scoreCache.has(piece.id)) {
    piece.events = scoreCache.get(piece.id);
    return piece.events;
  }
  if (!piece.scoreUrl) return [];
  if (scoreInflight.has(piece.id)) return scoreInflight.get(piece.id);

  const req = fetch(piece.scoreUrl)
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status} loading score ${piece.id}`);
      return res.json();
    })
    .then(payload => {
      const ev = Array.isArray(payload) ? payload : (Array.isArray(payload?.events) ? payload.events : []);
      scoreCache.set(piece.id, ev);
      piece.events = ev;
      return ev;
    })
    .finally(() => {
      scoreInflight.delete(piece.id);
    });

  scoreInflight.set(piece.id, req);
  return req;
}

export function getKeyboardBounds(keyCount = state.keyCount) {
  return keyCount === 49 ? { start: 36, count: 49 } : { start: 48, count: 24 };
}

/**
 * Single source of truth for exact horizontal key geometry (% left, % width, % center)
 * shared by both the Illuminated Keyboard DOM and the 1:1 Key-Aligned Cascade Note Highway.
 */
export function getKeyboardKeyGeometry(keyCount = state.keyCount) {
  const { start, count } = getKeyboardBounds(keyCount);
  const whiteNotes = [];
  for (let i = 0; i < count; i++) {
    const midi = start + i;
    if (!BLACK_PCS.has(midi % 12)) whiteNotes.push(midi);
  }
  const whiteCount = whiteNotes.length;
  const whiteWidthPct = 100 / Math.max(1, whiteCount);
  const blackWidthPct = whiteWidthPct * 0.64;
  const byMidi = new Map();
  let whiteIdx = 0;

  for (let i = 0; i < count; i++) {
    const midi = start + i;
    const isBlack = BLACK_PCS.has(midi % 12);
    if (!isBlack) {
      const leftPct = whiteIdx * whiteWidthPct;
      byMidi.set(midi, {
        midi,
        isBlack: false,
        leftPct,
        widthPct: whiteWidthPct,
        centerPct: leftPct + whiteWidthPct * 0.5,
        whiteIdx
      });
      whiteIdx++;
    } else {
      const leftPct = whiteIdx * whiteWidthPct - blackWidthPct * 0.5;
      byMidi.set(midi, {
        midi,
        isBlack: true,
        leftPct,
        widthPct: blackWidthPct,
        centerPct: leftPct + blackWidthPct * 0.5,
        whiteIdx
      });
    }
  }
  return { start, count, whiteCount, whiteWidthPct, blackWidthPct, byMidi };
}

export function getActiveRelPcs() {
  if (state.practiceMode === "chord") {
    const ch = getChordMeta(state.chordAId);
    return [...new Set(ch.intervals.map(iv => iv % 12))].sort((a, b) => a - b);
  }
  if (state.practiceMode === "song" && library.pieces.length > 0) {
    const piece = getPieceMeta(state.pieceId);
    if (piece && piece.scaleId) {
      const sc = getScaleMeta(piece.scaleId);
      if (sc && Array.isArray(sc.pcs)) return [...sc.pcs].sort((a, b) => a - b);
    }
  }
  if (state.practiceMode === "theory" && library.theoryDrills.length > 0) {
    const drill = getTheoryDrillMeta(state.theoryDrillId);
    if (drill && drill.scaleId) {
      const sc = getScaleMeta(drill.scaleId);
      if (sc && Array.isArray(sc.pcs)) return [...sc.pcs].sort((a, b) => a - b);
    }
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

export function deriveCompanionHex(hex, hueShiftDeg = 11) {
  const clean = (hex || "#00c2ff").replace("#", "");
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  let l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  h = (h + hueShiftDeg + 360) % 360;
  l = l > 0.56 ? Math.max(0.36, l - 0.045) : Math.min(0.72, l + 0.04);
  const hue2rgb = (p, q, t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  let rr, gg, bb;
  if (s === 0) {
    rr = gg = bb = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    rr = hue2rgb(p, q, h / 360 + 1 / 3);
    gg = hue2rgb(p, q, h / 360);
    bb = hue2rgb(p, q, h / 360 - 1 / 3);
  }
  const toHex = v => Math.round(Math.max(0, Math.min(255, v * 255))).toString(16).padStart(2, "0");
  return `#${toHex(rr)}${toHex(gg)}${toHex(bb)}`;
}

/**
 * Compute the "currently pressed" key color as a lighter, vividly saturated tint
 * of the key's current resting color — visually distinct from pure #ffffff targets.
 */
export function computePressedKeyColor(hex) {
  const clean = (hex || "#2ed573").replace("#", "");
  if (clean.length !== 6) return "#8be9fd";
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  let l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  // Near-neutral keys (e.g., Ebony & Ivory white keys) get a crisp light sky-cyan press tint
  if (s < 0.14) {
    return "#7ee3ff";
  }
  // Boost saturation and lift lightness into a bright, vivid lighter tint (distinct from pure white)
  const targetS = Math.min(1, Math.max(s * 1.12, 0.90));
  const targetL = Math.min(0.80, Math.max(l + 0.19, 0.69));
  const hue2rgb = (p, q, t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = targetL < 0.5 ? targetL * (1 + targetS) : targetL + targetS - targetL * targetS;
  const p = 2 * targetL - q;
  const rr = hue2rgb(p, q, h / 360 + 1 / 3);
  const gg = hue2rgb(p, q, h / 360);
  const bb = hue2rgb(p, q, h / 360 - 1 / 3);
  const toHex = v => Math.round(Math.max(0, Math.min(255, v * 255))).toString(16).padStart(2, "0");
  return `#${toHex(rr)}${toHex(gg)}${toHex(bb)}`;
}

export function getPitchColor(absPc) {
  const pc = ((absPc % 12) + 12) % 12;
  if (state.keyTheme === "rainbow") return ROLI_RAINBOW[pc];
  if (state.keyTheme === "ebony") return pc === state.root ? "#ff3b5c" : "#faf8f4";
  const rel = ((pc - state.root) % 12 + 12) % 12;
  if (rel === 0) return state.rootColor;
  const relPcs = getActiveRelPcs();
  const degIdx = relPcs.indexOf(rel);
  const useAlt = degIdx > 0 ? (degIdx % 2 === 0) : (rel % 2 === 0);
  return useAlt ? (state.scaleAltColor || deriveCompanionHex(state.scaleColor)) : state.scaleColor;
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
