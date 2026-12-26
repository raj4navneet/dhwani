import { state, showToast } from "./state.js";

const STORAGE_KEY = "dhwani_progress_v1";
const LEGACY_STORAGE_KEY = "roli_semitone_circle_progress_v1";
const IDB_NAME = "dhwani_fs_db";
const IDB_STORE = "handles";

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
    req.onsuccess = () => {
      if (req.result) {
        state.fileHandle = req.result;
        state.fileName = req.result.name;
        updateFileSyncUI("linked-idle");
      }
    };
  } catch {}
}

export async function writeProgressToLinkedFile(silent = false) {
  saveBrowserProgress();
  if (!state.fileHandle) {
    if (!silent) exportProgressDownload();
    return false;
  }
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
    updateFileSyncUI("saved");
    if (!silent) showToast(`Saved to ${state.fileName}`);
    return true;
  } catch (err) {
    updateFileSyncUI("error");
    if (!silent) showToast(`File write error: ${err.message}`);
    return false;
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
      updateFileSyncUI("saved");
    }
    if (onLoaded) onLoaded();
    showToast(`Loaded progress (${state.progress.totalReps} reps)`);
  } catch (err) {
    showToast(`Could not load file: ${err.message}`);
  }
}

export function updateFileSyncUI(status = "none") {
  const badge = document.getElementById("fileSyncBadge");
  const info = document.getElementById("filePathInfo");
  const drawer = document.getElementById("drawerFileStatus");
  const fsSupported = !!window.showSaveFilePicker;
  if (!badge || !info || !drawer) return;

  if (state.fileHandle && state.fileName) {
    if (status === "saved") {
      badge.className = "pill ok";
      badge.innerHTML = `<span class="led"></span><span>Linked: ${state.fileName} (Synced)</span>`;
      info.textContent = `Auto-saving directly to "${state.fileName}" on disk.`;
      drawer.textContent = `Linked local file: ${state.fileName} (synced).`;
    } else if (status === "needs-perm" || status === "linked-idle") {
      badge.className = "pill warn";
      badge.innerHTML = `<span class="led"></span><span>Linked: ${state.fileName} (Click Save Now to authorize)</span>`;
      info.textContent = `Previously linked to "${state.fileName}". Click "Save Now" to re-grant write access for this session.`;
      drawer.textContent = `Previously linked: ${state.fileName}. Click Save Now in Progress tab to re-authorize.`;
    } else {
      badge.className = "pill warn";
      badge.innerHTML = `<span class="led"></span><span>File Error — Saved to Browser</span>`;
    }
  } else {
    badge.className = "pill";
    badge.innerHTML = `<span class="led"></span><span>${fsSupported ? "Browser Storage (Pick a local file)" : "Browser Storage + Export JSON"}</span>`;
    info.textContent = fsSupported
      ? "Click 'Choose Save Location…' to pick any local folder/file for automatic disk saving."
      : "Progress auto-saves in browser storage. Use 'Export JSON' and 'Load Progress File…' to back up or move data.";
    drawer.textContent = fsSupported
      ? "No local file linked yet (auto-saving to browser storage)."
      : "Auto-saved locally; use Export/Load JSON for file backups.";
  }
}
