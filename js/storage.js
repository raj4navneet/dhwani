import { state, showToast } from "./state.js";

const STORAGE_KEY = "dhwani_progress_v1";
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
