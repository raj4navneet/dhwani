import {
  state, library, NOTE_SHARP, NOTE_FLAT, BLACK_PCS,
  getScaleMeta, getChordMeta, getArpMeta, getPieceMeta, getTheoryDrillMeta, ensurePieceEventsLoaded,
  getActiveRelPcs, getKeyboardBounds, getKeyboardKeyGeometry,
  getPitchColor, computePressedKeyColor, deriveCompanionHex, scaleDegreeToMidi, showToast
} from "./state.js";
import {
  parseScoreFileToPiece, computePieceMetrics,
  loadImportedPieces, upsertImportedPiece, deleteImportedPiece
} from "./score-importer.js";
import {
  detectLocalRouter, loadRouterUserSongs, saveRouterUserSong, deleteRouterUserSong,
  fetchDownloadsInbox, searchOnlineLibraries, downloadAndParseOnlineScore,
  findExistingLibraryPiece, buildPortalSearchLinks, isFreeMidiUrl, resolveFreeMidiUrl
} from "./online-search.js";
import {
  generateScaleFingerings, getChordFingerings, getArpFingeringsForKey, findRoliFirmwareMatch
} from "./fingering.js";
import { INSTRUMENTS, normalizeTimbreId, startVoice, stopVoice, setChannelBend, releaseVoiceIds } from "./audio.js";
import {
  createEmptyProgress, loadBrowserProgress, saveBrowserProgress, restoreFileHandle,
  writeProgressToLinkedFile, startAutoSaveLoop, exportProgressDownload, pickSaveFileLocation,
  openProgressFile, applyLoadedProgressJson, updateFileSyncUI,
  saveSessionState, loadSessionState
} from "./storage.js";
import {
  initMidiCallbacks, initHardwareLeaderArbiter, claimHardwareLeader, isHardwareLeader,
  updateFirmwareBanner, scheduleHardwareSync, syncHardwareLights,
  sendLiveNoteFlash, setHardwareTargetNotes, setHardwareHoverChordNotes,
  connectUsbMidi, connectBleMidi, bindSelectedMidiPorts, loadHwMidiPreference,
  sendDawNote, bindDawMidiPort, loadDawMidiPreference, saveDawMidiPreference,
  updateDawMidiUI, testDawMidiNote
} from "./midi-roli.js";
import {
  midiArbiter, initBridgeCallbacks, isBridgeConnected, connectBridge, disconnectBridge,
  startBridgeAutoConnect, loadBridgePreferences, saveBridgePreferences, setBridgePort,
  getBridgePort, testBridgeNote, refreshBridgeBpmSync
} from "./bridge.js";
import {
  initCircleCallbacks, renderCircle,
  computeModeRotation, animateCirclePolygonRotation
} from "./circle.js";
import {
  initTonnetzCallbacks, renderTonnetz,
  recordTonnetzPlayedNotes, clearTonnetzLatched, spinTonnetzCylinder,
  isTonnetzAutoMoveLocked, setTonnetzAutoMoveLocked, loadTonnetzAutoMoveLock,
  TONNETZ_STEP_ANGLE_RAD
} from "./tonnetz.js";
import {
  renderSecretStar, syncSecretStarPlaying, getMotherRayCells, starCellToMidi, MOTHER_SEQUENCES
} from "./secret-star.js";
import {
  initTutorCallbacks, setStarStageRenderHook, detectLiveChord, detectChordMatch, detectScaleMatch, getCurrentItemDisplayName,
  buildTutorSteps, resetTutorRun, renderTutorStage, renderStaffStage, syncStaffPlayingHighlight, syncStepRibbonPlayingState, updateTheoryHud,
  renderTutorHeaderStats, applyKeyFingersAndTarget,
  evaluateTutorInput, notifyTutorNoteOff, notifyTutorSustainRelease, completeTutorRun, toggleMetronome, playDemo,
  stopDemoPlayback, toggleMelodyLoop, stopMelodyLoop, isDemoOrSongLoopActive, initProgressScrubber, handDetector,
  notifyCascadeNoteOn, notifyCascadeNoteOff, refreshCascadeTheme
} from "./tutor.js";
import {
  renderBadgeSvg, buildBadgeCaseCatalog, getProgressStatsForItem,
  formatBadgeKeyName, isKeyedBadgeType, BADGE_TIERS
} from "./badges.js";
import { hydrateWikipediaBox } from "./wikipedia.js";
import { humanizeNote, humanizeSingleTouch, HUMANIZE_PRESETS } from "./humanize.js";
import {
  TOKEN_SCHEMA, getAllThemes, findThemeById, applyThemeToDocument, loadSavedThemeId,
  saveCustomTheme, deleteCustomTheme, exportThemeJson, parseThemeJson
} from "./themes.js";
import {
  initFluidBackground, setFluidBgIntensity, pulseFluidBg, setFluidBgActiveNotes, refreshFluidBgTheme, loadFluidBgPreference
} from "./fluid-bg.js";
import { initHoverHelp } from "./help.js";

/* ================= AUTO LESSON SWITCH & LESSON LOCK ================= */
const LESSON_LOCK_STORAGE_KEY = "dhwani_lesson_lock_v1";
const AUTO_SWITCH_DEBOUNCE_MS = 185;
const AUTO_SWITCH_COOLDOWN_MS = 900;
const AUTO_SCALE_GAP_MS = 2200;
const AUTO_SCALE_WINDOW_MS = 9000;
const AUTO_SCALE_MAX_NOTES = 16;
const AUTO_SCALE_FAST_DEBOUNCE_MS = 240;
const AUTO_SCALE_PENT_DEBOUNCE_MS = 420;
let autoSwitchTimer = null;
let autoScaleSwitchTimer = null;
let autoSwitchCooldownUntil = 0;
let recentScaleNotes = [];

const LOCK_ICON_CLOSED_SVG = `<svg class="lock-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><circle cx="12" cy="16" r="1.4" fill="currentColor" stroke="none"/></svg>`;
const LOCK_ICON_OPEN_SVG = `<svg class="lock-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 7.6-1.7"/></svg>`;

function updateLessonLockUI() {
  const locked = !!state.lessonLocked;
  const titleText = locked
    ? "Lesson Locked — Playing chords or scales will NOT switch away from your current lesson. Click to unlock Auto Lesson Switch."
    : "Auto Lesson Switch: ON — Playing a chord (e.g. Cmaj7) or a scale (e.g. D Major) auto-switches to it. Click to lock current lesson.";
  const iconSvg = locked ? LOCK_ICON_CLOSED_SVG : LOCK_ICON_OPEN_SVG;

  const barBtn = document.getElementById("btnBarLessonLock");
  if (barBtn) {
    barBtn.classList.toggle("is-locked", locked);
    barBtn.setAttribute("aria-pressed", locked ? "true" : "false");
    barBtn.innerHTML = iconSvg;
    barBtn.title = titleText;
  }
  const chk = document.getElementById("chkAutoLessonSwitch");
  if (chk) chk.checked = !locked;
}

function setLessonLocked(locked, { persist = true, toast = false } = {}) {
  state.lessonLocked = !!locked;
  if (state.lessonLocked) {
    cancelPendingAutoLessonSwitch();
    clearRecentScaleNotes();
  }
  updateLessonLockUI();
  if (persist) {
    try { localStorage.setItem(LESSON_LOCK_STORAGE_KEY, state.lessonLocked ? "1" : "0"); } catch {}
    scheduleSaveSessionState();
  }
  if (toast) {
    showToast(
      state.lessonLocked
        ? "🔒 Lesson Locked — Auto chord & scale switching paused"
        : "🔓 Auto Lesson Switch ON — Play any chord or scale to jump straight to it"
    );
  }
}

function loadLessonLockPreference() {
  let locked = false;
  try { locked = localStorage.getItem(LESSON_LOCK_STORAGE_KEY) === "1"; } catch {}
  setLessonLocked(locked, { persist: false, toast: false });
}

/* ================= COLLAPSIBLE PANELS & LEFT/RIGHT SIDEBAR RAILS ================= */
const VIZ_COLLAPSE_STORAGE_KEY = "dhwani_viz_collapse_v1";
const COLLAPSIBLE_PANELS = {
  circle:        { panelId: "vizPanelCircle",     btnId: "btnCollapseCircleView" },
  tonnetz:       { panelId: "vizPanelTonnetz",    btnId: "btnCollapseTonnetzView" },
  star:          { panelId: "vizPanelStar",       btnId: "btnCollapseStarView" },
  infoOverview:  { panelId: "infoPanelOverview",  btnId: "btnCollapseInfoOverview" },
  infoWiki:      { panelId: "infoPanelWiki",      btnId: "btnCollapseInfoWiki" },
  infoTechnique: { panelId: "infoPanelTechnique", btnId: "btnCollapseInfoTechnique" },
  infoHarmony:   { panelId: "infoPanelHarmony",   btnId: "btnCollapseInfoHarmony" },
  infoRefs:      { panelId: "infoPanelRefs",      btnId: "btnCollapseInfoRefs" }
};
let vizCollapseState = {
  circle: false,
  tonnetz: false,
  star: false,
  infoOverview: false,
  infoWiki: false,
  infoTechnique: false,
  infoHarmony: false,
  infoRefs: false
};

function applyVizPanelCollapse(which, collapsed, { persist = true } = {}) {
  const cfg = COLLAPSIBLE_PANELS[which];
  if (!cfg) return;
  vizCollapseState[which] = Boolean(collapsed);
  const panel = document.getElementById(cfg.panelId);
  const btn = document.getElementById(cfg.btnId);
  if (panel) panel.classList.toggle("is-collapsed", Boolean(collapsed));
  if (btn) btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
  if (which === "star" && !collapsed) requestAnimationFrame(() => renderSecretStarViews());
  if (persist) {
    try { localStorage.setItem(VIZ_COLLAPSE_STORAGE_KEY, JSON.stringify(vizCollapseState)); } catch {}
  }
}

function toggleVizPanelCollapsed(which) {
  if (!COLLAPSIBLE_PANELS[which]) return;
  applyVizPanelCollapse(which, !vizCollapseState[which], { persist: true });
}

function loadVizPanelCollapse() {
  let parsed = null;
  try {
    const raw = localStorage.getItem(VIZ_COLLAPSE_STORAGE_KEY);
    if (raw) parsed = JSON.parse(raw);
  } catch {}
  for (const key of Object.keys(COLLAPSIBLE_PANELS)) {
    applyVizPanelCollapse(key, Boolean(parsed && parsed[key]), { persist: false });
  }
}

function applyLeftSidebarCollapsed(collapsed, { persist = true, rerenderStage = true } = {}) {
  state.circleCollapsed = Boolean(collapsed);
  document.getElementById("practiceLayout")?.classList.toggle("circle-collapsed", state.circleCollapsed);
  document.getElementById("btnCollapseLeftSidebar")?.setAttribute("aria-expanded", state.circleCollapsed ? "false" : "true");
  if (persist) scheduleSaveSessionState();
  if (rerenderStage) requestAnimationFrame(() => { renderTutorStage(); renderSecretStarViews(); });
}

function applyRightSidebarCollapsed(collapsed, { persist = true, rerenderStage = true } = {}) {
  state.infoCollapsed = Boolean(collapsed);
  document.getElementById("practiceLayout")?.classList.toggle("info-collapsed", state.infoCollapsed);
  document.getElementById("btnCollapseRightSidebar")?.setAttribute("aria-expanded", state.infoCollapsed ? "false" : "true");
  if (persist) scheduleSaveSessionState();
  if (rerenderStage) requestAnimationFrame(() => renderTutorStage());
}

/* ================= SESSION STATE REMEMBER & RESTORE ================= */
let sessionHydrated = false;
let sessionSaveTimer = null;

function readSessionDomExtras() {
  return {
    showFingers: document.getElementById("chkShowFingers")?.checked ?? true,
    autoBpm: document.getElementById("chkAutoBpm")?.checked ?? false,
    bpmStep: parseInt(document.getElementById("inpBpmStep")?.value, 10) || 5,
    bpmMax: parseInt(document.getElementById("inpBpmMax")?.value, 10) || 130
  };
}

function flushSessionState() {
  if (!sessionHydrated) return;
  if (sessionSaveTimer) {
    clearTimeout(sessionSaveTimer);
    sessionSaveTimer = null;
  }
  saveSessionState(state, readSessionDomExtras());
}

function scheduleSaveSessionState() {
  if (!sessionHydrated) return;
  if (sessionSaveTimer) clearTimeout(sessionSaveTimer);
  sessionSaveTimer = setTimeout(() => {
    sessionSaveTimer = null;
    saveSessionState(state, readSessionDomExtras());
  }, 120);
}

function applyModeControlsVisibility(mode) {
  document.querySelectorAll("#modeSeg .seg-btn").forEach(b => b.classList.toggle("active", b.dataset.mode === mode));
  const selScaleA = document.getElementById("selScaleA");
  if (selScaleA) selScaleA.style.display = (mode === "scale" || mode === "arpeggio") ? "" : "none";
  const selChordA = document.getElementById("selChordA");
  if (selChordA) selChordA.style.display = mode === "chord" ? "" : "none";
  const selInv = document.getElementById("selInversion");
  if (selInv) selInv.style.display = mode === "chord" ? "" : "none";
  const selArp = document.getElementById("selArpPattern");
  if (selArp) selArp.style.display = mode === "arpeggio" ? "" : "none";
  const selPiece = document.getElementById("selPiece");
  if (selPiece) selPiece.style.display = mode === "song" ? "" : "none";
  const selTheory = document.getElementById("selTheoryDrill");
  if (selTheory) selTheory.style.display = mode === "theory" ? "" : "none";
  const lblHints = document.getElementById("lblTheoryHints");
  if (lblHints) lblHints.style.display = mode === "theory" ? "inline-flex" : "none";
  const selRoot = document.getElementById("selRoot");
  if (selRoot) selRoot.style.display = (mode === "song" || mode === "theory") ? "none" : "";
}

function restoreSessionState() {
  const saved = loadSessionState(library);
  if (saved) {
    if (saved.scaleAId) {
      state.scaleAId = saved.scaleAId;
      state.scaleAPcs = saved.scaleAPcs ? [...saved.scaleAPcs] : [...getScaleMeta(state.scaleAId).pcs];
    } else if (saved.scaleAPcs) {
      state.scaleAPcs = [...saved.scaleAPcs];
    }
    if (saved.scaleBId) {
      state.scaleBId = saved.scaleBId;
      state.scaleBPcs = [...getScaleMeta(state.scaleBId).pcs];
    }
    if (saved.chordAId) state.chordAId = saved.chordAId;
    if (typeof saved.inversion === "number") state.inversion = saved.inversion;
    if (saved.arpId) state.arpId = saved.arpId;
    if (saved.pieceId) state.pieceId = saved.pieceId;
    if (saved.theoryDrillId) state.theoryDrillId = saved.theoryDrillId;
    if (typeof saved.theoryHints === "boolean") state.theoryHints = saved.theoryHints;
    if (typeof saved.root === "number") state.root = saved.root;
    if (saved.practiceMode) state.practiceMode = saved.practiceMode;
    if (saved.notationView) state.notationView = saved.notationView;
    if (saved.starMode) state.starMode = saved.starMode;
    if (typeof saved.starRings === "number") state.starRings = saved.starRings;
    if (saved.starAxisMode) state.starAxisMode = saved.starAxisMode;
    if (typeof saved.starMirror === "boolean") state.starMirror = saved.starMirror;
    if (saved.starChainDir) state.starChainDir = saved.starChainDir;
    if (saved.starLabelMode) state.starLabelMode = saved.starLabelMode;
    if (saved.handMode) state.handMode = saved.handMode;
    if (saved.hand) state.hand = saved.hand;
    if (saved.lhBaseOct) state.lhBaseOct = saved.lhBaseOct;
    if (saved.rhBaseOct) state.rhBaseOct = saved.rhBaseOct;
    if (typeof saved.bpm === "number") state.bpm = saved.bpm;
    if (saved.keyTheme) state.keyTheme = saved.keyTheme;
    if (saved.keyCount) state.keyCount = saved.keyCount;
    if (typeof saved.circleCollapsed === "boolean") state.circleCollapsed = saved.circleCollapsed;
    if (typeof saved.infoCollapsed === "boolean") state.infoCollapsed = saved.infoCollapsed;
    if (typeof saved.spiderMode === "boolean") state.spiderMode = saved.spiderMode;
    if (typeof saved.compareOpen === "boolean") state.compareOpen = saved.compareOpen;
    if (saved.labelMode) state.labelMode = saved.labelMode;

    // Ensure song/theory metadata stays aligned without clobbering saved BPM or notationView
    if (state.practiceMode === "song") {
      applyPieceContext(state.pieceId, { syncBpm: false });
      if (saved.hand) state.hand = saved.hand;
    } else if (state.practiceMode === "theory") {
      applyTheoryContext(state.theoryDrillId);
    }

    // Sync DOM selectors, checkboxes, segmented controls, and panel states
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); };
    setVal("selScaleA", state.scaleAId);
    setVal("selChordA", state.chordAId);
    setVal("selInversion", state.inversion);
    setVal("selArpPattern", state.arpId);
    setVal("selPiece", state.pieceId);
    setVal("selTheoryDrill", state.theoryDrillId);
    setVal("selRoot", state.root);
    setVal("selScaleB", state.scaleBId);
    setVal("selLabelMode", state.labelMode);
    setVal("selKeyRange", state.keyCount);
    setVal("inpBpm", state.bpm);

    const chkHints = document.getElementById("chkTheoryHints");
    if (chkHints) chkHints.checked = state.theoryHints;
    const chkFingers = document.getElementById("chkShowFingers");
    if (chkFingers && typeof saved.showFingers === "boolean") chkFingers.checked = saved.showFingers;
    const chkAutoBpm = document.getElementById("chkAutoBpm");
    if (chkAutoBpm && typeof saved.autoBpm === "boolean") chkAutoBpm.checked = saved.autoBpm;
    if (typeof saved.bpmStep === "number") setVal("inpBpmStep", saved.bpmStep);
    if (typeof saved.bpmMax === "number") setVal("inpBpmMax", saved.bpmMax);

    applyModeControlsVisibility(state.practiceMode);

    document.querySelectorAll("#viewModeSeg .seg-btn").forEach(x =>
      x.classList.toggle("active", x.dataset.nview === state.notationView)
    );
    document.querySelectorAll("#keyThemeSeg .seg-btn").forEach(x =>
      x.classList.toggle("active", x.dataset.ktheme === state.keyTheme)
    );
    applyLeftSidebarCollapsed(state.circleCollapsed, { persist: false, rerenderStage: false });
    applyRightSidebarCollapsed(state.infoCollapsed, { persist: false, rerenderStage: false });
    document.getElementById("compareBox")?.classList.toggle("open", state.compareOpen);
    document.getElementById("btnCompare")?.classList.toggle("btn-amber", state.compareOpen);
    document.getElementById("btnSpider")?.classList.toggle("btn-active", state.spiderMode);

    handDetector.reset();
    handDetector.setDetectedHand(state.hand);
    updateHandUI();

    // Respect saved lessonLocked if dedicated key was not previously set
    let hasDedicatedLockKey = false;
    try { hasDedicatedLockKey = localStorage.getItem(LESSON_LOCK_STORAGE_KEY) !== null; } catch {}
    if (!hasDedicatedLockKey && typeof saved.lessonLocked === "boolean") {
      setLessonLocked(saved.lessonLocked, { persist: false, toast: false });
    }
  }
  sessionHydrated = true;
}

function cancelPendingChordAutoSwitch() {
  if (autoSwitchTimer) {
    clearTimeout(autoSwitchTimer);
    autoSwitchTimer = null;
  }
}

function cancelPendingScaleAutoSwitch() {
  if (autoScaleSwitchTimer) {
    clearTimeout(autoScaleSwitchTimer);
    autoScaleSwitchTimer = null;
  }
}

function cancelPendingAutoLessonSwitch() {
  cancelPendingChordAutoSwitch();
  cancelPendingScaleAutoSwitch();
}

function clearRecentScaleNotes() {
  recentScaleNotes = [];
}

function recordMelodicScaleNote(midi) {
  if (state.lessonLocked) return;
  // Simultaneous 3+ note chords belong to Chord Auto-Switch, not melodic scale runs
  if (state.playingMidiNotes.size >= 3) {
    cancelPendingScaleAutoSwitch();
    clearRecentScaleNotes();
    return;
  }
  const now = Date.now();
  if (recentScaleNotes.length > 0 && now - recentScaleNotes[recentScaleNotes.length - 1].ts > AUTO_SCALE_GAP_MS) {
    recentScaleNotes = [];
  }
  const cutoff = now - AUTO_SCALE_WINDOW_MS;
  while (recentScaleNotes.length > 0 && recentScaleNotes[0].ts < cutoff) {
    recentScaleNotes.shift();
  }
  if (recentScaleNotes.length === 0 || recentScaleNotes[recentScaleNotes.length - 1].midi !== midi) {
    recentScaleNotes.push({ midi, ts: now });
    if (recentScaleNotes.length > AUTO_SCALE_MAX_NOTES) {
      recentScaleNotes.shift();
    }
  }
}

function heldMatchesTutorChordStep(heldMidis) {
  if (state.practiceMode !== "song" && state.practiceMode !== "theory" && state.practiceMode !== "chord") {
    return false;
  }
  const heldPcs = new Set([...heldMidis].map(m => ((m % 12) + 12) % 12));
  const indices = [state.tutorIdx];
  if (state.tutorIdx > 0) indices.push(state.tutorIdx - 1);
  for (const idx of indices) {
    const step = state.tutorSteps?.[idx];
    if (!step || !Array.isArray(step.notes) || step.notes.length < 3) continue;
    const reqPcs = [...new Set(step.notes.map(m => ((m % 12) + 12) % 12))];
    if (reqPcs.length >= 3 && reqPcs.every(pc => heldPcs.has(pc))) {
      return true;
    }
  }
  return false;
}

function scheduleAutoLessonSwitch() {
  cancelPendingChordAutoSwitch();
  if (state.lessonLocked) return;
  if (state.playingMidiNotes.size < 3) return;
  if (Date.now() < autoSwitchCooldownUntil) return;

  autoSwitchTimer = setTimeout(() => {
    autoSwitchTimer = null;
    if (state.lessonLocked) return;
    if (state.playingMidiNotes.size < 3) return;
    if (Date.now() < autoSwitchCooldownUntil) return;
    if (heldMatchesTutorChordStep(state.playingMidiNotes)) return;

    const match = detectChordMatch(state.playingMidiNotes, library.chords);
    if (!match) return;

    // Never disrupt if already practicing this exact chord + root (allows practicing inversions smoothly)
    if (state.practiceMode === "chord" && state.chordAId === match.chord.id && state.root === match.root) {
      return;
    }

    autoSwitchCooldownUntil = Date.now() + AUTO_SWITCH_COOLDOWN_MS;
    clearRecentScaleNotes();
    state.chordAId = match.chord.id;
    state.root = match.root;
    state.inversion = match.inversion;

    const selChordA = document.getElementById("selChordA");
    if (selChordA) selChordA.value = state.chordAId;
    const selRoot = document.getElementById("selRoot");
    if (selRoot) selRoot.value = String(state.root);
    const selInv = document.getElementById("selInversion");
    if (selInv) selInv.value = String(state.inversion);

    setPracticeMode("chord");
    showToast(`⚡ Auto-switched → ${match.displayName} (${match.chord.name}) • Click 🔒 to lock`);
  }, AUTO_SWITCH_DEBOUNCE_MS);
}

function scheduleAutoScaleSwitch() {
  cancelPendingScaleAutoSwitch();
  if (state.lessonLocked) return;
  if (state.playingMidiNotes.size >= 3) return;
  if (recentScaleNotes.length < 5) return;
  if (Date.now() < autoSwitchCooldownUntil) return;
  // Never hijack an active Song or Theory drill mid-run
  if ((state.practiceMode === "song" || state.practiceMode === "theory") && state.tutorIdx > 0) {
    return;
  }

  const previewMatch = detectScaleMatch(recentScaleNotes, library.scales);
  if (!previewMatch) return;
  // Already practicing this exact scale & root -> don't disrupt the user's run
  if (
    state.practiceMode === "scale" &&
    state.scaleAId === previewMatch.scale.id &&
    state.root === previewMatch.root
  ) {
    return;
  }

  // Wait slightly longer for non-octave-closed 5-note scales so 6/7-note scales can finish
  const delayMs = (previewMatch.uniqueCount >= 6 || previewMatch.isOctaveClosed)
    ? AUTO_SCALE_FAST_DEBOUNCE_MS
    : AUTO_SCALE_PENT_DEBOUNCE_MS;

  autoScaleSwitchTimer = setTimeout(() => {
    autoScaleSwitchTimer = null;
    if (state.lessonLocked) return;
    if (state.playingMidiNotes.size >= 3) return;
    if (Date.now() < autoSwitchCooldownUntil) return;
    if ((state.practiceMode === "song" || state.practiceMode === "theory") && state.tutorIdx > 0) {
      return;
    }

    const match = detectScaleMatch(recentScaleNotes, library.scales);
    if (!match) return;
    if (
      state.practiceMode === "scale" &&
      state.scaleAId === match.scale.id &&
      state.root === match.root
    ) {
      return;
    }

    autoSwitchCooldownUntil = Date.now() + AUTO_SWITCH_COOLDOWN_MS;
    clearRecentScaleNotes();
    state.scaleAId = match.scale.id;
    state.scaleAPcs = [...match.scale.pcs];
    state.root = match.root;

    const selScaleA = document.getElementById("selScaleA");
    if (selScaleA) selScaleA.value = state.scaleAId;
    const selRoot = document.getElementById("selRoot");
    if (selRoot) selRoot.value = String(state.root);

    setPracticeMode("scale");
    showToast(`⚡ Auto-switched → ${match.displayName} • Click 🔒 to lock`);
  }, delayMs);
}

/* ================= NOTE INPUT & TIMED PLAYBACK ================= */
function midiToNormX(midi) {
  const { start, count } = getKeyboardBounds();
  return Math.max(0.05, Math.min(0.95, (midi - start) / Math.max(1, count - 1)));
}

function onUserNoteOn(midi, velNorm, voiceId) {
  startVoice(voiceId, midi, velNorm);
  state.playingMidiNotes.add(midi);
  recordTonnetzPlayedNotes(state.playingMidiNotes, midi);
  pulseFluidBg(Math.max(0.45, velNorm * 0.95), midiToNormX(midi));
  notifyCascadeNoteOn(midi, velNorm);
  renderPlayingState();
  evaluateTutorInput(midi);
  recordMelodicScaleNote(midi);
  scheduleAutoLessonSwitch();
  scheduleAutoScaleSwitch();
}

const timedNoteTokens = new Map();

function onUserNoteOff(midi, voiceId, forceStop = false, keepVisual = false) {
  if (!forceStop && state.sustainDown) state.sustainedNotes.add(voiceId);
  else {
    state.sustainedNotes.delete(voiceId);
    stopVoice(voiceId);
  }
  if (!keepVisual) {
    state.playingMidiNotes.delete(midi);
    notifyCascadeNoteOff(midi);
  }
  if (state.playingMidiNotes.size < 3) {
    cancelPendingChordAutoSwitch();
  }
  notifyTutorNoteOff(midi);
  renderPlayingState();
}

function handleArbitratedNoteOn(source, midi, velNorm, voiceId, flashHw = false) {
  if (!midiArbiter.noteOn(source, midi)) return;
  onUserNoteOn(midi, velNorm, voiceId);
  if (flashHw && document.getElementById("chkFlashLive")?.checked) {
    sendLiveNoteFlash(midi, true);
  }
}

function handleArbitratedNoteOff(source, midi, voiceId, flashHw = false, forceCleanup = false) {
  if (!forceCleanup && !midiArbiter.noteOff(source, midi)) return;
  const stillHeld = !forceCleanup && (midiArbiter.isNoteHeld(midi) || timedNoteTokens.has(midi));
  onUserNoteOff(midi, voiceId, forceCleanup, stillHeld);
  if (!stillHeld && flashHw && document.getElementById("chkFlashLive")?.checked) {
    sendLiveNoteFlash(midi, false);
  }
}

function triggerTimedNote(midi, durationMs = 340, velocity = null, sendOut = true) {
  const vel = (typeof velocity === "number" && Number.isFinite(velocity))
    ? velocity
    : humanizeSingleTouch(midi, state.humanizePreset).velocity;
  const vid = `auto_${midi}_${Math.random()}`;
  const tok = {};
  if (timedNoteTokens.has(midi)) {
    sendDawNote(midi, false, 0);
  }
  timedNoteTokens.set(midi, tok);
  startVoice(vid, midi, vel);
  sendDawNote(midi, true, vel);
  state.playingMidiNotes.add(midi);
  pulseFluidBg(Math.max(0.42, vel * 0.9), midiToNormX(midi));
  notifyCascadeNoteOn(midi, vel);
  schedulePlayingStateRender();
  if (sendOut && document.getElementById("chkFlashLive")?.checked) sendLiveNoteFlash(midi, true);
  setTimeout(() => {
    stopVoice(vid);
    if (timedNoteTokens.get(midi) !== tok) return;
    timedNoteTokens.delete(midi);
    sendDawNote(midi, false, 0);
    if (!midiArbiter.isNoteHeld(midi)) {
      state.playingMidiNotes.delete(midi);
      notifyCascadeNoteOff(midi);
      schedulePlayingStateRender();
      if (sendOut && document.getElementById("chkFlashLive")?.checked) sendLiveNoteFlash(midi, false);
    }
  }, durationMs);
}

const demoVisualTimers = new Set();
const demoVisualMidis = new Set();

function clearDemoVisualNotes() {
  for (const tid of demoVisualTimers) clearTimeout(tid);
  demoVisualTimers.clear();
  const flashLive = Boolean(document.getElementById("chkFlashLive")?.checked);
  for (const midi of demoVisualMidis) {
    timedNoteTokens.delete(midi);
    sendDawNote(midi, false, 0);
    if (!midiArbiter.isNoteHeld(midi)) {
      state.playingMidiNotes.delete(midi);
      notifyCascadeNoteOff(midi);
      if (flashLive) sendLiveNoteFlash(midi, false);
    }
  }
  demoVisualMidis.clear();
  schedulePlayingStateRender();
}

function scheduleDemoNote({ midi, startTime, durationSec, velocity = 0.72, delayMs = 0, sendOut = true }) {
  const vel = (typeof velocity === "number" && Number.isFinite(velocity))
    ? velocity
    : humanizeSingleTouch(midi, state.humanizePreset).velocity;

  // Schedule Web Audio directly on hardware AudioContext clock (zero setTimeout audio jitter)
  startVoice(`demo_${midi}`, midi, vel, { startTime, durationSec });

  const durMs = Math.max(45, Math.round((durationSec || 0.25) * 1000));
  const onDelay = Math.max(0, Math.round(delayMs || 0));

  const onTimer = setTimeout(() => {
    demoVisualTimers.delete(onTimer);
    const tok = {};
    if (timedNoteTokens.has(midi)) sendDawNote(midi, false, 0);
    timedNoteTokens.set(midi, tok);
    demoVisualMidis.add(midi);
    sendDawNote(midi, true, vel);
    state.playingMidiNotes.add(midi);
    pulseFluidBg(Math.max(0.42, vel * 0.9), midiToNormX(midi));
    notifyCascadeNoteOn(midi, vel);
    schedulePlayingStateRender();
    if (sendOut && document.getElementById("chkFlashLive")?.checked) sendLiveNoteFlash(midi, true);

    const offTimer = setTimeout(() => {
      demoVisualTimers.delete(offTimer);
      if (timedNoteTokens.get(midi) !== tok) return;
      timedNoteTokens.delete(midi);
      demoVisualMidis.delete(midi);
      sendDawNote(midi, false, 0);
      if (!midiArbiter.isNoteHeld(midi)) {
        state.playingMidiNotes.delete(midi);
        notifyCascadeNoteOff(midi);
        schedulePlayingStateRender();
        if (sendOut && document.getElementById("chkFlashLive")?.checked) sendLiveNoteFlash(midi, false);
      }
    }, durMs);
    demoVisualTimers.add(offTimer);
  }, onDelay);
  demoVisualTimers.add(onTimer);
}

/* ================= CITATIONS & DIATONIC CHORDS ================= */
function getIanRingScaleLink(relPcs) {
  const mask = [...new Set(relPcs)].reduce((acc, p) => acc | (1 << (p % 12)), 0);
  return { label: `Scale #${mask} Math (Ian Ring)`, url: `https://ianring.com/musictheory/scales/${mask}`, kind: "math" };
}

function getCitationsForCurrentItem() {
  const C = library.citations;
  const links = [];
  if (state.practiceMode === "scale") {
    const id = state.scaleAId;
    const sc = getScaleMeta(id);
    if (id === "ionian" || id === "aeolian") {
      links.push(C.pianoteScalesVid, C.all12KeysVid, C.pianoteTechArt);
    } else if (id === "phrygian") {
      links.push(C.pianotePhrygianVid, C.wtbModesArt, C.omtModesArt);
    } else if (sc.group === "Diatonic & Church Modes") {
      links.push(C.pianoteModesVid, C.wtbModesArt, C.omtModesArt);
    } else if (["melodic_minor","dorian_b2","lydian_aug","lydian_dom","mixolydian_b6","locrian_n2","altered"].includes(id)) {
      links.push(C.wtbMelMinVid, C.wtbMelMinArt);
    } else if (["blues_minor","blues_major","blues_9"].includes(id)) {
      links.push(C.pianoteBluesVid, C.pianoteBluesArt);
    } else if (sc.group === "Pentatonic & Blues") {
      links.push(C.wtbPentVid, C.omtPentArt);
    } else if (id === "hijaz") {
      links.push(C.wtbModesVid, C.maqamHijazArt);
    } else if (id === "hijaz_kar") {
      links.push(C.wtbModesVid, C.maqamHijazFamArt);
    } else if (id === "nahawand") {
      links.push(C.wtbModesVid, C.maqamNahawandArt);
    } else if (id === "whole_tone") {
      links.push(C.wtbWholeToneVid, C.wtbWholeToneArt);
    } else if (id === "octatonic_hw" || id === "octatonic_wh") {
      links.push(C.wtbDimVid, C.wtbDimArt);
    } else if (id.startsWith("bebop_")) {
      links.push(C.wtbBebopVid, C.wtbBebopArt);
    } else if (id === "chromatic") {
      links.push(C.pianoteSpeedVid, C.omtChromaticArt);
    } else if (sc.group === "World, Maqam & Raga") {
      links.push(C.wtbModesVid, C.omtModesArt);
    } else {
      links.push(C.pianoteHandsVid, C.omtCollectionsArt);
    }
    links.push(getIanRingScaleLink(state.scaleAPcs));
  } else if (state.practiceMode === "chord") {
    const id = state.chordAId;
    const ch = getChordMeta(id);
    if (ch.group === "Triads & Suspended") {
      links.push(C.pianoteInversionsVid, C.pianoteInvArt, C.omtTriadsArt);
    } else if (id === "dim7" || id === "m7b5") {
      links.push(C.pianotePassingVid, C.wtbDimArt, C.omtSeventhsArt);
    } else if (ch.group === "Sixth & Seventh") {
      links.push(C.pianoteInversionsVid, C.omtSeventhsArt, C.wtbChordScaleArt);
    } else if (id === "sowhat") {
      links.push(C.wtbSoWhatVid, C.wtbSoWhatArt);
    } else if (id === "rootless_a" || id === "rootless_b") {
      links.push(C.wtbRootlessVid, C.wtbRootlessArt);
    } else if (ch.group === "Altered & Jazz Voicings") {
      links.push(C.wtbUpperVid, C.wtbUpperArt);
    } else {
      links.push(C.wtbChordScaleVid, C.wtbChordScaleArt, C.pianoteInvArt);
    }
  } else if (state.practiceMode === "song") {
    links.push(C.pianoteHandsVid, C.pianoteTechArt, C.pianoteScalesVid);
  } else if (state.practiceMode === "theory") {
    links.push(C.omtModesArt, C.omtTriadsArt, C.pianoteScalesVid);
  } else {
    const id = state.arpId;
    if (id === "alberti") links.push(C.albertiVid, C.pianoteTechArt);
    else if (id === "hanon_1") links.push(C.hanonVid, C.pianoteSpeedVid);
    else if (id === "triad_2oct") links.push(C.pianoteFastArpVid, C.pianoteTechArt);
    else if (id === "diatonic_4ths") links.push(C.wtbQuartalVid, C.nahrePatternsVid);
    else if (id === "diatonic_3rds" || id === "oct_bounce") links.push(C.nahrePatternsVid, C.pianoteSpeedVid);
    else links.push(C.pianoteArpVid, C.pianoteTechArt);
  }
  return links.filter(Boolean);
}

function computeDiatonicChords() {
  const setA = new Set(state.scaleAPcs);
  const meta = getScaleMeta(state.scaleAId);
  const names = meta.useFlats ? NOTE_FLAT : NOTE_SHARP;
  const chords = [];
  const qualities = [
    { suffix: "", ints: [0,4,7] }, { suffix: "m", ints: [0,3,7] },
    { suffix: "dim", ints: [0,3,6] }, { suffix: "aug", ints: [0,4,8] },
    { suffix: "sus4", ints: [0,5,7] }
  ];
  for (const pc of state.scaleAPcs) {
    let found = null;
    for (const q of qualities.slice(0, 4)) {
      if (q.ints.every(iv => setA.has((pc + iv) % 12))) {
        found = { rootPc: pc, name: names[(state.root + pc) % 12] + q.suffix, pcs: q.ints.map(iv => (pc + iv) % 12) };
        break;
      }
    }
    if (!found && qualities[4].ints.every(iv => setA.has((pc + iv) % 12))) {
      found = { rootPc: pc, name: names[(state.root + pc) % 12] + "sus4", pcs: qualities[4].ints.map(iv => (pc + iv) % 12) };
    }
    if (found) chords.push(found);
  }
  return chords;
}

/* ================= LESSON GUIDE & ILLUMINATED PIANO RENDERERS ================= */
function renderInspector() {
  const pcs = getActiveRelPcs();
  const scMeta = getScaleMeta(state.scaleAId);
  const names = scMeta.useFlats ? NOTE_FLAT : NOTE_SHARP;
  const noteList = pcs.map(p => names[(state.root + p) % 12]).join(" – ");
  const badgeEl = document.getElementById("fingeringSourceBadge");
  const histEl  = document.getElementById("historyText");
  let fallbackHistory = "";
  let wikiSlug = "";

  const attrBox = document.getElementById("songAttributionBox");
  if (attrBox) attrBox.style.display = "none";

  if (state.practiceMode === "theory") {
    const drill = getTheoryDrillMeta(state.theoryDrillId);
    fallbackHistory = drill
      ? `${drill.name} (${drill.level} • ${drill.group}). ${drill.desc}`
      : "Interactive sight-reading and music theory practice on the Grand Staff.";
    wikiSlug = drill?.wiki || "Musical_notation";
    badgeEl.className = "source-badge verified";
    badgeEl.textContent = drill ? `𝄞 ${drill.level} • ${drill.group}` : "𝄞 Music Theory";
    document.getElementById("scaleDescription").innerHTML = drill
      ? `<strong style="color:var(--ivory);">${escapeHtml(drill.name)}</strong><br>${escapeHtml(drill.desc)}<br><span style="color:var(--muted);">${(drill.steps || []).length} interactive sight-reading questions • Toggle "Hints" off to quiz yourself!</span>`
      : "Select a Music Theory drill to begin.";
    document.getElementById("rhFingerSeq").textContent = drill?.clef === "bass" ? "—" : "1 – 2 – 3 – 4 – 5";
    document.getElementById("lhFingerSeq").textContent = drill?.clef === "treble" ? "—" : "5 – 4 – 3 – 2 – 1";
    document.getElementById("techniqueTip").textContent = `Theory Tip: ${drill?.tip || "Say the note name and staff line/space aloud before playing each key."}`;
  } else if (state.practiceMode === "song") {
    const piece = getPieceMeta(state.pieceId);
    const evList = Array.isArray(piece?.events) ? piece.events : [];
    const metrics = evList.length ? computePieceMetrics(piece) : computePieceMetrics(piece, piece?.timeSig);
    const rhEv = evList.filter(e => e.hand === "rh");
    const lhEv = evList.filter(e => e.hand === "lh");
    const holdCount = evList.length ? evList.filter(e => (e.dur || 1) >= 1.5).length : (piece?.holdCount || 0);
    const rhSample = rhEv.slice(0, 8).map(e => e.f || "·").join(" – ") || (piece?.scoreUrl && !evList.length ? "Loading…" : "—");
    const lhSample = lhEv.slice(0, 8).map(e => e.f || "·").join(" – ") || (piece?.scoreUrl && !evList.length ? "Loading…" : "—");
    const noteCountLabel = evList.length || piece?.noteCount || 0;
    fallbackHistory = piece
      ? `${piece.name} by ${piece.composer} (${piece.key}, ${piece.timeSig} @ ${piece.bpm} BPM). ${piece.desc} Includes ${holdCount} sustained hold-bar note${holdCount === 1 ? "" : "s"} in Cascade.`
      : "Guided practice piece with sustained Cascade hold bars and LH/RH auto-hand support.";
    wikiSlug = piece?.wiki || piece?.composer?.replace(/\s+/g, "_") || "Piano_repertoire";
    badgeEl.className = "source-badge verified";
    badgeEl.textContent = piece ? `♪ ${piece.level} • ${piece.timeSig} • ${piece.source || piece.group}` : "♪ Practice Piece";
    document.getElementById("scaleDescription").innerHTML = piece
      ? `<strong style="color:var(--ivory);">${escapeHtml(piece.name)}</strong> — ${escapeHtml(piece.composer)}<br>${escapeHtml(piece.desc)}<br><span style="color:var(--muted);">Key: ${escapeHtml(piece.key)} • ${piece.bpm} BPM • ${metrics.bars || "—"} bars • ${noteCountLabel} notes (${holdCount} sustained holds)</span>`
      : "Select a practice piece to begin.";
    if (attrBox && piece) {
      const srcClass = piece.source === "Mutopia" ? "src-mutopia"
        : piece.source === "OpenScore" ? "src-openscore"
        : piece.source === "MuseScore PD" ? "src-musescore"
        : piece.imported || piece.source === "My Imports" ? "src-imports" : "";
      const rangeBadge = metrics.fits49Key
        ? `<span class="lib-range-chip fit-49">49-Key Ready</span>`
        : `<span class="lib-range-chip fit-88">88-Key Concert</span>`;
      const srcLink = piece.sourceUrl
        ? `<a href="${escapeHtml(piece.sourceUrl)}" target="_blank" rel="noopener noreferrer">Source ↗</a>`
        : "";
      attrBox.style.display = "flex";
      attrBox.innerHTML = `<span class="lib-meta-pills"><span class="lib-source-chip ${srcClass}">${escapeHtml(piece.source || "ROLI Classics")}</span>${rangeBadge}<span style="color:var(--muted);">${escapeHtml(piece.license || "Public Domain")}</span></span>${srcLink}`;
    }
    document.getElementById("rhFingerSeq").textContent = rhSample;
    document.getElementById("lhFingerSeq").textContent = lhSample;
    document.getElementById("techniqueTip").textContent = `Practice Tip: ${piece?.tip || "Hold elongated Cascade bars until the gold ring fills, or flow smoothly into the next note."}`;
  } else if (state.practiceMode === "scale") {
    const f = generateScaleFingerings(pcs, state.root);
    fallbackHistory = library.history.scales[state.scaleAId] || "Custom 12-tone pitch-class scale crafted on the interactive circle.";
    wikiSlug = library.wikipedia.scales?.[state.scaleAId] || "Scale_(music)";
    badgeEl.className = `source-badge ${f.tier}`;
    badgeEl.textContent = f.sourceLabel;
    document.getElementById("scaleDescription").innerHTML =
      `<strong style="color:var(--ivory);">${names[state.root]} ${scMeta.name}</strong> — ${scMeta.desc}<br><span style="color:var(--muted);">Notes: ${noteList}</span>`;
    document.getElementById("rhFingerSeq").textContent = f.rh.join(" – ");
    document.getElementById("lhFingerSeq").textContent = f.lh.join(" – ");
    document.getElementById("techniqueTip").textContent = `Technique Tip: ${f.tip}`;
  } else if (state.practiceMode === "chord") {
    const ch = getChordMeta(state.chordAId);
    const rhF = getChordFingerings(ch.intervals.length, "rh", state.inversion);
    const lhF = getChordFingerings(ch.intervals.length, "lh", state.inversion);
    fallbackHistory = library.history.chords[state.chordAId] || ch.desc;
    wikiSlug = library.wikipedia.chords?.[state.chordAId] || "Chord_(music)";
    badgeEl.className = "source-badge verified";
    badgeEl.textContent = "✓ RCM / Alfred Inversion Standard";
    document.getElementById("scaleDescription").innerHTML =
      `<strong style="color:var(--ivory);">${NOTE_SHARP[state.root]}${ch.symbol} (${ch.name})</strong> — ${ch.desc}<br><span style="color:var(--muted);">Notes: ${noteList}</span>`;
    document.getElementById("rhFingerSeq").textContent = rhF.join(" – ");
    document.getElementById("lhFingerSeq").textContent = lhF.join(" – ");
    document.getElementById("techniqueTip").textContent = "Technique Tip: Shape your hand before dropping onto the keys; 1st-inversion triads switch RH to 1–2–5 and 2nd-inversion triads switch LH to 5–2–1 to fit the 4th cleanly.";
  } else {
    const arp = getArpMeta(state.arpId);
    const arpF = getArpFingeringsForKey(arp, pcs, state.root);
    fallbackHistory = library.history.arpeggios[state.arpId] || arp.desc;
    wikiSlug = library.wikipedia.arpeggios?.[state.arpId] || "Arpeggio";
    badgeEl.className = "source-badge verified";
    badgeEl.textContent = arpF.sourceLabel;
    document.getElementById("scaleDescription").innerHTML =
      `<strong style="color:var(--ivory);">${arp.name}</strong> in ${names[state.root]} ${scMeta.name.split(" (")[0]} — ${arp.desc}`;
    document.getElementById("rhFingerSeq").textContent = arpF.rhF.join(" – ");
    document.getElementById("lhFingerSeq").textContent = arpF.lhF.join(" – ");
    document.getElementById("techniqueTip").textContent = `Technique Tip: ${arpF.tip}`;
  }

  hydrateWikipediaBox({
    slug: wikiSlug,
    fallbackText: fallbackHistory,
    textEl: histEl,
    linkEl: document.getElementById("wikiLink"),
    titleEl: document.getElementById("wikiTitle"),
    statusEl: document.getElementById("wikiStatus")
  });

  const songsListEl = document.getElementById("popularSongsList");
  const songsHintEl = document.getElementById("songsContextHint");
  if (songsListEl) {
    let songs = [];
    const rootDisplay = names[state.root];

    if (state.practiceMode === "song") {
      const piece = getPieceMeta(state.pieceId);
      const keyLookup = `scale:${state.scaleAId}:${state.root}`;
      songs = [
        ...(piece ? [{ title: piece.name, artist: piece.composer, note: `${piece.level} • ${piece.key}`, searchQuery: `${piece.name} ${piece.composer} piano sheet music` }] : []),
        ...(library.songs.byKey?.[keyLookup] || library.songs.scales?.[state.scaleAId] || []).slice(0, 4)
      ];
      if (songsHintEl) songsHintEl.textContent = `Repertoire & ${piece?.key || rootDisplay} • Google ↗`;
    } else if (state.practiceMode === "theory") {
      const keyLookup = `scale:${state.scaleAId}:${state.root}`;
      songs = (library.songs.byKey?.[keyLookup] || library.songs.scales?.[state.scaleAId] || []).slice(0, 4);
      if (songsHintEl) songsHintEl.textContent = `Sight-Reading Context • Google ↗`;
    } else {
      const activeId = state.practiceMode === "scale"
        ? state.scaleAId
        : state.practiceMode === "chord"
          ? state.chordAId
          : state.arpId;
      const keyLookup = `${state.practiceMode}:${activeId}:${state.root}`;
      const exactKeySongs = library.songs.byKey?.[keyLookup];
      const fallbackSongs = state.practiceMode === "scale"
        ? (library.songs.scales?.[state.scaleAId] || [])
        : state.practiceMode === "chord"
          ? (library.songs.chords?.[state.chordAId] || [])
          : (library.songs.arpeggios?.[state.arpId] || []);
      songs = (Array.isArray(exactKeySongs) && exactKeySongs.length > 0) ? exactKeySongs : fallbackSongs;

      if (songsHintEl) {
        if (exactKeySongs && exactKeySongs.length > 0) {
          const modeWord = state.practiceMode === "scale"
            ? scMeta.name.split(" (")[0]
            : state.practiceMode === "chord"
              ? getChordMeta(state.chordAId).symbol || "Major"
              : getArpMeta(state.arpId).name;
          songsHintEl.textContent = `In ${rootDisplay} ${modeWord} • Google ↗`;
        } else {
          songsHintEl.textContent = `Examples • Google ↗`;
        }
      }
    }

    songsListEl.innerHTML = "";
    if (songs.length === 0) {
      const li = document.createElement("li");
      li.className = "small-hint";
      li.textContent = "Custom pattern — explore its signature intervals on your ROLI Piano.";
      songsListEl.appendChild(li);
    } else {
      songs.forEach(s => {
        const li = document.createElement("li");
        const query = s.searchQuery || `${s.title}${s.artist ? ` ${s.artist}` : ""} song`;
        const a = document.createElement("a");
        a.className = "song-link";
        a.href = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.title = `Search Google for "${s.title}"`;
        a.textContent = s.title;
        li.appendChild(a);

        if (s.artist) {
          const artist = document.createElement("span");
          artist.className = "song-artist";
          artist.textContent = ` — ${s.artist}`;
          li.appendChild(artist);
        }
        if (s.note) {
          const note = document.createElement("span");
          note.className = "song-note";
          note.textContent = s.note;
          li.appendChild(note);
        }
        songsListEl.appendChild(li);
      });
    }
  }

  const citeRow = document.getElementById("citationRow");
  citeRow.innerHTML = getCitationsForCurrentItem().map(c =>
    `<a class="cite-link ${c.kind}" href="${c.url}" target="_blank" rel="noopener noreferrer">${c.label}</a>`
  ).join("");

  const strip = document.getElementById("intervalStrip");
  strip.innerHTML = "";
  for (let i = 0; i < pcs.length; i++) {
    const next = i < pcs.length - 1 ? pcs[i + 1] : pcs[0] + 12;
    const step = next - pcs[i];
    const chip = document.createElement("span");
    chip.className = "step-chip" + (step >= 3 ? " wide" : step === 1 ? " tight" : "");
    chip.textContent = step === 1 ? "1 (H)" : step === 2 ? "2 (W)" : `${step} st`;
    strip.appendChild(chip);
  }

  if (state.compareOpen) {
    const sA = new Set(pcs), sB = new Set(state.scaleBPcs);
    const shared = pcs.filter(x => sB.has(x)).length;
    const onlyA = pcs.filter(x => !sB.has(x)).map(p => names[(state.root + p) % 12]);
    const onlyB = state.scaleBPcs.filter(x => !sA.has(x)).map(p => names[(state.root + p) % 12]);
    document.getElementById("compareSummary").innerHTML =
      `<strong>${shared} shared</strong> • Only A: ${onlyA.join(",") || "—"} • Only B: ${onlyB.join(",") || "—"}`;
  }

  const chordRow = document.getElementById("chordRow");
  chordRow.innerHTML = "";
  const chords = computeDiatonicChords();
  if (chords.length === 0) {
    chordRow.innerHTML = '<span class="small-hint">No standard triads in this note set.</span>';
  } else {
    chords.forEach(ch => {
      const btn = document.createElement("button");
      btn.className = "chord-chip";
      btn.textContent = ch.name;
      const chordMidis = ch.pcs.map(p => (48 + state.root) + p + (p < ch.rootPc ? 12 : 0));
      btn.addEventListener("mouseenter", () => {
        state.hoverChordPcs = ch.pcs;
        state.hoverChordMidis = new Set(chordMidis);
        renderPlayingState();
        if (document.getElementById("chkFlashLive")?.checked) setHardwareHoverChordNotes(chordMidis);
      });
      btn.addEventListener("mouseleave", () => {
        state.hoverChordPcs = null;
        state.hoverChordMidis = null;
        renderPlayingState();
        if (document.getElementById("chkFlashLive")?.checked) setHardwareHoverChordNotes([]);
      });
      btn.addEventListener("click", () => {
        chordMidis.forEach((midi, idx) => {
          const h = humanizeNote({
            midi,
            chordIndex: idx,
            chordSize: chordMidis.length,
            presetId: state.humanizePreset
          });
          setTimeout(() => triggerTimedNote(midi, Math.round(900 * h.durationScale), h.velocity), h.delayMs);
        });
      });
      chordRow.appendChild(btn);
    });
  }

  updateFirmwareBanner();
}

function buildPianoDOM() {
  const container = document.getElementById("pianoKeys");
  container.innerHTML = "";
  container.dataset.keytheme = state.keyTheme;
  container.style.setProperty("--play-color", state.playColor);

  const geom = getKeyboardKeyGeometry(state.keyCount);
  const { start, count } = geom;
  const whiteNotes = [];
  for (let i = 0; i < count; i++) {
    const midi = start + i;
    if (!BLACK_PCS.has(midi % 12)) whiteNotes.push(midi);
  }

  const relPcs = getActiveRelPcs();
  const scaleSetA = new Set(relPcs.map(p => (p + state.root) % 12));
  const scaleSetB = new Set(state.scaleBPcs.map(p => (p + state.root) % 12));

  const applyKeyStyle = (el, pc) => {
    const glow = getPitchColor(pc);
    el.style.setProperty("--key-glow", glow);
    el.style.setProperty("--key-press", computePressedKeyColor(glow));
    if (pc === state.root) {
      el.classList.add("in-scale", "is-root");
    } else if (scaleSetA.has(pc)) {
      el.classList.add("in-scale");
    }
    if (state.compareOpen && scaleSetB.has(pc)) el.classList.add("in-compare");
  };

  whiteNotes.forEach(midi => {
    const pc = midi % 12;
    const oct = Math.floor(midi / 12) - 1;
    const el = document.createElement("div");
    el.className = "key-white";
    el.dataset.midi = midi;
    applyKeyStyle(el, pc, midi);

    el.innerHTML = `<span class="k-seq"></span><span class="k-finger"></span><span class="k-dot"></span><span class="k-label">${NOTE_SHARP[pc]}${pc === 0 ? oct : ""}</span>`;
    bindVirtualKeyEvents(el, midi);
    container.appendChild(el);
  });

  for (let i = 0; i < count; i++) {
    const midi = start + i;
    const pc = midi % 12;
    if (!BLACK_PCS.has(pc)) continue;
    const keyGeom = geom.byMidi.get(midi);
    if (!keyGeom) continue;
    const el = document.createElement("div");
    el.className = "key-black";
    el.dataset.midi = midi;
    el.style.width = `${keyGeom.widthPct.toFixed(4)}%`;
    el.style.left = `${keyGeom.leftPct.toFixed(4)}%`;
    applyKeyStyle(el, pc, midi);

    el.innerHTML = `<span class="k-seq"></span><span class="k-finger"></span><span class="k-dot"></span><span class="k-label">${NOTE_FLAT[pc]}</span>`;
    bindVirtualKeyEvents(el, midi);
    container.appendChild(el);
  }

  applyKeyFingersAndTarget();
  renderPlayingState();
}

function bindVirtualKeyEvents(el, midi) {
  let isPressed = false;
  const down = e => {
    e.preventDefault();
    if (isPressed) return;
    isPressed = true;
    const vel = humanizeSingleTouch(midi, state.humanizePreset).velocity;
    onUserNoteOn(midi, vel, `mouse_${midi}`);
    sendDawNote(midi, true, vel);
    if (document.getElementById("chkFlashLive")?.checked) sendLiveNoteFlash(midi, true);
  };
  const up = () => {
    if (!isPressed) return;
    isPressed = false;
    const keepVisual = midiArbiter.isNoteHeld(midi) || timedNoteTokens.has(midi);
    onUserNoteOff(midi, `mouse_${midi}`, false, keepVisual);
    sendDawNote(midi, false, 0);
    if (!keepVisual && document.getElementById("chkFlashLive")?.checked) sendLiveNoteFlash(midi, false);
  };
  el.addEventListener("pointerdown", down);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("pointerleave", up);
}

let playingRenderRaf = 0;

function schedulePlayingStateRender() {
  if (typeof requestAnimationFrame !== "function") {
    renderPlayingState();
    return;
  }
  if (playingRenderRaf) return;
  playingRenderRaf = requestAnimationFrame(() => {
    playingRenderRaf = 0;
    renderPlayingState();
  });
}

function renderPlayingState() {
  document.querySelectorAll("#pianoKeys [data-midi]").forEach(el => {
    const m = parseInt(el.dataset.midi, 10);
    el.classList.toggle("active-play", state.playingMidiNotes.has(m));
    el.classList.toggle("chord-preview", Boolean(state.hoverChordMidis && state.hoverChordMidis.has(m)));
  });
  const readout = document.getElementById("activeNotesReadout");
  if (state.playingMidiNotes.size === 0) {
    readout.textContent = "Keys: —";
  } else {
    const list = [...state.playingMidiNotes].sort((a, b) => a - b)
      .map(m => `${NOTE_SHARP[m % 12]}${Math.floor(m / 12) - 1}`);
    readout.textContent = `Keys: ${list.join("  ")}`;
  }
  document.getElementById("liveChordPill").textContent = `Chord: ${detectLiveChord(state.playingMidiNotes)}`;
  setFluidBgActiveNotes(state.playingMidiNotes.size);
  renderCircle();
  renderTonnetz();
  syncSecretStarLive();
  updateTheoryHud();
  if (state.notationView === "staff") {
    // During active Song Demo/Loop, update active printed noteheads in-place (0.05ms, zero SVG rebuild);
    // during manual play, re-render Grand Staff so non-target ghost noteheads also appear cleanly.
    if (isDemoOrSongLoopActive()) {
      syncStaffPlayingHighlight();
    } else {
      renderStaffStage();
    }
  } else if (state.notationView === "steps") {
    syncStepRibbonPlayingState();
  }
}

/* ================= SECRET PATTERN OF MUSIC — SIX-POINTED STAR CONTROLLER ================= */
let starViewZoom = 1;
let starViewPanX = 0;
let starViewPanY = 0;
let starAuditionTimers = [];
let starLastRenderResult = null;

function resolveStarAxisS0() {
  if (state.starAxisMode === "C") return 0;
  if (state.starAxisMode === "Ab") return 8; // G#/D axis (Paper Figs. 4–5)
  if (state.starAxisMode === "root") return ((state.root % 12) + 12) % 12;
  const parsed = parseInt(state.starAxisMode, 10);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 11 ? parsed : ((state.root % 12) + 12) % 12;
}

function syncStarControlsUI() {
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); };
  setVal("selStarMode", state.starMode);
  setVal("selStarMiniMode", state.starMode);
  setVal("selStarAxis", state.starAxisMode);
  setVal("selStarLabel", state.starLabelMode);
  setVal("rngStarRings", state.starRings);
  const rv = document.getElementById("starRingsVal");
  if (rv) rv.textContent = String(state.starRings);

  const mir = Boolean(state.starMirror);
  for (const id of ["btnStarMirror", "btnStarMiniMirror"]) {
    const b = document.getElementById(id);
    if (b) {
      b.classList.toggle("active", mir);
      b.setAttribute("aria-pressed", mir ? "true" : "false");
    }
  }
  const chainBtn = document.getElementById("btnStarChainDir");
  if (chainBtn) {
    chainBtn.style.display = state.starMode === "chained" ? "" : "none";
    chainBtn.textContent = state.starChainDir === "flats" ? "♭ Flats" : "♯ Sharps";
  }
}

function stopStarAudition() {
  starAuditionTimers.forEach(t => clearTimeout(t));
  starAuditionTimers = [];
  const btn = document.getElementById("btnStarPlay");
  if (btn) btn.textContent = "▶ Play";
}

function auditionStarCell(cell, midi) {
  if (!Number.isFinite(midi)) return;
  const noteName = `${NOTE_SHARP[cell.pc]}${Math.floor(midi / 12) - 1}`;
  triggerTimedNote(midi, 480, 0.78, true);
  if (state.starMode === "rays" && cell.ray >= 0) {
    state.starSelectedRay = cell.ray;
    const seq = MOTHER_SEQUENCES[cell.ray];
    renderSecretStarViews();
    if (seq) showToast(`Ray ${seq.ray}: ${seq.name} (${seq.stepLabel} st/ring) — ${noteName}`);
  }
}

function playStarAudition() {
  if (starAuditionTimers.length > 0) {
    stopStarAudition();
    return;
  }
  const btn = document.getElementById("btnStarPlay");
  const res = starLastRenderResult;
  if (!res || !res.star) return;

  const scheduleNotes = (seqSteps, stepMs = 240) => {
    if (btn) btn.textContent = "■ Stop";
    seqSteps.forEach((group, idx) => {
      const midis = Array.isArray(group) ? group : [group];
      const t = setTimeout(() => {
        midis.forEach(m => triggerTimedNote(m, Math.max(240, stepMs * 1.15), 0.76, true));
      }, idx * stepMs);
      starAuditionTimers.push(t);
    });
    starAuditionTimers.push(setTimeout(() => stopStarAudition(), seqSteps.length * stepMs + 360));
  };

  if (state.starMode === "rays") {
    const ray = state.starSelectedRay >= 0 ? state.starSelectedRay : 7; // Default to Fifths ray
    const cells = getMotherRayCells(res.star, ray);
    const seq = MOTHER_SEQUENCES[ray];
    if (cells.length) {
      showToast(`Playing Mother Sequence Ray ${ray}: ${seq?.name || ""}`);
      scheduleNotes(cells.map(c => starCellToMidi(c)), 260);
    }
  } else if (state.starMode === "triads" && res.triadPairs?.length) {
    const majors = res.triadPairs.filter(t => t.quality === "major").slice(0, 6);
    const minors = res.triadPairs.filter(t => t.quality === "minor").slice(0, 6);
    const ordered = [...majors, ...minors];
    showToast("Playing Major Triads (5ths ray) → Minor Mirror Triads (4ths ray)");
    scheduleNotes(ordered.map(t => t.cells.map(c => 48 + c.pc)), 460);
  } else if (state.starMode === "harmony" && res.harmonyShapes?.length) {
    showToast("Playing Harmony Zone Shapes: Major Elbow · Minor Elbow · Dim7 · Aug");
    scheduleNotes(res.harmonyShapes.map(sh => sh.cells.map((c, idx) => 48 + c.pc + (idx >= 2 ? 12 : 0))), 560);
  } else if (state.starMode === "chained" && res.chainedScales?.length) {
    const steps = [];
    for (const sc of res.chainedScales) {
      const baseOct = 48;
      let prev = baseOct + sc.cells[0].pc;
      sc.cells.forEach((c, idx) => {
        let m = baseOct + c.pc;
        while (idx > 0 && m <= prev) m += 12;
        prev = m;
        steps.push([m]);
      });
    }
    showToast(`Playing ${res.chainedScales.length} Chained Major Scales (${state.starChainDir === "flats" ? "Order of Flats" : "Order of Sharps"})`);
    scheduleNotes(steps, 190);
  } else {
    // Live Scale & Notes mode: play active scale ascending from current root
    const pcs = getActiveRelPcs();
    const notes = [...pcs.map(p => 60 + ((state.root + p) % 12)), 72 + (state.root % 12)].sort((a, b) => a - b);
    scheduleNotes(notes.map(m => [m]), 210);
  }
}

function updateStarLegend(res) {
  const legendEl = document.getElementById("starLegend");
  const miniCap = document.getElementById("starMiniCaption");
  const s0 = resolveStarAxisS0();
  const useFlats = [1, 3, 5, 8, 10].includes(state.root);
  const names = useFlats ? NOTE_FLAT : NOTE_SHARP;
  const axisLabel = `${names[s0]} / ${names[(s0 + 6) % 12]}`;

  if (miniCap) {
    const modeShort = {
      live: `Axis ${axisLabel} • Click hex to play`,
      rays: `12 Mother Rays • Gold=Tips · Blue=Joints`,
      triads: `Gold=Majors (5ths) · Blue=Minors (4ths)`,
      harmony: `Harmony Zone (r=4..5) • Fixed Chord Shapes`,
      chained: `Chained 8-Cell Scales • Shared Tetrachords`
    }[state.starMode] || "6-Pointed Chromatic Star";
    miniCap.textContent = modeShort;
  }

  if (!legendEl) return;
  const chip = (color, text) => `<span class="star-legend-item"><span class="star-legend-swatch" style="background:${color}"></span>${escapeHtml(text)}</span>`;

  if (state.starMode === "rays") {
    legendEl.innerHTML = chip("#fbbf24", "Odd Rays → Star Tips (+1,+3,+5,+7,+9,+11)")
      + chip("#38bdf8", "Even Rays → Inner Joints (0,+2,+4,+6,+8,+10)")
      + chip("#94a3b8", `Axis ${axisLabel} · Click any ray to play`);
  } else if (state.starMode === "triads") {
    legendEl.innerHTML = chip("#fbbf24", "Major Triads across 5ths Ray (Sharps)")
      + chip("#38bdf8", "Minor Triads across 4ths Ray (Flats)")
      + chip("#c084fc", `Mirror Axis ${axisLabel}`);
  } else if (state.starMode === "harmony") {
    legendEl.innerHTML = chip("#38bdf8", "Major Elbow")
      + chip("#fb7185", "Minor Reversed Elbow")
      + chip("#c084fc", "Dim7 Line")
      + chip("#34d399", "Aug Line");
  } else if (state.starMode === "chained") {
    const scales = res?.chainedScales || [];
    legendEl.innerHTML = scales.map(sc => chip(sc.color.solid, `${names[sc.rootPc]} Major`)).join("")
      + chip("#ffffff", "Half-colored = 4-note shared tetrachord");
  } else {
    legendEl.innerHTML = chip(state.rootColor || "#ff5a36", `Root (${names[state.root]})`)
      + chip(state.scaleColor || "#2ed573", "Active Scale / Chord")
      + chip("#ffffff", "Next Target")
      + (state.starMirror ? chip("#c084fc", `Mirror (2s₀−p around ${axisLabel})`) : "");
  }
}

function renderSecretStarViews() {
  const s0 = resolveStarAxisS0();
  const useFlats = [1, 3, 5, 8, 10].includes(state.root);
  const scalePcs = getActiveRelPcs();
  const curStep = state.tutorSteps[state.tutorIdx];
  const targetMidis = new Set(curStep && Array.isArray(curStep.notes) ? curStep.notes : []);

  const commonOpts = {
    s0,
    mode: state.starMode,
    root: state.root,
    scalePcs,
    playingMidis: state.playingMidiNotes,
    targetMidis,
    mirror: Boolean(state.starMirror),
    chainDir: state.starChainDir,
    labelMode: state.starLabelMode,
    useFlats,
    keyTheme: state.keyTheme,
    selectedRay: state.starSelectedRay,
    onCellClick: auditionStarCell,
    onRayClick: ray => {
      state.starSelectedRay = ray;
      renderSecretStarViews();
      stopStarAudition();
      playStarAudition();
    }
  };

  // 1. Full-stage Star Lab SVG (when active)
  const fullSvg = document.getElementById("starSvg");
  let fullResult = null;
  if (fullSvg && state.notationView === "star") {
    fullResult = renderSecretStar(fullSvg, {
      ...commonOpts,
      rings: state.starRings,
      compact: false,
      zoom: starViewZoom,
      panX: starViewPanX,
      panY: starViewPanY
    });
  }

  // 2. Left Sidebar Compact Star SVG (when sidebar and panel are expanded)
  const miniSvg = document.getElementById("starMiniSvg");
  let miniResult = null;
  if (miniSvg && !state.circleCollapsed && !vizCollapseState.star) {
    miniResult = renderSecretStar(miniSvg, {
      ...commonOpts,
      rings: Math.min(4, Math.max(2, state.starRings)),
      compact: true,
      zoom: 1,
      panX: 0,
      panY: 0
    });
  }

  starLastRenderResult = fullResult || miniResult;
  updateStarLegend(starLastRenderResult);
}

function syncSecretStarLive() {
  const fullSvg = document.getElementById("starSvg");
  if (fullSvg && state.notationView === "star") {
    syncSecretStarPlaying(fullSvg, state.playingMidiNotes, { mirror: Boolean(state.starMirror) });
  }
  const miniSvg = document.getElementById("starMiniSvg");
  if (miniSvg && !state.circleCollapsed && !vizCollapseState.star) {
    syncSecretStarPlaying(miniSvg, state.playingMidiNotes, { mirror: Boolean(state.starMirror) });
  }
}

function initStarZoomPan() {
  const wrap = document.getElementById("starCanvasWrap");
  if (!wrap) return;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  wrap.addEventListener("wheel", e => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    starViewZoom = Math.max(0.6, Math.min(3.6, starViewZoom * factor));
    renderSecretStarViews();
  }, { passive: false });

  wrap.addEventListener("pointerdown", e => {
    if (e.target.closest?.(".star-cell, .star-ray-label")) return;
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    wrap.classList.add("is-panning");
    wrap.setPointerCapture?.(e.pointerId);
  });
  wrap.addEventListener("pointermove", e => {
    if (!dragging) return;
    starViewPanX += (e.clientX - lastX) * 0.65;
    starViewPanY += (e.clientY - lastY) * 0.65;
    lastX = e.clientX;
    lastY = e.clientY;
    renderSecretStarViews();
  });
  const endDrag = () => {
    dragging = false;
    wrap.classList.remove("is-panning");
  };
  wrap.addEventListener("pointerup", endDrag);
  wrap.addEventListener("pointercancel", endDrag);
}

/* ================= BROWSE & PROGRESS VIEWS ================= */
const INTERVAL_DEGREE_LABEL = {
  0: "1", 1: "♭2", 2: "2", 3: "♭3", 4: "3", 5: "4", 6: "♭5", 7: "5",
  8: "♭6", 9: "6", 10: "♭7", 11: "7",
  12: "8", 13: "♭9", 14: "9", 15: "♯9", 16: "3", 17: "11", 18: "♯11",
  19: "5", 20: "♭13", 21: "13"
};

let libAuditionTimers = [];
let libAuditionBtn = null;

function stopLibraryAudition() {
  libAuditionTimers.forEach(t => clearTimeout(t));
  libAuditionTimers = [];
  if (libAuditionBtn) {
    libAuditionBtn.classList.remove("playing");
    libAuditionBtn.setAttribute("aria-label", "Preview sound");
    libAuditionBtn = null;
  }
}

function auditionLibraryItem(type, item, btnEl) {
  const wasSame = libAuditionBtn === btnEl;
  stopLibraryAudition();
  if (wasSame) return;

  libAuditionBtn = btnEl;
  btnEl.classList.add("playing");
  btnEl.setAttribute("aria-label", "Stop preview");

  if (type === "theory" && Array.isArray(item.steps) && item.steps.length) {
    const previewSteps = item.steps.slice(0, 6);
    const stepMs = 240;
    previewSteps.forEach((st, idx) => {
      const notes = Array.isArray(st.notes) ? st.notes : [];
      notes.forEach((m, i) => {
        const h = humanizeNote({ midi: m, chordIndex: i, chordSize: notes.length, presetId: state.humanizePreset });
        const t = setTimeout(() => triggerTimedNote(m, 320, h.velocity, true), idx * stepMs + h.delayMs);
        libAuditionTimers.push(t);
      });
    });
    libAuditionTimers.push(setTimeout(() => {
      if (libAuditionBtn === btnEl) stopLibraryAudition();
    }, previewSteps.length * stepMs + 340));
    return;
  }

  if (type === "song") {
    const playSongPreview = loadedEvents => {
      if (libAuditionBtn !== btnEl) return;
      if (!Array.isArray(loadedEvents) || !loadedEvents.length) {
        stopLibraryAudition();
        return;
      }
      const beatMs = 60000 / Math.max(40, item.bpm || 92);
      const previewEvents = loadedEvents.filter(ev => (ev.beat || 0) < 8);
      const beatsPerBar = parseInt(String(item.timeSig || "4/4").split("/")[0], 10) || 4;
      let maxEndMs = 0;
      previewEvents.forEach((ev, idx) => {
        const h = humanizeNote({
          midi: ev.midi,
          stepIndex: idx,
          totalSteps: previewEvents.length,
          beatInBar: (ev.beat || 0) % beatsPerBar,
          beatsPerBar,
          hand: ev.hand || (ev.midi < 60 ? "lh" : "rh"),
          presetId: state.humanizePreset
        });
        const startMs = Math.max(0, Math.round((ev.beat || 0) * beatMs + h.delayMs));
        const durMs = Math.max(150, Math.round((ev.dur || 1) * beatMs * 0.9 * h.durationScale));
        maxEndMs = Math.max(maxEndMs, startMs + durMs);
        const t = setTimeout(() => triggerTimedNote(ev.midi, durMs, h.velocity, true), startMs);
        libAuditionTimers.push(t);
      });
      libAuditionTimers.push(setTimeout(() => {
        if (libAuditionBtn === btnEl) stopLibraryAudition();
      }, maxEndMs + 120));
    };

    if (Array.isArray(item.events) && item.events.length) {
      playSongPreview(item.events);
    } else if (item.scoreUrl) {
      ensurePieceEventsLoaded(item)
        .then(ev => playSongPreview(ev))
        .catch(err => {
          console.warn("Audition load failed:", err);
          if (libAuditionBtn === btnEl) stopLibraryAudition();
          showToast(`Could not load ${item.name}`);
        });
    } else {
      stopLibraryAudition();
    }
    return;
  }

  const base = 60 + state.root;
  let notes = [];
  let stepMs = 135;
  let durMs = 230;

  if (type === "scale") {
    notes = [...item.pcs, 12].map(p => base + p);
    stepMs = item.pcs.length >= 10 ? 95 : 135;
    durMs = 220;
  } else if (type === "chord") {
    notes = item.intervals.map(iv => base + iv);
    stepMs = 42;
    durMs = 900;
  } else {
    const refPcs = state.scaleAPcs && state.scaleAPcs.length ? state.scaleAPcs : [0, 2, 4, 5, 7, 9, 11];
    notes = item.degrees.slice(0, 12).map(d => scaleDegreeToMidi(refPcs, state.root, d, 60));
    stepMs = 145;
    durMs = 230;
  }

  notes.forEach((midi, idx) => {
    const h = humanizeNote({
      midi,
      stepIndex: idx,
      totalSteps: notes.length,
      beatInBar: idx % 4,
      beatsPerBar: 4,
      chordIndex: type === "chord" ? idx : 0,
      chordSize: type === "chord" ? notes.length : 1,
      isCadence: idx === notes.length - 1,
      presetId: state.humanizePreset
    });
    const onsetMs = Math.max(0, Math.round(idx * stepMs + h.delayMs));
    const t = setTimeout(() => triggerTimedNote(midi, Math.round(durMs * h.durationScale), h.velocity, true), onsetMs);
    libAuditionTimers.push(t);
  });

  const totalMs = Math.max(0, notes.length - 1) * stepMs + durMs + 120;
  libAuditionTimers.push(setTimeout(() => {
    if (libAuditionBtn === btnEl) stopLibraryAudition();
  }, totalMs));
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildPcStripHtml(pcSet, rootPc, noteTooltip) {
  let bars = "";
  for (let i = 0; i < 12; i++) {
    const cls = ["pc-bar"];
    if (BLACK_PCS.has(i)) cls.push("blk");
    if (pcSet.has(i)) cls.push("on");
    if (i === rootPc && pcSet.has(i)) cls.push("root");
    bars += `<span class="${cls.join(" ")}"></span>`;
  }
  return `<span class="pc-strip" title="${escapeHtml(noteTooltip)}" aria-hidden="true">${bars}</span>`;
}

function buildLibrarySignatureHtml(type, it) {
  if (type === "theory") {
    const clefLabel = it.clef === "bass" ? "𝄢 Bass Clef" : it.clef === "grand" ? "𝄞𝄢 Grand Staff" : "𝄞 Treble Clef";
    return `<span class="lib-formula">${escapeHtml(clefLabel)} · ${escapeHtml(it.level || "Foundations")}</span><span class="lib-steps-meta">${(it.steps || []).length} prompts</span>`;
  }
  if (type === "song") {
    const metrics = (Array.isArray(it.events) && it.events.length)
      ? computePieceMetrics(it)
      : computePieceMetrics(it, it.timeSig);
    const barsTxt = metrics.bars ? `${metrics.bars} bars` : "";
    const holdTxt = metrics.holdCount ? `${metrics.holdCount} holds` : "";
    const metaRight = [it.level || "Practice", barsTxt, holdTxt].filter(Boolean).join(" · ");
    return `<span class="lib-formula">${escapeHtml(it.key || "C Major")} · ${escapeHtml(it.timeSig || "4/4")} · ${it.bpm || 90} BPM</span><span class="lib-steps-meta">${escapeHtml(metaRight)}</span>`;
  }
  if (type === "scale") {
    const pcSet = new Set(it.pcs.map(p => ((p % 12) + 12) % 12));
    const notesTip = it.pcs.map(p => NOTE_SHARP[(state.root + p) % 12]).join(" · ");
    const formula = it.pcs.length > 9
      ? `${it.pcs.length} semitones`
      : it.pcs.map(p => INTERVAL_DEGREE_LABEL[p] ?? String(p)).join(" ");
    return `${buildPcStripHtml(pcSet, 0, notesTip)}<span class="lib-formula">${escapeHtml(formula)}</span>`;
  }
  if (type === "chord") {
    const pcSet = new Set(it.intervals.map(iv => ((iv % 12) + 12) % 12));
    const rootPc = it.intervals.includes(0) ? 0 : -1;
    const notesTip = it.intervals.map(iv => NOTE_SHARP[(state.root + iv) % 12]).join(" · ");
    const formula = it.intervals.map(iv => INTERVAL_DEGREE_LABEL[iv] ?? INTERVAL_DEGREE_LABEL[((iv % 12) + 12) % 12]).join(" ");
    return `${buildPcStripHtml(pcSet, rootPc, notesTip)}<span class="lib-formula">${escapeHtml(formula)}</span>`;
  }
  const degPreview = it.degrees.slice(0, 8).map(d => d + 1).join(" · ") + (it.degrees.length > 8 ? " …" : "");
  return `<span class="lib-formula">${escapeHtml(degPreview)}</span><span class="lib-steps-meta">${it.degrees.length} steps</span>`;
}

function getSourceChipClass(src, imported) {
  if (imported || src === "My Imports") return "src-imports";
  if (src === "Mutopia") return "src-mutopia";
  if (src === "OpenScore") return "src-openscore";
  if (src === "MuseScore PD") return "src-musescore";
  if (src === "FreeMidi") return "src-freemidi";
  if (src === "BitMidi") return "src-bitmidi";
  if (src === "Downloads Inbox") return "src-inbox";
  return "";
}

function matchesLevelFilter(itemLevel, filterLevel) {
  if (!filterLevel || filterLevel === "All") return true;
  const lv = String(itemLevel || "").toLowerCase();
  const fl = String(filterLevel).toLowerCase();
  if (fl === "beginner") return lv.includes("beginner");
  if (fl === "intermediate") return lv.includes("intermediate");
  if (fl === "advanced") return lv === "advanced";
  if (fl === "virtuoso") return lv === "virtuoso";
  return lv === fl;
}

function renderLibrary({ skipOnlineRefresh = false } = {}) {
  stopLibraryAudition();
  document.getElementById("cntScales").textContent = library.scales.length;
  document.getElementById("cntChords").textContent = library.chords.length;
  document.getElementById("cntArps").textContent   = library.arpeggios.length;
  const cntSongsEl = document.getElementById("cntSongs");
  if (cntSongsEl) cntSongsEl.textContent = library.pieces.length;
  const cntTheoryEl = document.getElementById("cntTheory");
  if (cntTheoryEl) cntTheoryEl.textContent = library.theoryDrills.length;

  const songFilterBar = document.getElementById("songFilterBar");
  if (songFilterBar) songFilterBar.style.display = state.libType === "song" ? "" : "none";

  const items = state.libType === "scale"
    ? library.scales
    : state.libType === "chord"
      ? library.chords
      : state.libType === "song"
        ? library.pieces
        : state.libType === "theory"
          ? library.theoryDrills
          : library.arpeggios;
  const histBucket = state.libType === "scale"
    ? library.history.scales
    : state.libType === "chord"
      ? library.history.chords
      : (state.libType === "song" || state.libType === "theory")
        ? {}
        : library.history.arpeggios;
  const typeNoun = state.libType === "scale"
    ? "scales"
    : state.libType === "chord"
      ? "chords"
      : state.libType === "song"
        ? "songs & pieces"
        : state.libType === "theory"
          ? "theory drills"
          : "arpeggios";

  const cats = ["All", ...new Set(items.map(x => x.group))];
  if (!cats.includes(state.libCat)) state.libCat = "All";

  const catWrap = document.getElementById("libCatChips");
  catWrap.innerHTML = "";
  cats.forEach(c => {
    const b = document.createElement("button");
    b.className = "cat-chip" + (c === state.libCat ? " active" : "");
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", c === state.libCat ? "true" : "false");
    b.textContent = c;
    b.addEventListener("click", () => { state.libCat = c; renderLibrary({ skipOnlineRefresh: true }); });
    catWrap.appendChild(b);
  });

  const q = state.libQuery.trim().toLowerCase();
  const filtered = items.filter(it => {
    if (state.libCat !== "All" && it.group !== state.libCat) return false;
    if (state.libType === "song") {
      if (!matchesLevelFilter(it.level, state.libLevel)) return false;
      const itemSource = it.imported ? "My Imports" : (it.source || "ROLI Classics");
      if (state.libSource !== "All" && itemSource !== state.libSource) return false;
      if (state.libFits49) {
        const fits = it.fits49Key !== undefined ? Boolean(it.fits49Key) : computePieceMetrics(it).fits49Key;
        if (!fits) return false;
      }
    }
    if (!q) return true;
    const h = histBucket[it.id] || "";
    return (it.name + " " + it.group + " " + (it.composer || "") + " " + (it.source || "") + " " + (it.license || "") + " " + (it.level || "") + " " + (it.key || "") + " " + (it.desc || "") + " " + (it.symbol || "") + " " + h).toLowerCase().includes(q);
  });

  const countEl = document.getElementById("libResultCount");
  if (countEl) {
    countEl.textContent = filtered.length === items.length
      ? `${items.length} ${typeNoun}`
      : `${filtered.length} of ${items.length} ${typeNoun}`;
  }

  const dir = document.getElementById("libGrid");
  dir.innerHTML = "";

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "lib-empty";
    const trimmedQ = state.libQuery.trim();
    const onlineJumpBtn = (state.libType !== "song" && trimmedQ.length >= 2)
      ? `<button type="button" class="btn-ivory btn-sm" id="btnJumpOnlineSongs">Search Online Songs for "${escapeHtml(trimmedQ)}" →</button>`
      : "";
    empty.innerHTML = `
      <p>No local ${typeNoun} match the current filter${trimmedQ ? ` "${escapeHtml(trimmedQ)}"` : ""}.</p>
      <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
        ${onlineJumpBtn}
        <button type="button" class="btn-subtle btn-sm" id="btnClearLibFilter">Clear filters</button>
      </div>
    `;
    dir.appendChild(empty);
    const jumpBtn = empty.querySelector("#btnJumpOnlineSongs");
    if (jumpBtn) {
      jumpBtn.addEventListener("click", () => {
        state.libType = "song";
        state.libCat = "All";
        state.libLevel = "All";
        state.libSource = "All";
        state.libFits49 = false;
        state.libOnlineEnabled = true;
        document.querySelectorAll("#libTypeSeg .seg-btn").forEach(x => x.classList.toggle("active", x.dataset.lib === "song"));
        syncSongFilterButtons();
        renderLibrary();
      });
    }
    const clearBtn = empty.querySelector("#btnClearLibFilter");
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        state.libQuery = "";
        state.libCat = "All";
        state.libLevel = "All";
        state.libSource = "All";
        state.libFits49 = false;
        const inp = document.getElementById("inpLibSearch");
        if (inp) inp.value = "";
        syncSongFilterButtons();
        renderLibrary();
      });
    }
    if (!skipOnlineRefresh) scheduleOnlineSearch();
    else renderOnlineSearchPanel();
    return;
  }

  const grouped = new Map();
  filtered.forEach(it => {
    if (!grouped.has(it.group)) grouped.set(it.group, []);
    grouped.get(it.group).push(it);
  });

  const playSvg = `<svg viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M2.5 1.75L10.5 6L2.5 10.25V1.75Z"/></svg>`;

  grouped.forEach((groupItems, groupName) => {
    const section = document.createElement("section");
    section.className = "lib-group";

    const head = document.createElement("div");
    head.className = "lib-group-head";
    head.innerHTML = `<h3 class="lib-group-title">${escapeHtml(groupName)}</h3><span class="lib-group-count">${groupItems.length}</span>`;
    section.appendChild(head);

    const list = document.createElement("div");
    list.className = "lib-list";

    groupItems.forEach(it => {
      const row = document.createElement("div");
      const isSel = (state.libType === "scale" && state.scaleAId === it.id && state.practiceMode === "scale")
                 || (state.libType === "chord" && state.chordAId === it.id && state.practiceMode === "chord")
                 || (state.libType === "arpeggio" && state.arpId === it.id && state.practiceMode === "arpeggio")
                 || (state.libType === "song" && state.pieceId === it.id && state.practiceMode === "song")
                 || (state.libType === "theory" && state.theoryDrillId === it.id && state.practiceMode === "theory");
      row.className = "lib-row" + (isSel ? " selected" : "");
      row.dataset.itemId = it.id;
      row.setAttribute("role", "button");
      row.setAttribute("tabindex", "0");

      const libBadgeRoot = isKeyedBadgeType(state.libType) ? state.root : null;
      const badgeStats = getProgressStatsForItem(state.progress, state.libType, it.id, libBadgeRoot);
      const totalForItem = badgeStats.totalReps;
      const libKeyPrefix = libBadgeRoot !== null ? `${formatBadgeKeyName(libBadgeRoot, Boolean(it.useFlats))} ` : "";
      const miniBadgeHtml = badgeStats.earned
        ? `<span class="lib-mini-badge" title="${escapeHtml(`${libKeyPrefix}${it.name} — ${badgeStats.earned.label} ${badgeStats.earned.title} (${totalForItem}× reps)`)}">${renderBadgeSvg(state.libType, it, badgeStats.earned, 26)}</span>`
        : "";

      const chordSymHtml = state.libType === "chord"
        ? `<span class="lib-row-symbol">${escapeHtml(NOTE_SHARP[state.root] + (it.symbol || ""))}</span>`
        : state.libType === "song" && it.composer
          ? `<span class="lib-row-symbol">${escapeHtml(it.composer)}</span>`
          : state.libType === "theory" && it.level
            ? `<span class="lib-row-symbol">${escapeHtml(it.level)}</span>`
            : "";

      let songPillsHtml = "";
      if (state.libType === "song") {
        const src = it.imported ? "My Imports" : (it.source || "ROLI Classics");
        const srcCls = getSourceChipClass(src, it.imported);
        const fits49 = it.fits49Key !== undefined ? Boolean(it.fits49Key) : computePieceMetrics(it).fits49Key;
        songPillsHtml = `<span class="lib-meta-pills"><span class="lib-source-chip ${srcCls}">${escapeHtml(src)}</span><span class="lib-range-chip ${fits49 ? "fit-49" : "fit-88"}">${fits49 ? "49-Key" : "88-Key"}</span></span>`;
      }
      const activeTagHtml = isSel ? `<span class="lib-row-active-tag">Active</span>` : "";

      const histText = histBucket[it.id] || "";
      const primaryText = `${it.name} ${it.group} ${it.composer || ""} ${it.source || ""} ${it.desc || ""} ${it.symbol || ""}`.toLowerCase();
      const histMatchHtml = (q && !primaryText.includes(q) && histText.toLowerCase().includes(q))
        ? `<div class="lib-row-match">${escapeHtml(histText)}</div>`
        : "";

      const practicedHtml = totalForItem > 0
        ? `<span class="lib-practiced${totalForItem >= 5 ? " mastered" : ""}" title="Completed ${totalForItem}×">${totalForItem}×</span>`
        : "";
      const deleteHtml = (state.libType === "song" && it.imported)
        ? `<button type="button" class="lib-delete-btn" data-del-id="${escapeHtml(it.id)}" title="Delete imported song" aria-label="Delete imported song">✕</button>`
        : "";

      const previewTitle = (state.libType === "song" || state.libType === "theory")
        ? `Preview ${it.name}`
        : `Preview in ${NOTE_SHARP[state.root]}`;

      row.innerHTML = `
        <div class="lib-row-main">
          <div class="lib-row-title-line">
            ${miniBadgeHtml}
            <span class="lib-row-name">${escapeHtml(it.name)}</span>
            ${chordSymHtml}
            ${songPillsHtml}
            ${activeTagHtml}
          </div>
          <div class="lib-row-desc">${escapeHtml(it.desc || "")}</div>
          ${histMatchHtml}
        </div>
        <div class="lib-row-sig">
          ${buildLibrarySignatureHtml(state.libType, it)}
        </div>
        <div class="lib-row-actions">
          ${practicedHtml}
          ${deleteHtml}
          <button type="button" class="lib-audition-btn" title="${escapeHtml(previewTitle)}" aria-label="Preview sound">${playSvg}</button>
          <span class="lib-row-arrow" aria-hidden="true">→</span>
        </div>
      `;

      const delBtn = row.querySelector(".lib-delete-btn");
      if (delBtn) {
        delBtn.addEventListener("click", e => {
          e.stopPropagation();
          removeUserImportedSong(it.id, it.name);
        });
      }

      const auditionBtn = row.querySelector(".lib-audition-btn");
      if (auditionBtn) {
        auditionBtn.addEventListener("click", e => {
          e.stopPropagation();
          auditionLibraryItem(state.libType, it, auditionBtn);
        });
      }

      const openItem = () => {
        stopLibraryAudition();
        openPracticeForCatalogItem(state.libType, it.id);
        switchView("practice");
        showToast(`Loaded: ${it.name}`);
      };

      row.addEventListener("click", openItem);
      row.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openItem();
        }
      });

      list.appendChild(row);
    });

    section.appendChild(list);
    dir.appendChild(section);
  });

  if (!skipOnlineRefresh) scheduleOnlineSearch();
  else renderOnlineSearchPanel();
}

function syncSongFilterButtons() {
  document.querySelectorAll("#libLevelSeg .seg-btn").forEach(x =>
    x.classList.toggle("active", x.dataset.level === state.libLevel)
  );
  document.querySelectorAll("#libSourceSeg .seg-btn").forEach(x =>
    x.classList.toggle("active", x.dataset.source === state.libSource)
  );
  const f49 = document.getElementById("btnLibFits49");
  if (f49) {
    f49.classList.toggle("active", Boolean(state.libFits49));
    f49.setAttribute("aria-pressed", state.libFits49 ? "true" : "false");
  }
  const onl = document.getElementById("btnLibOnlineToggle");
  if (onl) {
    onl.classList.toggle("active", Boolean(state.libOnlineEnabled));
    onl.setAttribute("aria-pressed", state.libOnlineEnabled ? "true" : "false");
  }
}

async function persistUserImportedPiece(piece) {
  const existingBaseIds = new Set(library.pieces.filter(p => !p.imported).map(p => p.id));
  if (existingBaseIds.has(piece.id)) piece.id = `${piece.id}_${Date.now()}`;
  const lsRes = upsertImportedPiece(piece);
  let diskRes = { ok: false, skipped: true };
  if (state.localRouterConnected) {
    diskRes = await saveRouterUserSong(piece);
    if (diskRes.ok) piece.diskPersisted = true;
  }
  library.pieces = [...library.pieces.filter(p => p.id !== piece.id), piece];
  return { ok: lsRes.ok || diskRes.ok, savedToDisk: diskRes.ok, savedToBrowser: lsRes.ok };
}

function removeUserImportedSong(id, name = "Imported song") {
  deleteImportedPiece(id);
  if (state.localRouterConnected) {
    deleteRouterUserSong(id).catch(() => {});
  }
  library.pieces = library.pieces.filter(p => p.id !== id);
  if (state.pieceId === id && library.pieces[0]) {
    state.pieceId = library.pieces[0].id;
  }
  populateSelectors();
  renderLibrary({ skipOnlineRefresh: true });
  renderBadgeCase();
  if (state.practiceMode === "song") renderAll(false);
  showToast(`Deleted: ${name}`);
}

/* ==================== LIVE ONLINE OPEN-LIBRARY SEARCH & DOWNLOADS INBOX ==================== */

const onlineSearchState = {
  query: "",
  loading: false,
  groups: [],
  totalCount: 0,
  errors: [],
  inboxItems: [],
  inboxLoading: false,
  addingIds: new Set()
};
let onlineSearchTimer = null;
let onlineSearchAbort = null;
let onlineSearchSeq = 0;

function updateFreeMidiBookmarklet() {
  const link = document.getElementById("btnFreeMidiBookmarklet");
  if (!link) return;
  const base = `${window.location.origin}${window.location.pathname}`;
  const js = `javascript:(function(){var u=location.href;if(!/freemidi\\.org\\/(download3?-\\d+|getter-\\d+|artist-\\d+)/i.test(u)){alert('Open a freemidi.org song or artist page first!');return;}window.open(${JSON.stringify(base + "?importUrl=")}+encodeURIComponent(u),'_blank');})();`;
  link.setAttribute("href", js);
}

function updateRouterStatusUI() {
  const pill = document.getElementById("onlineRouterStatus");
  if (!pill) return;
  if (state.localRouterConnected) {
    pill.textContent = "Router: Connected";
    pill.classList.add("connected");
    pill.title = `Connected to local Dhwani Studio Server. FreeMidi.org Live Search & Direct URL Import, Mutopia Live Search, Downloads Inbox (${state.localRouterInboxDir || "~/Downloads"}), and local disk song storage are active.`;
  } else {
    pill.textContent = "Direct Mode";
    pill.classList.remove("connected");
    pill.title = "Direct CORS mode searches OpenScore, ASAP & BitMidi right in your browser. Run 'node scripts/dhwani_server.mjs' locally to unlock FreeMidi.org Live Search & Direct URL Import, Mutopia Live Search, Downloads Inbox routing, and disk storage.";
  }
  updateFreeMidiBookmarklet();
}

async function handleFreeMidiUrlImport(rawUrl, { autoOpen = true } = {}) {
  const clean = String(rawUrl || "").trim();
  const btn = document.getElementById("btnImportFreeMidiUrl");
  const inp = document.getElementById("inpFreeMidiUrl");
  if (!isFreeMidiUrl(clean)) {
    showToast("Paste a valid freemidi.org song (download3-…) or artist (artist-…) URL.");
    return;
  }
  if (!state.localRouterConnected) {
    showToast("Run 'node scripts/dhwani_server.mjs' locally to import straight from freemidi.org.");
    return;
  }
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Importing…";
  }
  try {
    const resolved = await resolveFreeMidiUrl(clean, { routerConnected: state.localRouterConnected });
    if (!resolved.items || resolved.items.length === 0) {
      showToast("No downloadable MIDI songs found at that freemidi.org URL.");
      return;
    }

    if (resolved.type === "artist") {
      state.libType = "song";
      state.libCat = "All";
      state.libOnlineEnabled = true;
      state.libQuery = clean;
      const libSearch = document.getElementById("inpLibSearch");
      if (libSearch) libSearch.value = clean;
      document.querySelectorAll("#libTypeSeg .seg-btn").forEach(x => x.classList.toggle("active", x.dataset.lib === "song"));
      syncSongFilterButtons();
      switchView("library");
      onlineSearchState.query = clean;
      onlineSearchState.loading = false;
      onlineSearchState.groups = [{
        key: "freemidi",
        title: `FreeMidi.org Artist — ${resolved.artist || "Catalog"}`,
        items: resolved.items
      }];
      onlineSearchState.totalCount = resolved.items.length;
      onlineSearchState.errors = [];
      renderLibrary({ skipOnlineRefresh: true });
      renderOnlineSearchPanel();
      if (inp) inp.value = "";
      showToast(`Found ${resolved.items.length} songs by ${resolved.artist || "artist"} on FreeMidi.org — click + Add to Library!`);
      return;
    }

    const item = resolved.items[0];
    let targetPiece = findExistingLibraryPiece(item, library.pieces);
    if (!targetPiece) {
      targetPiece = await downloadAndParseOnlineScore(item, { routerConnected: state.localRouterConnected });
      const saveRes = await persistUserImportedPiece(targetPiece);
      populateSelectors();
      renderLibrary({ skipOnlineRefresh: true });
      renderBadgeCase();
      if (saveRes.savedToDisk) {
        showToast(`Imported "${targetPiece.name}" straight from FreeMidi.org (saved to disk)!`);
      } else {
        showToast(`Imported "${targetPiece.name}" from FreeMidi.org!`);
      }
    } else {
      showToast(`"${targetPiece.name}" is already in your library — opening!`);
    }
    if (inp) inp.value = "";
    if (autoOpen && targetPiece) {
      stopLibraryAudition();
      openPracticeForCatalogItem("song", targetPiece.id);
      switchView("practice");
    }
  } catch (err) {
    console.warn("FreeMidi URL import failed:", clean, err);
    showToast(`FreeMidi import failed: ${err.message}`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "⬇ Import from FreeMidi";
    }
  }
}

async function refreshDownloadsInbox({ render = true } = {}) {
  if (!state.localRouterConnected) return;
  onlineSearchState.inboxLoading = true;
  if (render) renderOnlineSearchPanel();
  try {
    const res = await fetchDownloadsInbox();
    onlineSearchState.inboxItems = res.items || [];
    if (res.inboxDir) state.localRouterInboxDir = res.inboxDir;
  } finally {
    onlineSearchState.inboxLoading = false;
    if (render) renderOnlineSearchPanel();
  }
}

function scheduleOnlineSearch({ immediate = false } = {}) {
  clearTimeout(onlineSearchTimer);
  const q = state.libQuery.trim();
  if (state.libType !== "song" || !state.libOnlineEnabled) {
    if (onlineSearchAbort) { onlineSearchAbort.abort(); onlineSearchAbort = null; }
    onlineSearchState.loading = false;
    renderOnlineSearchPanel();
    return;
  }
  if (q.length < 2) {
    if (onlineSearchAbort) { onlineSearchAbort.abort(); onlineSearchAbort = null; }
    onlineSearchState.query = "";
    onlineSearchState.loading = false;
    onlineSearchState.groups = [];
    onlineSearchState.totalCount = 0;
    onlineSearchState.errors = [];
    renderOnlineSearchPanel();
    return;
  }

  onlineSearchState.query = q;
  onlineSearchState.loading = true;
  renderOnlineSearchPanel();

  const run = async () => {
    if (onlineSearchAbort) onlineSearchAbort.abort();
    const ctrl = new AbortController();
    onlineSearchAbort = ctrl;
    const mySeq = ++onlineSearchSeq;
    try {
      const res = await searchOnlineLibraries(q, {
        enabledSources: state.libOnlineSources,
        signal: ctrl.signal,
        routerConnected: state.localRouterConnected
      });
      if (mySeq !== onlineSearchSeq) return;
      onlineSearchState.loading = false;
      onlineSearchState.groups = res.groups || [];
      onlineSearchState.totalCount = res.totalCount || 0;
      onlineSearchState.errors = res.errors || [];
      renderOnlineSearchPanel();
    } catch (err) {
      if (err?.name === "AbortError" || mySeq !== onlineSearchSeq) return;
      onlineSearchState.loading = false;
      onlineSearchState.errors = [{ key: "search", title: "Online Search", message: err?.message || "Search failed" }];
      renderOnlineSearchPanel();
    }
  };

  if (immediate) run();
  else onlineSearchTimer = setTimeout(run, 320);
}

async function handleAddOnlineScore(item, btnEl) {
  if (!item || onlineSearchState.addingIds.has(item.id)) return;
  onlineSearchState.addingIds.add(item.id);
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = "Adding…";
  }
  try {
    const piece = await downloadAndParseOnlineScore(item, {
      routerConnected: state.localRouterConnected
    });
    const saveRes = await persistUserImportedPiece(piece);
    populateSelectors();
    renderLibrary({ skipOnlineRefresh: true });
    renderBadgeCase();
    if (saveRes.savedToDisk) {
      showToast(`Added "${piece.name}" to your library (saved to disk)!`);
    } else if (saveRes.savedToBrowser) {
      showToast(`Added "${piece.name}" to My Imports!`);
    } else {
      showToast(`Loaded "${piece.name}" (browser storage full — session only)`);
    }
  } catch (err) {
    console.warn("Online score add failed:", item.name, err);
    showToast(`Could not import "${item.name}": ${err.message}`);
  } finally {
    onlineSearchState.addingIds.delete(item.id);
    renderOnlineSearchPanel();
  }
}

function buildOnlineResultRowEl(item) {
  const row = document.createElement("div");
  row.className = "online-result-row";
  row.dataset.onlineId = item.id;

  const existing = findExistingLibraryPiece(item, library.pieces);
  const isAdding = onlineSearchState.addingIds.has(item.id);
  const srcCls = getSourceChipClass(item.source, false);
  const fmt = String(item.format || "mid").toUpperCase();
  const metaParts = [item.composer, item.license, item.set].filter(Boolean);

  const extLinkHtml = item.sourceUrl
    ? `<a class="online-ext-link" href="${escapeHtml(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">Source ↗</a>`
    : "";

  const btnText = isAdding
    ? "Adding…"
    : existing
      ? "✓ In Library — Practice ▸"
      : "+ Add to Library";

  row.innerHTML = `
    <div class="online-result-main">
      <div class="online-result-top">
        <span class="online-result-name">${escapeHtml(item.name)}</span>
        <span class="lib-source-chip ${srcCls}">${escapeHtml(item.source)}</span>
        <span class="online-format-pill">${escapeHtml(fmt)}</span>
      </div>
      <div class="online-result-meta">${escapeHtml(metaParts.join(" · "))}</div>
    </div>
    <div class="online-result-actions">
      ${extLinkHtml}
      <button type="button" class="btn-add-library${existing ? " is-added" : ""}" ${isAdding ? "disabled" : ""}>${btnText}</button>
    </div>
  `;

  const addBtn = row.querySelector(".btn-add-library");
  if (addBtn) {
    addBtn.addEventListener("click", () => {
      if (existing) {
        stopLibraryAudition();
        openPracticeForCatalogItem("song", existing.id);
        switchView("practice");
        showToast(`Loaded: ${existing.name}`);
      } else {
        handleAddOnlineScore(item, addBtn);
      }
    });
  }
  return row;
}

function renderOnlineSearchPanel() {
  const wrap = document.getElementById("onlineResultsWrap");
  if (!wrap) return;

  const q = state.libQuery.trim();
  const hasInbox = state.localRouterConnected && onlineSearchState.inboxItems.length > 0;
  const shouldShow = state.libType === "song" && ((state.libOnlineEnabled && q.length >= 2) || hasInbox);

  if (!shouldShow) {
    wrap.style.display = "none";
    wrap.innerHTML = "";
    return;
  }

  wrap.style.display = "";
  wrap.innerHTML = "";

  // 1. Header + Online Source Toggle Pills
  const head = document.createElement("div");
  head.className = "online-panel-head";

  const statusText = q.length < 2
    ? "Type 2+ characters above to search online archives"
    : onlineSearchState.loading
      ? `Searching open libraries for "${q}"…`
      : `${onlineSearchState.totalCount} online result${onlineSearchState.totalCount === 1 ? "" : "s"} for "${q}"`;

  head.innerHTML = `
    <div class="online-panel-title-wrap">
      <h3 class="online-panel-title">Online Open Libraries</h3>
      <span class="online-panel-status">${escapeHtml(statusText)}</span>
    </div>
    <div class="online-source-toggles" id="onlineSourceToggles"></div>
  `;
  wrap.appendChild(head);

  const togglesWrap = head.querySelector("#onlineSourceToggles");
  const sourceDefs = [
    { key: "freemidi", label: state.localRouterConnected ? "FreeMidi Live" : "FreeMidi (Router)", needsRouter: !state.localRouterConnected },
    { key: "openscore", label: "OpenScore CC0 (1,356)" },
    { key: "asap", label: "ASAP / MuseScore PD" },
    { key: "mutopia", label: state.localRouterConnected ? "Mutopia Live" : "Mutopia (Router)", needsRouter: !state.localRouterConnected },
    { key: "bitmidi", label: "BitMidi (Community)" }
  ];
  for (const def of sourceDefs) {
    const btn = document.createElement("button");
    btn.type = "button";
    const isActive = Boolean(state.libOnlineSources[def.key]) && !def.needsRouter;
    btn.className = "online-src-pill" + (isActive ? " active" : "") + (def.needsRouter ? " needs-router" : "");
    btn.dataset.onlineSrc = def.key;
    btn.textContent = def.label;
    btn.addEventListener("click", () => {
      if (def.needsRouter) {
        showToast(`Start local router ('node scripts/dhwani_server.mjs') to enable ${def.key === "freemidi" ? "FreeMidi.org Live Search & Direct URL Import" : "Mutopia Live Search"}.`);
        return;
      }
      state.libOnlineSources[def.key] = !state.libOnlineSources[def.key];
      scheduleOnlineSearch({ immediate: true });
    });
    togglesWrap.appendChild(btn);
  }

  // 2. Account-Gated & External Portal Quick-Routes (above the fold whenever searching)
  if (q.length >= 2 && state.libOnlineEnabled) {
    const portalBox = document.createElement("div");
    portalBox.className = "portal-route-box";
    portalBox.id = "portalRouteBox";
    const links = buildPortalSearchLinks(q);
    const linksHtml = links.map(l =>
      `<a class="portal-route-btn" href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(l.note)}">${escapeHtml(l.label)} ↗</a>`
    ).join("");
    const hintHtml = state.localRouterConnected
      ? `Found a song on <strong>freemidi.org</strong>? Paste its URL above (or click your <strong>★ Send to Dhwani</strong> bookmarklet on freemidi.org) to import straight into Dhwani! For login-gated sites (MuseScore Pro+ / Musopen), download the <code>.mid</code> / <code>.mxl</code> / <code>.musicxml</code> — Dhwani spots it in your <strong>Downloads Inbox</strong> below.`
      : `Need <strong>FreeMidi.org</strong> live search &amp; direct URL import, live Mutopia search, or login-gated <strong>Downloads Inbox</strong> routing? Run <code>node scripts/dhwani_server.mjs</code> locally — or use <strong>+ Import MIDI / MusicXML</strong> above.`;
    portalBox.innerHTML = `
      <span class="song-filter-lbl">Account-Gated &amp; External Portal Quick-Routes</span>
      <div class="portal-route-links">${linksHtml}</div>
      <div class="portal-route-hint">${hintHtml}</div>
    `;
    wrap.appendChild(portalBox);
  }

  // 3. Downloads Inbox Section (Local Router account-portal handoff)
  if (state.localRouterConnected && (onlineSearchState.inboxItems.length > 0 || q.length >= 2)) {
    const ql = q.toLowerCase();
    const matchingInbox = ql.length >= 2
      ? onlineSearchState.inboxItems.filter(it => `${it.name} ${it.fileName}`.toLowerCase().includes(ql))
      : onlineSearchState.inboxItems.slice(0, 8);
    const inboxDisplay = matchingInbox.length > 0 ? matchingInbox : onlineSearchState.inboxItems.slice(0, 5);

    const inboxSec = document.createElement("section");
    inboxSec.className = "lib-group";
    inboxSec.id = "downloadsInboxSection";
    inboxSec.innerHTML = `
      <div class="lib-group-head inbox-section-head">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <h3 class="lib-group-title">Downloads Inbox (Account Portal Handoff)</h3>
          <span class="lib-group-count">${onlineSearchState.inboxItems.length}</span>
        </div>
        <button type="button" class="btn-subtle btn-sm" id="btnRefreshInbox">${onlineSearchState.inboxLoading ? "Scanning…" : "↻ Refresh Inbox"}</button>
      </div>
    `;
    const refreshBtn = inboxSec.querySelector("#btnRefreshInbox");
    if (refreshBtn) {
      refreshBtn.addEventListener("click", () => refreshDownloadsInbox({ render: true }));
    }

    if (inboxDisplay.length > 0) {
      const list = document.createElement("div");
      list.className = "lib-list";
      inboxDisplay.forEach(item => list.appendChild(buildOnlineResultRowEl(item)));
      inboxSec.appendChild(list);
    } else {
      const note = document.createElement("div");
      note.className = "portal-route-hint";
      note.textContent = `Watching ${state.localRouterInboxDir || "~/Downloads"} for .mid / .musicxml / .mxl downloads from MuseScore, Musopen, or Musicnotes.`;
      inboxSec.appendChild(note);
    }
    wrap.appendChild(inboxSec);
  }

  // 4. Grouped Live Online Search Results
  if (q.length >= 2 && state.libOnlineEnabled) {
    if (onlineSearchState.loading && onlineSearchState.groups.length === 0) {
      const loadingEl = document.createElement("div");
      loadingEl.className = "portal-route-hint";
      loadingEl.textContent = isFreeMidiUrl(q)
        ? "Resolving freemidi.org link via local studio router…"
        : "Querying " + (state.localRouterConnected ? "FreeMidi.org, " : "") + "OpenScore CC0, ASAP / MuseScore PD, BitMidi" + (state.localRouterConnected ? ", and Mutopia Live…" : "…");
      wrap.appendChild(loadingEl);
    } else {
      for (const grp of onlineSearchState.groups) {
        const sec = document.createElement("section");
        sec.className = "lib-group";
        sec.innerHTML = `<div class="lib-group-head"><h3 class="lib-group-title">${escapeHtml(grp.title)}</h3><span class="lib-group-count">${grp.items.length}</span></div>`;
        const list = document.createElement("div");
        list.className = "lib-list";
        grp.items.forEach(item => list.appendChild(buildOnlineResultRowEl(item)));
        sec.appendChild(list);
        wrap.appendChild(sec);
      }

      if (!onlineSearchState.loading && onlineSearchState.groups.length === 0) {
        const noRes = document.createElement("div");
        noRes.className = "portal-route-hint";
        noRes.textContent = `No direct open-library matches for "${q}". Use the Account Portal Quick-Routes above to download a piano .mid / .mxl from MuseScore or Musopen.`;
        wrap.appendChild(noRes);
      }

      if (onlineSearchState.errors.length > 0) {
        const errHint = document.createElement("div");
        errHint.className = "portal-route-hint";
        errHint.textContent = `Some sources were unavailable: ${onlineSearchState.errors.map(e => `${e.title} (${e.message})`).join(" · ")}`;
        wrap.appendChild(errHint);
      }
    }
  }
}

function openPracticeForCatalogItem(type, id, root = null) {
  if (type === "song") {
    state.pieceId = id;
    setPracticeMode("song");
    return;
  }
  if (type === "theory") {
    state.theoryDrillId = id;
    setPracticeMode("theory");
    return;
  }
  if (root !== null && root !== undefined && Number.isFinite(Number(root))) {
    const r = ((parseInt(root, 10) || 0) % 12 + 12) % 12;
    state.root = r;
    const selRoot = document.getElementById("selRoot");
    if (selRoot) selRoot.value = String(r);
  }
  setPracticeMode(type);
  if (type === "scale") {
    const sc = getScaleMeta(id);
    state.scaleAId = sc.id;
    state.scaleAPcs = [...sc.pcs];
    document.getElementById("selScaleA").value = sc.id;
  } else if (type === "chord") {
    state.chordAId = id;
    document.getElementById("selChordA").value = id;
  } else if (type === "arpeggio") {
    state.arpId = id;
    document.getElementById("selArpPattern").value = id;
  }
  renderAll(true, 30);
}

/* ================= POKÉMON-STYLE COLLECTIBLE BADGE CASE & UNLOCK BANNER ================= */
let badgeUnlockTimer = null;

function getCurrentBadgeContext() {
  if (state.practiceMode === "song") return { type: "song", id: state.pieceId, root: null, item: getPieceMeta(state.pieceId) };
  if (state.practiceMode === "theory") return { type: "theory", id: state.theoryDrillId, root: null, item: getTheoryDrillMeta(state.theoryDrillId) };
  if (state.practiceMode === "chord") return { type: "chord", id: state.chordAId, root: state.root, item: getChordMeta(state.chordAId) };
  if (state.practiceMode === "arpeggio") return { type: "arpeggio", id: state.arpId, root: state.root, item: getArpMeta(state.arpId) };
  return { type: "scale", id: state.scaleAId, root: state.root, item: getScaleMeta(state.scaleAId) };
}

function renderLearnBadgePill() {
  const pill = document.getElementById("learnBadgePill");
  if (!pill) return;
  const ctx = getCurrentBadgeContext();
  if (!ctx.item) {
    pill.style.display = "none";
    return;
  }
  pill.style.display = "inline-flex";
  const stats = getProgressStatsForItem(state.progress, ctx.type, ctx.id, ctx.root);
  const svg = renderBadgeSvg(ctx.type, ctx.item, stats.earned, 24);
  const keyTag = ctx.root !== null ? formatBadgeKeyName(ctx.root, Boolean(ctx.item?.useFlats)) : "";
  const fullLabel = keyTag ? `${keyTag} ${ctx.item.name}` : ctx.item.name;
  if (stats.earned) {
    pill.innerHTML = `${svg}<span>${keyTag ? `${escapeHtml(keyTag)} · ` : ""}${escapeHtml(stats.earned.label)}</span>`;
    pill.title = `${fullLabel} — ${stats.earned.label} ${stats.earned.title} (${stats.reps}× reps) — ${stats.earned.pedagogy} Click to open Badge Case.`;
  } else {
    const rem = Math.max(1, (stats.nextTier?.minReps || 5) - stats.reps);
    pill.innerHTML = `${svg}<span>${keyTag ? `${escapeHtml(keyTag)} · ` : ""}${stats.reps}/${stats.nextTier?.minReps || 5} → Bronze</span>`;
    pill.title = `${fullLabel} — ${rem} more rep${rem === 1 ? "" : "s"} at ≥85% accuracy to forge the Bronze Penny Badge (Rule of 5). Click to open Badge Case.`;
  }
}

function showBadgeUnlockBanner(payload) {
  const banner = document.getElementById("badgeUnlockBanner");
  if (!banner || !payload?.tier) return;
  const { type, itemId, tier } = payload;
  const displayName = payload.itemName || payload.name;
  const repCount = payload.reps ?? payload.stats?.reps ?? tier.minReps;
  let item = null;
  if (type === "scale") item = getScaleMeta(itemId);
  else if (type === "chord") item = getChordMeta(itemId);
  else if (type === "arpeggio") item = getArpMeta(itemId);
  else if (type === "song") item = getPieceMeta(itemId);
  else if (type === "theory") item = getTheoryDrillMeta(itemId);

  const svg = renderBadgeSvg(type, item, tier, 58);
  banner.innerHTML = `
    <div class="badge-art" style="width:58px;height:58px;flex-shrink:0;">${svg}</div>
    <div class="badge-unlock-copy">
      <span class="badge-unlock-kicker">★ ${escapeHtml(tier.label)} ${escapeHtml(tier.title)} Forged!</span>
      <span class="badge-unlock-title">${escapeHtml(displayName || item?.name || "Mastery Badge")}</span>
      <span class="badge-unlock-sub">${repCount}× verified reps • ${escapeHtml(tier.pedagogy.split(":")[0])}</span>
    </div>
  `;
  banner.classList.add("show");
  clearTimeout(badgeUnlockTimer);
  badgeUnlockTimer = setTimeout(() => banner.classList.remove("show"), 5200);
}

function renderBadgeCase() {
  const grid = document.getElementById("badgeCaseGrid");
  const summary = document.getElementById("badgeSummaryPill");
  if (!grid) return;

  const keyFilter = state.badgeKeyFilter ?? "all";
  const catalog = buildBadgeCaseCatalog(library, state.progress, {
    keyFilter,
    defaultRoot: state.root
  });
  if (summary) {
    if (keyFilter === "all") {
      summary.textContent = `${catalog.totalUnlockedAllKeys} / ${catalog.totalPossibleCount.toLocaleString()} Badges (12 Keys)`;
    } else {
      const kName = formatBadgeKeyName(keyFilter, false);
      summary.textContent = `${catalog.unlockedCount} / ${catalog.totalCount} in Key of ${kName}`;
    }
  }

  const filter = state.badgeFilter || "all";
  const entries = filter === "all"
    ? catalog.entries
    : catalog.entries.filter(e => e.type === filter);

  grid.innerHTML = "";
  entries.forEach(entry => {
    const card = document.createElement("div");
    card.className = `badge-card tier-${entry.tierId}` + (entry.earned ? "" : " is-locked");
    card.dataset.btype = entry.type;
    card.dataset.bid = entry.id;
    if (entry.root !== null && entry.root !== undefined) card.dataset.broot = String(entry.root);
    card.setAttribute("role", "button");
    card.setAttribute("tabindex", "0");
    card.title = entry.earned
      ? `${entry.name} — ${entry.earned.label} ${entry.earned.title} (${entry.reps}× reps, ${Math.round(entry.bestAcc)}% best acc). ${entry.earned.pedagogy}`
      : `${entry.name} — ${entry.reps === 0 ? "Haven't tried yet 😏" : `${entry.reps}/${entry.nextTier?.minReps || 5} reps toward ${entry.nextTier?.label || "Bronze"}`} (≥${entry.nextTier?.minAcc || 85}% acc). Click to practice.`;

    const tierLabel = entry.earned
      ? entry.earned.label
      : (entry.reps > 0 ? "Warming up 😏" : "Haven't tried yet 😏");
    const progText = entry.nextTier
      ? `${entry.reps}/${entry.nextTier.minReps} → ${entry.nextTier.label}`
      : `${entry.reps}× Max Virtuoso`;
    const metaTagHtml = entry.keyLabel
      ? `<span class="badge-key-chip">Key of ${escapeHtml(entry.keyLabel)}</span><span>${escapeHtml(entry.type)}</span>`
      : `<span>${escapeHtml(entry.type)}</span>`;

    card.innerHTML = `
      <div class="badge-art">${renderBadgeSvg(entry.type, entry.item, entry.earned, 66)}</div>
      <div class="badge-name">${escapeHtml(entry.name)}</div>
      <div class="badge-type-tag">${metaTagHtml}</div>
      <span class="badge-tier-pill tier-${entry.tierId}">${escapeHtml(tierLabel)}</span>
      <div class="badge-progress-wrap">
        <div class="badge-progress-bar"><div class="badge-progress-fill" style="width:${entry.progressPct}%"></div></div>
        <div class="badge-progress-meta">${escapeHtml(progText)}</div>
      </div>
    `;

    const launch = () => {
      openPracticeForCatalogItem(entry.type, entry.id, entry.root);
      switchView("practice");
      showToast(`Practicing for ${entry.name} Badge`);
    };
    card.addEventListener("click", launch);
    card.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        launch();
      }
    });
    grid.appendChild(card);
  });
}

function renderProgressView() {
  const prog = state.progress;
  const recs = Object.values(prog.records).sort((a, b) => (b.lastPracticed || "").localeCompare(a.lastPracticed || ""));
  document.getElementById("statTotalReps").textContent = prog.totalReps || 0;
  document.getElementById("statUnique").textContent = recs.length;
  document.getElementById("statStreak").textContent = `${prog.streakDays || 0} day${prog.streakDays === 1 ? "" : "s"}`;
  document.getElementById("statMastered").textContent = recs.filter(r => r.count >= 5).length;

  renderBadgeCase();
  renderLearnBadgePill();

  const tbody = document.getElementById("progTableBody");
  tbody.innerHTML = "";
  if (recs.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="small-hint">Complete a practice run (or click +1 Rep) to track scales, chords, arpeggios, songs, and theory drills here.</td></tr>';
  } else {
    recs.forEach(r => {
      const tr = document.createElement("tr");
      const h = r.hands || { rh: 0, lh: 0, both: 0 };
      const rootIdx = Math.max(0, Math.min(11, parseInt(r.root, 10) || 0));
      const countNum = Math.max(0, Number(r.count) || 0);
      const rhNum = Math.max(0, Number(h.rh) || 0);
      const lhNum = Math.max(0, Number(h.lh) || 0);
      const bothNum = Math.max(0, Number(h.both) || 0);
      const bpmNum = Number(r.bestBpm);
      const accNum = Number(r.lastAcc);
      tr.innerHTML = `
        <td><strong>${escapeHtml(r.name)}</strong></td>
        <td style="text-transform:capitalize;">${escapeHtml(r.mode)}</td>
        <td>${escapeHtml(NOTE_SHARP[rootIdx])}</td>
        <td><strong style="color:var(--ivory);">${countNum}×</strong></td>
        <td>${rhNum} / ${lhNum} / ${bothNum}</td>
        <td>${Number.isFinite(bpmNum) && bpmNum > 0 ? `${Math.round(bpmNum)} BPM` : "—"}</td>
        <td>${Number.isFinite(accNum) ? `${Math.round(accNum)}%` : "—"}</td>
        <td><button class="btn-sm btn-ivory" style="padding:4px 11px;">Practice</button></td>
      `;
      tr.querySelector("button").addEventListener("click", () => {
        if (r.mode === "song" && r.pieceId) {
          state.pieceId = r.pieceId;
          setPracticeMode("song");
          switchView("practice");
          return;
        }
        if (r.mode === "theory" && r.theoryId) {
          state.theoryDrillId = r.theoryId;
          setPracticeMode("theory");
          switchView("practice");
          return;
        }
        setPracticeMode(r.mode || "scale");
        state.root = rootIdx;
        document.getElementById("selRoot").value = state.root;
        if (r.scaleId) {
          state.scaleAId = r.scaleId;
          state.scaleAPcs = [...getScaleMeta(r.scaleId).pcs];
          document.getElementById("selScaleA").value = r.scaleId;
        }
        if (r.chordId) {
          state.chordAId = r.chordId;
          document.getElementById("selChordA").value = r.chordId;
        }
        if (r.arpId) {
          state.arpId = r.arpId;
          document.getElementById("selArpPattern").value = r.arpId;
        }
        switchView("practice");
        renderAll(true, 30);
      });
      tbody.appendChild(tr);
    });
  }

  const histEl = document.getElementById("historyList");
  if (!prog.history || prog.history.length === 0) {
    histEl.textContent = "No practice sessions logged yet.";
  } else {
    histEl.innerHTML = prog.history.slice(0, 20).map(h => {
      const dt = escapeHtml(new Date(h.ts).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }));
      const hBpm = Math.round(Number(h.bpm) || 0);
      const hAcc = Math.round(Number(h.acc) || 0);
      return `<div style="padding:6px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <span><strong style="color:var(--ivory);">${escapeHtml(h.name)}</strong> (${escapeHtml(h.hand)})</span>
        <span>${hBpm} BPM • ${hAcc}% • ${dt}</span>
      </div>`;
    }).join("");
  }
}

/* ================= SELECTORS, NAVIGATION & RENDER ALL ================= */
function scaleOptionLabel(s) {
  const m = findRoliFirmwareMatch(s.pcs, 0);
  if (!m) return `${s.name} [Custom]`;
  return m.mode === "exact" ? `${s.name} [ROLI 1:1]` : `${s.name} [ROLI Keys]`;
}

function populateSelectors() {
  const selA = document.getElementById("selScaleA");
  const selB = document.getElementById("selScaleB");
  const groups = [...new Set(library.scales.map(s => s.group))];
  [selA, selB].forEach(sel => {
    sel.innerHTML = "";
    groups.forEach(g => {
      const og = document.createElement("optgroup");
      og.label = g;
      library.scales.filter(s => s.group === g).forEach(s => og.appendChild(new Option(scaleOptionLabel(s), s.id)));
      sel.appendChild(og);
    });
  });
  selA.value = state.scaleAId;
  selB.value = state.scaleBId;

  const selCh = document.getElementById("selChordA");
  selCh.innerHTML = "";
  [...new Set(library.chords.map(c => c.group))].forEach(g => {
    const og = document.createElement("optgroup");
    og.label = g;
    library.chords.filter(c => c.group === g).forEach(c => og.appendChild(new Option(`${c.name} (${c.symbol || "maj"})`, c.id)));
    selCh.appendChild(og);
  });
  selCh.value = state.chordAId;

  const selArp = document.getElementById("selArpPattern");
  selArp.innerHTML = "";
  [...new Set(library.arpeggios.map(a => a.group))].forEach(g => {
    const og = document.createElement("optgroup");
    og.label = g;
    library.arpeggios.filter(a => a.group === g).forEach(a => og.appendChild(new Option(a.name, a.id)));
    selArp.appendChild(og);
  });
  selArp.value = state.arpId;

  const selPiece = document.getElementById("selPiece");
  if (selPiece) {
    selPiece.innerHTML = "";
    [...new Set(library.pieces.map(p => p.group))].forEach(g => {
      const og = document.createElement("optgroup");
      og.label = g;
      library.pieces
        .filter(p => p.group === g)
        .forEach(p => og.appendChild(new Option(`${p.name} — ${p.composer} (${p.level})`, p.id)));
      selPiece.appendChild(og);
    });
    if (library.pieces.some(p => p.id === state.pieceId)) selPiece.value = state.pieceId;
    else if (library.pieces[0]) {
      state.pieceId = library.pieces[0].id;
      selPiece.value = state.pieceId;
    }
  }

  const selTheory = document.getElementById("selTheoryDrill");
  if (selTheory) {
    selTheory.innerHTML = "";
    [...new Set(library.theoryDrills.map(d => d.group))].forEach(g => {
      const og = document.createElement("optgroup");
      og.label = g;
      library.theoryDrills
        .filter(d => d.group === g)
        .forEach(d => og.appendChild(new Option(`${d.name} (${d.level})`, d.id)));
      selTheory.appendChild(og);
    });
    if (library.theoryDrills.some(d => d.id === state.theoryDrillId)) selTheory.value = state.theoryDrillId;
    else if (library.theoryDrills[0]) {
      state.theoryDrillId = library.theoryDrills[0].id;
      selTheory.value = state.theoryDrillId;
    }
  }

  const selRoot = document.getElementById("selRoot");
  selRoot.innerHTML = "";
  NOTE_SHARP.forEach((n, i) => {
    selRoot.add(new Option(NOTE_FLAT[i] !== n ? `${n} / ${NOTE_FLAT[i]}` : n, i));
  });
  selRoot.value = state.root;

  [document.getElementById("selTopPalette"), document.getElementById("selPalette")].forEach(selPal => {
    if (!selPal) return;
    selPal.innerHTML = "";
    library.palettes.forEach(p => selPal.add(new Option(p.name, p.id)));
    selPal.value = state.paletteId;
  });

  const instGroups = [...new Set(INSTRUMENTS.map(i => i.group))];
  [document.getElementById("selTopTimbre"), document.getElementById("selTimbre")].forEach(sel => {
    if (!sel) return;
    sel.innerHTML = "";
    instGroups.forEach(g => {
      const og = document.createElement("optgroup");
      og.label = g;
      INSTRUMENTS.filter(i => i.group === g).forEach(i => og.appendChild(new Option(i.name, i.id)));
      sel.appendChild(og);
    });
    sel.value = state.timbre;
  });
}

/* ================= INSTRUMENT, HUMANIZE & PALETTE PREFERENCES ================= */
const INSTRUMENT_STORAGE_KEY = "dhwani_instrument_v1";
const HUMANIZE_STORAGE_KEY = "dhwani_humanize_v1";

function setInstrument(id, { toast = false, persist = true } = {}) {
  const norm = normalizeTimbreId(id);
  state.timbre = norm;
  const topSel = document.getElementById("selTopTimbre");
  const drawerSel = document.getElementById("selTimbre");
  if (topSel) topSel.value = norm;
  if (drawerSel) drawerSel.value = norm;
  if (persist) {
    try { localStorage.setItem(INSTRUMENT_STORAGE_KEY, norm); } catch {}
  }
  if (toast) {
    const meta = INSTRUMENTS.find(i => i.id === norm);
    if (meta) showToast(`Instrument: ${meta.name}`);
  }
}

function loadInstrumentPreference() {
  try {
    const saved = localStorage.getItem(INSTRUMENT_STORAGE_KEY);
    setInstrument(saved || state.timbre, { toast: false, persist: false });
  } catch {
    setInstrument(state.timbre, { toast: false, persist: false });
  }
}

const HUMANIZE_HINTS = {
  natural: "Shapes downbeats, softens LH accompaniment below RH melody, rolls simultaneous chords naturally (10–20ms), and caps peak velocity cleanly below harsh 100%.",
  expressive: "Wider concert rubato phrasing, pronounced dynamic swells, warmer LH accompaniment, and expressive 22ms chord rolling.",
  subtle: "Tight studio balance with gentle voice-leading and subtle 4ms human feel — ideal for rhythmic metronome drills.",
  strict: "Zero timing or velocity jitter with clean balanced output (capped at 82% so DAW instruments never clip harshly)."
};

function setHumanizePreset(presetId, { persist = true, toast = false } = {}) {
  const valid = HUMANIZE_PRESETS[presetId] ? presetId : "natural";
  state.humanizePreset = valid;
  const sel = document.getElementById("selHumanizePreset");
  const hint = document.getElementById("humanizeDescHint");
  if (sel) sel.value = valid;
  if (hint) hint.textContent = HUMANIZE_HINTS[valid] || HUMANIZE_HINTS.natural;
  if (persist) {
    try { localStorage.setItem(HUMANIZE_STORAGE_KEY, valid); } catch {}
  }
  if (toast) showToast(`Playback feel: ${HUMANIZE_PRESETS[valid].label}`);
}

function loadHumanizePreference() {
  try {
    const saved = localStorage.getItem(HUMANIZE_STORAGE_KEY);
    setHumanizePreset(saved || state.humanizePreset, { persist: false, toast: false });
  } catch {
    setHumanizePreset(state.humanizePreset, { persist: false, toast: false });
  }
}

const PALETTE_STORAGE_KEY = "dhwani_palette_v1";
const LEGACY_PALETTE_STORAGE_KEY = "semitone_circle_palette_v1";

function getPaletteById(id) {
  return library.palettes.find(p => p.id === id)
    || library.palettes.find(p => p.id === "emerald_ember")
    || library.palettes[0]
    || {
      id: "emerald_ember", name: "Emerald Ember", root: "#ff6b2b", scale: "#2ed573", scaleAlt: "#22c488", play: "#ffffff"
    };
}

function savePalettePreference() {
  try {
    localStorage.setItem(PALETTE_STORAGE_KEY, JSON.stringify({
      paletteId: state.paletteId,
      useCustomColors: state.useCustomColors,
      rootColor: state.rootColor,
      scaleColor: state.scaleColor,
      scaleAltColor: state.scaleAltColor,
      playColor: state.playColor,
      luminosity: state.luminosity
    }));
  } catch {}
}

function loadPalettePreference() {
  try {
    const raw = localStorage.getItem(PALETTE_STORAGE_KEY) || localStorage.getItem(LEGACY_PALETTE_STORAGE_KEY);
    if (!raw) return applyPaletteById(state.paletteId, { syncHw: false });
    const saved = JSON.parse(raw);
    if (typeof saved.luminosity === "number" && Number.isFinite(saved.luminosity)) {
      state.luminosity = Math.max(10, Math.min(100, Math.round(saved.luminosity)));
    }
    const pal = getPaletteById(saved.paletteId);
    state.paletteId = pal.id;
    if (saved.useCustomColors && saved.rootColor && saved.scaleColor && saved.playColor) {
      state.useCustomColors = true;
      state.rootColor = saved.rootColor;
      state.scaleColor = saved.scaleColor;
      state.scaleAltColor = saved.scaleAltColor || deriveCompanionHex(saved.scaleColor);
      state.playColor = saved.playColor;
      updatePaletteUI();
    } else {
      applyPaletteById(pal.id, { syncHw: false });
    }
  } catch {
    applyPaletteById(state.paletteId, { syncHw: false });
  }
}

function updatePaletteUI() {
  const pal = getPaletteById(state.paletteId);
  const dotRoot = document.getElementById("palDotRoot");
  const dotScale = document.getElementById("palDotScale");
  const dotScaleAlt = document.getElementById("palDotScaleAlt");
  const dotPlay = document.getElementById("palDotPlay");
  if (dotRoot) dotRoot.style.background = state.rootColor;
  if (dotScale) dotScale.style.background = state.scaleColor;
  if (dotScaleAlt) dotScaleAlt.style.background = state.scaleAltColor;
  if (dotPlay) dotPlay.style.background = state.playColor;

  const rngLum = document.getElementById("rngLuminosity");
  const lblLum = document.getElementById("lblLuminosity");
  if (rngLum) rngLum.value = String(state.luminosity);
  if (lblLum) lblLum.textContent = `${state.luminosity}%`;

  const selTopPal = document.getElementById("selTopPalette");
  if (selTopPal) selTopPal.value = pal.id;
  const selPal = document.getElementById("selPalette");
  if (selPal) selPal.value = pal.id;
  const colRoot = document.getElementById("colRoot");
  const colScale = document.getElementById("colScale");
  const colPlay = document.getElementById("colPlay");
  if (colRoot) colRoot.value = state.rootColor;
  if (colScale) colScale.value = state.scaleColor;
  if (colPlay) colPlay.value = state.playColor;

  const ovTag = document.getElementById("paletteOverrideTag");
  const resetBtn = document.getElementById("btnResetPaletteOverride");
  if (ovTag) ovTag.style.display = state.useCustomColors ? "inline-flex" : "none";
  if (resetBtn) resetBtn.style.display = state.useCustomColors ? "inline-flex" : "none";
}

function applyPaletteById(id, { syncHw = true, switchToScaleTheme = false, toast = false } = {}) {
  const pal = getPaletteById(id);
  state.paletteId = pal.id;
  state.useCustomColors = false;
  state.rootColor = pal.root;
  state.scaleColor = pal.scale;
  state.scaleAltColor = pal.scaleAlt || deriveCompanionHex(pal.scale);
  state.playColor = pal.play;

  if (switchToScaleTheme && state.keyTheme !== "scale") {
    state.keyTheme = "scale";
    document.querySelectorAll("#keyThemeSeg .seg-btn").forEach(x =>
      x.classList.toggle("active", x.dataset.ktheme === state.keyTheme)
    );
  }

  updatePaletteUI();
  savePalettePreference();
  buildPianoDOM();
  renderCircle();
  renderTonnetz();
  renderSecretStarViews();
  renderTutorStage();

  if (syncHw && document.getElementById("chkAutoSync")?.checked) {
    scheduleHardwareSync(false, 40);
  }
  if (toast) showToast(`Palette: ${pal.name}`);
}

function shufflePalette() {
  if (!library.palettes.length) return;
  const candidates = library.palettes.filter(p => p.id !== state.paletteId);
  const pool = candidates.length ? candidates : library.palettes;
  const next = pool[Math.floor(Math.random() * pool.length)];
  applyPaletteById(next.id, { syncHw: true, switchToScaleTheme: true, toast: true });
}

/* ================= UI THEMES, LIGHT MODE & VS CODE-STYLE EDITOR ================= */
let themeDraft = null;
let lastDarkThemeId = "ebony";
let lastLightThemeId = "ivory-light";

function updateQuickThemeButton(theme) {
  const btn = document.getElementById("btnQuickThemeMode");
  if (!btn || !theme) return;
  const isLight = theme.type === "light";
  btn.textContent = isLight ? "☾" : "☀";
  btn.title = isLight ? "Switch to Dark Mode" : "Switch to Light Mode";
  btn.setAttribute("aria-label", btn.title);
}

function populateThemeSelectorsAndSwatches() {
  const all = getAllThemes();
  const sel = document.getElementById("selUiTheme");
  if (sel) {
    sel.innerHTML = "";
    const darkBuiltins = all.filter(t => t.builtin && t.type === "dark");
    const lightBuiltins = all.filter(t => t.builtin && t.type === "light");
    const customThemes = all.filter(t => !t.builtin);
    const addGroup = (label, list) => {
      if (!list.length) return;
      const og = document.createElement("optgroup");
      og.label = label;
      list.forEach(t => og.appendChild(new Option(t.name, t.id)));
      sel.appendChild(og);
    };
    addGroup("Dark Themes", darkBuiltins);
    addGroup("Light Themes", lightBuiltins);
    addGroup("Custom Themes", customThemes);
    sel.value = state.uiTheme;
  }

  const row = document.getElementById("themeSwatchRow");
  if (!row) return;
  row.innerHTML = "";
  all.forEach(t => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "theme-swatch-card" + (t.id === state.uiTheme ? " active" : "");
    const c = t.colors;
    card.innerHTML = `
      <div class="theme-swatch-preview" aria-hidden="true">
        <span style="background:${escapeHtml(c.bg)}"></span>
        <span style="background:${escapeHtml(c.surface)}"></span>
        <span style="background:${escapeHtml(c.chromaA)}"></span>
        <span style="background:${escapeHtml(c.chromaB)}"></span>
        <span style="background:${escapeHtml(c.accent)}"></span>
      </div>
      <div class="theme-swatch-meta">
        <strong>${escapeHtml(t.name)}</strong>
        <em>${t.builtin ? escapeHtml(t.type) : "custom"}</em>
      </div>
    `;
    card.addEventListener("click", () => selectUiTheme(t.id, { persist: true, toast: true }));
    row.appendChild(card);
  });
}

function renderThemeEditorTokens() {
  const grid = document.getElementById("themeEditorTokens");
  if (!grid || !themeDraft) return;
  grid.innerHTML = "";
  TOKEN_SCHEMA.forEach(tok => {
    const item = document.createElement("div");
    item.className = "theme-token-item";
    const inputId = `tok_${tok.key}`;
    const val = themeDraft.colors[tok.key] || "#181820";
    item.innerHTML = `
      <label for="${inputId}">
        <strong>${escapeHtml(tok.label)}</strong>
        <code>${escapeHtml(tok.cssVar)}</code>
      </label>
      <input id="${inputId}" type="color" value="${escapeHtml(val)}" data-tok="${escapeHtml(tok.key)}" />
    `;
    const inp = item.querySelector("input");
    inp.addEventListener("input", e => {
      themeDraft.colors[tok.key] = e.target.value;
      applyThemeToDocument(themeDraft, { persist: false });
      refreshFluidBgTheme();
    refreshCascadeTheme();
      renderCircle();
  renderTonnetz();
      const txt = document.getElementById("txtThemeJson");
      if (txt) txt.value = exportThemeJson(themeDraft);
    });
    grid.appendChild(item);
  });
}

function loadThemeIntoEditor(theme) {
  if (!theme) return;
  themeDraft = {
    id: theme.id,
    name: theme.builtin ? `${theme.name.replace(/\s*\((Dark|Light)\)$/i, "")} Custom` : theme.name,
    type: theme.type,
    builtin: Boolean(theme.builtin),
    colors: { ...theme.colors }
  };
  const inpName = document.getElementById("inpThemeName");
  const selBase = document.getElementById("selThemeBaseType");
  const txtJson = document.getElementById("txtThemeJson");
  const delBtn = document.getElementById("btnDeleteCustomTheme");
  if (inpName) inpName.value = themeDraft.name;
  if (selBase) selBase.value = themeDraft.type;
  if (txtJson) txtJson.value = exportThemeJson(themeDraft);
  if (delBtn) {
    const isSavedCustom = !theme.builtin && getAllThemes().some(t => !t.builtin && t.id === theme.id);
    delBtn.style.display = isSavedCustom ? "inline-flex" : "none";
  }
  renderThemeEditorTokens();
}

function selectUiTheme(themeId, { persist = true, toast = false } = {}) {
  const applied = applyThemeToDocument(themeId, { persist });
  state.uiTheme = applied.id;
  if (applied.type === "light") lastLightThemeId = applied.id;
  else lastDarkThemeId = applied.id;
  updateQuickThemeButton(applied);
  populateThemeSelectorsAndSwatches();
  loadThemeIntoEditor(applied);
  refreshFluidBgTheme();
    refreshCascadeTheme();
  renderCircle();
  renderTonnetz();
  renderSecretStarViews();
  if (toast) showToast(`Theme: ${applied.name}`);
}

function toggleQuickLightDark() {
  const current = findThemeById(state.uiTheme);
  const nextId = current.type === "light" ? lastDarkThemeId : lastLightThemeId;
  selectUiTheme(nextId, { persist: true, toast: true });
}

/* ================= NAVIGATION, MODES & AUTO-HAND UI ================= */
function switchView(view) {
  if (view !== "library") stopLibraryAudition();
  state.activeView = view;
  document.querySelectorAll(".nav-tab").forEach(b => b.classList.toggle("active", b.dataset.view === view));
  document.querySelectorAll(".view-panel").forEach(p => p.classList.toggle("active", p.id === `view-${view}`));
  if (view === "practice") {
    renderTutorStage();
    refreshCascadeTheme();
  }
  if (view === "library") renderLibrary();
  if (view === "progress") renderProgressView();
  if (view === "settings") switchSettingsSection(state.settingsSection || "hardware");
}

function switchSettingsSection(cat) {
  state.settingsSection = cat || "hardware";
  document.querySelectorAll(".settings-nav-btn").forEach(b =>
    b.classList.toggle("active", b.dataset.scat === state.settingsSection)
  );
  document.querySelectorAll(".settings-pane").forEach(p =>
    p.classList.toggle("active", p.dataset.spane === state.settingsSection)
  );
}

function openSettingsSection(cat = "hardware") {
  switchSettingsSection(cat);
  switchView("settings");
}

function updateHandUI() {
  document.querySelectorAll("#handSeg .seg-btn").forEach(x => {
    x.classList.toggle("active", x.dataset.hand === state.handMode);
  });
  const badge = document.getElementById("autoHandBadge");
  if (badge) {
    const lbl = state.hand === "lh" ? "LH" : state.hand === "both" ? "Both" : "RH";
    badge.textContent = lbl;
    badge.classList.toggle("is-lh", state.hand === "lh");
    badge.classList.toggle("is-both", state.hand === "both");
  }
  scheduleSaveSessionState();
}

let activeScoreLoadSeq = 0;

function applyPieceContext(pieceId, { syncBpm = true } = {}) {
  const piece = getPieceMeta(pieceId);
  if (!piece) return;
  state.pieceId = piece.id;
  state.root = piece.root ?? 0;
  state.scaleAId = piece.scaleId || "ionian";
  state.scaleAPcs = [...getScaleMeta(state.scaleAId).pcs];

  const applyHandDetect = evList => {
    if (state.handMode === "auto" && Array.isArray(evList) && evList.length > 0) {
      const hasLh = evList.some(e => e.hand === "lh");
      const hasRh = evList.some(e => e.hand === "rh");
      if (hasLh && hasRh) {
        state.hand = "both";
        handDetector.reset();
        handDetector.setDetectedHand("both");
        updateHandUI();
      }
    }
  };
  applyHandDetect(piece.events);

  if ((!Array.isArray(piece.events) || piece.events.length === 0) && piece.scoreUrl) {
    const seq = ++activeScoreLoadSeq;
    ensurePieceEventsLoaded(piece)
      .then(evList => {
        if (seq !== activeScoreLoadSeq || state.pieceId !== piece.id || state.practiceMode !== "song") return;
        applyHandDetect(evList);
        resetTutorRun();
        renderAll(true, 30);
      })
      .catch(err => {
        console.warn("Score load failed:", err);
        showToast(`Could not load score: ${piece.name}`);
      });
  }

  const selPiece = document.getElementById("selPiece");
  const selRoot = document.getElementById("selRoot");
  const selScaleA = document.getElementById("selScaleA");
  if (selPiece) selPiece.value = piece.id;
  if (selRoot) selRoot.value = String(state.root);
  if (selScaleA) selScaleA.value = state.scaleAId;
  if (syncBpm && piece.bpm) {
    state.bpm = piece.bpm;
    const inpBpm = document.getElementById("inpBpm");
    if (inpBpm) inpBpm.value = String(piece.bpm);
  }
}

function applyTheoryContext(drillId) {
  const drill = getTheoryDrillMeta(drillId);
  if (!drill) return;
  state.theoryDrillId = drill.id;
  state.root = drill.root ?? 0;
  state.scaleAId = drill.scaleId || "ionian";
  state.scaleAPcs = [...getScaleMeta(state.scaleAId).pcs];
  const selTheory = document.getElementById("selTheoryDrill");
  const selRoot = document.getElementById("selRoot");
  const selScaleA = document.getElementById("selScaleA");
  if (selTheory) selTheory.value = drill.id;
  if (selRoot) selRoot.value = String(state.root);
  if (selScaleA) selScaleA.value = state.scaleAId;
}

function setNotationView(nview) {
  state.notationView = (nview === "staff" || nview === "steps" || nview === "star") ? nview : "cascade";
  document.querySelectorAll("#viewModeSeg .seg-btn").forEach(x =>
    x.classList.toggle("active", x.dataset.nview === state.notationView)
  );
  if (state.notationView === "star") syncStarControlsUI();
  renderTutorStage();
  scheduleSaveSessionState();
}

function setPracticeMode(mode) {
  cancelPendingAutoLessonSwitch();
  stopDemoPlayback();
  stopMelodyLoop();
  state.practiceMode = mode;
  if (mode === "song") {
    applyPieceContext(state.pieceId, { syncBpm: true });
  } else if (mode === "theory") {
    applyTheoryContext(state.theoryDrillId);
    // Sight-reading drills default into Grand Staff view so notes appear immediately on staff
    state.notationView = "staff";
    document.querySelectorAll("#viewModeSeg .seg-btn").forEach(x =>
      x.classList.toggle("active", x.dataset.nview === state.notationView)
    );
  }
  resetTutorRun();
  applyModeControlsVisibility(mode);
  renderAll(true, 30);
}

function rotateMode(dir) {
  const { nextPcs, visualDeltaDeg } = computeModeRotation(state.scaleAPcs, dir);
  if (!visualDeltaDeg) return;
  state.scaleAPcs = nextPcs;
  animateCirclePolygonRotation(visualDeltaDeg);
  renderAll(true, 30);
}

function renderAll(triggerHw = false, debounceMs = 40) {
  buildTutorSteps();
  renderInspector();
  buildPianoDOM();
  renderCircle();
  renderTonnetz();
  renderSecretStarViews();
  renderLearnBadgePill();
  scheduleSaveSessionState();
  if (triggerHw && document.getElementById("chkAutoSync")?.checked) {
    scheduleHardwareSync(false, debounceMs);
  }
}

/* ================= EVENT WIRING & BOOT ================= */
function wireEvents() {
  document.querySelectorAll(".nav-tab").forEach(b => b.addEventListener("click", () => switchView(b.dataset.view)));
  document.querySelectorAll(".settings-nav-btn").forEach(b =>
    b.addEventListener("click", () => switchSettingsSection(b.dataset.scat))
  );

  document.getElementById("btnQuickThemeMode")?.addEventListener("click", toggleQuickLightDark);
  document.getElementById("btnShufflePalette").addEventListener("click", shufflePalette);
  document.getElementById("rngLuminosity").addEventListener("input", e => {
    state.luminosity = Math.max(10, Math.min(100, parseInt(e.target.value, 10) || 100));
    const lblLum = document.getElementById("lblLuminosity");
    if (lblLum) lblLum.textContent = `${state.luminosity}%`;
    savePalettePreference();
    if (state.midiOut || state.bleChar || document.getElementById("selLightProto")?.value === "blocksd_ws") {
      scheduleHardwareSync(false, 40);
    }
  });
  document.getElementById("btnDrawerShufflePalette").addEventListener("click", shufflePalette);
  document.getElementById("selTopPalette").addEventListener("change", e => {
    applyPaletteById(e.target.value, { syncHw: true, switchToScaleTheme: true, toast: true });
  });
  document.getElementById("selPalette").addEventListener("change", e => {
    applyPaletteById(e.target.value, { syncHw: true, switchToScaleTheme: true, toast: true });
  });
  document.getElementById("btnResetPaletteOverride").addEventListener("click", () => {
    applyPaletteById(state.paletteId, { syncHw: true, toast: true });
  });

  document.getElementById("hwStatus").addEventListener("click", () => {
    if (!isHardwareLeader()) {
      claimHardwareLeader("user-click");
      showToast("This tab is now the active ROLI LED controller.");
    } else {
      openSettingsSection("hardware");
    }
  });
  document.getElementById("hwStatus").addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      document.getElementById("hwStatus").click();
    }
  });
  document.getElementById("bridgeStatus").addEventListener("click", () => openSettingsSection("reaper"));
  document.getElementById("bridgeStatus").addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openSettingsSection("reaper");
    }
  });

  document.querySelectorAll("#modeSeg .seg-btn").forEach(b => b.addEventListener("click", () => setPracticeMode(b.dataset.mode)));
  document.querySelectorAll("#handSeg .seg-btn").forEach(b => b.addEventListener("click", () => {
    const mode = b.dataset.hand;
    state.handMode = mode;
    if (mode !== "auto") {
      state.hand = mode;
    }
    handDetector.reset();
    handDetector.setDetectedHand(state.hand);
    updateHandUI();
    buildTutorSteps();
    if ((state.practiceMode === "chord" || state.practiceMode === "song") && document.getElementById("chkAutoSync")?.checked) {
      scheduleHardwareSync(false, 30);
    }
  }));
  document.querySelectorAll("#viewModeSeg .seg-btn").forEach(b => b.addEventListener("click", () => {
    setNotationView(b.dataset.nview);
  }));
  document.querySelectorAll("#keyThemeSeg .seg-btn").forEach(b => b.addEventListener("click", () => {
    state.keyTheme = b.dataset.ktheme;
    document.querySelectorAll("#keyThemeSeg .seg-btn").forEach(x => x.classList.toggle("active", x.dataset.ktheme === state.keyTheme));
    buildPianoDOM();
    renderCircle();
    renderTonnetz();
    renderSecretStarViews();
    renderTutorStage();
    scheduleSaveSessionState();
    if (document.getElementById("chkAutoSync")?.checked) scheduleHardwareSync(false, 40);
  }));

  // Secret Pattern of Music — Six-Pointed Chromatic Star controls (Full Stage + Left Sidebar)
  const applyStarMode = mode => {
    stopStarAudition();
    state.starMode = mode || "live";
    // Auto-select the paper's canonical axis if user has not picked a manual numeric s0
    if ((state.starMode === "harmony" || state.starMode === "chained") && state.starAxisMode === "C") {
      state.starAxisMode = "Ab";
    }
    starViewZoom = 1;
    starViewPanX = 0;
    starViewPanY = 0;
    syncStarControlsUI();
    renderSecretStarViews();
    scheduleSaveSessionState();
  };
  document.getElementById("selStarMode")?.addEventListener("change", e => applyStarMode(e.target.value));
  document.getElementById("selStarMiniMode")?.addEventListener("change", e => applyStarMode(e.target.value));
  document.getElementById("selStarAxis")?.addEventListener("change", e => {
    state.starAxisMode = e.target.value || "root";
    renderSecretStarViews();
    scheduleSaveSessionState();
  });
  document.getElementById("selStarLabel")?.addEventListener("change", e => {
    state.starLabelMode = e.target.value || "notes";
    renderSecretStarViews();
    scheduleSaveSessionState();
  });
  document.getElementById("rngStarRings")?.addEventListener("input", e => {
    state.starRings = Math.max(1, Math.min(12, parseInt(e.target.value, 10) || 6));
    const rv = document.getElementById("starRingsVal");
    if (rv) rv.textContent = String(state.starRings);
    renderSecretStarViews();
    scheduleSaveSessionState();
  });
  const toggleStarMirror = () => {
    state.starMirror = !state.starMirror;
    syncStarControlsUI();
    renderSecretStarViews();
    scheduleSaveSessionState();
  };
  document.getElementById("btnStarMirror")?.addEventListener("click", toggleStarMirror);
  document.getElementById("btnStarMiniMirror")?.addEventListener("click", toggleStarMirror);
  document.getElementById("btnStarChainDir")?.addEventListener("click", () => {
    state.starChainDir = state.starChainDir === "flats" ? "sharps" : "flats";
    syncStarControlsUI();
    renderSecretStarViews();
    scheduleSaveSessionState();
  });
  document.getElementById("btnStarPlay")?.addEventListener("click", playStarAudition);
  document.getElementById("btnStarZoomReset")?.addEventListener("click", () => {
    starViewZoom = 1;
    starViewPanX = 0;
    starViewPanY = 0;
    renderSecretStarViews();
  });
  document.getElementById("btnStarExpandStage")?.addEventListener("click", () => {
    setNotationView(state.notationView === "star" ? "cascade" : "star");
  });

  document.getElementById("btnCollapseLeftSidebar")?.addEventListener("click", () => {
    applyLeftSidebarCollapsed(true);
  });
  document.getElementById("btnExpandLeftSidebar")?.addEventListener("click", () => {
    applyLeftSidebarCollapsed(false);
  });
  document.getElementById("btnCollapseRightSidebar")?.addEventListener("click", () => {
    applyRightSidebarCollapsed(true);
  });
  document.getElementById("btnExpandRightSidebar")?.addEventListener("click", () => {
    applyRightSidebarCollapsed(false);
  });

  for (const [panelKey, cfg] of Object.entries(COLLAPSIBLE_PANELS)) {
    document.getElementById(cfg.btnId)?.addEventListener("click", () => {
      toggleVizPanelCollapsed(panelKey);
    });
  }

  document.getElementById("learnBadgePill")?.addEventListener("click", () => switchView("progress"));
  document.getElementById("learnBadgePill")?.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      switchView("progress");
    }
  });

  document.querySelectorAll("#badgeFilterSeg .seg-btn").forEach(b => b.addEventListener("click", () => {
    state.badgeFilter = b.dataset.bfilter || "all";
    document.querySelectorAll("#badgeFilterSeg .seg-btn").forEach(x =>
      x.classList.toggle("active", x.dataset.bfilter === state.badgeFilter)
    );
    renderBadgeCase();
  }));

  document.querySelectorAll("#badgeKeyFilterSeg .seg-btn").forEach(b => b.addEventListener("click", () => {
    const raw = b.dataset.bkey;
    state.badgeKeyFilter = raw === "all" ? "all" : (parseInt(raw, 10) || 0);
    document.querySelectorAll("#badgeKeyFilterSeg .seg-btn").forEach(x => {
      const xr = x.dataset.bkey;
      const isMatch = state.badgeKeyFilter === "all" ? xr === "all" : String(state.badgeKeyFilter) === xr;
      x.classList.toggle("active", isMatch);
    });
    renderBadgeCase();
  }));

  document.getElementById("selScaleA").addEventListener("change", e => {
    state.scaleAId = e.target.value;
    state.scaleAPcs = [...getScaleMeta(state.scaleAId).pcs];
    renderAll(true, 30);
  });
  document.getElementById("selChordA").addEventListener("change", e => { state.chordAId = e.target.value; renderAll(true, 30); });
  document.getElementById("selInversion").addEventListener("change", e => { state.inversion = parseInt(e.target.value, 10) || 0; renderAll(true, 30); });
  document.getElementById("selArpPattern").addEventListener("change", e => { state.arpId = e.target.value; renderAll(false); });
  document.getElementById("selPiece")?.addEventListener("change", e => {
    stopDemoPlayback();
    applyPieceContext(e.target.value, { syncBpm: true });
    renderAll(true, 30);
  });
  document.getElementById("selTheoryDrill")?.addEventListener("change", e => {
    stopDemoPlayback();
    applyTheoryContext(e.target.value);
    renderAll(true, 30);
  });
  document.getElementById("chkTheoryHints")?.addEventListener("change", e => {
    state.theoryHints = Boolean(e.target.checked);
    renderTutorStage();
    buildTutorSteps();
    scheduleSaveSessionState();
  });
  document.getElementById("selScaleB").addEventListener("change", e => {
    state.scaleBId = e.target.value;
    state.scaleBPcs = [...getScaleMeta(state.scaleBId).pcs];
    renderAll(false);
  });
  document.getElementById("selRoot").addEventListener("change", e => {
    state.root = parseInt(e.target.value, 10);
    state.lhBaseOct = 48;
    state.rhBaseOct = 60;
    renderAll(true, 30);
  });
  document.getElementById("selLabelMode").addEventListener("change", e => {
    state.labelMode = e.target.value;
    renderCircle();
  renderTonnetz();
    scheduleSaveSessionState();
  });
  document.getElementById("inpBpm").addEventListener("change", e => {
    state.bpm = Math.max(20, Math.min(300, parseInt(e.target.value, 10) || 84));
    renderTutorHeaderStats();
    scheduleSaveSessionState();
  });
  document.getElementById("chkAutoBpm")?.addEventListener("change", scheduleSaveSessionState);
  document.getElementById("inpBpmStep")?.addEventListener("change", scheduleSaveSessionState);
  document.getElementById("inpBpmMax")?.addEventListener("change", scheduleSaveSessionState);

  document.getElementById("btnDemo").addEventListener("click", playDemo);
  document.getElementById("btnMelodyLoop").addEventListener("click", toggleMelodyLoop);
  document.getElementById("btnMetro").addEventListener("click", toggleMetronome);
  document.getElementById("btnRestartRun").addEventListener("click", () => resetTutorRun());
  initProgressScrubber();
  document.getElementById("btnLogManualRep").addEventListener("click", () => completeTutorRun(true));
  document.getElementById("btnBarLessonLock")?.addEventListener("click", () => {
    setLessonLocked(!state.lessonLocked, { persist: true, toast: true });
  });
  document.getElementById("chkAutoLessonSwitch")?.addEventListener("change", e => {
    setLessonLocked(!e.target.checked, { persist: true, toast: true });
  });
  document.getElementById("chkShowFingers").addEventListener("change", () => {
    applyKeyFingersAndTarget();
    renderTutorStage();
    scheduleSaveSessionState();
  });
  document.getElementById("btnRotL").addEventListener("click", () => rotateMode(-1));
  document.getElementById("btnRotR").addEventListener("click", () => rotateMode(1));
  document.getElementById("btnCompare").addEventListener("click", e => {
    state.compareOpen = !state.compareOpen;
    document.getElementById("compareBox").classList.toggle("open", state.compareOpen);
    e.target.classList.toggle("btn-amber", state.compareOpen);
    renderAll(false);
  });
  document.getElementById("btnSpider").addEventListener("click", e => {
    state.spiderMode = !state.spiderMode;
    e.currentTarget.classList.toggle("btn-active", state.spiderMode);
    renderCircle();
  renderTonnetz();
    scheduleSaveSessionState();
  });
  document.getElementById("btnTonnetzSpinL")?.addEventListener("click", () => spinTonnetzCylinder(TONNETZ_STEP_ANGLE_RAD));
  document.getElementById("btnTonnetzSpinR")?.addEventListener("click", () => spinTonnetzCylinder(-TONNETZ_STEP_ANGLE_RAD));
  document.getElementById("btnTonnetzClear")?.addEventListener("click", () => {
    clearTonnetzLatched();
    showToast("Cleared latched Tonnetz notes & chords");
  });
  document.getElementById("btnTonnetzAutoLock")?.addEventListener("click", () => {
    const nextLocked = !isTonnetzAutoMoveLocked();
    setTonnetzAutoMoveLocked(nextLocked, { persist: true });
    showToast(
      nextLocked
        ? "🔒 Tonnetz Auto-Move Locked — Cylinder stays fixed"
        : "🔓 Tonnetz Auto-Move ON — Cylinder smoothly follows played notes & chords"
    );
  });

  document.querySelectorAll("#libTypeSeg .seg-btn").forEach(b => b.addEventListener("click", () => {
    state.libType = b.dataset.lib;
    state.libCat = "All";
    document.querySelectorAll("#libTypeSeg .seg-btn").forEach(x => x.classList.toggle("active", x.dataset.lib === state.libType));
    renderLibrary();
  }));
  document.getElementById("inpLibSearch").addEventListener("input", e => {
    state.libQuery = e.target.value;
    if (isFreeMidiUrl(state.libQuery) && state.libType !== "song") {
      state.libType = "song";
      state.libCat = "All";
      document.querySelectorAll("#libTypeSeg .seg-btn").forEach(x => x.classList.toggle("active", x.dataset.lib === "song"));
    }
    renderLibrary();
  });

  const inpFreeMidiUrl = document.getElementById("inpFreeMidiUrl");
  document.getElementById("btnImportFreeMidiUrl")?.addEventListener("click", () => {
    handleFreeMidiUrlImport(inpFreeMidiUrl?.value || "", { autoOpen: true });
  });
  inpFreeMidiUrl?.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleFreeMidiUrlImport(inpFreeMidiUrl.value, { autoOpen: true });
    }
  });
  document.getElementById("btnFreeMidiBookmarklet")?.addEventListener("click", e => {
    e.preventDefault();
    showToast("Drag '★ Send to Dhwani' to your browser Bookmarks Bar, then click it on any freemidi.org song page!");
  });

  document.querySelectorAll("#libLevelSeg .seg-btn").forEach(b => b.addEventListener("click", () => {
    state.libLevel = b.dataset.level || "All";
    syncSongFilterButtons();
    renderLibrary({ skipOnlineRefresh: true });
  }));
  document.querySelectorAll("#libSourceSeg .seg-btn").forEach(b => b.addEventListener("click", () => {
    state.libSource = b.dataset.source || "All";
    syncSongFilterButtons();
    renderLibrary({ skipOnlineRefresh: true });
  }));
  document.getElementById("btnLibFits49")?.addEventListener("click", () => {
    state.libFits49 = !state.libFits49;
    syncSongFilterButtons();
    renderLibrary({ skipOnlineRefresh: true });
  });
  document.getElementById("btnLibOnlineToggle")?.addEventListener("click", () => {
    state.libOnlineEnabled = !state.libOnlineEnabled;
    syncSongFilterButtons();
    scheduleOnlineSearch({ immediate: true });
  });
  window.addEventListener("focus", () => {
    if (state.localRouterConnected && state.activeView === "library" && state.libType === "song") {
      refreshDownloadsInbox({ render: true });
    }
  });

  const inpImportScore = document.getElementById("inpImportScore");
  document.getElementById("btnImportScore")?.addEventListener("click", () => inpImportScore?.click());
  inpImportScore?.addEventListener("change", async e => {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    if (!files.length) return;
    let addedCount = 0;
    let lastPiece = null;
    for (const file of files) {
      try {
        const buf = await file.arrayBuffer();
        const piece = await parseScoreFileToPiece(file.name, buf, {
          group: "My Imported Songs",
          source: "My Imports",
          license: "User Imported",
          imported: true,
          maxEvents: 1000
        });
        const res = await persistUserImportedPiece(piece);
        lastPiece = piece;
        addedCount++;
        if (!res.ok) showToast(`Loaded ${piece.name} (browser storage full — session only)`);
      } catch (err) {
        console.warn("Score import error:", file.name, err);
        showToast(`Import failed (${file.name}): ${err.message}`);
      }
    }
    if (addedCount > 0) {
      state.libType = "song";
      state.libCat = "All";
      state.libLevel = "All";
      state.libSource = "My Imports";
      state.libFits49 = false;
      document.querySelectorAll("#libTypeSeg .seg-btn").forEach(x => x.classList.toggle("active", x.dataset.lib === "song"));
      syncSongFilterButtons();
      populateSelectors();
      renderLibrary({ skipOnlineRefresh: true });
      renderBadgeCase();
      if (lastPiece) {
        showToast(`Imported ${addedCount === 1 ? lastPiece.name : `${addedCount} scores`} into My Imports!`);
      }
    }
  });

  // Settings Tab: Appearance, Chromatic Particle-Sheet BG & Custom Theme Editor
  document.getElementById("selUiTheme").addEventListener("change", e => {
    selectUiTheme(e.target.value, { persist: true, toast: true });
  });
  document.getElementById("selFluidBg")?.addEventListener("change", e => {
    state.fluidBg = setFluidBgIntensity(e.target.value, { persist: true });
    showToast(`Particle backdrop: ${state.fluidBg}`);
  });
  document.getElementById("inpThemeName")?.addEventListener("input", e => {
    if (!themeDraft) return;
    themeDraft.name = e.target.value;
    const txt = document.getElementById("txtThemeJson");
    if (txt) txt.value = exportThemeJson(themeDraft);
  });
  document.getElementById("selThemeBaseType")?.addEventListener("change", e => {
    if (!themeDraft) return;
    themeDraft.type = e.target.value === "light" ? "light" : "dark";
    applyThemeToDocument(themeDraft, { persist: false });
    updateQuickThemeButton(themeDraft);
    refreshFluidBgTheme();
    refreshCascadeTheme();
    renderCircle();
  renderTonnetz();
    const txt = document.getElementById("txtThemeJson");
    if (txt) txt.value = exportThemeJson(themeDraft);
  });
  document.getElementById("btnApplyThemeJson")?.addEventListener("click", () => {
    const txt = document.getElementById("txtThemeJson");
    if (!txt) return;
    const res = parseThemeJson(txt.value);
    if (!res.ok) {
      showToast(`Invalid Theme JSON: ${res.error}`);
      return;
    }
    themeDraft = res.theme;
    applyThemeToDocument(themeDraft, { persist: false });
    loadThemeIntoEditor(themeDraft);
    updateQuickThemeButton(themeDraft);
    refreshFluidBgTheme();
    refreshCascadeTheme();
    renderCircle();
  renderTonnetz();
    showToast(`Previewing "${themeDraft.name}" — click Save Custom Theme to keep it.`);
  });
  document.getElementById("btnSaveCustomTheme")?.addEventListener("click", () => {
    if (!themeDraft) return;
    const nameInput = document.getElementById("inpThemeName")?.value?.trim();
    const saved = saveCustomTheme({
      ...themeDraft,
      id: themeDraft.builtin ? undefined : themeDraft.id,
      name: nameInput || themeDraft.name || "Custom Theme"
    });
    if (!saved) {
      showToast("Could not save theme.");
      return;
    }
    selectUiTheme(saved.id, { persist: true, toast: false });
    showToast(`Saved custom theme: ${saved.name}`);
  });
  document.getElementById("btnResetThemeDraft")?.addEventListener("click", () => {
    selectUiTheme(state.uiTheme, { persist: false, toast: false });
    showToast("Reloaded active theme.");
  });
  document.getElementById("btnDeleteCustomTheme")?.addEventListener("click", () => {
    const cur = findThemeById(state.uiTheme);
    if (!cur || cur.builtin) return;
    if (!confirm(`Delete custom theme "${cur.name}"?`)) return;
    deleteCustomTheme(cur.id);
    selectUiTheme("ebony", { persist: true, toast: false });
    showToast(`Deleted custom theme: ${cur.name}`);
  });
  document.getElementById("btnExportThemeJson")?.addEventListener("click", () => {
    if (!themeDraft) return;
    const slug = (themeDraft.name || "custom-theme").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "theme";
    const blob = new Blob([exportThemeJson(themeDraft)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}.dhwani-theme.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Exported ${a.download}`);
  });
  document.getElementById("btnImportThemeJson")?.addEventListener("click", () => {
    document.getElementById("hiddenThemeInput")?.click();
  });
  document.getElementById("hiddenThemeInput")?.addEventListener("change", async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = parseThemeJson(text);
    e.target.value = "";
    if (!res.ok) {
      showToast(`Theme import failed: ${res.error}`);
      return;
    }
    const saved = saveCustomTheme(res.theme);
    if (saved) {
      selectUiTheme(saved.id, { persist: true, toast: false });
      showToast(`Imported & applied theme: ${saved.name}`);
    }
  });

  // Settings Tab: Audio & Humanize
  document.getElementById("selTimbre").addEventListener("change", e => setInstrument(e.target.value, { toast: true }));
  document.getElementById("selTopTimbre").addEventListener("change", e => setInstrument(e.target.value, { toast: true }));
  document.getElementById("selHumanizePreset")?.addEventListener("change", e => {
    setHumanizePreset(e.target.value, { persist: true, toast: true });
  });

  // Settings Tab: Hardware & Key Lights
  document.getElementById("selKeyRange").addEventListener("change", e => {
    state.keyCount = parseInt(e.target.value, 10);
    if (state.keyCount !== 49) {
      state.lhBaseOct = 48;
      state.rhBaseOct = 60;
    }
    buildTutorSteps();
    buildPianoDOM();
    updateFirmwareBanner();
    scheduleSaveSessionState();
    if (document.getElementById("chkAutoSync")?.checked) scheduleHardwareSync(false, 60);
  });
  document.getElementById("colRoot").addEventListener("input", e => {
    state.rootColor = e.target.value;
    state.useCustomColors = true;
    updatePaletteUI();
    savePalettePreference();
    renderAll(true, 140);
  });
  document.getElementById("colScale").addEventListener("input", e => {
    state.scaleColor = e.target.value;
    state.scaleAltColor = deriveCompanionHex(state.scaleColor);
    state.useCustomColors = true;
    updatePaletteUI();
    savePalettePreference();
    renderAll(true, 140);
  });
  document.getElementById("colPlay").addEventListener("input", e => {
    state.playColor = e.target.value;
    state.useCustomColors = true;
    updatePaletteUI();
    savePalettePreference();
    document.getElementById("pianoKeys").style.setProperty("--play-color", state.playColor);
    renderPlayingState();
    if (document.getElementById("chkAutoSync")?.checked) scheduleHardwareSync(false, 80);
  });
  document.getElementById("selLightProto").addEventListener("change", e => {
    const v = e.target.value;
    const lbl = document.getElementById("lblDeviceTarget");
    const inp = document.getElementById("inpDeviceTarget");
    if (v === "roli_sysex") { lbl.textContent = "ROLI Topology Index"; inp.value = "0"; }
    else if (v === "blocksd_ws") { lbl.textContent = "blocksd WebSocket URL"; inp.value = "ws://127.0.0.1:8765"; }
    else { lbl.textContent = "MIDI Channel (1–16)"; inp.value = "1"; }
    updateFirmwareBanner();
    if (document.getElementById("chkAutoSync")?.checked) scheduleHardwareSync(false, 60);
  });

  document.getElementById("btnUsbMidi").addEventListener("click", () => connectUsbMidi(false));
  document.getElementById("btnBleMidi").addEventListener("click", connectBleMidi);
  document.getElementById("selMidiIn").addEventListener("change", () => bindSelectedMidiPorts(true));
  document.getElementById("selMidiOut").addEventListener("change", () => bindSelectedMidiPorts(true));

  document.getElementById("inpBridgePort").addEventListener("change", e => {
    const nextPort = setBridgePort(e.target.value);
    e.target.value = String(nextPort);
    if (isBridgeConnected()) {
      disconnectBridge(false);
      connectBridge({ port: nextPort, manual: true });
    }
  });
  document.getElementById("btnBridgeConnect").addEventListener("click", () => {
    if (isBridgeConnected()) disconnectBridge(true);
    else connectBridge({ port: setBridgePort(document.getElementById("inpBridgePort").value), manual: true });
  });
  document.getElementById("chkBridgeAutoConnect").addEventListener("change", e => {
    state.bridgeAutoConnect = e.target.checked;
    saveBridgePreferences();
    if (state.bridgeAutoConnect && !isBridgeConnected()) {
      connectBridge({ port: getBridgePort(), manual: false });
    }
  });
  document.getElementById("chkBridgeAutoMute").addEventListener("change", e => {
    state.bridgeAutoMute = e.target.checked;
    saveBridgePreferences();
    if (state.bridgeAutoMute && isBridgeConnected()) {
      setInstrument("mute", { toast: false, persist: false });
    } else if (!state.bridgeAutoMute && isBridgeConnected() && !state.dawMidiOut && state.timbre === "mute") {
      loadInstrumentPreference();
    }
  });
  document.getElementById("chkBridgeBpmSync").addEventListener("change", e => {
    state.bridgeBpmSync = e.target.checked;
    saveBridgePreferences();
    refreshBridgeBpmSync();
  });
  document.getElementById("btnTestBridge").addEventListener("click", testBridgeNote);

  document.getElementById("selDawMidiOut").addEventListener("change", () => bindDawMidiPort(true));
  document.getElementById("selDawMidiCh").addEventListener("change", e => {
    state.dawMidiChannel = Math.max(1, Math.min(16, parseInt(e.target.value, 10) || 1));
    saveDawMidiPreference();
    updateDawMidiUI();
  });
  document.getElementById("chkDawAutoMute").addEventListener("change", e => {
    state.dawAutoMute = e.target.checked;
    saveDawMidiPreference();
    if (state.dawAutoMute && state.dawMidiOut) setInstrument("mute", { toast: false, persist: false });
  });
  document.getElementById("chkDawMidiThru").addEventListener("change", e => {
    state.dawMidiThru = e.target.checked;
    saveDawMidiPreference();
    updateDawMidiUI();
  });
  document.getElementById("btnTestDawMidi").addEventListener("click", testDawMidiNote);
  document.getElementById("btnPushLights").addEventListener("click", () => {
    claimHardwareLeader("manual-sync");
    syncHardwareLights(false, true);
  });
  document.getElementById("btnClearLights").addEventListener("click", () => {
    claimHardwareLeader("manual-clear");
    syncHardwareLights(true, true);
  });
  document.getElementById("btnTestSysEx").addEventListener("click", () => {
    claimHardwareLeader("manual-test");
    syncHardwareLights(false, true);
  });

  const onProgressLoaded = () => { renderProgressView(); renderTutorHeaderStats(); renderLibrary(); };
  document.getElementById("btnPickSaveFile").addEventListener("click", pickSaveFileLocation);
  document.getElementById("btnDrawerPickFile").addEventListener("click", pickSaveFileLocation);
  document.getElementById("btnOpenProgressFile").addEventListener("click", () => openProgressFile(onProgressLoaded));
  document.getElementById("btnDrawerOpenFile").addEventListener("click", () => openProgressFile(onProgressLoaded));
  document.getElementById("btnSaveNow").addEventListener("click", () => writeProgressToLinkedFile(false));
  document.getElementById("fileSyncBadge").addEventListener("click", () => {
    if (state.fileHandle) writeProgressToLinkedFile(false);
  });
  document.getElementById("btnExportJson").addEventListener("click", exportProgressDownload);
  document.getElementById("hiddenFileInput").addEventListener("change", async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    await applyLoadedProgressJson(text, null, onProgressLoaded);
    e.target.value = "";
  });
  document.getElementById("btnResetProgress").addEventListener("click", () => {
    if (!confirm("Reset all saved practice counts, best BPMs, and history?")) return;
    state.progress = createEmptyProgress();
    saveBrowserProgress();
    if (state.fileHandle) writeProgressToLinkedFile(true);
    onProgressLoaded();
    showToast("Progress reset.");
  });

  const KB_MAP = { a:60, w:61, s:62, e:63, d:64, f:65, t:66, g:67, y:68, h:69, u:70, j:71, k:72 };
  const heldKeys = new Set();
  window.addEventListener("keydown", e => {
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;
    if (e.key === "Escape") {
      stopDemoPlayback();
      stopMelodyLoop();
      stopLibraryAudition();
      return;
    }
    const k = e.key.toLowerCase();
    if (KB_MAP[k] && !heldKeys.has(k)) {
      heldKeys.add(k);
      const vel = humanizeSingleTouch(KB_MAP[k], state.humanizePreset).velocity;
      onUserNoteOn(KB_MAP[k], vel, `kb_${k}`);
      sendDawNote(KB_MAP[k], true, vel);
      if (document.getElementById("chkFlashLive")?.checked) sendLiveNoteFlash(KB_MAP[k], true);
    }
  });
  const releaseComputerKey = k => {
    if (!heldKeys.has(k)) return;
    heldKeys.delete(k);
    const midi = KB_MAP[k];
    const keepVisual = midiArbiter.isNoteHeld(midi) || timedNoteTokens.has(midi);
    onUserNoteOff(midi, `kb_${k}`, false, keepVisual);
    sendDawNote(midi, false, 0);
    if (!keepVisual && document.getElementById("chkFlashLive")?.checked) sendLiveNoteFlash(midi, false);
  };
  window.addEventListener("keyup", e => {
    const k = e.key.toLowerCase();
    if (KB_MAP[k]) releaseComputerKey(k);
  });
  window.addEventListener("blur", () => {
    [...heldKeys].forEach(releaseComputerKey);
  });
}

async function boot() {
  state.progress = loadBrowserProgress();

  const [scalesRes, chordsRes, arpsRes, piecesRes, theoryRes, histRes, wikiRes, songsRes, palRes, citeRes, routerInfo] = await Promise.all([
    fetch("./data/scales.json").then(r => r.json()),
    fetch("./data/chords.json").then(r => r.json()),
    fetch("./data/arpeggios.json").then(r => r.json()),
    fetch("./data/pieces.json").then(r => r.json()),
    fetch("./data/theory.json").then(r => r.json()),
    fetch("./data/history.json").then(r => r.json()),
    fetch("./data/wikipedia.json").then(r => r.json()),
    fetch("./data/songs.json").then(r => r.json()),
    fetch("./data/palettes.json").then(r => r.json()),
    fetch("./data/citations.json").then(r => r.json()),
    detectLocalRouter()
  ]);

  state.localRouterConnected = Boolean(routerInfo?.connected);
  state.localRouterInboxDir = routerInfo?.inboxDir || "";
  updateRouterStatusUI();

  library.roliFirmwareScales = scalesRes.roliFirmwareScales;
  library.scales = scalesRes.scales;
  library.chords = chordsRes;
  library.arpeggios = arpsRes;
  const basePieces = Array.isArray(piecesRes) ? piecesRes : [];
  const baseIds = new Set(basePieces.map(b => b.id));
  const mergedUser = new Map();
  for (const u of loadImportedPieces()) {
    if (!baseIds.has(u.id)) mergedUser.set(u.id, u);
  }
  if (state.localRouterConnected) {
    const diskSongs = await loadRouterUserSongs();
    for (const d of diskSongs) {
      if (!baseIds.has(d.id)) mergedUser.set(d.id, d);
    }
    refreshDownloadsInbox({ render: false }).catch(() => {});
  }
  library.pieces = [...basePieces, ...mergedUser.values()];
  library.theoryDrills = Array.isArray(theoryRes) ? theoryRes : [];
  library.history = histRes;
  library.wikipedia = wikiRes;
  library.songs = songsRes;
  library.palettes = palRes;
  library.citations = citeRes;

  initHardwareLeaderArbiter();

  initMidiCallbacks({
    onNoteOn: (midi, velNorm, voiceId) => handleArbitratedNoteOn("hw", midi, velNorm, voiceId, false),
    onNoteOff: (midi, voiceId) => handleArbitratedNoteOff("hw", midi, voiceId, false),
    onSustainRelease: () => notifyTutorSustainRelease(),
    onDawOutChanged: (port, userInitiated) => {
      if (port && state.dawAutoMute) {
        setInstrument("mute", { toast: false, persist: false });
      } else if (!port && userInitiated && state.timbre === "mute" && !isBridgeConnected()) {
        loadInstrumentPreference();
      }
    }
  });
  initBridgeCallbacks({
    onNoteOn: (midi, velNorm, voiceId) => handleArbitratedNoteOn("bridge", midi, velNorm, voiceId, true),
    onNoteOff: (midi, voiceId, forceCleanup = false) => handleArbitratedNoteOff("bridge", midi, voiceId, true, forceCleanup),
    onSustain: down => {
      state.sustainDown = down;
      if (!down) {
        releaseVoiceIds(state.sustainedNotes);
        state.sustainedNotes.clear();
        notifyTutorSustainRelease();
      }
    },
    onPitchBend: (ch, value14) => {
      const mpe = document.getElementById("chkMpe")?.checked ?? true;
      const semis = ((value14 - 8192) / 8192) * (mpe ? 48 : 2);
      setChannelBend(ch, semis, mpe);
    },
    onBpm: bpm => {
      if (!(state.bridgeBpmSync ?? true)) return;
      const nextBpm = Math.max(20, Math.min(300, Math.round(bpm)));
      if (state.bpm !== nextBpm) {
        state.bpm = nextBpm;
        const inpBpm = document.getElementById("inpBpm");
        if (inpBpm) inpBpm.value = String(nextBpm);
        renderTutorHeaderStats();
      }
    },
    onConnectionChange: connected => {
      updateDawMidiUI();
      if (connected && (state.bridgeAutoMute ?? true)) {
        setInstrument("mute", { toast: false, persist: false });
      } else if (!connected && !state.dawMidiOut && state.timbre === "mute") {
        loadInstrumentPreference();
      }
    }
  });
  initCircleCallbacks({
    getTitle: getCurrentItemDisplayName,
    onPlayMidi: triggerTimedNote,
    onToggleCustomPc: pc => {
      if (pc === 0 || state.practiceMode === "chord" || state.practiceMode === "song" || state.practiceMode === "theory") {
        triggerTimedNote(60 + state.root + pc, 320);
        return;
      }
      const idx = state.scaleAPcs.indexOf(pc);
      if (idx >= 0) state.scaleAPcs.splice(idx, 1);
      else {
        state.scaleAPcs.push(pc);
        state.scaleAPcs.sort((a, b) => a - b);
        triggerTimedNote(60 + state.root + pc, 300);
      }
      renderAll(true);
    }
  });
  initTonnetzCallbacks({
    onPlayNote: midi => triggerTimedNote(midi, 360),
    onPlayTriad: midis => {
      midis.forEach((m, i) => {
        const h = humanizeNote({ midi: m, chordIndex: i, chordSize: midis.length, presetId: state.humanizePreset });
        setTimeout(() => triggerTimedNote(m, Math.round(540 * h.durationScale), h.velocity), h.delayMs);
      });
    }
  });
  setStarStageRenderHook(renderSecretStarViews);
  initTutorCallbacks({
    onTriggerTimedNote: triggerTimedNote,
    onScheduleDemoNote: scheduleDemoNote,
    onStopDemoNotes: clearDemoVisualNotes,
    onVisualRefresh: () => { renderCircle(); renderTonnetz(); renderSecretStarViews(); },
    onProgressUpdated: () => { renderProgressView(); renderLibrary(); renderLearnBadgePill(); },
    onBadgeUnlocked: payload => {
      showBadgeUnlockBanner(payload);
      renderLearnBadgePill();
      renderBadgeCase();
    },
    onTargetNotesChanged: notes => { if (document.getElementById("chkFlashLive")?.checked) setHardwareTargetNotes(notes); },
    onHandAutoChanged: (newHand) => {
      updateHandUI();
      const lbl = newHand === "lh" ? "Left Hand (C2–B3)" : newHand === "both" ? "Both Hands (LH + RH)" : "Right Hand (C4–C6)";
      showToast(`Auto-Hand → ${lbl}`);
    }
  });

  populateSelectors();
  wireEvents();
  initStarZoomPan();

  // Initialize Chromatic Particle-Sheet Background & Saved UI Theme
  initFluidBackground();
  state.fluidBg = loadFluidBgPreference();
  const selFluid = document.getElementById("selFluidBg");
  if (selFluid) selFluid.value = state.fluidBg;
  selectUiTheme(loadSavedThemeId(), { persist: false, toast: false });

  updateHandUI();
  updateFileSyncUI("none");
  restoreFileHandle();
  startAutoSaveLoop();
  loadInstrumentPreference();
  loadHumanizePreference();
  loadLessonLockPreference();
  loadTonnetzAutoMoveLock();
  loadVizPanelCollapse();
  initHoverHelp();
  loadPalettePreference();
  loadHwMidiPreference();
  loadDawMidiPreference();
  loadBridgePreferences();
  restoreSessionState();
  syncStarControlsUI();
  if (state.practiceMode === "song") {
    const activePiece = getPieceMeta(state.pieceId);
    if (activePiece && (!Array.isArray(activePiece.events) || activePiece.events.length === 0) && activePiece.scoreUrl) {
      await ensurePieceEventsLoaded(activePiece).catch(() => {});
    }
  }
  window.addEventListener("pagehide", flushSessionState);
  window.addEventListener("beforeunload", flushSessionState);
  renderAll(false);
  renderLibrary();
  renderProgressView();
  if (navigator.requestMIDIAccess) connectUsbMidi(true);
  startBridgeAutoConnect();

  // Direct website handoff (?importUrl=https://freemidi.org/download3-...) from the 'Send to Dhwani' bookmarklet
  try {
    const params = new URLSearchParams(window.location.search);
    const pendingImport = params.get("importUrl");
    if (pendingImport && isFreeMidiUrl(pendingImport)) {
      params.delete("importUrl");
      const qs = params.toString();
      const cleanUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
      window.history.replaceState({}, "", cleanUrl);
      await handleFreeMidiUrlImport(pendingImport, { autoOpen: true });
    }
  } catch (err) {
    console.warn("Deep-link importUrl error:", err);
  }
}

boot().catch(err => {
  console.error("Boot failed:", err);
  showToast(`Startup error: ${err.message} (serve via HTTP, not file://)`);
});
