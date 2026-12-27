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
    el.textContent = "Listening — play keys on your ROLI Piano";
    return;
  }
  const cur = state.tutorSteps[Math.min(state.tutorIdx, total - 1)];
  const fText = formatStepFingers(cur);
  const fSuffix = fText ? ` (${fText})` : "";
  const arpStepPrefix = state.practiceMode === "arpeggio" ? `<span class="prompt-seq">#${Math.min(state.tutorIdx, total - 1) + 1}</span> ` : "";
  if (state.tutorIdx === 0) {
    el.innerHTML = `Listening — play ${arpStepPrefix}<strong>${cur.label}</strong>${fSuffix} to record`;
  } else {
    el.innerHTML = `Recording <strong>${state.practiceMode === "arpeggio" ? `#${state.tutorIdx + 1}` : cur.sub}</strong> • Play <strong>${cur.label}</strong>${fSuffix}`;
  }
}

export function buildTutorSteps() {
  const steps = [];
  const sc = getScaleMeta(state.scaleAId);
  const pcs = [...state.scaleAPcs].sort((a, b) => a - b);
  const useFlats = sc.useFlats;
  const lhBase = state.keyCount === 49 ? (state.lhBaseOct ?? 48) : 48;
  const rhBase = state.keyCount === 49 ? (state.rhBaseOct ?? 60) : 60;

  if (state.practiceMode === "scale") {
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
      const rhNotes = getChordVoicingNotes(ch, state.root, inv, rhBase);
      const lhNotes = getChordVoicingNotes(ch, state.root, inv, lhBase);
      const rhF = getChordFingerings(rhNotes.length, "rh", inv);
      const lhF = getChordFingerings(lhNotes.length, "lh", inv);
      const notes = [];
      const fingers = [];

      if (state.hand === "lh" || state.hand === "both") {
        const lhPlay = state.hand === "both" ? [lhBase + state.root] : lhNotes;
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
      const rhMidi = scaleDegreeToMidi(pcs, state.root, deg, rhBase);
      const lhMidi = scaleDegreeToMidi(pcs, state.root, deg, lhBase);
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

  pendingOctSwitch = null;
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
  pendingOctSwitch = null;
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
  const isArp = state.practiceMode === "arpeggio";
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

    const uniqueFingers = st.fingers.length > 0 ? st.fingers : st.notes.map(m => ({ midi: m, f: "", hand: "rh" }));
    const renderItems = uniqueFingers.length <= 4 ? uniqueFingers : [uniqueFingers[0], uniqueFingers[uniqueFingers.length - 1]];

    renderItems.forEach(fg => {
      const pc = ((fg.midi % 12) + 12) % 12;
      const leftPct = ((pc + 0.5) / 12) * 100;
      const color = state.keyTheme === "ebony" ? "#faf8f4" : (state.keyTheme === "scale" ? getPitchColor(pc) : ROLI_RAINBOW[pc]);
      const block = document.createElement("div");
      block.className = "cascade-block" + (isCurrent ? " is-current" : "");
      block.dataset.idx = idx;
      block.style.left = `${Math.max(7, Math.min(93, leftPct))}%`;
      block.style.bottom = `${bottomPx}px`;
      block.style.opacity = String(opacity);
      block.style.background = color;
      block.style.setProperty("--block-color", color);

      const noteTxt = NOTE_SHARP[pc];
      const seqTxt = isArp ? `<span class="cb-seq" title="Hit order #${idx + 1}">#${idx + 1}</span>` : "";
      const fTxt = showF && fg.f ? `<span class="cb-f" title="Finger ${fg.hand === "rh" ? "RH" : "LH"}${fg.f}">${fg.hand === "rh" ? "R" : "L"}${fg.f}</span>` : "";
      block.innerHTML = `${seqTxt}<span>${noteTxt}</span>${fTxt}`;
      block.addEventListener("click", () => {
        st.notes.forEach((m, i) => setTimeout(() => tutorCbs.onTriggerTimedNote(m, 420, 0.8), i * 18));
      });
      el.appendChild(block);
    });
  }
}

/**
 * Build compact deduplicated root-to-root cards for Step Cards view.
 * Scales traverse left->right up to the octave root and ping-pong right->left
 * back across the exact same cards (no duplicated cards, no horizontal scrollbar).
 */
export function buildCompactStepCards(steps, practiceMode, tutorIdx) {
  if (!steps.length) return [];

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

    const div = document.createElement("div");
    div.className = "step-tile" +
      (card.status === "current" ? " current" : "") +
      (card.status === "done" ? " done" : "") +
      (card.status === "done-asc" ? " done-asc" : "") +
      (card.isDescending ? " is-desc" : "");
    div.dataset.idx = String(card.stepIdx);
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

let pendingOctSwitch = null;

function commitOctaveSwitch(hand, targetBase, labelMidi) {
  const isEdge = (hand === "lh" && targetBase === 36) || (hand === "rh" && targetBase === 72);
  if (hand === "lh") state.lhBaseOct = targetBase;
  else state.rhBaseOct = targetBase;
  buildTutorSteps();
  tutorCbs.onVisualRefresh();
  showToast(`${hand.toUpperCase()} → ${isEdge ? "Edge" : "Middle"} Octave (${noteNameMidi(labelMidi)})`);
}

export function maybeSwitchDynamicOctave(playedMidi) {
  // Never switch octaves while a run is already in progress (protects peak/turnaround & accompaniment notes)
  if (state.keyCount !== 49 || state.tutorIdx !== 0) {
    pendingOctSwitch = null;
    return false;
  }

  const now = Date.now();
  const playedPc = ((playedMidi % 12) + 12) % 12;

  // 1. Check pending shared-boundary switch (e.g., C5 was pressed while RH is on C4..C5, or C3 while LH is on C2..C3)
  if (pendingOctSwitch) {
    const pend = pendingOctSwitch;
    const elapsed = now - pend.ts;
    if (elapsed > 2500) {
      pendingOctSwitch = null;
    } else if (playedMidi === pend.rootMidi && elapsed <= 650) {
      // Explicit quick double-tap on the boundary root while idle -> preview/switch to that octave
      commitOctaveSwitch(pend.hand, pend.targetBase, pend.rootMidi);
      return true;
    } else {
      const activeAbsPcs = new Set(getActiveRelPcs().map(p => (p + state.root) % 12));
      const inTargetUpperOct = playedMidi > pend.rootMidi && playedMidi <= pend.rootMidi + 12 && activeAbsPcs.has(playedPc);
      if (inTargetUpperOct) {
        // User played root -> next note strictly inside the new octave (e.g., C5 -> D5 or C3 -> D3)
        commitOctaveSwitch(pend.hand, pend.targetBase, pend.rootMidi);
        // Preserve Step 0 hit seamlessly for single-note scale/arpeggio runs
        const firstStep = state.tutorSteps[0];
        if (firstStep && firstStep.notes.length === 1 && firstStep.notes[0] === pend.rootMidi) {
          state.tutorIdx = 1;
          state.tutorHits = 1;
        }
        return true;
      }
      // Playing downward or back in current octave (e.g., C5 -> B4 or C4) cancels pending switch
      pendingOctSwitch = null;
    }
  }

  if (playedPc !== state.root) return false;

  const pressedBase = playedMidi - state.root;
  const isInCurrentSteps = state.tutorSteps.some(s => s.notes.includes(playedMidi));

  // Left Hand: left edge (36) <-> middle-left (48)
  if (state.hand === "lh" || state.hand === "both") {
    if (pressedBase === 36 && state.lhBaseOct !== 36) {
      if (!isInCurrentSteps) {
        commitOctaveSwitch("lh", 36, playedMidi);
        return true;
      }
      pendingOctSwitch = { hand: "lh", targetBase: 36, rootMidi: playedMidi, ts: now };
      return false;
    }
    if (pressedBase === 48 && state.lhBaseOct !== 48) {
      if (!isInCurrentSteps) {
        commitOctaveSwitch("lh", 48, playedMidi);
        return true;
      }
      // C3 (48) is the top note of LH C2..C3 — wait for upward confirmation (e.g., D3) or double-tap
      pendingOctSwitch = { hand: "lh", targetBase: 48, rootMidi: playedMidi, ts: now };
      return false;
    }
  }

  // Right Hand: middle-right (60) <-> right edge (72)
  if (state.hand === "rh" || state.hand === "both") {
    if (pressedBase === 72 && state.rhBaseOct !== 72) {
      if (!isInCurrentSteps) {
        commitOctaveSwitch("rh", 72, playedMidi);
        return true;
      }
      // C5 (72) is the top note of RH C4..C5 — wait for upward confirmation (e.g., D5) or double-tap
      pendingOctSwitch = { hand: "rh", targetBase: 72, rootMidi: playedMidi, ts: now };
      return false;
    }
    if (pressedBase === 84 && state.root === 0 && state.rhBaseOct !== 72) {
      // C6 (84) is exclusively in the right-edge octave (never part of C4..C5)
      commitOctaveSwitch("rh", 72, 72);
      return true;
    }
    if (pressedBase === 60 && state.rhBaseOct !== 60) {
      if (!isInCurrentSteps) {
        commitOctaveSwitch("rh", 60, playedMidi);
        return true;
      }
      pendingOctSwitch = { hand: "rh", targetBase: 60, rootMidi: playedMidi, ts: now };
      return false;
    }
  }

  return false;
}

export function evaluateTutorInput(playedMidi) {
  maybeSwitchDynamicOctave(playedMidi);
  if (state.tutorIdx >= state.tutorSteps.length) return;

  const step = state.tutorSteps[state.tutorIdx];
  const reqNotes = step.notes;
  const isRunInProgress = state.tutorIdx > 0;

  if (reqNotes.length === 1) {
    const targetMidi = reqNotes[0];
    const exactOk = playedMidi === targetMidi;
    const pcFallbackOk = state.keyCount === 24 && (playedMidi % 12) === (targetMidi % 12);
    if (exactOk || pcFallbackOk) {
      state.tutorHits++;
      advanceTutorStep();
    } else if (isRunInProgress) {
      state.tutorMisses++;
      flashWrongStep();
      renderTutorHeaderStats();
    }
  } else {
    const held = state.playingMidiNotes;
    const allHeld = matchesChordOrGroup(reqNotes, held);
    const isOneOfTargets = reqNotes.some(req => req === playedMidi || (req % 12) === (playedMidi % 12));
    if (allHeld) {
      state.tutorHits++;
      advanceTutorStep();
    } else if (isRunInProgress && !isOneOfTargets) {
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
    updateTutorPrompt();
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
  if (state.fileHandle && document.getElementById("chkAutoFileSave")?.checked) {
    writeProgressToLinkedFile(true);
  }
  tutorCbs.onProgressUpdated();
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
