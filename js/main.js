import {
  state, library, NOTE_SHARP, NOTE_FLAT, BLACK_PCS,
  getScaleMeta, getChordMeta, getArpMeta, getActiveRelPcs, getKeyboardBounds,
  getPitchColor, deriveCompanionHex, scaleDegreeToMidi, showToast
} from "./state.js";
import {
  generateScaleFingerings, getChordFingerings, getArpFingeringsForKey, findRoliFirmwareMatch
} from "./fingering.js";
import { INSTRUMENTS, normalizeTimbreId, startVoice, stopVoice, setChannelBend, releaseVoiceIds } from "./audio.js";
import {
  createEmptyProgress, loadBrowserProgress, saveBrowserProgress, restoreFileHandle,
  writeProgressToLinkedFile, startAutoSaveLoop, exportProgressDownload, pickSaveFileLocation,
  openProgressFile, applyLoadedProgressJson, updateFileSyncUI
} from "./storage.js";
import {
  initMidiCallbacks, updateFirmwareBanner, scheduleHardwareSync, syncHardwareLights,
  sendLiveNoteFlash, setHardwareTargetNotes, setHardwareHoverChordNotes,
  connectUsbMidi, connectBleMidi, bindSelectedMidiPorts,
  sendDawNote, bindDawMidiPort, loadDawMidiPreference, saveDawMidiPreference,
  updateDawMidiUI, testDawMidiNote
} from "./midi-roli.js";
import {
  midiArbiter, initBridgeCallbacks, isBridgeConnected, connectBridge, disconnectBridge,
  startBridgeAutoConnect, loadBridgePreferences, saveBridgePreferences, setBridgePort,
  getBridgePort, testBridgeNote, refreshBridgeBpmSync
} from "./bridge.js";
import { initCircleCallbacks, renderCircle } from "./circle.js";
import {
  initTutorCallbacks, detectLiveChord, getCurrentItemDisplayName,
  buildTutorSteps, resetTutorRun, renderTutorStage, renderTutorHeaderStats, applyKeyFingersAndTarget,
  evaluateTutorInput, completeTutorRun, toggleMetronome, playDemo, toggleMelodyLoop
} from "./tutor.js";
import { hydrateWikipediaBox } from "./wikipedia.js";

/* ================= NOTE INPUT & TIMED PLAYBACK ================= */
function onUserNoteOn(midi, velNorm, voiceId) {
  startVoice(voiceId, midi, velNorm);
  state.playingMidiNotes.add(midi);
  renderPlayingState();
  evaluateTutorInput(midi);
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
  }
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

function triggerTimedNote(midi, durationMs = 340, velocity = 0.8, sendOut = true) {
  const vid = `auto_${midi}_${Math.random()}`;
  const tok = {};
  if (timedNoteTokens.has(midi)) {
    sendDawNote(midi, false, 0);
  }
  timedNoteTokens.set(midi, tok);
  startVoice(vid, midi, velocity);
  sendDawNote(midi, true, velocity);
  state.playingMidiNotes.add(midi);
  renderPlayingState();
  if (sendOut && document.getElementById("chkFlashLive").checked) sendLiveNoteFlash(midi, true);
  setTimeout(() => {
    stopVoice(vid);
    if (timedNoteTokens.get(midi) !== tok) return;
    timedNoteTokens.delete(midi);
    sendDawNote(midi, false, 0);
    if (!midiArbiter.isNoteHeld(midi)) {
      state.playingMidiNotes.delete(midi);
      renderPlayingState();
      if (sendOut && document.getElementById("chkFlashLive").checked) sendLiveNoteFlash(midi, false);
    }
  }, durationMs);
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

  if (state.practiceMode === "scale") {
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
    const songs = (Array.isArray(exactKeySongs) && exactKeySongs.length > 0) ? exactKeySongs : fallbackSongs;
    const rootDisplay = names[state.root];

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
        if (document.getElementById("chkFlashLive").checked) setHardwareHoverChordNotes(chordMidis);
      });
      btn.addEventListener("mouseleave", () => {
        state.hoverChordPcs = null;
        state.hoverChordMidis = null;
        renderPlayingState();
        if (document.getElementById("chkFlashLive").checked) setHardwareHoverChordNotes([]);
      });
      btn.addEventListener("click", () => {
        chordMidis.forEach((midi, idx) => {
          setTimeout(() => triggerTimedNote(midi, 900, 0.76), idx * 25);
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

  const { start, count } = getKeyboardBounds();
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
    applyKeyStyle(el, pc);

    el.innerHTML = `<span class="k-seq"></span><span class="k-finger"></span><span class="k-dot"></span><span class="k-label">${NOTE_SHARP[pc]}${pc === 0 ? oct : ""}</span>`;
    bindVirtualKeyEvents(el, midi);
    container.appendChild(el);
  });

  const whiteWidthPct = 100 / whiteNotes.length;
  let whiteIndex = 0;
  for (let i = 0; i < count; i++) {
    const midi = start + i;
    const pc = midi % 12;
    if (!BLACK_PCS.has(pc)) { whiteIndex++; continue; }
    const el = document.createElement("div");
    el.className = "key-black";
    el.dataset.midi = midi;
    el.style.width = `${whiteWidthPct * 0.64}%`;
    el.style.left = `calc(${whiteIndex * whiteWidthPct}% - ${whiteWidthPct * 0.32}%)`;
    applyKeyStyle(el, pc);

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
    onUserNoteOn(midi, 0.82, `mouse_${midi}`);
    sendDawNote(midi, true, 0.82);
    if (document.getElementById("chkFlashLive").checked) sendLiveNoteFlash(midi, true);
  };
  const up = () => {
    if (!isPressed) return;
    isPressed = false;
    const keepVisual = midiArbiter.isNoteHeld(midi) || timedNoteTokens.has(midi);
    onUserNoteOff(midi, `mouse_${midi}`, false, keepVisual);
    sendDawNote(midi, false, 0);
    if (!keepVisual && document.getElementById("chkFlashLive").checked) sendLiveNoteFlash(midi, false);
  };
  el.addEventListener("pointerdown", down);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("pointerleave", up);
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
  renderCircle();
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
    stepMs = 48;
    durMs = 900;
  } else {
    const refPcs = state.scaleAPcs && state.scaleAPcs.length ? state.scaleAPcs : [0, 2, 4, 5, 7, 9, 11];
    notes = item.degrees.slice(0, 12).map(d => scaleDegreeToMidi(refPcs, state.root, d, 60));
    stepMs = 145;
    durMs = 230;
  }

  notes.forEach((midi, idx) => {
    const t = setTimeout(() => triggerTimedNote(midi, durMs, 0.72, true), idx * stepMs);
    libAuditionTimers.push(t);
  });

  const totalMs = Math.max(0, notes.length - 1) * stepMs + durMs + 60;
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

function renderLibrary() {
  stopLibraryAudition();
  document.getElementById("cntScales").textContent = library.scales.length;
  document.getElementById("cntChords").textContent = library.chords.length;
  document.getElementById("cntArps").textContent   = library.arpeggios.length;

  const items = state.libType === "scale" ? library.scales : state.libType === "chord" ? library.chords : library.arpeggios;
  const histBucket = state.libType === "scale" ? library.history.scales : state.libType === "chord" ? library.history.chords : library.history.arpeggios;
  const typeNoun = state.libType === "scale" ? "scales" : state.libType === "chord" ? "chords" : "arpeggios";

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
    b.addEventListener("click", () => { state.libCat = c; renderLibrary(); });
    catWrap.appendChild(b);
  });

  const q = state.libQuery.trim().toLowerCase();
  const filtered = items.filter(it => {
    if (state.libCat !== "All" && it.group !== state.libCat) return false;
    if (!q) return true;
    const h = histBucket[it.id] || "";
    return (it.name + " " + it.group + " " + (it.desc || "") + " " + (it.symbol || "") + " " + h).toLowerCase().includes(q);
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
    empty.innerHTML = `
      <p>No ${typeNoun} match "${escapeHtml(state.libQuery.trim())}".</p>
      <button type="button" class="btn-subtle btn-sm" id="btnClearLibFilter">Clear filter</button>
    `;
    dir.appendChild(empty);
    const clearBtn = empty.querySelector("#btnClearLibFilter");
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        state.libQuery = "";
        state.libCat = "All";
        const inp = document.getElementById("inpLibSearch");
        if (inp) inp.value = "";
        renderLibrary();
      });
    }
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
                 || (state.libType === "arpeggio" && state.arpId === it.id && state.practiceMode === "arpeggio");
      row.className = "lib-row" + (isSel ? " selected" : "");
      row.setAttribute("role", "button");
      row.setAttribute("tabindex", "0");

      const keyPrefix = state.libType === "scale" ? `scale:${it.id}:`
        : state.libType === "chord" ? `chord:${it.id}:` : `arpeggio:${it.id}:`;
      const totalForItem = Object.values(state.progress.records)
        .filter(r => r.key.startsWith(keyPrefix))
        .reduce((acc, r) => acc + r.count, 0);

      const chordSymHtml = state.libType === "chord"
        ? `<span class="lib-row-symbol">${escapeHtml(NOTE_SHARP[state.root] + (it.symbol || ""))}</span>`
        : "";
      const activeTagHtml = isSel ? `<span class="lib-row-active-tag">Active</span>` : "";

      const histText = histBucket[it.id] || "";
      const primaryText = `${it.name} ${it.group} ${it.desc || ""} ${it.symbol || ""}`.toLowerCase();
      const histMatchHtml = (q && !primaryText.includes(q) && histText.toLowerCase().includes(q))
        ? `<div class="lib-row-match">${escapeHtml(histText)}</div>`
        : "";

      const practicedHtml = totalForItem > 0
        ? `<span class="lib-practiced${totalForItem >= 5 ? " mastered" : ""}" title="Completed ${totalForItem}×">${totalForItem}×</span>`
        : "";

      row.innerHTML = `
        <div class="lib-row-main">
          <div class="lib-row-title-line">
            <span class="lib-row-name">${escapeHtml(it.name)}</span>
            ${chordSymHtml}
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
          <button type="button" class="lib-audition-btn" title="Preview in ${escapeHtml(NOTE_SHARP[state.root])}" aria-label="Preview sound">${playSvg}</button>
          <span class="lib-row-arrow" aria-hidden="true">→</span>
        </div>
      `;

      const auditionBtn = row.querySelector(".lib-audition-btn");
      if (auditionBtn) {
        auditionBtn.addEventListener("click", e => {
          e.stopPropagation();
          auditionLibraryItem(state.libType, it, auditionBtn);
        });
      }

      const openItem = () => {
        stopLibraryAudition();
        setPracticeMode(state.libType);
        if (state.libType === "scale") {
          state.scaleAId = it.id;
          state.scaleAPcs = [...it.pcs];
          document.getElementById("selScaleA").value = it.id;
        } else if (state.libType === "chord") {
          state.chordAId = it.id;
          document.getElementById("selChordA").value = it.id;
        } else {
          state.arpId = it.id;
          document.getElementById("selArpPattern").value = it.id;
        }
        switchView("practice");
        renderAll(true, 30);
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
}

function renderProgressView() {
  const prog = state.progress;
  const recs = Object.values(prog.records).sort((a, b) => (b.lastPracticed || "").localeCompare(a.lastPracticed || ""));
  document.getElementById("statTotalReps").textContent = prog.totalReps || 0;
  document.getElementById("statUnique").textContent = recs.length;
  document.getElementById("statStreak").textContent = `${prog.streakDays || 0} day${prog.streakDays === 1 ? "" : "s"}`;
  document.getElementById("statMastered").textContent = recs.filter(r => r.count >= 5).length;

  const tbody = document.getElementById("progTableBody");
  tbody.innerHTML = "";
  if (recs.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="small-hint">Complete a practice run (or click +1 Rep) to track scales, chords, and arpeggios here.</td></tr>';
  } else {
    recs.forEach(r => {
      const tr = document.createElement("tr");
      const h = r.hands || { rh: 0, lh: 0, both: 0 };
      tr.innerHTML = `
        <td><strong>${r.name}</strong></td>
        <td style="text-transform:capitalize;">${r.mode}</td>
        <td>${NOTE_SHARP[r.root || 0]}</td>
        <td><strong style="color:var(--ivory);">${r.count}×</strong></td>
        <td>${h.rh || 0} / ${h.lh || 0} / ${h.both || 0}</td>
        <td>${r.bestBpm ? `${r.bestBpm} BPM` : "—"}</td>
        <td>${r.lastAcc ?? "—"}%</td>
        <td><button class="btn-sm btn-ivory" style="padding:4px 11px;">Practice</button></td>
      `;
      tr.querySelector("button").addEventListener("click", () => {
        setPracticeMode(r.mode || "scale");
        state.root = r.root || 0;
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
      const dt = new Date(h.ts).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
      return `<div style="padding:6px 0;border-bottom:1px solid rgba(255,255,255,0.06);display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <span><strong style="color:var(--ivory);">${h.name}</strong> (${h.hand})</span>
        <span>${h.bpm} BPM • ${h.acc}% • ${dt}</span>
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

  const selRoot = document.getElementById("selRoot");
  selRoot.innerHTML = "";
  NOTE_SHARP.forEach((n, i) => {
    selRoot.add(new Option(NOTE_FLAT[i] !== n ? `${n} / ${NOTE_FLAT[i]}` : n, i));
  });
  selRoot.value = state.root;

  const selPal = document.getElementById("selPalette");
  selPal.innerHTML = "";
  library.palettes.forEach(p => selPal.add(new Option(p.name, p.id)));
  selPal.value = state.paletteId;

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

const INSTRUMENT_STORAGE_KEY = "dhwani_instrument_v1";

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

const PALETTE_STORAGE_KEY = "dhwani_palette_v1";
const LEGACY_PALETTE_STORAGE_KEY = "semitone_circle_palette_v1";

function getPaletteById(id) {
  return library.palettes.find(p => p.id === id) || library.palettes[0] || {
    id: "roli_neon", name: "Dhwani Neon", root: "#ff3b5c", scale: "#00c2ff", play: "#ffffff"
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

  const lbl = document.getElementById("paletteBtnLabel");
  if (lbl) lbl.textContent = state.useCustomColors ? "Custom" : pal.name;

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
  renderTutorStage();

  if (syncHw && document.getElementById("chkAutoSync").checked) {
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

function switchView(view) {
  if (view !== "library") stopLibraryAudition();
  state.activeView = view;
  document.querySelectorAll(".nav-tab").forEach(b => b.classList.toggle("active", b.dataset.view === view));
  document.querySelectorAll(".view-panel").forEach(p => p.classList.toggle("active", p.id === `view-${view}`));
  if (view === "library") renderLibrary();
  if (view === "progress") renderProgressView();
}

function setPracticeMode(mode) {
  state.practiceMode = mode;
  resetTutorRun();
  document.querySelectorAll("#modeSeg .seg-btn").forEach(b => b.classList.toggle("active", b.dataset.mode === mode));
  document.getElementById("selScaleA").style.display = (mode === "scale" || mode === "arpeggio") ? "" : "none";
  document.getElementById("selChordA").style.display = mode === "chord" ? "" : "none";
  document.getElementById("selInversion").style.display = mode === "chord" ? "" : "none";
  document.getElementById("selArpPattern").style.display = mode === "arpeggio" ? "" : "none";
  renderAll(true, 30);
}

function openSettingsDrawer(open) {
  document.getElementById("settingsDrawer").classList.toggle("open", open);
  document.getElementById("drawerBackdrop").classList.toggle("open", open);
}

function rotateMode(dir) {
  const pcs = [...state.scaleAPcs].sort((a, b) => a - b);
  if (pcs.length < 2) return;
  const shift = dir > 0 ? pcs[1] : pcs[pcs.length - 1];
  state.scaleAPcs = pcs.map(p => (p - shift + 12) % 12).sort((a, b) => a - b);
  renderAll(true, 30);
}

function renderAll(triggerHw = false, debounceMs = 40) {
  buildTutorSteps();
  renderInspector();
  buildPianoDOM();
  renderCircle();
  if (triggerHw && document.getElementById("chkAutoSync").checked) {
    scheduleHardwareSync(false, debounceMs);
  }
}

/* ================= EVENT WIRING & BOOT ================= */
function wireEvents() {
  document.querySelectorAll(".nav-tab").forEach(b => b.addEventListener("click", () => switchView(b.dataset.view)));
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
  document.getElementById("selPalette").addEventListener("change", e => {
    applyPaletteById(e.target.value, { syncHw: true, switchToScaleTheme: true, toast: true });
  });
  document.getElementById("btnResetPaletteOverride").addEventListener("click", () => {
    applyPaletteById(state.paletteId, { syncHw: true, toast: true });
  });
  document.getElementById("btnOpenSettings").addEventListener("click", () => openSettingsDrawer(true));
  document.getElementById("hwStatus").addEventListener("click", () => openSettingsDrawer(true));
  document.getElementById("bridgeStatus").addEventListener("click", () => openSettingsDrawer(true));
  document.getElementById("bridgeStatus").addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openSettingsDrawer(true);
    }
  });
  document.getElementById("btnCloseSettings").addEventListener("click", () => openSettingsDrawer(false));
  document.getElementById("drawerBackdrop").addEventListener("click", () => openSettingsDrawer(false));

  document.querySelectorAll("#modeSeg .seg-btn").forEach(b => b.addEventListener("click", () => setPracticeMode(b.dataset.mode)));
  document.querySelectorAll("#handSeg .seg-btn").forEach(b => b.addEventListener("click", () => {
    state.hand = b.dataset.hand;
    document.querySelectorAll("#handSeg .seg-btn").forEach(x => x.classList.toggle("active", x.dataset.hand === state.hand));
    buildTutorSteps();
    if (state.practiceMode === "chord" && document.getElementById("chkAutoSync").checked) {
      scheduleHardwareSync(false, 30);
    }
  }));
  document.querySelectorAll("#viewModeSeg .seg-btn").forEach(b => b.addEventListener("click", () => {
    state.notationView = b.dataset.nview;
    document.querySelectorAll("#viewModeSeg .seg-btn").forEach(x => x.classList.toggle("active", x.dataset.nview === state.notationView));
    renderTutorStage();
  }));
  document.querySelectorAll("#keyThemeSeg .seg-btn").forEach(b => b.addEventListener("click", () => {
    state.keyTheme = b.dataset.ktheme;
    document.querySelectorAll("#keyThemeSeg .seg-btn").forEach(x => x.classList.toggle("active", x.dataset.ktheme === state.keyTheme));
    buildPianoDOM();
    renderCircle();
    renderTutorStage();
    if (document.getElementById("chkAutoSync").checked) scheduleHardwareSync(false, 40);
  }));

  document.getElementById("selScaleA").addEventListener("change", e => {
    state.scaleAId = e.target.value;
    state.scaleAPcs = [...getScaleMeta(state.scaleAId).pcs];
    renderAll(true, 30);
  });
  document.getElementById("selChordA").addEventListener("change", e => { state.chordAId = e.target.value; renderAll(true, 30); });
  document.getElementById("selInversion").addEventListener("change", e => { state.inversion = parseInt(e.target.value, 10) || 0; renderAll(true, 30); });
  document.getElementById("selArpPattern").addEventListener("change", e => { state.arpId = e.target.value; renderAll(false); });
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
  document.getElementById("selLabelMode").addEventListener("change", e => { state.labelMode = e.target.value; renderCircle(); });
  document.getElementById("inpBpm").addEventListener("change", e => {
    state.bpm = Math.max(20, Math.min(300, parseInt(e.target.value, 10) || 84));
    renderTutorHeaderStats();
  });

  document.getElementById("btnDemo").addEventListener("click", playDemo);
  document.getElementById("btnMelodyLoop").addEventListener("click", toggleMelodyLoop);
  document.getElementById("btnMetro").addEventListener("click", toggleMetronome);
  document.getElementById("btnRestartRun").addEventListener("click", () => resetTutorRun());
  document.getElementById("btnLogManualRep").addEventListener("click", () => completeTutorRun(true));
  document.getElementById("chkShowFingers").addEventListener("change", () => { applyKeyFingersAndTarget(); renderTutorStage(); });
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
  });

  document.querySelectorAll("#libTypeSeg .seg-btn").forEach(b => b.addEventListener("click", () => {
    state.libType = b.dataset.lib;
    state.libCat = "All";
    document.querySelectorAll("#libTypeSeg .seg-btn").forEach(x => x.classList.toggle("active", x.dataset.lib === state.libType));
    renderLibrary();
  }));
  document.getElementById("inpLibSearch").addEventListener("input", e => { state.libQuery = e.target.value; renderLibrary(); });

  // Settings Drawer controls
  document.getElementById("selUiTheme").addEventListener("change", e => {
    state.uiTheme = e.target.value;
    document.documentElement.dataset.theme = state.uiTheme;
  });
  document.getElementById("selTimbre").addEventListener("change", e => setInstrument(e.target.value, { toast: true }));
  document.getElementById("selTopTimbre").addEventListener("change", e => setInstrument(e.target.value, { toast: true }));
  document.getElementById("selKeyRange").addEventListener("change", e => {
    state.keyCount = parseInt(e.target.value, 10);
    if (state.keyCount !== 49) {
      state.lhBaseOct = 48;
      state.rhBaseOct = 60;
    }
    buildTutorSteps();
    buildPianoDOM();
    updateFirmwareBanner();
    if (document.getElementById("chkAutoSync").checked) scheduleHardwareSync(false, 60);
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
    if (document.getElementById("chkAutoSync").checked) scheduleHardwareSync(false, 80);
  });
  document.getElementById("selLightProto").addEventListener("change", e => {
    const v = e.target.value;
    const lbl = document.getElementById("lblDeviceTarget");
    const inp = document.getElementById("inpDeviceTarget");
    if (v === "roli_sysex") { lbl.textContent = "ROLI Topology Index"; inp.value = "0"; }
    else if (v === "blocksd_ws") { lbl.textContent = "blocksd WebSocket URL"; inp.value = "ws://127.0.0.1:8765"; }
    else { lbl.textContent = "MIDI Channel (1–16)"; inp.value = "1"; }
    updateFirmwareBanner();
    if (document.getElementById("chkAutoSync").checked) scheduleHardwareSync(false, 60);
  });

  document.getElementById("btnUsbMidi").addEventListener("click", () => connectUsbMidi(false));
  document.getElementById("btnBleMidi").addEventListener("click", connectBleMidi);
  document.getElementById("selMidiIn").addEventListener("change", bindSelectedMidiPorts);
  document.getElementById("selMidiOut").addEventListener("change", bindSelectedMidiPorts);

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
  document.getElementById("btnPushLights").addEventListener("click", () => syncHardwareLights(false, true));
  document.getElementById("btnClearLights").addEventListener("click", () => syncHardwareLights(true, true));
  document.getElementById("btnTestSysEx").addEventListener("click", () => syncHardwareLights(false, true));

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
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
    if (e.key === "Escape") openSettingsDrawer(false);
    const k = e.key.toLowerCase();
    if (KB_MAP[k] && !heldKeys.has(k)) {
      heldKeys.add(k);
      onUserNoteOn(KB_MAP[k], 0.8, `kb_${k}`);
      sendDawNote(KB_MAP[k], true, 0.8);
      if (document.getElementById("chkFlashLive").checked) sendLiveNoteFlash(KB_MAP[k], true);
    }
  });
  window.addEventListener("keyup", e => {
    const k = e.key.toLowerCase();
    if (KB_MAP[k]) {
      heldKeys.delete(k);
      onUserNoteOff(KB_MAP[k], `kb_${k}`);
      sendDawNote(KB_MAP[k], false, 0);
      if (document.getElementById("chkFlashLive").checked) sendLiveNoteFlash(KB_MAP[k], false);
    }
  });
}

async function boot() {
  state.progress = loadBrowserProgress();

  const [scalesRes, chordsRes, arpsRes, histRes, wikiRes, songsRes, palRes, citeRes] = await Promise.all([
    fetch("./data/scales.json").then(r => r.json()),
    fetch("./data/chords.json").then(r => r.json()),
    fetch("./data/arpeggios.json").then(r => r.json()),
    fetch("./data/history.json").then(r => r.json()),
    fetch("./data/wikipedia.json").then(r => r.json()),
    fetch("./data/songs.json").then(r => r.json()),
    fetch("./data/palettes.json").then(r => r.json()),
    fetch("./data/citations.json").then(r => r.json())
  ]);

  library.roliFirmwareScales = scalesRes.roliFirmwareScales;
  library.scales = scalesRes.scales;
  library.chords = chordsRes;
  library.arpeggios = arpsRes;
  library.history = histRes;
  library.wikipedia = wikiRes;
  library.songs = songsRes;
  library.palettes = palRes;
  library.citations = citeRes;

  initMidiCallbacks({
    onNoteOn: (midi, velNorm, voiceId) => handleArbitratedNoteOn("hw", midi, velNorm, voiceId, false),
    onNoteOff: (midi, voiceId) => handleArbitratedNoteOff("hw", midi, voiceId, false),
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
      if (pc === 0 || state.practiceMode === "chord") {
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
  initTutorCallbacks({
    onTriggerTimedNote: triggerTimedNote,
    onVisualRefresh: renderCircle,
    onProgressUpdated: () => { renderProgressView(); renderLibrary(); },
    onTargetNotesChanged: notes => { if (document.getElementById("chkFlashLive").checked) setHardwareTargetNotes(notes); }
  });

  populateSelectors();
  wireEvents();
  updateFileSyncUI("none");
  restoreFileHandle();
  startAutoSaveLoop();
  loadInstrumentPreference();
  loadPalettePreference();
  loadDawMidiPreference();
  loadBridgePreferences();
  renderAll(false);
  renderLibrary();
  renderProgressView();
  if (navigator.requestMIDIAccess) connectUsbMidi(true);
  startBridgeAutoConnect();
}

boot().catch(err => {
  console.error("Boot failed:", err);
  showToast(`Startup error: ${err.message} (serve via HTTP, not file://)`);
});
