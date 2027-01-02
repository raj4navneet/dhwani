import { state, library, showToast } from "./state.js";

const STORAGE_KEY = "dhwani_progress_v1";
const SESSION_STORAGE_KEY = "dhwani_session_v1";
const LEGACY_STORAGE_KEY = "roli_semitone_circle_progress_v1";
const IDB_NAME = "dhwani_fs_db";
const IDB_STORE = "handles";
export const AUTOSAVE_INTERVAL_MS = 30000;

let autoSaveTimer = null;
let autoSaveEventsBound = false;
let fileDirty = false;
let hasSyncedThisSession = false;
let lastSyncedAt = null;
let writeInFlight = false;
let pendingWriteAgain = false;

export function createEmptyProgress() {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    totalReps: 0,
    streakDays: 0,
    lastPracticeDate: null,
    records: {},
    history: []
  };
}

export function loadBrowserProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return createEmptyProgress();
    const parsed = JSON.parse(raw);
    return { ...createEmptyProgress(), ...parsed, records: parsed.records || {}, history: parsed.history || [] };
  } catch {
    return createEmptyProgress();
  }
}

export function saveBrowserProgress() {
  state.progress.updatedAt = new Date().toISOString();
  fileDirty = true;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress)); } catch {}
}

function openHandleDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return resolve(null);
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function storeFileHandle(handle) {
  try {
    const db = await openHandleDB();
    if (!db) return;
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put(handle, "progressFile");
  } catch {}
}

export async function restoreFileHandle() {
  try {
    const db = await openHandleDB();
    if (!db) return;
    const tx = db.transaction(IDB_STORE, "readonly");
    const req = tx.objectStore(IDB_STORE).get("progressFile");
    req.onsuccess = async () => {
      if (req.result) {
        state.fileHandle = req.result;
        state.fileName = req.result.name;
        let perm = "prompt";
        try {
          if (state.fileHandle.queryPermission) {
            perm = await state.fileHandle.queryPermission({ mode: "readwrite" });
          }
        } catch {}
        if (perm === "granted") {
          updateFileSyncUI("saved");
          if (fileDirty) writeProgressToLinkedFile(true);
        } else {
          updateFileSyncUI("linked-idle");
        }
      }
    };
  } catch {}
}

export async function writeProgressToLinkedFile(silent = false) {
  if (!silent) saveBrowserProgress();
  else {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress)); } catch {}
  }
  if (!state.fileHandle) {
    if (!silent) exportProgressDownload();
    return false;
  }
  if (writeInFlight) {
    pendingWriteAgain = true;
    return false;
  }
  writeInFlight = true;
  try {
    if (state.fileHandle.queryPermission) {
      let perm = await state.fileHandle.queryPermission({ mode: "readwrite" });
      if (perm !== "granted" && !silent && state.fileHandle.requestPermission) {
        perm = await state.fileHandle.requestPermission({ mode: "readwrite" });
      }
      if (perm !== "granted") {
        updateFileSyncUI("needs-perm");
        return false;
      }
    }
    const writable = await state.fileHandle.createWritable();
    await writable.write(JSON.stringify(state.progress, null, 2));
    await writable.close();
    fileDirty = false;
    hasSyncedThisSession = true;
    lastSyncedAt = new Date();
    updateFileSyncUI("saved");
    if (!silent) showToast(`Saved to ${state.fileName}`);
    return true;
  } catch (err) {
    updateFileSyncUI("error");
    if (!silent) showToast(`File write error: ${err.message}`);
    return false;
  } finally {
    writeInFlight = false;
    if (pendingWriteAgain) {
      pendingWriteAgain = false;
      setTimeout(() => writeProgressToLinkedFile(true), 120);
    }
  }
}

export function startAutoSaveLoop() {
  if (!autoSaveTimer) {
    autoSaveTimer = setInterval(() => {
      const autoEnabled = document.getElementById("chkAutoFileSave")?.checked ?? true;
      if (!autoEnabled || !state.fileHandle) return;
      if (!fileDirty && hasSyncedThisSession) return;
      writeProgressToLinkedFile(true);
    }, AUTOSAVE_INTERVAL_MS);
  }
  if (!autoSaveEventsBound && typeof document !== "undefined") {
    autoSaveEventsBound = true;
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "hidden") return;
      const autoEnabled = document.getElementById("chkAutoFileSave")?.checked ?? true;
      if (autoEnabled && state.fileHandle && fileDirty) {
        writeProgressToLinkedFile(true);
      }
    });
  }
}

export function exportProgressDownload() {
  saveBrowserProgress();
  const blob = new Blob([JSON.stringify(state.progress, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = state.fileName || "dhwani-progress.json";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("Exported dhwani-progress.json");
}

export async function pickSaveFileLocation() {
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: "dhwani-progress.json",
        types: [{ description: "JSON Progress Data", accept: { "application/json": [".json"] } }]
      });
      state.fileHandle = handle;
      state.fileName = handle.name;
      hasSyncedThisSession = false;
      await storeFileHandle(handle);
      await writeProgressToLinkedFile(false);
    } catch (err) {
      if (err.name !== "AbortError") showToast(`Picker error: ${err.message}`);
    }
  } else {
    exportProgressDownload();
    showToast("Browser lacks direct folder write — downloaded JSON file instead.");
  }
}

export async function openProgressFile(onLoaded) {
  if (window.showOpenFilePicker) {
    try {
      const [handle] = await window.showOpenFilePicker({
        types: [{ description: "JSON Progress Data", accept: { "application/json": [".json"] } }]
      });
      const file = await handle.getFile();
      const text = await file.text();
      if (handle.requestPermission) {
        try { await handle.requestPermission({ mode: "readwrite" }); } catch {}
      }
      await applyLoadedProgressJson(text, handle, onLoaded);
    } catch (err) {
      if (err.name !== "AbortError") showToast(`Open error: ${err.message}`);
    }
  } else {
    document.getElementById("hiddenFileInput").click();
  }
}

export async function applyLoadedProgressJson(text, handle = null, onLoaded = null) {
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || !parsed.records) throw new Error("Invalid progress file format.");
    state.progress = { ...createEmptyProgress(), ...parsed };
    saveBrowserProgress();
    if (handle) {
      state.fileHandle = handle;
      state.fileName = handle.name;
      await storeFileHandle(handle);
      let perm = "prompt";
      try {
        if (handle.queryPermission) perm = await handle.queryPermission({ mode: "readwrite" });
      } catch {}
      if (perm === "granted") {
        fileDirty = false;
        hasSyncedThisSession = true;
        lastSyncedAt = new Date();
        updateFileSyncUI("saved");
      } else {
        updateFileSyncUI("needs-perm");
      }
    }
    if (onLoaded) onLoaded();
    showToast(`Loaded progress (${state.progress.totalReps} reps)`);
  } catch (err) {
    showToast(`Could not load file: ${err.message}`);
  }
}

function formatClockTime(dt) {
  try {
    return dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return dt.toISOString().slice(11, 19);
  }
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function updateFileSyncUI(status = "none") {
  const badge = document.getElementById("fileSyncBadge");
  const info = document.getElementById("filePathInfo");
  const drawer = document.getElementById("drawerFileStatus");
  const fsSupported = !!window.showSaveFilePicker;
  if (!badge || !info || !drawer) return;

  if (state.fileHandle && state.fileName) {
    const safeName = escapeHtml(state.fileName);
    if (status === "saved") {
      const timeSuffix = lastSyncedAt ? ` • Last saved ${formatClockTime(lastSyncedAt)}` : "";
      badge.className = "pill ok";
      badge.title = "Auto-saving every 30s to your linked file";
      badge.innerHTML = `<span class="led"></span><span>Linked: ${safeName} • Auto-save 30s</span>`;
      info.textContent = `Auto-saving every 30s (and after every rep) to "${state.fileName}"${timeSuffix}.`;
      drawer.textContent = `Linked local file: ${state.fileName} (auto-save 30s${timeSuffix}).`;
    } else if (status === "needs-perm" || status === "linked-idle") {
      badge.className = "pill warn clickable";
      badge.title = "Click to re-grant write permission and resume 30s auto-save";
      badge.innerHTML = `<span class="led"></span><span>Linked: ${safeName} (Click to resume auto-save)</span>`;
      info.textContent = `Previously linked to "${state.fileName}". Click "Save Now" (or the badge) once to resume 30s auto-saving.`;
      drawer.textContent = `Previously linked: ${state.fileName}. Click Save Now in Progress tab to resume 30s auto-save.`;
    } else {
      badge.className = "pill warn";
      badge.innerHTML = `<span class="led"></span><span>File Error — Saved to Browser</span>`;
    }
  } else {
    badge.className = "pill";
    badge.innerHTML = `<span class="led"></span><span>${fsSupported ? "Browser Storage (Pick a local file)" : "Browser Storage + Export JSON"}</span>`;
    info.textContent = fsSupported
      ? "Click 'Choose Save Location…' to link a local JSON file (e.g., in Obsidian) for automatic 30s disk saving."
      : "Progress auto-saves in browser storage. Use 'Export JSON' and 'Load Progress File…' to back up or move data.";
    drawer.textContent = fsSupported
      ? "No local file linked yet (auto-saving to browser storage)."
      : "Auto-saved locally; use Export/Load JSON for file backups.";
  }
}

/* ================= SESSION STATE PERSISTENCE (REMEMBER LAST LESSON & WORKSPACE) ================= */
const VALID_PRACTICE_MODES = new Set(["scale", "chord", "arpeggio", "song", "theory"]);
const VALID_NOTATION_VIEWS = new Set(["cascade", "staff", "steps", "star"]);
const VALID_HAND_MODES = new Set(["auto", "lh", "rh", "both"]);
const VALID_HANDS = new Set(["lh", "rh", "both"]);
const VALID_KEY_THEMES = new Set(["rainbow", "scale", "ebony"]);
const VALID_LABEL_MODES = new Set(["notes", "solfege", "sargam", "degrees", "semitones"]);
const VALID_KEY_COUNTS = new Set([24, 49, 61, 88]);
const VALID_STAR_MODES = new Set(["live", "rays", "triads", "harmony", "chained"]);
const VALID_STAR_LABEL_MODES = new Set(["notes", "solfege", "sargam", "ring", "spiral"]);
const VALID_STAR_AXIS_MODES = new Set(["root", "C", "Ab", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"]);

export function serializeSessionState(currentState = state, domExtras = {}) {
  return {
    version: 1,
    savedAt: new Date().toISOString(),
    practiceMode: currentState.practiceMode,
    root: currentState.root,
    scaleAId: currentState.scaleAId,
    scaleAPcs: Array.isArray(currentState.scaleAPcs) ? [...currentState.scaleAPcs] : [0, 2, 4, 5, 7, 9, 11],
    chordAId: currentState.chordAId,
    inversion: currentState.inversion,
    arpId: currentState.arpId,
    pieceId: currentState.pieceId,
    theoryDrillId: currentState.theoryDrillId,
    theoryHints: Boolean(currentState.theoryHints),
    notationView: currentState.notationView,
    starMode: currentState.starMode,
    starRings: currentState.starRings,
    starAxisMode: currentState.starAxisMode,
    starMirror: Boolean(currentState.starMirror),
    starChainDir: currentState.starChainDir,
    starLabelMode: currentState.starLabelMode,
    handMode: currentState.handMode,
    hand: currentState.hand,
    lhBaseOct: currentState.lhBaseOct,
    rhBaseOct: currentState.rhBaseOct,
    bpm: currentState.bpm,
    keyTheme: currentState.keyTheme,
    keyCount: currentState.keyCount,
    circleCollapsed: Boolean(currentState.circleCollapsed),
    infoCollapsed: Boolean(currentState.infoCollapsed),
    spiderMode: Boolean(currentState.spiderMode),
    compareOpen: Boolean(currentState.compareOpen),
    scaleBId: currentState.scaleBId,
    labelMode: currentState.labelMode,
    lessonLocked: Boolean(currentState.lessonLocked),
    showFingers: typeof domExtras.showFingers === "boolean" ? domExtras.showFingers : true,
    autoBpm: typeof domExtras.autoBpm === "boolean" ? domExtras.autoBpm : false,
    bpmStep: Number.isFinite(domExtras.bpmStep) ? domExtras.bpmStep : 5,
    bpmMax: Number.isFinite(domExtras.bpmMax) ? domExtras.bpmMax : 130
  };
}

export function sanitizeSessionState(raw, lib = library) {
  if (!raw || typeof raw !== "object") return null;
  const out = {};

  if (VALID_PRACTICE_MODES.has(raw.practiceMode)) out.practiceMode = raw.practiceMode;
  if (Number.isInteger(raw.root) && raw.root >= 0 && raw.root <= 11) out.root = raw.root;

  if (typeof raw.scaleAId === "string" && Array.isArray(lib.scales) && lib.scales.some(s => s.id === raw.scaleAId)) {
    out.scaleAId = raw.scaleAId;
  }
  if (Array.isArray(raw.scaleAPcs)) {
    const cleanPcs = [...new Set(raw.scaleAPcs.filter(p => Number.isInteger(p) && p >= 0 && p <= 11))].sort((a, b) => a - b);
    if (cleanPcs.length >= 2 && cleanPcs.includes(0)) out.scaleAPcs = cleanPcs;
  }
  if (typeof raw.chordAId === "string" && Array.isArray(lib.chords) && lib.chords.some(c => c.id === raw.chordAId)) {
    out.chordAId = raw.chordAId;
  }
  if (Number.isInteger(raw.inversion) && raw.inversion >= 0 && raw.inversion <= 3) {
    out.inversion = raw.inversion;
  }
  if (typeof raw.arpId === "string" && Array.isArray(lib.arpeggios) && lib.arpeggios.some(a => a.id === raw.arpId)) {
    out.arpId = raw.arpId;
  }
  if (typeof raw.pieceId === "string" && Array.isArray(lib.pieces) && lib.pieces.some(p => p.id === raw.pieceId)) {
    out.pieceId = raw.pieceId;
  }
  if (typeof raw.theoryDrillId === "string" && Array.isArray(lib.theoryDrills) && lib.theoryDrills.some(d => d.id === raw.theoryDrillId)) {
    out.theoryDrillId = raw.theoryDrillId;
  }
  if (typeof raw.theoryHints === "boolean") out.theoryHints = raw.theoryHints;

  if (VALID_NOTATION_VIEWS.has(raw.notationView)) out.notationView = raw.notationView;
  if (VALID_STAR_MODES.has(raw.starMode)) out.starMode = raw.starMode;
  if (typeof raw.starRings === "number" && Number.isFinite(raw.starRings)) {
    out.starRings = Math.max(1, Math.min(12, Math.round(raw.starRings)));
  }
  if (VALID_STAR_AXIS_MODES.has(String(raw.starAxisMode))) out.starAxisMode = String(raw.starAxisMode);
  if (typeof raw.starMirror === "boolean") out.starMirror = raw.starMirror;
  if (raw.starChainDir === "sharps" || raw.starChainDir === "flats") out.starChainDir = raw.starChainDir;
  if (VALID_STAR_LABEL_MODES.has(raw.starLabelMode)) out.starLabelMode = raw.starLabelMode;
  if (VALID_HAND_MODES.has(raw.handMode)) out.handMode = raw.handMode;
  if (VALID_HANDS.has(raw.hand)) out.hand = raw.hand;
  if (raw.lhBaseOct === 36 || raw.lhBaseOct === 48) out.lhBaseOct = raw.lhBaseOct;
  if (raw.rhBaseOct === 60 || raw.rhBaseOct === 72) out.rhBaseOct = raw.rhBaseOct;

  if (typeof raw.bpm === "number" && Number.isFinite(raw.bpm)) {
    out.bpm = Math.max(20, Math.min(300, Math.round(raw.bpm)));
  }
  if (VALID_KEY_THEMES.has(raw.keyTheme)) out.keyTheme = raw.keyTheme;
  if (VALID_KEY_COUNTS.has(raw.keyCount)) out.keyCount = raw.keyCount;
  if (typeof raw.circleCollapsed === "boolean") out.circleCollapsed = raw.circleCollapsed;
  if (typeof raw.infoCollapsed === "boolean") out.infoCollapsed = raw.infoCollapsed;
  if (typeof raw.spiderMode === "boolean") out.spiderMode = raw.spiderMode;
  if (typeof raw.compareOpen === "boolean") out.compareOpen = raw.compareOpen;
  if (typeof raw.scaleBId === "string" && Array.isArray(lib.scales) && lib.scales.some(s => s.id === raw.scaleBId)) {
    out.scaleBId = raw.scaleBId;
  }
  if (VALID_LABEL_MODES.has(raw.labelMode)) out.labelMode = raw.labelMode;
  if (typeof raw.lessonLocked === "boolean") out.lessonLocked = raw.lessonLocked;

  if (typeof raw.showFingers === "boolean") out.showFingers = raw.showFingers;
  if (typeof raw.autoBpm === "boolean") out.autoBpm = raw.autoBpm;
  if (typeof raw.bpmStep === "number" && Number.isFinite(raw.bpmStep)) {
    out.bpmStep = Math.max(1, Math.min(20, Math.round(raw.bpmStep)));
  }
  if (typeof raw.bpmMax === "number" && Number.isFinite(raw.bpmMax)) {
    out.bpmMax = Math.max(60, Math.min(200, Math.round(raw.bpmMax)));
  }

  return Object.keys(out).length ? out : null;
}

export function saveSessionState(currentState = state, domExtras = {}) {
  try {
    const payload = serializeSessionState(currentState, domExtras);
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
    return payload;
  } catch {
    return null;
  }
}

export function loadSessionState(lib = library) {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    return sanitizeSessionState(JSON.parse(raw), lib);
  } catch {
    return null;
  }
}

