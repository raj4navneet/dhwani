import {
  state, library, NOTE_SHARP, ROLI_RAINBOW,
  getScaleMeta, getChordMeta, getArpMeta, getActiveRelPcs, getPitchColor,
  scaleDegreeToMidi, noteNameMidi, showToast
} from "./state.js";
import {
  generateScaleFingerings, getChordVoicingNotes, getChordFingerings, getArpFingeringsForKey
} from "./fingering.js";
import { ensureAudio, playMetroClick } from "./audio.js";
import { saveBrowserProgress, writeProgressToLinkedFile } from "./storage.js";

let tutorCbs = {
  onTriggerTimedNote: () => {},
  onVisualRefresh: () => {},
  onProgressUpdated: () => {},
  onTargetNotesChanged: () => {}
};

export function initTutorCallbacks(cbs) {
  tutorCbs = { ...tutorCbs, ...cbs };
}

export function detectLiveChord(midiSet) {
  if (midiSet.size < 2) return "—";
  const sorted = [...midiSet].sort((a, b) => a - b);
  const uniquePcs = [...new Set(sorted.map(m => m % 12))];
  if (uniquePcs.length === 1) return `${NOTE_SHARP[uniquePcs[0]]} (Octave)`;
  if (uniquePcs.length === 2) {
    const iv = (uniquePcs[1] - uniquePcs[0] + 12) % 12;
    if (iv === 7) return `${NOTE_SHARP[uniquePcs[0]]}5`;
    return `${NOTE_SHARP[uniquePcs[0]]} + ${NOTE_SHARP[uniquePcs[1]]}`;
  }
  const bassPc = sorted[0] % 12;
  for (const candidateRoot of uniquePcs) {
    const rel = uniquePcs.map(p => (p - candidateRoot + 12) % 12).sort((a, b) => a - b).join(",");
    for (const ch of library.chords) {
      const cRel = [...new Set(ch.intervals.map(iv => iv % 12))].sort((a, b) => a - b).join(",");
      if (cRel === rel) {
        const slash = candidateRoot !== bassPc ? `/${NOTE_SHARP[bassPc]}` : "";
        return `${NOTE_SHARP[candidateRoot]}${ch.symbol}${slash}`;
      }
    }
  }
  return uniquePcs.map(p => NOTE_SHARP[p]).join(" ");
}

export function getCurrentItemKey() {
  if (state.practiceMode === "chord") return `chord:${state.chordAId}:${state.root}`;
  if (state.practiceMode === "arpeggio") return `arpeggio:${state.arpId}:${state.scaleAId}:${state.root}`;
  return `scale:${state.scaleAId}:${state.root}`;
}

export function getCurrentItemDisplayName() {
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

export function buildTutorSteps() {
  const steps = [];
  const sc = getScaleMeta(state.scaleAId);
  const pcs = [...state.scaleAPcs].sort((a, b) => a - b);
  const useFlats = sc.useFlats;

  if (state.practiceMode === "scale") {
    const fData = generateScaleFingerings(pcs, state.root);
    const ascRel = [...pcs, 12];
    const descRel = [...pcs].reverse();
    const fullRel = [...ascRel, ...descRel];
    const rhFull = [...fData.rh, ...fData.rh.slice(0, -1).reverse()];
    const lhFull = [...fData.lh, ...fData.lh.slice(0, -1).reverse()];

    fullRel.forEach((rel, idx) => {
      const rhMidi = 60 + state.root + rel;
      const lhMidi = 48 + state.root + rel;
      const fingers = [];
      const notes = [];
      if (state.hand === "rh" || state.hand === "both") {
        notes.push(rhMidi);
        fingers.push({ midi: rhMidi, f: rhFull[idx] || 1, hand: "rh" });
      }
      if (state.hand === "lh" || state.hand === "both") {
        notes.push(lhMidi);
        fingers.push({ midi: lhMidi, f: lhFull[idx] || 5, hand: "lh" });
      }
      steps.push({
        notes,
        fingers,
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
      const rhNotes = getChordVoicingNotes(ch, state.root, inv, 60);
      const lhNotes = getChordVoicingNotes(ch, state.root, inv, 48);
      const rhF = getChordFingerings(rhNotes.length, "rh", inv);
      const lhF = getChordFingerings(lhNotes.length, "lh", inv);
      const notes = [];
      const fingers = [];

      if (state.hand === "lh" || state.hand === "both") {
        const lhPlay = state.hand === "both" ? [48 + state.root] : lhNotes;
        const lhPlayF = state.hand === "both" ? [5] : lhF;
        lhPlay.forEach((m, i) => { notes.push(m); fingers.push({ midi: m, f: lhPlayF[i] || 5, hand: "lh" }); });
      }
      if (state.hand === "rh" || state.hand === "both") {
        rhNotes.forEach((m, i) => { notes.push(m); fingers.push({ midi: m, f: rhF[i] || 1, hand: "rh" }); });
      }
      steps.push({
        notes,
        fingers,
        label: `${NOTE_SHARP[state.root]}${ch.symbol}`,
        sub: invLabels[inv] || `Inv ${inv}`
      });
    });
  } else {
    const arp = getArpMeta(state.arpId);
    const arpF = getArpFingeringsForKey(arp, pcs, state.root);
    arp.degrees.forEach((deg, idx) => {
      const rhMidi = scaleDegreeToMidi(pcs, state.root, deg, 60);
      const lhMidi = scaleDegreeToMidi(pcs, state.root, deg, 48);
      const notes = [];
      const fingers = [];
      if (state.hand === "lh" || state.hand === "both") {
        notes.push(lhMidi);
        fingers.push({ midi: lhMidi, f: arpF.lhF[idx % arpF.lhF.length] || 5, hand: "lh" });
      }
      if (state.hand === "rh" || state.hand === "both") {
        notes.push(rhMidi);
        fingers.push({ midi: rhMidi, f: arpF.rhF[idx % arpF.rhF.length] || 1, hand: "rh" });
      }
      steps.push({
        notes,
        fingers,
        label: state.hand === "both"
          ? `${noteNameMidi(lhMidi, useFlats)} + ${noteNameMidi(rhMidi, useFlats)}`
          : noteNameMidi(notes[0], useFlats),
        sub: `Step ${idx + 1}`
      });
    });
  }

  state.tutorSteps = steps;
  state.tutorIdx = 0;
  state.tutorHits = 0;
  state.tutorMisses = 0;
  renderTutorStage();
  renderTutorHeaderStats();
  applyKeyFingersAndTarget();
}

export function renderTutorStage() {
  const cascadeEl = document.getElementById("cascadeStage");
  const ribbonEl = document.getElementById("stepRibbon");
  if (!cascadeEl || !ribbonEl) return;

  if (state.notationView === "cascade") {
    cascadeEl.style.display = "flex";
    ribbonEl.style.display = "none";
    renderCascadeStage(cascadeEl);
  } else {
    cascadeEl.style.display = "none";
    ribbonEl.style.display = "flex";
    renderStepRibbon(ribbonEl);
  }
}

function renderCascadeStage(el) {
  const showF = document.getElementById("chkShowFingers")?.checked ?? true;
  el.innerHTML = `
    <div class="cascade-hitline"></div>
    <div class="cascade-lane-labels">${NOTE_SHARP.map(n => `<span>${n}</span>`).join("")}</div>
  `;

  const visibleCount = 5;
  const startIdx = Math.min(state.tutorIdx, Math.max(0, state.tutorSteps.length - 1));
  for (let offset = 0; offset < visibleCount; offset++) {
    const idx = startIdx + offset;
    if (idx >= state.tutorSteps.length) break;
    const st = state.tutorSteps[idx];
    const bottomPx = 30 + offset * 37;
    const opacity = Math.max(0.28, 1 - offset * 0.17);
    const isCurrent = offset === 0;

    // Position blocks cleanly across the 12 pitch-class lanes
    const uniqueFingers = st.fingers.length > 0 ? st.fingers : st.notes.map(m => ({ midi: m, f: "", hand: "rh" }));
    // If chord has many notes, group nicely or render each note pill in its pitch lane
    const renderItems = uniqueFingers.length <= 4 ? uniqueFingers : [uniqueFingers[0], uniqueFingers[uniqueFingers.length - 1]];

    renderItems.forEach(fg => {
      const pc = ((fg.midi % 12) + 12) % 12;
      const leftPct = ((pc + 0.5) / 12) * 100;
      const color = state.keyTheme === "ebony" ? "#faf8f4" : (state.keyTheme === "scale" ? getPitchColor(pc) : ROLI_RAINBOW[pc]);
      const block = document.createElement("div");
      block.className = "cascade-block" + (isCurrent && state.tutorActive ? " is-current" : "");
      block.dataset.idx = idx;
      block.style.left = `${Math.max(7, Math.min(93, leftPct))}%`;
      block.style.bottom = `${bottomPx}px`;
      block.style.opacity = String(opacity);
      block.style.background = color;
      block.style.setProperty("--block-color", color);

      const noteTxt = NOTE_SHARP[pc];
      const fTxt = showF && fg.f ? `<span class="cb-f">${fg.hand === "rh" ? "R" : "L"}${fg.f}</span>` : "";
      block.innerHTML = `<span>${noteTxt}</span>${fTxt}`;
      block.addEventListener("click", () => {
        st.notes.forEach((m, i) => setTimeout(() => tutorCbs.onTriggerTimedNote(m, 420, 0.8), i * 18));
      });
      el.appendChild(block);
    });
  }
}

export function renderStepRibbon(ribbon = document.getElementById("stepRibbon")) {
  if (!ribbon) return;
  ribbon.innerHTML = "";
  const allMidis = state.tutorSteps.flatMap(s => s.notes);
  const minMidi = allMidis.length ? Math.min(...allMidis) : 60;
  const maxMidi = allMidis.length ? Math.max(...allMidis) : 72;
  const span = Math.max(12, maxMidi - minMidi);

  state.tutorSteps.forEach((st, idx) => {
    const primaryMidi = st.notes[st.notes.length - 1] ?? 60;
    const pc = ((primaryMidi % 12) + 12) % 12;
    const tileCol = getPitchColor(pc);
    const liftPx = Math.round(((primaryMidi - minMidi) / span) * 44);

    const div = document.createElement("div");
    div.className = "step-tile" + (idx < state.tutorIdx ? " done" : (idx === state.tutorIdx && state.tutorActive ? " current" : ""));
    div.dataset.idx = idx;
    div.style.setProperty("--tile-color", tileCol);
    div.style.marginBottom = `${liftPx}px`;

    const badges = st.fingers.map(fg =>
      `<span class="f-badge ${fg.hand}">${fg.hand === "rh" ? "R" : "L"}${fg.f}</span>`
    ).join("");

    div.innerHTML = `
      <span class="st-bar"></span>
      <span class="st-note">${idx < state.tutorIdx ? "✓ " : ""}${st.label}</span>
      <span class="st-sub">${st.sub}</span>
      <div class="st-fingers">${badges}</div>
    `;
    div.addEventListener("click", () => {
      st.notes.forEach((m, i) => setTimeout(() => tutorCbs.onTriggerTimedNote(m, 420, 0.8), i * 18));
    });
    ribbon.appendChild(div);
  });

  const cur = ribbon.querySelector(".step-tile.current");
  if (cur) cur.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
}

export function renderTutorHeaderStats() {
  const key = getCurrentItemKey();
  const rec = state.progress.records[key];
  const count = rec ? rec.count : 0;
  const bestBpm = rec && rec.bestBpm ? `${rec.bestBpm}` : "—";
  const total = state.tutorSteps.length;
  const pct = total > 0 ? Math.round((state.tutorIdx / total) * 100) : 0;
  const attempts = state.tutorHits + state.tutorMisses;
  const acc = attempts > 0 ? Math.round((state.tutorHits / attempts) * 100) : 100;

  document.getElementById("kpiStep").textContent = `${state.tutorIdx} / ${total}`;
  document.getElementById("kpiAcc").textContent = `${acc}%`;
  document.getElementById("kpiBpm").textContent = `${state.bpm}`;
  document.getElementById("kpiBestBpm").textContent = bestBpm;
  document.getElementById("tutorProgressFill").style.width = `${pct}%`;

  document.getElementById("practiceCountBadge").textContent = `Practiced: ${count}×`;
  const stars = count >= 10 ? "★★★" : count >= 5 ? "★★☆" : count >= 1 ? "★☆☆" : "☆☆☆";
  document.getElementById("masteryStarsBadge").innerHTML = `<span class="stars">${stars}</span>`;

  const nextHint = document.getElementById("nextTargetHint");
  if (state.tutorActive && state.tutorIdx < total) {
    const cur = state.tutorSteps[state.tutorIdx];
    const fText = cur.fingers.map(fg => `${fg.hand.toUpperCase()}${fg.f}`).join(" + ");
    nextHint.style.display = "inline-flex";
    nextHint.textContent = `Next: ${cur.label} (${fText})`;
  } else {
    nextHint.style.display = "none";
  }
}

export function applyKeyFingersAndTarget() {
  const showF = document.getElementById("chkShowFingers").checked;
  const curStep = (state.tutorActive && state.tutorIdx < state.tutorSteps.length) ? state.tutorSteps[state.tutorIdx] : null;
  const targetSet = new Set(curStep ? curStep.notes : []);
  tutorCbs.onTargetNotesChanged([...targetSet]);

  const fingerMap = new Map();
  if (curStep) {
    curStep.fingers.forEach(fg => fingerMap.set(fg.midi, fg));
  } else if (state.tutorSteps.length > 0) {
    const previewCount = state.practiceMode === "chord" ? 1 : Math.min(state.tutorSteps.length, 9);
    for (let i = 0; i < previewCount; i++) {
      state.tutorSteps[i].fingers.forEach(fg => {
        if (!fingerMap.has(fg.midi)) fingerMap.set(fg.midi, fg);
      });
    }
  }

  document.querySelectorAll("#pianoKeys [data-midi]").forEach(el => {
    const midi = parseInt(el.dataset.midi, 10);
    el.classList.toggle("tutor-target", targetSet.has(midi));
    const badge = el.querySelector(".k-finger");
    if (!badge) return;
    const fg = fingerMap.get(midi);
    if (showF && fg) {
      badge.textContent = fg.f;
      badge.className = `k-finger show ${fg.hand}`;
    } else {
      badge.className = "k-finger";
    }
  });
}

export function evaluateTutorInput(playedMidi) {
  if (!state.tutorActive || state.tutorMode === "free") return;
  if (state.tutorIdx >= state.tutorSteps.length) return;

  const step = state.tutorSteps[state.tutorIdx];
  const reqNotes = step.notes;

  if (reqNotes.length === 1) {
    const targetMidi = reqNotes[0];
    const exactOk = playedMidi === targetMidi;
    const pcFallbackOk = state.keyCount === 24 && (playedMidi % 12) === (targetMidi % 12);
    if (exactOk || pcFallbackOk) {
      state.tutorHits++;
      advanceTutorStep();
    } else {
      state.tutorMisses++;
      flashWrongStep();
      renderTutorHeaderStats();
    }
  } else {
    const held = state.playingMidiNotes;
    const allHeld = reqNotes.every(req =>
      held.has(req) || (state.keyCount === 24 && [...held].some(h => (h % 12) === (req % 12)))
    );
    const isOneOfTargets = reqNotes.some(req => req === playedMidi || (req % 12) === (playedMidi % 12));
    if (allHeld) {
      state.tutorHits++;
      advanceTutorStep();
    } else if (!isOneOfTargets) {
      state.tutorMisses++;
      flashWrongStep();
      renderTutorHeaderStats();
    }
  }
}

function flashWrongStep() {
  const tile = document.querySelector(`.step-tile[data-idx="${state.tutorIdx}"]`);
  if (tile) { tile.classList.remove("wrong"); void tile.offsetWidth; tile.classList.add("wrong"); }
  document.querySelectorAll(`.cascade-block[data-idx="${state.tutorIdx}"]`).forEach(b => {
    b.classList.remove("is-wrong"); void b.offsetWidth; b.classList.add("is-wrong");
  });
}

function advanceTutorStep() {
  state.tutorIdx++;
  if (state.tutorIdx >= state.tutorSteps.length) {
    completeTutorRun(false);
  } else {
    renderTutorStage();
    renderTutorHeaderStats();
    applyKeyFingersAndTarget();
    tutorCbs.onVisualRefresh();
  }
}

export function completeTutorRun(manual = false) {
  const attempts = state.tutorHits + state.tutorMisses;
  const acc = manual ? 100 : (attempts > 0 ? Math.round((state.tutorHits / attempts) * 100) : 100);
  const completedBpm = state.bpm;
  recordPracticeCompletion(acc, completedBpm);

  let msg = `Completed! Accuracy ${acc}%`;
  const autoBpmOn = document.getElementById("chkAutoBpm").checked;
  const stepBpm = parseInt(document.getElementById("inpBpmStep").value, 10) || 5;
  const maxBpm = parseInt(document.getElementById("inpBpmMax").value, 10) || 130;
  if (autoBpmOn && acc >= 90 && state.bpm < maxBpm) {
    state.bpm = Math.min(maxBpm, state.bpm + stepBpm);
    document.getElementById("inpBpm").value = state.bpm;
    msg += ` • Auto-BPM ↑ ${state.bpm}`;
  }

  document.getElementById("tutorPrompt").innerHTML = `<strong style="color:var(--emerald);">${msg}</strong>`;
  showToast(msg);

  state.tutorIdx = 0;
  state.tutorHits = 0;
  state.tutorMisses = 0;
  renderTutorStage();
  renderTutorHeaderStats();
  applyKeyFingersAndTarget();
  tutorCbs.onVisualRefresh();
}

function recordPracticeCompletion(acc, bpm) {
  const key = getCurrentItemKey();
  const today = new Date().toISOString().slice(0, 10);
  const prog = state.progress;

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
      mode: state.practiceMode,
      scaleId: state.scaleAId,
      chordId: state.chordAId,
      arpId: state.arpId,
      root: state.root,
      name: getCurrentItemDisplayName(),
      count: 0,
      bestBpm: 0,
      lastAcc: acc,
      lastPracticed: new Date().toISOString(),
      hands: { rh: 0, lh: 0, both: 0 }
    };
  }

  const rec = prog.records[key];
  rec.name = getCurrentItemDisplayName();
  rec.count += 1;
  rec.lastAcc = acc;
  rec.lastPracticed = new Date().toISOString();
  if (acc >= 85 && bpm > (rec.bestBpm || 0)) rec.bestBpm = bpm;
  rec.hands = rec.hands || { rh: 0, lh: 0, both: 0 };
  rec.hands[state.hand] = (rec.hands[state.hand] || 0) + 1;

  prog.history.unshift({
    ts: new Date().toISOString(),
    key,
    name: rec.name,
    mode: state.practiceMode,
    root: state.root,
    hand: state.hand.toUpperCase(),
    bpm,
    acc
  });
  if (prog.history.length > 150) prog.history.length = 150;

  saveBrowserProgress();
  if (state.fileHandle && document.getElementById("chkAutoFileSave").checked) {
    writeProgressToLinkedFile(true);
  }
  tutorCbs.onProgressUpdated();
}

export function startStopTutor() {
  const btn = document.getElementById("btnStartTutor");
  if (state.tutorActive) { stopTutor(); return; }
  ensureAudio();
  state.tutorActive = true;
  state.tutorIdx = 0;
  state.tutorHits = 0;
  state.tutorMisses = 0;
  btn.classList.add("is-running");
  btn.textContent = "■ Stop";

  if (state.tutorMode === "wait") {
    document.getElementById("tutorPrompt").innerHTML = `<strong>Wait Mode:</strong> Play the highlighted note using the shown finger`;
  } else if (state.tutorMode === "timed") {
    document.getElementById("tutorPrompt").innerHTML = `<strong>Auto-BPM (${state.bpm} BPM):</strong> Play along with the pulse`;
    startTimedTutorLoop();
  } else {
    document.getElementById("tutorPrompt").innerHTML = `<strong>Free Play:</strong> Explore freely — click <em>+1 Rep</em> when done`;
  }

  renderTutorStage();
  renderTutorHeaderStats();
  applyKeyFingersAndTarget();
  tutorCbs.onVisualRefresh();
}

export function stopTutor() {
  state.tutorActive = false;
  clearTimeout(state.tutorTimedTimer);
  const btn = document.getElementById("btnStartTutor");
  if (btn) {
    btn.classList.remove("is-running");
    btn.textContent = "▶ Start Practice";
  }
  const prompt = document.getElementById("tutorPrompt");
  if (prompt) prompt.innerHTML = `Press <strong>▶ Start Practice</strong> or play keys on your ROLI Piano`;
  renderTutorStage();
  renderTutorHeaderStats();
  applyKeyFingersAndTarget();
  tutorCbs.onVisualRefresh();
}

function startTimedTutorLoop() {
  clearTimeout(state.tutorTimedTimer);
  if (!state.tutorActive || state.tutorMode !== "timed") return;
  let beat = 0;
  const tick = () => {
    if (!state.tutorActive || state.tutorMode !== "timed") return;
    playMetroClick(beat % 4 === 0);
    if (beat > 0 && state.tutorSteps[state.tutorIdx]) {
      state.tutorIdx++;
      if (state.tutorIdx >= state.tutorSteps.length) {
        completeTutorRun(false);
      } else {
        renderTutorStage();
        renderTutorHeaderStats();
        applyKeyFingersAndTarget();
        tutorCbs.onVisualRefresh();
      }
    }
    beat++;
    state.tutorTimedTimer = setTimeout(tick, Math.round(60000 / state.bpm));
  };
  tick();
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

export function playDemo() {
  state.demoTimers.forEach(clearTimeout);
  state.demoTimers = [];
  const stepMs = Math.round((60000 / state.bpm) * (state.practiceMode === "chord" ? 1.1 : 0.55));
  state.tutorSteps.forEach((st, idx) => {
    const t = setTimeout(() => {
      st.notes.forEach((m, j) => setTimeout(() => tutorCbs.onTriggerTimedNote(m, stepMs * 0.9, 0.8), j * 18));
    }, idx * stepMs);
    state.demoTimers.push(t);
  });
}

const MELODY_PATTERN = [
  { deg: 0, dur: 1 }, { deg: 2, dur: 0.5 }, { deg: 3, dur: 0.5 }, { deg: 4, dur: 1 }, { deg: 3, dur: 1 },
  { deg: 2, dur: 0.5 }, { deg: 1, dur: 0.5 }, { deg: 0, dur: 1.5 }, { deg: -1, dur: 0.5 },
  { deg: 4, dur: 1 }, { deg: 5, dur: 0.5 }, { deg: 4, dur: 0.5 }, { deg: 3, dur: 1 }, { deg: 2, dur: 0.5 }, { deg: 1, dur: 0.5 },
  { deg: 0, dur: 2 }
];

export function toggleMelodyLoop() {
  const btn = document.getElementById("btnMelodyLoop");
  if (state.loopRunning) {
    state.loopRunning = false;
    clearTimeout(state.loopTimer);
    btn.classList.remove("btn-active");
    btn.textContent = "∞ Loop";
    return;
  }
  state.loopRunning = true;
  state.loopStep = 0;
  btn.classList.add("btn-active");
  btn.textContent = "■ Stop";
  const next = () => {
    if (!state.loopRunning) return;
    const item = MELODY_PATTERN[state.loopStep % MELODY_PATTERN.length];
    const durMs = item.dur * (60000 / state.bpm);
    const pcs = getActiveRelPcs();
    if (pcs.length > 0) {
      const midi = scaleDegreeToMidi(pcs, state.root, item.deg, 60);
      tutorCbs.onTriggerTimedNote(midi, durMs * 0.88, 0.82);
    }
    state.loopStep++;
    state.loopTimer = setTimeout(next, durMs);
  };
  next();
}
