import {
  state, library, NOTE_SHARP, NOTE_FLAT, ROLI_RAINBOW,
  getScaleMeta, getChordMeta, getArpMeta, getPieceMeta, getTheoryDrillMeta,
  getKeyboardKeyGeometry, getActiveRelPcs, getPitchColor,
  scaleDegreeToMidi, noteNameMidi, showToast
} from "./state.js";
import {
  generateScaleFingerings, getChordVoicingNotes, getChordFingerings, getArpFingeringsForKey
} from "./fingering.js";
import { ensureAudio, ensureAudioReady, getAudioClockTime, stopVoicesByPrefix, playMetroClick } from "./audio.js";
import { saveBrowserProgress, writeProgressToLinkedFile } from "./storage.js";
import { humanizeNote } from "./humanize.js";
import { createAutoHandDetector } from "./hand-detector.js";
import { renderGrandStaff, describeNoteTheory, getKeySignatureInfo, syncStaffPlayingNotes } from "./notation.js";
import { getProgressStatsForItem } from "./badges.js";
import { createCascadeEngine } from "./cascade.js";

export const handDetector = createAutoHandDetector();
const cascadeEngine = createCascadeEngine();

export function notifyCascadeNoteOn(midi, velNorm = 0.78, hand = null) {
  cascadeEngine.noteOn(midi, velNorm, hand);
}

export function notifyCascadeNoteOff(midi) {
  cascadeEngine.noteOff(midi);
}

export function refreshCascadeTheme() {
  cascadeEngine.refreshTheme();
}

let activeHoldState = null; // { stepIdx, reqNotes, startTs, targetMs, timerId, rafId }
let demoPlaying = false;
let demoSchedulerInterval = null;
let demoSessionId = 0;

export function isDemoOrSongLoopActive() {
  return Boolean(demoPlaying || (state.loopRunning && state.practiceMode === "song"));
}

let tutorCbs = {
  onTriggerTimedNote: () => {},
  onScheduleDemoNote: null,
  onStopDemoNotes: () => {},
  onVisualRefresh: () => {},
  onProgressUpdated: () => {},
  onTargetNotesChanged: () => {},
  onHandAutoChanged: () => {},
  onBadgeUnlocked: () => {}
};

export function initTutorCallbacks(cbs) {
  tutorCbs = { ...tutorCbs, ...cbs };
}

export function clearActiveHold() {
  cascadeEngine.clearHold();
  if (!activeHoldState) return;
  if (activeHoldState.timerId) clearTimeout(activeHoldState.timerId);
  if (activeHoldState.rafId && typeof cancelAnimationFrame !== "undefined") {
    cancelAnimationFrame(activeHoldState.rafId);
  }
  activeHoldState = null;
}

export function stopDemoPlayback() {
  demoSessionId++;
  if (demoSchedulerInterval) {
    clearInterval(demoSchedulerInterval);
    demoSchedulerInterval = null;
  }
  state.demoTimers.forEach(clearTimeout);
  state.demoTimers = [];
  const wasPlaying = demoPlaying;
  demoPlaying = false;
  if (wasPlaying) {
    stopVoicesByPrefix("demo_");
    tutorCbs.onStopDemoNotes();
  }
  cascadeEngine.stopPlayback();
  const btn = typeof document !== "undefined" ? document.getElementById("btnDemo") : null;
  if (btn) {
    btn.classList.remove("btn-active");
    btn.textContent = "♪ Demo";
  }
  syncStepRibbonPlayingState();
}

/**
 * Detect a canonical chord match (root, chord metadata, inversion) from a set of held MIDI notes.
 * Prioritizes the lowest bass note as candidate root first so C-E-G-A resolves to C6 while A-C-E-G resolves to Am7.
 * Requires >= 3 distinct pitch classes for unambiguous chord identification.
 */
export function detectChordMatch(midiSet, chordsList = library.chords) {
  if (!midiSet || midiSet.size < 3 || !Array.isArray(chordsList) || chordsList.length === 0) return null;
  const sorted = [...midiSet].sort((a, b) => a - b);
  const uniquePcs = [...new Set(sorted.map(m => ((m % 12) + 12) % 12))];
  if (uniquePcs.length < 3) return null;

  const bassPc = ((sorted[0] % 12) + 12) % 12;
  // Evaluate bassPc first so root-position chords always win over enharmonic slash inversions (e.g. C6 vs Am7/C)
  const orderedRoots = [bassPc, ...uniquePcs.filter(p => p !== bassPc)];

  // Skip rootless jazz voicings unless no standard chord matches (avoids confusing rootless shapes with triads/7ths)
  const standardChords = chordsList.filter(c => !String(c.id || "").startsWith("rootless_"));

  for (const candidateRoot of orderedRoots) {
    const rel = uniquePcs.map(p => (p - candidateRoot + 12) % 12).sort((a, b) => a - b).join(",");
    for (const ch of standardChords) {
      if (!Array.isArray(ch.intervals) || ch.intervals.length < 3) continue;
      const chordPcs = [...new Set(ch.intervals.map(iv => ((iv % 12) + 12) % 12))].sort((a, b) => a - b);
      if (chordPcs.join(",") === rel) {
        const bassRel = (bassPc - candidateRoot + 12) % 12;
        const invIdx = Math.max(0, chordPcs.indexOf(bassRel));
        const inversion = Math.min(3, invIdx);
        const slash = candidateRoot !== bassPc ? `/${NOTE_SHARP[bassPc]}` : "";
        return {
          root: candidateRoot,
          chord: ch,
          inversion,
          isRootPosition: candidateRoot === bassPc,
          displayName: `${NOTE_SHARP[candidateRoot]}${ch.symbol}${slash}`
        };
      }
    }
  }
  return null;
}

/**
 * Detect a canonical musical scale (root + scale metadata) from a chronological sequence of
 * melodic MIDI note-ons (ascending, descending, or single-turnaround scale runs).
 * - Requires >= 5 distinct pitch classes with stepwise contour (adjacent steps 1..5 st, avg <= 3.1 st).
 * - Disambiguates modes (e.g. C Major vs D Dorian vs A Minor) via starting/octave-closing tonic root.
 * - Scans suffixes so stray earlier notes before a clean scale run are ignored while preferring
 *   fuller 7+ note matches and octave-closed runs over shorter subsets.
 */
export function detectScaleMatch(noteEvents, scalesList = library.scales) {
  if (!Array.isArray(noteEvents) || noteEvents.length < 5 || !Array.isArray(scalesList) || scalesList.length === 0) {
    return null;
  }

  // Extract MIDI numbers and collapse immediate repeated notes
  const midis = [];
  for (const ev of noteEvents) {
    const m = typeof ev === "number" ? ev : ev?.midi;
    if (!Number.isFinite(m)) continue;
    if (midis.length === 0 || midis[midis.length - 1] !== m) {
      midis.push(m);
    }
  }
  if (midis.length < 5) return null;

  // Build fast lookup: sorted relative PC string -> first canonical scale in scalesList
  const scaleByRelKey = new Map();
  for (const sc of scalesList) {
    if (!sc || !Array.isArray(sc.pcs) || sc.pcs.length < 5) continue;
    const key = [...new Set(sc.pcs.map(p => ((p % 12) + 12) % 12))].sort((a, b) => a - b).join(",");
    if (!scaleByRelKey.has(key)) scaleByRelKey.set(key, sc);
  }

  let best = null;
  const maxStart = midis.length - 5;

  for (let startIdx = 0; startIdx <= maxStart; startIdx++) {
    const seq = midis.slice(startIdx);
    let minMidi = seq[0];
    let maxMidi = seq[0];
    let sumStep = 0;
    let validSteps = true;
    let prevDir = 0;
    let reversals = 0;
    let upCount = 0;
    let downCount = 0;

    for (let i = 1; i < seq.length; i++) {
      const diff = seq[i] - seq[i - 1];
      const absDiff = Math.abs(diff);
      if (absDiff < 1 || absDiff > 5) {
        validSteps = false;
        break;
      }
      sumStep += absDiff;
      if (seq[i] < minMidi) minMidi = seq[i];
      if (seq[i] > maxMidi) maxMidi = seq[i];

      const dir = diff > 0 ? 1 : -1;
      if (dir > 0) upCount++;
      else downCount++;
      if (prevDir !== 0 && dir !== prevDir) {
        reversals++;
        if (reversals > 1) {
          validSteps = false;
          break;
        }
      }
      prevDir = dir;
    }

    if (!validSteps) continue;
    const span = maxMidi - minMidi;
    if (span < 7 || span > 28) continue;
    const avgStep = sumStep / (seq.length - 1);
    if (avgStep > 3.1) continue;

    const uniquePcs = [...new Set(seq.map(m => ((m % 12) + 12) % 12))];
    if (uniquePcs.length < 5) continue;

    const firstPc = ((seq[0] % 12) + 12) % 12;
    const lastPc = ((seq[seq.length - 1] % 12) + 12) % 12;
    const lowestPc = ((minMidi % 12) + 12) % 12;
    const isOctaveClosed = firstPc === lastPc && seq.length >= uniquePcs.length + 1;

    // Candidate root priority: starting tonic (also octave-closed anchor), ending tonic, then lowest note
    const candidateRoots = [];
    for (const r of [firstPc, lastPc, lowestPc]) {
      if (!candidateRoots.includes(r)) candidateRoots.push(r);
    }

    for (const candidateRoot of candidateRoots) {
      const relKey = uniquePcs.map(p => (p - candidateRoot + 12) % 12).sort((a, b) => a - b).join(",");
      const sc = scaleByRelKey.get(relKey);
      if (!sc || sc.pcs.length !== uniquePcs.length) continue;

      const score =
        uniquePcs.length * 100 +
        (isOctaveClosed ? 45 : 0) +
        (candidateRoot === firstPc ? 20 : 0) +
        (reversals === 0 ? 10 : 0) +
        seq.length;

      if (!best || score > best.score) {
        const rootName = (sc.useFlats ? NOTE_FLAT : NOTE_SHARP)[candidateRoot];
        const direction = reversals > 0 ? "turnaround" : (upCount >= downCount ? "asc" : "desc");
        best = {
          root: candidateRoot,
          scale: sc,
          uniqueCount: uniquePcs.length,
          isOctaveClosed,
          direction,
          score,
          displayName: `${rootName} ${sc.name}`
        };
      }
      break; // Highest-priority root matched for this suffix
    }
  }

  return best;
}

export function detectLiveChord(midiSet) {
  if (midiSet.size < 2) return "—";
  const sorted = [...midiSet].sort((a, b) => a - b);
  const uniquePcs = [...new Set(sorted.map(m => ((m % 12) + 12) % 12))];
  if (uniquePcs.length === 1) return `${NOTE_SHARP[uniquePcs[0]]} (Octave)`;
  if (uniquePcs.length === 2) {
    const iv = (uniquePcs[1] - uniquePcs[0] + 12) % 12;
    if (iv === 7) return `${NOTE_SHARP[uniquePcs[0]]}5`;
    return `${NOTE_SHARP[uniquePcs[0]]} + ${NOTE_SHARP[uniquePcs[1]]}`;
  }
  const match = detectChordMatch(midiSet, library.chords);
  if (match) return match.displayName;
  return uniquePcs.map(p => NOTE_SHARP[p]).join(" ");
}

export function getCurrentItemKey() {
  if (state.practiceMode === "song") {
    const piece = getPieceMeta(state.pieceId);
    return `song:${piece ? piece.id : state.pieceId}`;
  }
  if (state.practiceMode === "theory") {
    const drill = getTheoryDrillMeta(state.theoryDrillId);
    return `theory:${drill ? drill.id : state.theoryDrillId}`;
  }
  if (state.practiceMode === "chord") return `chord:${state.chordAId}:${state.root}`;
  if (state.practiceMode === "arpeggio") return `arpeggio:${state.arpId}:${state.scaleAId}:${state.root}`;
  return `scale:${state.scaleAId}:${state.root}`;
}

export function getCurrentItemDisplayName() {
  if (state.practiceMode === "song") {
    const piece = getPieceMeta(state.pieceId);
    return piece ? `${piece.name} — ${piece.composer}` : "Practice Piece";
  }
  if (state.practiceMode === "theory") {
    const drill = getTheoryDrillMeta(state.theoryDrillId);
    return drill ? drill.name : "Music Theory Drill";
  }
  const rootName = NOTE_SHARP[state.root];
  if (state.practiceMode === "chord") {
    const ch = getChordMeta(state.chordAId);
    return `${rootName}${ch.symbol} (${ch.name})`;
  }
  if (state.practiceMode === "arpeggio") {
    const arp = getArpMeta(state.arpId);
    const sc = getScaleMeta(state.scaleAId);
    return `${arp.name} — ${rootName} ${sc.name.split(" (")[0]}`;
  }
  const sc = getScaleMeta(state.scaleAId);
  return `${rootName} ${sc.name}`;
}

function formatStepFingers(step) {
  return (step?.fingers || []).map(fg => `${fg.hand.toUpperCase()}${fg.f}`).join(" + ");
}

function updateTutorPrompt(overrideHtml = null) {
  const el = document.getElementById("tutorPrompt");
  if (!el) return;
  if (overrideHtml) {
    el.innerHTML = overrideHtml;
    return;
  }
  const total = state.tutorSteps.length;
  if (total === 0) {
    el.textContent = "Listening — play keys on your keyboard";
    return;
  }
  const cur = state.tutorSteps[Math.min(state.tutorIdx, total - 1)];
  if (state.practiceMode === "theory") {
    const promptTxt = state.theoryHints
      ? (cur.theoryPrompt || cur.label)
      : `Read the staff — play Step ${Math.min(state.tutorIdx, total - 1) + 1} / ${total}`;
    el.innerHTML = `<strong>Theory</strong> • ${promptTxt}`;
    return;
  }
  const fText = formatStepFingers(cur);
  const fSuffix = fText ? ` (${fText})` : "";
  const arpStepPrefix = state.practiceMode === "arpeggio" ? `<span class="prompt-seq">#${Math.min(state.tutorIdx, total - 1) + 1}</span> ` : "";
  const holdBadge = cur.requiresHold ? ` <span class="prompt-hold">HOLD ${cur.holdBeats}b</span>` : "";
  if (state.tutorIdx === 0) {
    el.innerHTML = `Listening — play ${arpStepPrefix}<strong>${cur.label}</strong>${fSuffix}${holdBadge} to begin`;
  } else {
    el.innerHTML = `Playing <strong>${state.practiceMode === "arpeggio" ? `#${state.tutorIdx + 1}` : cur.sub}</strong> • Play <strong>${cur.label}</strong>${fSuffix}${holdBadge}`;
  }
}

export function buildSongSteps(piece, hand = "both") {
  if (!piece || !Array.isArray(piece.events) || piece.events.length === 0) return [];
  const filtered = piece.events.filter(ev => hand === "both" || ev.hand === hand);
  const source = filtered.length > 0 ? filtered : piece.events;
  const sorted = [...source].sort((a, b) => (a.beat - b.beat) || (a.midi - b.midi));

  const groups = [];
  for (const ev of sorted) {
    const last = groups[groups.length - 1];
    if (last && Math.abs(ev.beat - last.beat) <= 0.025) {
      last.events.push(ev);
    } else {
      groups.push({ beat: ev.beat, events: [ev] });
    }
  }

  const beatsPerBar = parseInt(String(piece.timeSig || "4/4").split("/")[0], 10) || 4;
  return groups.map((g, idx) => {
    const notes = [];
    const fingers = [];
    let maxDur = 0.5;
    for (const ev of g.events) {
      if (!notes.includes(ev.midi)) {
        notes.push(ev.midi);
        fingers.push({ midi: ev.midi, f: ev.f || "", hand: ev.hand || (ev.midi < 60 ? "lh" : "rh"), dur: ev.dur || 1 });
      }
      if ((ev.dur || 1) > maxDur) maxDur = ev.dur || 1;
    }
    const nextGroup = groups[idx + 1];
    const gapToNext = nextGroup ? Math.max(0.25, nextGroup.beat - g.beat) : maxDur;
    const effectiveHoldBeats = Math.min(maxDur, gapToNext);
    const holdNotes = fingers.filter(fg => (fg.dur || 1) >= 1.5).map(fg => fg.midi);
    const barNum = Math.floor(g.beat / beatsPerBar) + 1;
    const beatInBar = Math.round((g.beat % beatsPerBar) * 10) / 10 + 1;
    const label = notes.length <= 2
      ? notes.map(m => noteNameMidi(m)).join(" + ")
      : `${noteNameMidi(notes[0])}–${noteNameMidi(notes[notes.length - 1])} (${notes.length})`;
    return {
      notes,
      holdNotes: holdNotes.length ? holdNotes : notes,
      fingers,
      beat: g.beat,
      dur: maxDur,
      holdBeats: Math.round(effectiveHoldBeats * 10) / 10,
      requiresHold: effectiveHoldBeats >= 1.5,
      label,
      sub: `Bar ${barNum}.${Number.isInteger(beatInBar) ? beatInBar : beatInBar.toFixed(1)}`,
      stepIndex: idx
    };
  });
}

export function buildTheorySteps(drill) {
  if (!drill || !Array.isArray(drill.steps) || drill.steps.length === 0) return [];
  const useFlats = Boolean(drill.useFlats);
  return drill.steps.map((st, idx) => {
    const notes = Array.isArray(st.notes) ? st.notes.map(n => Math.round(Number(n))) : [];
    const fingers = notes.map((m, i) => ({
      midi: m,
      f: (Array.isArray(st.f) && st.f[i]) ? st.f[i] : "",
      hand: st.hand === "both" ? (m < 60 ? "lh" : "rh") : (st.hand || (m < 60 ? "lh" : "rh")),
      dur: 1
    }));
    const label = notes.map(m => noteNameMidi(m, useFlats)).join(" + ");
    return {
      notes,
      holdNotes: notes,
      fingers,
      dur: 1,
      holdBeats: 1,
      requiresHold: false,
      label,
      sub: `Q${idx + 1}`,
      theoryPrompt: st.prompt || label,
      theoryHint: st.hint || "",
      stepIndex: idx
    };
  });
}

export function buildTutorSteps() {
  clearActiveHold();
  const steps = [];
  const sc = getScaleMeta(state.scaleAId);
  const pcs = [...state.scaleAPcs].sort((a, b) => a - b);
  const useFlats = sc ? sc.useFlats : false;
  const lhBase = state.keyCount === 49 ? (state.lhBaseOct ?? 48) : 48;
  const rhBase = state.keyCount === 49 ? (state.rhBaseOct ?? 60) : 60;

  if (state.practiceMode === "song") {
    const piece = getPieceMeta(state.pieceId);
    const songSteps = buildSongSteps(piece, state.hand);
    steps.push(...songSteps);
  } else if (state.practiceMode === "theory") {
    const drill = getTheoryDrillMeta(state.theoryDrillId);
    const theorySteps = buildTheorySteps(drill);
    steps.push(...theorySteps);
  } else if (state.practiceMode === "scale") {
    const fData = generateScaleFingerings(pcs, state.root);
    const ascRel = [...pcs, 12];
    const descRel = [...pcs].reverse();
    const fullRel = [...ascRel, ...descRel];
    const rhFull = [...fData.rh, ...fData.rh.slice(0, -1).reverse()];
    const lhFull = [...fData.lh, ...fData.lh.slice(0, -1).reverse()];

    fullRel.forEach((rel, idx) => {
      const rhMidi = rhBase + state.root + rel;
      const lhMidi = lhBase + state.root + rel;
      const fingers = [];
      const notes = [];
      if (state.hand === "rh" || state.hand === "both") {
        notes.push(rhMidi);
        fingers.push({ midi: rhMidi, f: rhFull[idx] || 1, hand: "rh", dur: 0.75 });
      }
      if (state.hand === "lh" || state.hand === "both") {
        notes.push(lhMidi);
        fingers.push({ midi: lhMidi, f: lhFull[idx] || 5, hand: "lh", dur: 0.75 });
      }
      steps.push({
        notes,
        fingers,
        dur: 0.75,
        holdBeats: 0.75,
        requiresHold: false,
        label: state.hand === "both"
          ? `${noteNameMidi(lhMidi, useFlats)} + ${noteNameMidi(rhMidi, useFlats)}`
          : noteNameMidi(notes[0], useFlats),
        sub: idx < ascRel.length ? "↑ Asc" : "↓ Desc"
      });
    });
  } else if (state.practiceMode === "chord") {
    const ch = getChordMeta(state.chordAId);
    const invCount = Math.min(ch.intervals.length, 4);
    const invOrder = [];
    for (let i = 0; i < invCount; i++) invOrder.push((state.inversion + i) % invCount);
    const invLabels = ["Root Pos", "1st Inv", "2nd Inv", "3rd Inv"];

    invOrder.forEach(inv => {
      const rhNotes = getChordVoicingNotes(ch, state.root, inv, rhBase);
      const lhNotes = getChordVoicingNotes(ch, state.root, inv, lhBase);
      const rhF = getChordFingerings(rhNotes.length, "rh", inv);
      const lhF = getChordFingerings(lhNotes.length, "lh", inv);
      const notes = [];
      const fingers = [];

      if (state.hand === "lh" || state.hand === "both") {
        const lhPlay = state.hand === "both" ? [lhBase + state.root] : lhNotes;
        const lhPlayF = state.hand === "both" ? [5] : lhF;
        lhPlay.forEach((m, i) => { notes.push(m); fingers.push({ midi: m, f: lhPlayF[i] || 5, hand: "lh", dur: 1.5 }); });
      }
      if (state.hand === "rh" || state.hand === "both") {
        rhNotes.forEach((m, i) => { notes.push(m); fingers.push({ midi: m, f: rhF[i] || 1, hand: "rh", dur: 1.5 }); });
      }
      steps.push({
        notes,
        fingers,
        dur: 1.5,
        holdBeats: 1.5,
        requiresHold: false,
        label: `${NOTE_SHARP[state.root]}${ch.symbol}`,
        sub: invLabels[inv] || `Inv ${inv}`
      });
    });
  } else {
    const arp = getArpMeta(state.arpId);
    const arpF = getArpFingeringsForKey(arp, pcs, state.root);
    arp.degrees.forEach((deg, idx) => {
      const rhMidi = scaleDegreeToMidi(pcs, state.root, deg, rhBase);
      const lhMidi = scaleDegreeToMidi(pcs, state.root, deg, lhBase);
      const notes = [];
      const fingers = [];
      if (state.hand === "lh" || state.hand === "both") {
        notes.push(lhMidi);
        fingers.push({ midi: lhMidi, f: arpF.lhF[idx % arpF.lhF.length] || 5, hand: "lh", dur: 0.75 });
      }
      if (state.hand === "rh" || state.hand === "both") {
        notes.push(rhMidi);
        fingers.push({ midi: rhMidi, f: arpF.rhF[idx % arpF.rhF.length] || 1, hand: "rh", dur: 0.75 });
      }
      steps.push({
        notes,
        fingers,
        dur: 0.75,
        holdBeats: 0.75,
        requiresHold: false,
        label: state.hand === "both"
          ? `${noteNameMidi(lhMidi, useFlats)} + ${noteNameMidi(rhMidi, useFlats)}`
          : noteNameMidi(notes[0], useFlats),
        sub: `Step ${idx + 1}`
      });
    });
  }

  clearPendingOctSwitch();
  state.tutorActive = true;
  state.tutorSteps = steps;
  state.tutorIdx = 0;
  state.tutorHits = 0;
  state.tutorMisses = 0;
  updateTutorPrompt();
  renderTutorStage();
  renderTutorHeaderStats();
  applyKeyFingersAndTarget();
}

export function resetTutorRun() {
  clearActiveHold();
  clearPendingOctSwitch();
  state.tutorActive = true;
  state.tutorIdx = 0;
  state.tutorHits = 0;
  state.tutorMisses = 0;
  updateTutorPrompt();
  renderTutorStage();
  renderTutorHeaderStats();
  applyKeyFingersAndTarget();
  tutorCbs.onVisualRefresh();
}

export function updateTheoryHud(liveMidi = null) {
  const hud = typeof document !== "undefined" ? document.getElementById("theoryHud") : null;
  if (!hud) return;

  const sc = getScaleMeta(state.scaleAId);
  const drill = state.practiceMode === "theory" ? getTheoryDrillMeta(state.theoryDrillId) : null;
  const useFlats = state.practiceMode === "theory"
    ? Boolean(drill?.useFlats)
    : Boolean(sc?.useFlats);

  const curStep = state.tutorSteps[Math.min(state.tutorIdx, Math.max(0, state.tutorSteps.length - 1))];
  const inspectMidi = typeof liveMidi === "number"
    ? liveMidi
    : (state.playingMidiNotes.size > 0
      ? [...state.playingMidiNotes][state.playingMidiNotes.size - 1]
      : (curStep?.notes?.[curStep.notes.length - 1] ?? (60 + state.root)));

  const info = describeNoteTheory(inspectMidi, state.root, useFlats);
  const hideQuizAnswer = state.practiceMode === "theory" && !state.theoryHints && typeof liveMidi !== "number" && state.playingMidiNotes.size === 0;

  if (hideQuizAnswer) {
    hud.innerHTML = `
      <span class="thud-pill thud-accent">Sight-Reading Quiz</span>
      <span class="thud-item">Read the staff note and play it on your keyboard</span>
      <span class="thud-muted">Enable "Theory Hints" for mnemonics</span>
    `;
    return;
  }

  const extraHint = (state.practiceMode === "theory" && state.theoryHints && curStep?.theoryHint)
    ? `<span class="thud-mnemonic">${curStep.theoryHint}</span>`
    : `<span class="thud-mnemonic">${info.mnemonic}</span>`;

  hud.innerHTML = `
    <span class="thud-pill thud-accent">${info.noteName}</span>
    <span class="thud-item"><strong>Staff:</strong> ${info.staffLabel}</span>
    <span class="thud-item"><strong>Degree:</strong> ${info.degreeLabel}</span>
    <span class="thud-item"><strong>Interval:</strong> ${info.intervalLabel}</span>
    <span class="thud-item"><strong>Solfège:</strong> ${info.solfege}</span>
    <span class="thud-item"><strong>Sargam:</strong> ${info.sargam}</span>
    ${extraHint}
  `;
}

let starStageRenderHook = null;
export function setStarStageRenderHook(fn) {
  starStageRenderHook = typeof fn === "function" ? fn : null;
}

export function renderTutorStage() {
  const cascadeEl = document.getElementById("cascadeStage");
  const staffEl = document.getElementById("staffStage");
  const ribbonEl = document.getElementById("stepRibbon");
  const starEl = document.getElementById("starStage");
  if (!cascadeEl || !ribbonEl) return;
  const stageWrap = cascadeEl.closest(".stage-wrap");
  const isCascade = state.notationView !== "staff" && state.notationView !== "steps" && state.notationView !== "star";
  if (stageWrap) stageWrap.classList.toggle("is-cascade-active", isCascade);

  if (state.notationView === "staff" && staffEl) {
    cascadeEl.style.display = "none";
    ribbonEl.style.display = "none";
    if (starEl) starEl.style.display = "none";
    staffEl.style.display = "flex";
    renderStaffStage();
  } else if (state.notationView === "steps") {
    cascadeEl.style.display = "none";
    if (staffEl) staffEl.style.display = "none";
    if (starEl) starEl.style.display = "none";
    ribbonEl.style.display = "flex";
    renderStepRibbon(ribbonEl);
  } else if (state.notationView === "star" && starEl) {
    cascadeEl.style.display = "none";
    if (staffEl) staffEl.style.display = "none";
    ribbonEl.style.display = "none";
    starEl.style.display = "flex";
    if (starStageRenderHook) starStageRenderHook();
  } else {
    cascadeEl.style.display = "block";
    if (staffEl) staffEl.style.display = "none";
    ribbonEl.style.display = "none";
    if (starEl) starEl.style.display = "none";
    renderCascadeStage(cascadeEl);
  }
  updateTheoryHud();
}

export function renderStaffStage() {
  const svg = typeof document !== "undefined" ? document.getElementById("staffSvg") : null;
  if (!svg) return;
  const sc = getScaleMeta(state.scaleAId);
  const drill = state.practiceMode === "theory" ? getTheoryDrillMeta(state.theoryDrillId) : null;
  const keySig = getKeySignatureInfo(state.root, state.scaleAId);
  const useFlats = state.practiceMode === "theory"
    ? Boolean(drill?.useFlats)
    : Boolean(sc?.useFlats || keySig.symbol === "♭");
  const showFingers = document.getElementById("chkShowFingers")?.checked ?? true;
  const showNoteNames = state.practiceMode === "theory" ? Boolean(state.theoryHints) : true;

  renderGrandStaff(svg, {
    steps: state.tutorSteps,
    currentIdx: state.tutorIdx,
    practiceMode: state.practiceMode,
    playingMidis: state.playingMidiNotes,
    isAutomatedPlayback: isDemoOrSongLoopActive(),
    root: state.root,
    scaleId: state.scaleAId,
    useFlats,
    showNoteNames,
    showFingers,
    keyTheme: state.keyTheme,
    onStepClick: idx => {
      const st = state.tutorSteps[idx];
      if (!st) return;
      st.notes.forEach((m, i) => {
        const h = humanizeNote({ midi: m, chordIndex: i, chordSize: st.notes.length, presetId: state.humanizePreset });
        setTimeout(() => tutorCbs.onTriggerTimedNote(m, Math.round(420 * h.durationScale), h.velocity), h.delayMs);
      });
    }
  });
}

export function syncStaffPlayingHighlight() {
  const svg = typeof document !== "undefined" ? document.getElementById("staffSvg") : null;
  if (svg) syncStaffPlayingNotes(svg, state.playingMidiNotes);
}

function renderCascadeStage(el) {
  const showFingers = document.getElementById("chkShowFingers")?.checked ?? true;
  cascadeEngine.render(el, {
    steps: state.tutorSteps,
    tutorIdx: state.tutorIdx,
    practiceMode: state.practiceMode,
    keyCount: state.keyCount,
    keyTheme: state.keyTheme,
    showFingers,
    onAuditionStep: st => {
      if (!st || !Array.isArray(st.notes)) return;
      const msPerBeat = 60000 / Math.max(20, state.bpm);
      const dur = st.dur || 0.8;
      st.notes.forEach((m, i) => {
        const h = humanizeNote({
          midi: m,
          chordIndex: i,
          chordSize: st.notes.length,
          presetId: state.humanizePreset
        });
        const noteDur = Math.max(220, Math.round((dur * msPerBeat * 0.9) * h.durationScale));
        setTimeout(() => tutorCbs.onTriggerTimedNote(m, noteDur, h.velocity), h.delayMs);
      });
    }
  });
}

/**
 * Build compact deduplicated root-to-root cards for Step Cards view.
 * Scales traverse left->right up to the octave root and ping-pong right->left
 * back across the exact same cards (no duplicated cards, no horizontal scrollbar).
 */
export function buildCompactStepCards(steps, practiceMode, tutorIdx) {
  if (!steps.length) return [];

  if (practiceMode === "song" || practiceMode === "theory") {
    const windowSize = 8;
    const winStart = Math.max(0, Math.min(steps.length - windowSize, tutorIdx - 1));
    const slice = steps.slice(winStart, winStart + windowSize);
    return slice.map((st, offset) => {
      const idx = winStart + offset;
      return {
        step: st,
        stepIdx: idx,
        status: idx < tutorIdx ? "done" : (idx === tutorIdx ? "current" : "pending"),
        isDescending: false,
        seqLabel: st.requiresHold ? `HOLD ${st.holdBeats}b` : st.sub,
        seqTitle: st.requiresHold ? `Hold for ${st.holdBeats} beats` : st.sub,
        subLabel: st.sub
      };
    });
  }

  if (practiceMode === "scale") {
    const ascLen = Math.floor((steps.length + 1) / 2);
    const isDescending = tutorIdx >= ascLen;
    const activeCardIdx = isDescending
      ? Math.max(0, ascLen - 2 - (tutorIdx - ascLen))
      : Math.min(ascLen - 1, tutorIdx);

    const cards = [];
    for (let k = 0; k < ascLen; k++) {
      const ascStep = steps[k];
      const descIdx = (k === ascLen - 1) ? -1 : (ascLen + (ascLen - 2 - k));
      const descStep = descIdx >= 0 ? steps[descIdx] : null;
      const isCurrent = k === activeCardIdx;
      const displayStep = (isDescending && descStep) ? descStep : ascStep;

      let status = "pending";
      if (isCurrent) {
        status = "current";
      } else if (!isDescending && k < tutorIdx) {
        status = "done-asc";
      } else if (isDescending && (k === ascLen - 1 || (descIdx >= 0 && descIdx < tutorIdx))) {
        status = "done";
      } else if (isDescending) {
        status = "done-asc";
      }

      const subLabel = isCurrent
        ? (isDescending ? "↓ Back" : (k === ascLen - 1 ? "↺ Turn" : "↑ Up"))
        : (k === ascLen - 1 ? "Oct" : (status === "done" ? "✓✓" : status === "done-asc" ? "↑ ✓" : "↑↓"));

      cards.push({
        step: displayStep,
        stepIdx: (isDescending && descIdx >= 0) ? descIdx : k,
        status,
        isDescending: isCurrent && isDescending,
        subLabel
      });
    }
    return cards;
  }

  if (practiceMode === "arpeggio") {
    // Group repeated pitches onto unique cards sorted low -> high so up/down patterns ping-pong cleanly
    const byKey = new Map();
    steps.forEach((st, idx) => {
      const key = st.notes.join(",");
      if (!byKey.has(key)) {
        const primaryMidi = st.notes[st.notes.length - 1] ?? 60;
        byKey.set(key, { key, primaryMidi, indices: [], step: st });
      }
      byKey.get(key).indices.push(idx);
    });

    const curStep = steps[Math.min(tutorIdx, steps.length - 1)];
    const curKey = curStep ? curStep.notes.join(",") : "";
    const prevMidi = tutorIdx > 0 ? (steps[tutorIdx - 1].notes[steps[tutorIdx - 1].notes.length - 1] ?? 60) : null;
    const curMidi = curStep ? (curStep.notes[curStep.notes.length - 1] ?? 60) : 60;
    const movingDown = prevMidi !== null && curMidi < prevMidi;

    return [...byKey.values()]
      .sort((a, b) => a.primaryMidi - b.primaryMidi)
      .map(group => {
        const isCurrent = group.key === curKey;
        const visitedCount = group.indices.filter(i => i < tutorIdx).length;
        const allVisited = visitedCount === group.indices.length;
        const status = isCurrent ? "current" : (allVisited ? "done" : visitedCount > 0 ? "done-asc" : "pending");
        const activeStep = isCurrent ? curStep : group.step;
        const orderNums = group.indices.map(i => i + 1);
        const seqLabel = isCurrent
          ? `#${tutorIdx + 1}`
          : (orderNums.length <= 2 ? `#${orderNums.join(",")}` : `#${orderNums[0]},${orderNums[1]}…`);
        const seqTitle = `Hit order: ${orderNums.map(n => `#${n}`).join(", ")}`;
        const subLabel = isCurrent
          ? (movingDown ? "↓ Back" : "↑ Hit")
          : (allVisited ? "✓" : orderNums.length > 1 ? `${orderNums.length} hits` : "1 hit");
        return {
          step: activeStep,
          stepIdx: isCurrent ? tutorIdx : group.indices[0],
          status,
          isDescending: isCurrent && movingDown,
          seqLabel,
          seqTitle,
          subLabel
        };
      });
  }

  // Chord mode: one card per inversion (already compact: 3–4 cards)
  return steps.map((st, idx) => ({
    step: st,
    stepIdx: idx,
    status: idx < tutorIdx ? "done" : (idx === tutorIdx ? "current" : "pending"),
    isDescending: false,
    subLabel: st.sub
  }));
}

function tileMatchesPlayingNotes(tileMidis, tilePcs, playingSet, allowPcFallback = false) {
  if (!playingSet || playingSet.size === 0) return false;
  if (tileMidis.some(m => playingSet.has(m))) return true;
  if (allowPcFallback) {
    for (const m of playingSet) {
      if (tilePcs.includes(((m % 12) + 12) % 12)) return true;
    }
  }
  return false;
}

export function syncStepRibbonPlayingState(ribbon = (typeof document !== "undefined" ? document.getElementById("stepRibbon") : null)) {
  if (!ribbon || state.notationView !== "steps") return;
  const playing = state.playingMidiNotes;
  const tiles = ribbon.querySelectorAll(".step-tile");
  if (!tiles.length) return;

  // First try exact MIDI matches; during Melody Loop (which may play lower-octave leading tones),
  // fall back to pitch-class match if no tile matched the exact MIDI octave.
  let anyExact = false;
  const parsed = [...tiles].map(tile => {
    const midis = (tile.dataset.midis || "").split(",").filter(Boolean).map(n => parseInt(n, 10));
    const pcs = (tile.dataset.pcs || "").split(",").filter(Boolean).map(n => parseInt(n, 10));
    const exact = tileMatchesPlayingNotes(midis, pcs, playing, false);
    if (exact) anyExact = true;
    return { tile, midis, pcs, exact };
  });

  const usePcFallback = !anyExact && playing.size > 0 && (state.loopRunning || state.keyCount === 24);
  parsed.forEach(({ tile, midis, pcs, exact }) => {
    const sounding = exact || (usePcFallback && tileMatchesPlayingNotes(midis, pcs, playing, true));
    tile.classList.toggle("is-sounding", sounding);
  });
}

function syncPlaybackNotationViews() {
  if (state.notationView === "steps") {
    renderStepRibbon();
  } else if (state.notationView === "staff") {
    renderStaffStage();
  }
}

export function renderStepRibbon(ribbon = document.getElementById("stepRibbon")) {
  if (!ribbon) return;
  ribbon.innerHTML = "";

  const cards = buildCompactStepCards(state.tutorSteps, state.practiceMode, state.tutorIdx);
  const allMidis = cards.flatMap(c => c.step.notes);
  const minMidi = allMidis.length ? Math.min(...allMidis) : 60;
  const maxMidi = allMidis.length ? Math.max(...allMidis) : 72;
  const span = Math.max(12, maxMidi - minMidi);
  const showF = document.getElementById("chkShowFingers")?.checked ?? true;

  cards.forEach(card => {
    const st = card.step;
    const primaryMidi = st.notes[st.notes.length - 1] ?? 60;
    const pc = ((primaryMidi % 12) + 12) % 12;
    const tileCol = getPitchColor(pc);
    const liftPx = Math.round(((primaryMidi - minMidi) / span) * 40);
    const uniquePcs = [...new Set(st.notes.map(m => ((m % 12) + 12) % 12))];

    const div = document.createElement("div");
    div.className = "step-tile" +
      (card.status === "current" ? " current" : "") +
      (card.status === "done" ? " done" : "") +
      (card.status === "done-asc" ? " done-asc" : "") +
      (card.isDescending ? " is-desc" : "");
    div.dataset.idx = String(card.stepIdx);
    div.dataset.midis = st.notes.join(",");
    div.dataset.pcs = uniquePcs.join(",");
    div.style.setProperty("--tile-color", tileCol);
    div.style.marginBottom = `${liftPx}px`;

    const badges = showF
      ? st.fingers.map(fg => `<span class="f-badge ${fg.hand}" title="Finger ${fg.hand === "rh" ? "RH" : "LH"}${fg.f}">${fg.hand === "rh" ? "R" : "L"}${fg.f}</span>`).join("")
      : "";

    const seqHtml = card.seqLabel
      ? `<span class="st-seq${card.status === "current" ? " is-next" : ""}" title="${card.seqTitle || ""}">${card.seqLabel}</span>`
      : "";

    const prefix = card.status === "done" ? "✓ " : "";
    div.innerHTML = `
      <span class="st-bar"></span>
      ${seqHtml}
      <span class="st-note">${prefix}${st.label}</span>
      <span class="st-sub">${card.subLabel}</span>
      ${badges ? `<div class="st-fingers">${badges}</div>` : ""}
    `;
    div.addEventListener("click", () => {
      st.notes.forEach((m, i) => setTimeout(() => tutorCbs.onTriggerTimedNote(m, 420, 0.8), i * 18));
    });
    ribbon.appendChild(div);
  });

  syncStepRibbonPlayingState(ribbon);
}

export function computeStepIndexFromRatio(ratio, totalSteps) {
  if (!Number.isFinite(totalSteps) || totalSteps <= 1) return 0;
  const clamped = Math.max(0, Math.min(1, Number(ratio) || 0));
  return Math.round(clamped * (totalSteps - 1));
}

export function formatStepPreviewLabel(stepIdx) {
  const total = state.tutorSteps.length;
  if (total === 0) return "—";
  const idx = Math.max(0, Math.min(total - 1, stepIdx));
  const st = state.tutorSteps[idx];
  if (!st) return `${idx + 1} / ${total}`;
  if (state.practiceMode === "song" && st.sub) {
    return `${st.sub} • ${st.label}`;
  }
  return `Step ${idx + 1} / ${total} • ${st.label}`;
}

export function seekTutorStep(targetIdx) {
  const total = state.tutorSteps.length;
  if (total === 0) return 0;
  const nextIdx = Math.max(0, Math.min(total - 1, Math.round(Number(targetIdx) || 0)));
  clearActiveHold();
  stopDemoPlayback();
  state.tutorIdx = nextIdx;
  if (state.loopRunning) {
    state.loopStep = nextIdx;
  }
  renderTutorStage();
  renderTutorHeaderStats();
  applyKeyFingersAndTarget();
  updateTutorPrompt();
  tutorCbs.onVisualRefresh();
  return nextIdx;
}

export function initProgressScrubber() {
  const track = typeof document !== "undefined" ? document.getElementById("tutorProgressTrack") : null;
  if (!track || track.dataset.scrubBound === "1") return;
  track.dataset.scrubBound = "1";

  const tooltip = document.getElementById("tutorScrubTooltip");
  let isScrubbing = false;

  const getRatioAndIdx = clientX => {
    const rect = track.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / width));
    const idx = computeStepIndexFromRatio(ratio, state.tutorSteps.length);
    return { ratio, idx };
  };

  const showTooltip = (ratio, idx) => {
    if (!tooltip || state.tutorSteps.length === 0) return;
    tooltip.textContent = formatStepPreviewLabel(idx);
    // Keep tooltip clamped slightly inside edges so it never clips off the card
    const clampedPct = Math.max(8, Math.min(92, ratio * 100));
    tooltip.style.left = `${clampedPct.toFixed(1)}%`;
    tooltip.classList.add("show");
  };

  const hideTooltip = () => {
    if (tooltip) tooltip.classList.remove("show");
  };

  const applyFromClientX = clientX => {
    if (state.tutorSteps.length === 0) return;
    const { ratio, idx } = getRatioAndIdx(clientX);
    const fill = document.getElementById("tutorProgressFill");
    const thumb = document.getElementById("tutorProgressThumb");
    const pct = (ratio * 100).toFixed(2);
    if (fill) fill.style.width = `${pct}%`;
    if (thumb) thumb.style.left = `${pct}%`;
    showTooltip(ratio, idx);
    if (idx !== state.tutorIdx) {
      seekTutorStep(idx);
      // Keep visual bar glued directly to pointer position during continuous drag
      if (fill) fill.style.width = `${pct}%`;
      if (thumb) thumb.style.left = `${pct}%`;
    }
  };

  const endScrub = e => {
    if (!isScrubbing) return;
    isScrubbing = false;
    track.classList.remove("is-scrubbing");
    if (e && typeof track.releasePointerCapture === "function") {
      try { track.releasePointerCapture(e.pointerId); } catch {}
    }
    hideTooltip();
    // Snap bar cleanly to the landed step's exact ratio
    renderTutorHeaderStats();
  };

  track.addEventListener("pointerdown", e => {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
    if (state.tutorSteps.length === 0) return;
    e.preventDefault();
    isScrubbing = true;
    track.classList.add("is-scrubbing");
    if (typeof track.setPointerCapture === "function") {
      try { track.setPointerCapture(e.pointerId); } catch {}
    }
    applyFromClientX(e.clientX);
  });

  track.addEventListener("pointermove", e => {
    if (state.tutorSteps.length === 0) return;
    if (isScrubbing) {
      e.preventDefault();
      applyFromClientX(e.clientX);
    } else if (e.pointerType !== "touch") {
      const { ratio, idx } = getRatioAndIdx(e.clientX);
      showTooltip(ratio, idx);
    }
  });

  track.addEventListener("pointerup", endScrub);
  track.addEventListener("pointercancel", endScrub);
  track.addEventListener("pointerleave", () => {
    if (!isScrubbing) hideTooltip();
  });

  track.addEventListener("keydown", e => {
    const total = state.tutorSteps.length;
    if (total === 0) return;
    let next = null;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") next = state.tutorIdx + 1;
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = state.tutorIdx - 1;
    else if (e.key === "PageUp") next = state.tutorIdx + Math.max(2, Math.round(total * 0.1));
    else if (e.key === "PageDown") next = state.tutorIdx - Math.max(2, Math.round(total * 0.1));
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = total - 1;
    if (next !== null) {
      e.preventDefault();
      seekTutorStep(next);
    }
  });
}

export function renderTutorHeaderStats() {
  const key = getCurrentItemKey();
  const rec = state.progress.records[key];
  const count = rec ? rec.count : 0;
  const bestBpm = rec && rec.bestBpm ? `${rec.bestBpm}` : "—";
  const total = state.tutorSteps.length;
  const pct = total > 1
    ? Math.max(0, Math.min(100, (state.tutorIdx / (total - 1)) * 100))
    : (total === 1 && state.tutorIdx > 0 ? 100 : 0);
  const attempts = state.tutorHits + state.tutorMisses;
  const acc = attempts > 0 ? Math.round((state.tutorHits / attempts) * 100) : 100;

  document.getElementById("kpiStep").textContent = `${state.tutorIdx} / ${total}`;
  document.getElementById("kpiAcc").textContent = `${acc}%`;
  document.getElementById("kpiBpm").textContent = `${state.bpm}`;
  document.getElementById("kpiBestBpm").textContent = bestBpm;
  const pctStr = `${pct.toFixed(2)}%`;
  const fill = document.getElementById("tutorProgressFill");
  if (fill) fill.style.width = pctStr;
  const thumb = document.getElementById("tutorProgressThumb");
  if (thumb) thumb.style.left = pctStr;
  const track = document.getElementById("tutorProgressTrack");
  if (track) {
    track.setAttribute("aria-valuemax", String(Math.max(1, total - 1)));
    track.setAttribute("aria-valuenow", String(Math.min(state.tutorIdx, Math.max(0, total - 1))));
    track.setAttribute("aria-valuetext", formatStepPreviewLabel(state.tutorIdx));
  }

  document.getElementById("practiceCountBadge").textContent = `Practiced: ${count}×`;
  const stars = count >= 10 ? "★★★" : count >= 5 ? "★★☆" : count >= 1 ? "★☆☆" : "☆☆☆";
  document.getElementById("masteryStarsBadge").innerHTML = `<span class="stars">${stars}</span>`;

  const nextHint = document.getElementById("nextTargetHint");
  if (state.tutorIdx > 0 && state.tutorIdx < total) {
    const cur = state.tutorSteps[state.tutorIdx];
    const fText = formatStepFingers(cur);
    const stepTag = state.practiceMode === "arpeggio" ? `#${state.tutorIdx + 1} ` : "";
    nextHint.style.display = "inline-flex";
    nextHint.textContent = `Next: ${stepTag}${cur.label}${fText ? ` (${fText})` : ""}`;
  } else {
    nextHint.style.display = "none";
  }
}

export function applyKeyFingersAndTarget() {
  const showF = document.getElementById("chkShowFingers").checked;
  const isArp = state.practiceMode === "arpeggio";
  const midRun = state.tutorIdx > 0 && state.tutorIdx < state.tutorSteps.length;
  const curStep = midRun ? state.tutorSteps[state.tutorIdx] : null;
  const targetSet = new Set(curStep ? curStep.notes : []);
  // Keep hardware piano showing pure palette colors while idle (tutorIdx === 0);
  // once the user plays Step 0, light each next target note crisp white until completion.
  tutorCbs.onTargetNotesChanged([...targetSet]);

  const arpLegend = document.getElementById("arpKeyLegend");
  if (arpLegend) arpLegend.style.display = isArp ? "inline-flex" : "none";

  const fingerMap = new Map();
  if (curStep) {
    curStep.fingers.forEach(fg => fingerMap.set(fg.midi, fg));
  } else if (state.tutorSteps.length > 0) {
    const previewCount = state.practiceMode === "chord"
      ? 1
      : (isArp ? state.tutorSteps.length : Math.min(state.tutorSteps.length, 9));
    for (let i = 0; i < previewCount; i++) {
      state.tutorSteps[i].fingers.forEach(fg => {
        if (!fingerMap.has(fg.midi)) fingerMap.set(fg.midi, fg);
      });
    }
  }

  // Build 1-indexed sequence hit orders per MIDI note for Arpeggio mode
  const seqMap = new Map();
  if (isArp) {
    state.tutorSteps.forEach((st, idx) => {
      const orderNum = idx + 1;
      st.notes.forEach(midi => {
        if (!seqMap.has(midi)) seqMap.set(midi, []);
        seqMap.get(midi).push(orderNum);
      });
    });
  }

  document.querySelectorAll("#pianoKeys [data-midi]").forEach(el => {
    const midi = parseInt(el.dataset.midi, 10);
    el.classList.toggle("tutor-target", targetSet.has(midi));

    const seqBadge = el.querySelector(".k-seq");
    if (seqBadge) {
      const orders = isArp ? seqMap.get(midi) : null;
      if (orders && orders.length > 0) {
        const curNum = state.tutorIdx + 1;
        const remaining = midRun ? orders.filter(n => n >= curNum) : orders;
        const isCurrentTarget = midRun && targetSet.has(midi);
        const isStart = !midRun && orders.includes(1);
        const isDone = midRun && remaining.length === 0;

        let text = "";
        if (isCurrentTarget) {
          text = `#${curNum}`;
        } else if (remaining.length > 0) {
          text = remaining.length <= 2 ? `#${remaining.join(",")}` : `#${remaining[0]},${remaining[1]}…`;
        } else {
          text = `#${orders[0]}`;
        }

        seqBadge.textContent = text;
        seqBadge.className = "k-seq show" +
          (isCurrentTarget ? " is-next" : "") +
          (isStart ? " is-start" : "") +
          (isDone ? " is-done" : "");
        seqBadge.title = `Hit order: ${orders.map(n => `#${n}`).join(", ")}`;
      } else {
        seqBadge.textContent = "";
        seqBadge.className = "k-seq";
        seqBadge.removeAttribute("title");
      }
    }

    const badge = el.querySelector(".k-finger");
    if (!badge) return;
    const fg = fingerMap.get(midi);
    if (showF && fg) {
      badge.textContent = isArp ? `${fg.hand === "rh" ? "R" : "L"}${fg.f}` : fg.f;
      badge.className = `k-finger show ${fg.hand}${isArp ? " arp-f" : ""}`;
      badge.title = `Finger: ${fg.hand === "rh" ? "Right" : "Left"} ${fg.f}`;
    } else {
      badge.className = "k-finger";
      badge.removeAttribute("title");
    }
  });
}

function matchesChordOrGroup(reqNotes, heldSet) {
  // Exact match
  if (reqNotes.every(req => heldSet.has(req))) return true;
  // Consistent octave-shifted match for chords (e.g., playing C3-E3-G3 instead of C4-E4-G4)
  if (state.practiceMode === "chord") {
    for (const shift of [-12, 12, -24]) {
      if (reqNotes.every(req => heldSet.has(req + shift))) return true;
    }
  }
  // 24-key pitch-class fallback
  if (state.keyCount === 24) {
    return reqNotes.every(req => [...heldSet].some(h => (h % 12) === (req % 12)));
  }
  return false;
}

let pendingOctSwitch = { lh: null, rh: null };

function clearPendingOctSwitch(hand = null) {
  if (hand === "lh") pendingOctSwitch.lh = null;
  else if (hand === "rh") pendingOctSwitch.rh = null;
  else {
    pendingOctSwitch.lh = null;
    pendingOctSwitch.rh = null;
  }
}

function isHandNoteInCurrentSteps(hand, midi) {
  return state.tutorSteps.some(st =>
    Array.isArray(st.fingers) && st.fingers.length > 0
      ? st.fingers.some(fg => fg.hand === hand && fg.midi === midi)
      : st.notes.includes(midi)
  );
}

function commitOctaveSwitch(hand, targetBase, labelMidi) {
  const isEdge = (hand === "lh" && targetBase === 36) || (hand === "rh" && targetBase === 72);
  const octTag = hand === "lh" ? (targetBase === 36 ? "L1" : "L2") : (targetBase === 72 ? "R2" : "R1");
  // Save the opposite hand's pending switch across buildTutorSteps() so simultaneous 2-hand presses don't cancel each other
  const otherHand = hand === "lh" ? "rh" : "lh";
  const preservedOther = pendingOctSwitch[otherHand];
  if (hand === "lh") state.lhBaseOct = targetBase;
  else state.rhBaseOct = targetBase;
  buildTutorSteps();
  pendingOctSwitch[otherHand] = preservedOther;
  tutorCbs.onVisualRefresh();
  showToast(`${hand.toUpperCase()} → ${octTag} ${isEdge ? "Edge" : "Middle"} (${noteNameMidi(labelMidi)})`);
}

function commitBothHandsOctaveSwitch(nextLhBase, nextRhBase) {
  state.lhBaseOct = nextLhBase;
  state.rhBaseOct = nextRhBase;
  buildTutorSteps();
  tutorCbs.onVisualRefresh();
  const lhTag = nextLhBase === 36 ? "L1" : "L2";
  const rhTag = nextRhBase === 72 ? "R2" : "R1";
  showToast(`Both Hands → ${lhTag} (${noteNameMidi(nextLhBase + state.root)}) + ${rhTag} (${noteNameMidi(nextRhBase + state.root)})`);
}

function resolveHandRootBase(midi) {
  const pc = ((midi % 12) + 12) % 12;
  if (pc !== state.root) return null;
  const base = midi - state.root;
  if (base === 36 || base === 48) return { hand: "lh", base, rootMidi: midi };
  if (base === 60 || base === 72) return { hand: "rh", base, rootMidi: midi };
  if (base === 84 && state.root === 0) return { hand: "rh", base: 72, rootMidi: 72 };
  return null;
}

export function maybeSwitchDynamicOctave(playedMidi) {
  // Never switch octaves while a run is already in progress (protects peak/turnaround & accompaniment notes)
  if (state.keyCount !== 49 || state.tutorIdx !== 0) {
    clearPendingOctSwitch();
    return false;
  }

  const now = Date.now();
  const playedPc = ((playedMidi % 12) + 12) % 12;

  // 0. Fast-Path for Both Hands Mode: if player holds any valid LH root (L1/L2) + RH root (R1/R2)
  // simultaneously at Step 0, immediately lock BOTH octaves without needing to drop to single-hand first!
  if (state.hand === "both") {
    let heldLhBase = null;
    let heldRhBase = null;
    for (const m of state.playingMidiNotes) {
      const info = resolveHandRootBase(m);
      if (!info) continue;
      if (info.hand === "lh") heldLhBase = info.base;
      else if (info.hand === "rh") heldRhBase = info.base;
    }
    if (heldLhBase !== null && heldRhBase !== null &&
        (heldLhBase !== state.lhBaseOct || heldRhBase !== state.rhBaseOct)) {
      commitBothHandsOctaveSwitch(heldLhBase, heldRhBase);
      return true;
    }
  }

  // Determine which hand zone this key belongs to (C2–B3 = LH, C4–C6 = RH)
  const noteHand = playedMidi < 60 ? "lh" : "rh";

  // 1. Check THIS hand's pending shared-boundary switch (independent LH / RH slots so 2-hand playing never collides!)
  const pend = pendingOctSwitch[noteHand];
  if (pend) {
    const elapsed = now - pend.ts;
    if (elapsed > 2500) {
      pendingOctSwitch[noteHand] = null;
    } else if (playedMidi === pend.rootMidi && elapsed <= 700) {
      // Explicit quick double-tap on the boundary root while idle -> immediately switch that hand's octave
      commitOctaveSwitch(pend.hand, pend.targetBase, pend.rootMidi);
      return true;
    } else {
      const activeAbsPcs = new Set(getActiveRelPcs().map(p => (p + state.root) % 12));
      const inTargetUpperOct = playedMidi > pend.rootMidi && playedMidi <= pend.rootMidi + 12 && activeAbsPcs.has(playedPc);
      if (inTargetUpperOct) {
        // User played root -> next note strictly inside the new octave (e.g., C5 -> D5 or C3 -> D3)
        commitOctaveSwitch(pend.hand, pend.targetBase, pend.rootMidi);
        // Preserve Step 0 hit seamlessly for both single-hand and two-hand runs
        const firstStep = state.tutorSteps[0];
        if (firstStep && firstStep.notes.includes(pend.rootMidi)) {
          state.tutorIdx = 1;
          state.tutorHits = 1;
        }
        return true;
      }
      // Playing downward or back in current octave (e.g., C5 -> B4 or C4) cancels only THIS hand's pending switch
      pendingOctSwitch[noteHand] = null;
    }
  }

  const rootInfo = resolveHandRootBase(playedMidi);
  if (!rootInfo) return false;

  const { hand, base: pressedBase, rootMidi } = rootInfo;
  if (state.hand !== "both" && state.hand !== hand) return false;

  const currentBase = hand === "lh" ? state.lhBaseOct : state.rhBaseOct;
  if (pressedBase === currentBase) return false;

  // Exclusive C6 (84) when root=C is always R2 Edge
  if (playedMidi === 84 && state.root === 0) {
    commitOctaveSwitch("rh", 72, 72);
    return true;
  }

  // Check ONLY this hand's notes in tutorSteps (so LH's C4 peak never blocks RH from switching to R1 C4!)
  const inOwnHandSteps = isHandNoteInCurrentSteps(hand, playedMidi);
  if (!inOwnHandSteps) {
    commitOctaveSwitch(hand, pressedBase, rootMidi);
    return true;
  }

  // Shared boundary note within THIS hand's own scale (e.g., C3 is top of L1 C2..C3; C5 is top of R1 C4..C5):
  // arm per-hand pending switch awaiting upward confirmation (D3/D5) or quick double-tap
  pendingOctSwitch[hand] = { hand, targetBase: pressedBase, rootMidi, ts: now };
  return false;
}

function startHoldCountdown(step) {
  clearActiveHold();
  const msPerBeat = 60000 / Math.max(20, state.bpm);
  const targetMs = Math.max(260, Math.min(1800, Math.round((step.holdBeats || 1.5) * msPerBeat * 0.65)));
  const startTs = performance.now ? performance.now() : Date.now();
  const stepIdx = state.tutorIdx;

  const paintProgress = () => {
    if (!activeHoldState || activeHoldState.stepIdx !== stepIdx) return;
    const now = performance.now ? performance.now() : Date.now();
    const pct = Math.max(0, Math.min(100, ((now - startTs) / targetMs) * 100));
    cascadeEngine.setHoldProgress(stepIdx, pct);
    if (pct < 100 && typeof requestAnimationFrame !== "undefined") {
      activeHoldState.rafId = requestAnimationFrame(paintProgress);
    }
  };

  const timerId = setTimeout(() => {
    if (!activeHoldState || activeHoldState.stepIdx !== stepIdx) return;
    clearActiveHold();
    state.tutorHits++;
    advanceTutorStep();
  }, targetMs);

  activeHoldState = {
    stepIdx,
    reqNotes: [...(step.holdNotes || step.notes)],
    startTs,
    targetMs,
    timerId,
    rafId: null
  };
  updateTutorPrompt(`Holding <strong>${step.label}</strong> <span class="prompt-hold">HOLD ${step.holdBeats}b…</span>`);
  paintProgress();
}

function cancelActiveHoldVisual() {
  if (!activeHoldState) return;
  clearActiveHold();
  updateTutorPrompt();
}

export function notifyTutorNoteOff(midi) {
  handDetector.noteOff(midi);
  if (!activeHoldState) return;
  // Sustain pedal (CC64) keeps the hold alive even if fingers lift!
  if (state.sustainDown) return;
  if (activeHoldState.reqNotes.includes(midi)) {
    const stillSatisfied = matchesChordOrGroup(activeHoldState.reqNotes, state.playingMidiNotes);
    if (!stillSatisfied) cancelActiveHoldVisual();
  }
}

export function notifyTutorSustainRelease() {
  if (!activeHoldState) return;
  const stillSatisfied = matchesChordOrGroup(activeHoldState.reqNotes, state.playingMidiNotes);
  if (!stillSatisfied) cancelActiveHoldVisual();
}

export function evaluateTutorInput(playedMidi) {
  // 1. Spotless Auto-Hand Detection (Left 2 octaves = LH, Right 2 octaves = RH, bi-manual = Both)
  // Never wipe an active mid-song run via auto-hand switch (e.g. during 8-note RH pickup before LH enters!)
  const protectMidSong = state.practiceMode === "song" && state.tutorIdx > 0;
  if (state.handMode === "auto" && !protectMidSong) {
    const curStepBefore = state.tutorSteps[state.tutorIdx];
    const det = handDetector.noteOn(playedMidi, {
      isRunInProgress: state.tutorIdx > 0,
      activeTargetMidis: curStepBefore ? curStepBefore.notes : []
    });
    if (det.changed && det.hand !== state.hand) {
      state.hand = det.hand;
      buildTutorSteps();
      tutorCbs.onHandAutoChanged(det.hand, det.reason);
    }
  }

  // Dynamic edge <-> middle octave targeting for scales/chords/arpeggios
  if (state.practiceMode !== "song") {
    maybeSwitchDynamicOctave(playedMidi);
  }
  if (state.tutorIdx >= state.tutorSteps.length) return;

  // If a sustained hold note is currently active and the player smoothly moves on to the NEXT step's target,
  // accept the held note cleanly so fluent rubato playing never jams.
  if (activeHoldState && activeHoldState.stepIdx === state.tutorIdx) {
    const nextStep = state.tutorSteps[state.tutorIdx + 1];
    if (nextStep && nextStep.notes.includes(playedMidi)) {
      clearActiveHold();
      state.tutorHits++;
      advanceTutorStep();
      // Fall through to evaluate playedMidi against the newly advanced step!
    } else {
      return;
    }
  }
  if (state.tutorIdx >= state.tutorSteps.length) return;

  const step = state.tutorSteps[state.tutorIdx];
  const reqNotes = step.notes;
  const isRunInProgress = state.tutorIdx > 0;

  if (reqNotes.length === 1) {
    const targetMidi = reqNotes[0];
    const exactOk = playedMidi === targetMidi;
    const pcFallbackOk = state.keyCount === 24 && (playedMidi % 12) === (targetMidi % 12);
    if (exactOk || pcFallbackOk) {
      if (state.practiceMode === "song" && step.requiresHold) {
        startHoldCountdown(step);
      } else {
        state.tutorHits++;
        advanceTutorStep();
      }
    } else if (isRunInProgress || state.practiceMode === "theory") {
      state.tutorMisses++;
      flashWrongStep();
      if (state.practiceMode === "theory" && step.theoryHint) {
        updateTutorPrompt(`<span style="color:var(--amber);">Hint:</span> ${step.theoryHint}`);
      }
      renderTutorHeaderStats();
    }
  } else {
    const held = state.playingMidiNotes;
    const allHeld = matchesChordOrGroup(reqNotes, held);
    const isOneOfTargets = reqNotes.some(req => req === playedMidi || (req % 12) === (playedMidi % 12));
    if (allHeld) {
      if (state.practiceMode === "song" && step.requiresHold) {
        startHoldCountdown(step);
      } else {
        state.tutorHits++;
        advanceTutorStep();
      }
    } else if ((isRunInProgress || state.practiceMode === "theory") && !isOneOfTargets) {
      state.tutorMisses++;
      flashWrongStep();
      if (state.practiceMode === "theory" && step.theoryHint) {
        updateTutorPrompt(`<span style="color:var(--amber);">Hint:</span> ${step.theoryHint}`);
      }
      renderTutorHeaderStats();
    }
  }
}

function flashWrongStep() {
  const tile = document.querySelector(`.step-tile[data-idx="${state.tutorIdx}"]`);
  if (tile) { tile.classList.remove("wrong"); void tile.offsetWidth; tile.classList.add("wrong"); }
  cascadeEngine.triggerWrongFlash();
}

function advanceTutorStep() {
  clearActiveHold();
  state.tutorIdx++;
  if (state.tutorIdx >= state.tutorSteps.length) {
    completeTutorRun(false);
  } else {
    updateTutorPrompt();
    renderTutorStage();
    renderTutorHeaderStats();
    applyKeyFingersAndTarget();
    tutorCbs.onVisualRefresh();
  }
}

export function completeTutorRun(manual = false) {
  clearActiveHold();
  const attempts = state.tutorHits + state.tutorMisses;
  const acc = manual ? 100 : (attempts > 0 ? Math.round((state.tutorHits / attempts) * 100) : 100);
  const completedBpm = state.bpm;
  recordPracticeCompletion(acc, completedBpm);

  let msg = `✓ Completed! Accuracy ${acc}%`;
  const autoBpmOn = document.getElementById("chkAutoBpm")?.checked;
  const stepBpm = parseInt(document.getElementById("inpBpmStep")?.value, 10) || 5;
  const maxBpm = parseInt(document.getElementById("inpBpmMax")?.value, 10) || 130;
  if (autoBpmOn && acc >= 90 && state.bpm < maxBpm) {
    state.bpm = Math.min(maxBpm, state.bpm + stepBpm);
    const inpBpm = document.getElementById("inpBpm");
    if (inpBpm) inpBpm.value = state.bpm;
    msg += ` • Auto-BPM ↑ ${state.bpm}`;
  }

  updateTutorPrompt(`<strong style="color:var(--emerald);">${msg}</strong> — listening for next rep`);
  showToast(msg);

  state.tutorIdx = 0;
  state.tutorHits = 0;
  state.tutorMisses = 0;
  renderTutorStage();
  renderTutorHeaderStats();
  applyKeyFingersAndTarget();
  tutorCbs.onVisualRefresh();
}

function getCurrentBadgeItemId() {
  if (state.practiceMode === "scale") return state.scaleAId;
  if (state.practiceMode === "chord") return state.chordAId;
  if (state.practiceMode === "arpeggio") return state.arpId;
  if (state.practiceMode === "song") return state.pieceId;
  return state.theoryDrillId;
}

function recordPracticeCompletion(acc, bpm) {
  const key = getCurrentItemKey();
  const mode = state.practiceMode;
  const itemId = getCurrentBadgeItemId();
  const today = new Date().toISOString().slice(0, 10);
  const prog = state.progress;

  const badgeRoot = (mode === "scale" || mode === "chord" || mode === "arpeggio") ? state.root : null;
  const prevBadge = getProgressStatsForItem(prog, mode, itemId, badgeRoot);

  if (prog.lastPracticeDate !== today) {
    if (prog.lastPracticeDate) {
      const prev = new Date(prog.lastPracticeDate);
      const cur = new Date(today);
      const diffDays = Math.round((cur - prev) / 86400000);
      prog.streakDays = diffDays === 1 ? (prog.streakDays + 1) : 1;
    } else {
      prog.streakDays = 1;
    }
    prog.lastPracticeDate = today;
  }

  prog.totalReps = (prog.totalReps || 0) + 1;

  if (!prog.records[key]) {
    prog.records[key] = {
      key,
      mode,
      scaleId: state.scaleAId,
      chordId: state.chordAId,
      arpId: state.arpId,
      pieceId: state.pieceId,
      theoryId: state.theoryDrillId,
      root: state.root,
      name: getCurrentItemDisplayName(),
      count: 0,
      bestBpm: 0,
      bestAcc: acc,
      lastAcc: acc,
      lastPracticed: new Date().toISOString(),
      hands: { rh: 0, lh: 0, both: 0 }
    };
  }

  const rec = prog.records[key];
  rec.name = getCurrentItemDisplayName();
  rec.count += 1;
  rec.lastAcc = acc;
  rec.bestAcc = Math.max(Number(rec.bestAcc) || 0, acc);
  rec.lastPracticed = new Date().toISOString();
  if (acc >= 85 && bpm > (rec.bestBpm || 0)) rec.bestBpm = bpm;
  rec.hands = rec.hands || { rh: 0, lh: 0, both: 0 };
  rec.hands[state.hand] = (rec.hands[state.hand] || 0) + 1;

  prog.history.unshift({
    ts: new Date().toISOString(),
    key,
    name: rec.name,
    mode,
    root: state.root,
    hand: state.hand.toUpperCase(),
    bpm,
    acc
  });
  if (prog.history.length > 150) prog.history.length = 150;

  saveBrowserProgress();
  if (state.fileHandle && document.getElementById("chkAutoFileSave")?.checked) {
    writeProgressToLinkedFile(true);
  }
  tutorCbs.onProgressUpdated();

  // Check if a new Pokémon-style Pedagogy Badge tier was unlocked for this key!
  const nextBadge = getProgressStatsForItem(prog, mode, itemId, badgeRoot);
  if (nextBadge.earned && nextBadge.tierId !== prevBadge.tierId) {
    tutorCbs.onBadgeUnlocked({ type: mode, itemId, root: badgeRoot, tier: nextBadge.earned, stats: nextBadge, name: rec.name });
  }
}

export function toggleMetronome() {
  const btn = document.getElementById("btnMetro");
  if (state.metroOn) {
    state.metroOn = false;
    clearTimeout(state.metroTimer);
    btn.classList.remove("btn-active");
    return;
  }
  ensureAudio();
  state.metroOn = true;
  state.metroBeat = 0;
  btn.classList.add("btn-active");
  const loop = () => {
    if (!state.metroOn) return;
    playMetroClick(state.metroBeat % 4 === 0);
    state.metroBeat++;
    state.metroTimer = setTimeout(loop, Math.round(60000 / state.bpm));
  };
  loop();
}

/**
 * Compute hardware-clock AudioContext start time, re-articulation-safe duration, and
 * tempo-scaled humanization for every note in a song step.
 */
export function computeSongNoteSchedule({
  step,
  nextStep = null,
  nextSamePitchByMidi = null,
  baseBeat = 0,
  startAudioTime = 0,
  secPerBeat = 0.6,
  beatsPerBar = 4,
  stepIdx = 0,
  totalSteps = 1,
  humanizePreset = "natural",
  rng = Math.random
}) {
  const stBeat = typeof step?.beat === "number" ? step.beat : 0;
  const relBeats = Math.max(0, stBeat - baseBeat);
  const stepAudioTime = startAudioTime + relBeats * secPerBeat;
  const gapBeats = nextStep
    ? Math.max(0.04, (nextStep.beat ?? stBeat) - stBeat)
    : Math.max(0.5, step?.dur || 1);
  const gapSec = gapBeats * secPerBeat;
  // Cap micro-humanization delay to <=14% of step gap (max 24ms) so fast 16th-note runs stay rock-steady
  const maxDelayMs = Math.min(24, Math.max(0, Math.round(gapSec * 1000 * 0.14)));

  const notes = (step?.notes || []).map((midi, j) => {
    const fg = step.fingers?.[j];
    const voiceDurBeats = fg?.dur || step.dur || 1;
    let rawDurSec = Math.max(0.055, voiceDurBeats * secPerBeat * 0.94);

    // Lift damper cleanly 25ms before the exact same pitch strikes again
    const nextSameBeat = nextSamePitchByMidi ? nextSamePitchByMidi.get(midi) : null;
    if (typeof nextSameBeat === "number" && nextSameBeat > stBeat) {
      const maxBeforeRestrike = Math.max(0.045, (nextSameBeat - stBeat) * secPerBeat - 0.025);
      rawDurSec = Math.min(rawDurSec, maxBeforeRestrike);
    }

    const h = humanizeNote({
      midi,
      stepIndex: stepIdx,
      totalSteps,
      beatInBar: stBeat % beatsPerBar,
      beatsPerBar,
      hand: fg ? fg.hand : (midi < 60 ? "lh" : "rh"),
      chordIndex: j,
      chordSize: step.notes.length,
      isCadence: stepIdx >= totalSteps - 2,
      presetId: humanizePreset,
      rng
    });

    const delayMs = Math.min(maxDelayMs, Math.max(0, h.delayMs));
    const durationSec = Math.max(0.05, rawDurSec * h.durationScale);
    return {
      midi,
      startTime: stepAudioTime + delayMs / 1000,
      durationSec,
      velocity: h.velocity
    };
  });

  return { stepAudioTime, notes };
}

function buildNextSamePitchMap(steps) {
  const nextMaps = new Array(steps.length);
  const lastSeen = new Map();
  for (let i = steps.length - 1; i >= 0; i--) {
    const m = new Map();
    const st = steps[i];
    if (st && Array.isArray(st.notes)) {
      for (const midi of st.notes) {
        if (lastSeen.has(midi)) m.set(midi, lastSeen.get(midi));
      }
      for (const midi of st.notes) {
        lastSeen.set(midi, st.beat ?? 0);
      }
    }
    nextMaps[i] = m;
  }
  return nextMaps;
}

let loopSchedulerInterval = null;
let loopSessionId = 0;

function startSongLookaheadPlayback({
  steps,
  piece,
  startStepIdx,
  loop = false,
  isActive,
  timerBucket,
  setIntervalRef,
  onComplete
}) {
  const beatsPerBar = parseInt(String(piece.timeSig || "4/4").split("/")[0], 10) || 4;
  const nextSamePitchMaps = buildNextSamePitchMap(steps);
  const firstBeat = steps[0]?.beat ?? 0;
  const lastStep = steps[steps.length - 1];
  const songEndBeat = (lastStep?.beat ?? 0) + Math.max(0.5, lastStep?.dur || 1);

  const LOOKAHEAD_SEC = 0.16;
  const TICK_MS = 25;

  let curStepIdx = startStepIdx;
  let anchorBeat = steps[startStepIdx]?.beat ?? firstBeat;
  let currentBpm = Math.max(20, state.bpm);
  let anchorAudioTime = getAudioClockTime() + 0.065;
  let cycleEndAudioTime = null;

  const getSecPerBeat = () => 60 / Math.max(20, currentBpm);

  const syncBpmAnchor = now => {
    const liveBpm = Math.max(20, state.bpm);
    if (liveBpm !== currentBpm) {
      if (now >= anchorAudioTime) {
        anchorBeat = anchorBeat + (now - anchorAudioTime) / getSecPerBeat();
        anchorAudioTime = now;
      }
      currentBpm = liveBpm;
    }
  };

  const getPlayBeat = () => {
    const now = getAudioClockTime();
    syncBpmAnchor(now);
    return anchorBeat + Math.max(0, (now - anchorAudioTime) / getSecPerBeat());
  };

  const beatToAudioTime = targetBeat => anchorAudioTime + Math.max(0, targetBeat - anchorBeat) * getSecPerBeat();

  cascadeEngine.startPlayback({
    mode: "song",
    startBeat: anchorBeat,
    msPerBeat: Math.round(getSecPerBeat() * 1000),
    endBeat: songEndBeat,
    getPlayBeat
  });

  const pump = () => {
    if (!isActive()) return;
    const now = getAudioClockTime();
    syncBpmAnchor(now);
    const secPerBeat = getSecPerBeat();
    const horizon = now + LOOKAHEAD_SEC;

    while (curStepIdx < steps.length) {
      const st = steps[curStepIdx];
      const stBeat = st?.beat ?? 0;
      const stTime = beatToAudioTime(stBeat);
      if (stTime > horizon) break;

      const sIdx = curStepIdx;
      const sched = computeSongNoteSchedule({
        step: st,
        nextStep: steps[sIdx + 1] || null,
        nextSamePitchByMidi: nextSamePitchMaps[sIdx],
        baseBeat: anchorBeat,
        startAudioTime: anchorAudioTime,
        secPerBeat,
        beatsPerBar,
        stepIdx: sIdx,
        totalSteps: steps.length,
        humanizePreset: state.humanizePreset
      });

      const syncDelayMs = Math.max(0, Math.round((sched.stepAudioTime - now) * 1000));
      const syncTimer = setTimeout(() => {
        if (!isActive()) return;
        state.tutorIdx = sIdx;
        syncPlaybackNotationViews();
        renderTutorHeaderStats();
        applyKeyFingersAndTarget();
        updateTutorPrompt();
      }, syncDelayMs);
      timerBucket.push(syncTimer);

      for (const n of sched.notes) {
        const noteDelayMs = Math.max(0, Math.round((n.startTime - now) * 1000));
        if (typeof tutorCbs.onScheduleDemoNote === "function") {
          tutorCbs.onScheduleDemoNote({
            midi: n.midi,
            startTime: n.startTime,
            durationSec: n.durationSec,
            velocity: n.velocity,
            delayMs: noteDelayMs
          });
        } else {
          const fallbackTimer = setTimeout(() => {
            if (isActive()) tutorCbs.onTriggerTimedNote(n.midi, Math.round(n.durationSec * 1000), n.velocity);
          }, noteDelayMs);
          timerBucket.push(fallbackTimer);
        }
        const noteEnd = n.startTime + n.durationSec;
        if (cycleEndAudioTime === null || noteEnd > cycleEndAudioTime) {
          cycleEndAudioTime = noteEnd;
        }
      }

      curStepIdx++;
    }

    // End of pass: either loop cleanly from beat 0 or stop at end of song
    if (curStepIdx >= steps.length) {
      const endTime = Math.max(beatToAudioTime(songEndBeat), cycleEndAudioTime ?? now);
      if (loop) {
        if (endTime <= horizon) {
          anchorAudioTime = endTime + Math.max(0.25, secPerBeat * 0.5);
          anchorBeat = firstBeat;
          curStepIdx = 0;
          cycleEndAudioTime = null;
        }
      } else if (now >= endTime + 0.14) {
        onComplete();
      }
    }
  };

  pump();
  setIntervalRef(setInterval(pump, TICK_MS));
}

export function playDemo() {
  if (demoPlaying) {
    stopDemoPlayback();
    return;
  }
  stopDemoPlayback();
  stopMelodyLoop();
  demoPlaying = true;
  const mySession = ++demoSessionId;
  const btn = typeof document !== "undefined" ? document.getElementById("btnDemo") : null;
  if (btn) {
    btn.classList.add("btn-active");
    btn.textContent = "■ Stop";
  }

  const msPerBeat = 60000 / Math.max(20, state.bpm);

  // Sample-accurate Web Audio lookahead playback + 1:1 hardware-locked Keylight Cascade scroll for Songs
  if (state.practiceMode === "song") {
    const piece = getPieceMeta(state.pieceId);
    const steps = state.tutorSteps;
    if (!piece || !Array.isArray(steps) || steps.length === 0) {
      stopDemoPlayback();
      return;
    }
    const startStepIdx = (state.tutorIdx >= 0 && state.tutorIdx < steps.length - 1) ? state.tutorIdx : 0;

    ensureAudioReady().then(() => {
      if (!demoPlaying || mySession !== demoSessionId) return;
      startSongLookaheadPlayback({
        steps,
        piece,
        startStepIdx,
        loop: false,
        isActive: () => demoPlaying && mySession === demoSessionId,
        timerBucket: state.demoTimers,
        setIntervalRef: id => { demoSchedulerInterval = id; },
        onComplete: () => {
          stopDemoPlayback();
          state.tutorIdx = 0;
          renderTutorStage();
          renderTutorHeaderStats();
          applyKeyFingersAndTarget();
          updateTutorPrompt();
        }
      });
    });
    return;
  }

  // Humanized Demo + synchronized Cascade/Step Cards/Staff gliding for Scales, Chords & Arpeggios
  const stepMs = Math.round(msPerBeat * (state.practiceMode === "chord" ? 1.15 : 0.55));
  const total = state.tutorSteps.length;
  let maxEndMs = 0;

  if (total > 0) {
    cascadeEngine.startPlayback({ mode: "steps", stepIdx: 0 });
  }

  state.tutorSteps.forEach((st, idx) => {
    const isCadence = idx === total - 1;
    const stepFireAt = idx * stepMs;
    state.demoTimers.push(setTimeout(() => {
      if (!demoPlaying) return;
      state.tutorIdx = idx;
      cascadeEngine.setPlaybackStep(idx);
      syncPlaybackNotationViews();
      renderTutorHeaderStats();
      applyKeyFingersAndTarget();
      updateTutorPrompt();
    }, stepFireAt));

    st.notes.forEach((m, j) => {
      const h = humanizeNote({
        midi: m,
        stepIndex: idx,
        totalSteps: total,
        beatInBar: (idx * (state.practiceMode === "chord" ? 1 : 0.5)) % 4,
        beatsPerBar: 4,
        chordIndex: j,
        chordSize: st.notes.length,
        isCadence,
        presetId: state.humanizePreset
      });
      const baseDur = stepMs * (isCadence ? 1.35 : 0.92);
      const durMs = Math.max(120, Math.round(baseDur * h.durationScale));
      const fireAt = stepFireAt + h.delayMs;
      maxEndMs = Math.max(maxEndMs, fireAt + durMs);
      const t = setTimeout(() => {
        if (demoPlaying) tutorCbs.onTriggerTimedNote(m, durMs, h.velocity);
      }, fireAt);
      state.demoTimers.push(t);
    });
  });

  state.demoTimers.push(setTimeout(() => {
    stopDemoPlayback();
    state.tutorIdx = 0;
    renderTutorStage();
    renderTutorHeaderStats();
    applyKeyFingersAndTarget();
    updateTutorPrompt();
  }, maxEndMs + 160));
}

const MELODY_PATTERN = [
  { deg: 0, dur: 1 }, { deg: 2, dur: 0.5 }, { deg: 3, dur: 0.5 }, { deg: 4, dur: 1 }, { deg: 3, dur: 1 },
  { deg: 2, dur: 0.5 }, { deg: 1, dur: 0.5 }, { deg: 0, dur: 1.5 }, { deg: -1, dur: 0.5 },
  { deg: 4, dur: 1 }, { deg: 5, dur: 0.5 }, { deg: 4, dur: 0.5 }, { deg: 3, dur: 1 }, { deg: 2, dur: 0.5 }, { deg: 1, dur: 0.5 },
  { deg: 0, dur: 2 }
];

let loopVoiceTimers = [];

export function stopMelodyLoop() {
  loopSessionId++;
  if (loopSchedulerInterval) {
    clearInterval(loopSchedulerInterval);
    loopSchedulerInterval = null;
  }
  const wasRunning = state.loopRunning;
  state.loopRunning = false;
  clearTimeout(state.loopTimer);
  loopVoiceTimers.forEach(clearTimeout);
  loopVoiceTimers = [];
  if (wasRunning) {
    stopVoicesByPrefix("demo_");
    tutorCbs.onStopDemoNotes();
  }
  cascadeEngine.stopPlayback();
  const btn = typeof document !== "undefined" ? document.getElementById("btnMelodyLoop") : null;
  if (btn) {
    btn.classList.remove("btn-active");
    btn.textContent = "∞ Loop";
  }
  syncStepRibbonPlayingState();
}

export function toggleMelodyLoop() {
  const btn = document.getElementById("btnMelodyLoop");
  if (state.loopRunning) {
    stopMelodyLoop();
    return;
  }
  stopDemoPlayback();
  state.loopRunning = true;
  const mySession = ++loopSessionId;
  state.loopStep = (state.practiceMode === "song" && state.tutorIdx > 0 && state.tutorIdx < state.tutorSteps.length)
    ? state.tutorIdx
    : 0;
  if (btn) {
    btn.classList.add("btn-active");
    btn.textContent = "■ Stop";
  }

  // In Song mode, run the exact same drift-free Web Audio lookahead scheduler in loop mode!
  if (state.practiceMode === "song" && state.tutorSteps.length > 0) {
    const piece = getPieceMeta(state.pieceId);
    const steps = state.tutorSteps;
    if (!piece) {
      stopMelodyLoop();
      return;
    }
    ensureAudioReady().then(() => {
      if (!state.loopRunning || mySession !== loopSessionId) return;
      startSongLookaheadPlayback({
        steps,
        piece,
        startStepIdx: state.loopStep,
        loop: true,
        isActive: () => state.loopRunning && mySession === loopSessionId,
        timerBucket: loopVoiceTimers,
        setIntervalRef: id => { loopSchedulerInterval = id; },
        onComplete: () => {}
      });
    });
    return;
  }

  let beatCursor = 0;
  const next = () => {
    if (!state.loopRunning || mySession !== loopSessionId) return;
    const msPerBeat = 60000 / Math.max(20, state.bpm);

    const patIdx = state.loopStep % MELODY_PATTERN.length;
    const item = MELODY_PATTERN[patIdx];
    const durMs = item.dur * msPerBeat;
    const pcs = getActiveRelPcs();
    if (pcs.length > 0) {
      const midi = scaleDegreeToMidi(pcs, state.root, item.deg, 60);
      const h = humanizeNote({
        midi,
        stepIndex: patIdx,
        totalSteps: MELODY_PATTERN.length,
        beatInBar: beatCursor % 4,
        beatsPerBar: 4,
        hand: "rh",
        isCadence: patIdx === MELODY_PATTERN.length - 1,
        presetId: state.humanizePreset
      });
      const vt = setTimeout(() => {
        if (state.loopRunning) {
          tutorCbs.onTriggerTimedNote(midi, Math.round(durMs * 0.88 * h.durationScale), h.velocity);
        }
      }, h.delayMs);
      loopVoiceTimers.push(vt);
    }
    beatCursor += item.dur;
    state.loopStep++;
    state.loopTimer = setTimeout(next, durMs);
  };
  next();
}
