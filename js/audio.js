import { state } from "./state.js";

let audioCtx = null;
const activeVoices = new Map();

export function ensureAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === "suspended") audioCtx.resume();
}

window.addEventListener("pointerdown", () => ensureAudio(), { once: true });

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function playMetroClick(isAccent = false) {
  ensureAudio();
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(isAccent ? 1280 : 880, now);
  gain.gain.setValueAtTime(isAccent ? 0.22 : 0.13, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.05);

  const pulse = document.getElementById("beatPulse");
  if (pulse) {
    pulse.className = "beat-pulse " + (isAccent ? "accent" : "tick");
    setTimeout(() => { pulse.className = "beat-pulse"; }, 110);
  }
}

export function startVoice(voiceId, midi, velocity = 0.78) {
  if (state.timbre === "mute") return;
  ensureAudio();
  stopVoice(voiceId);

  const now = audioCtx.currentTime;
  const baseFreq = midiToFreq(midi);
  const gain = audioCtx.createGain();
  const masterGain = audioCtx.createGain();
  masterGain.gain.value = 0.24 * Math.max(0.15, velocity);

  const oscEntries = [];
  let stopFn;

  if (state.timbre === "oboe") {
    const o1 = audioCtx.createOscillator();
    const o2 = audioCtx.createOscillator();
    o1.type = "sawtooth"; o2.type = "sawtooth";
    o1.frequency.setValueAtTime(baseFreq, now);
    o2.frequency.setValueAtTime(baseFreq * 1.003, now);

    const lfo = audioCtx.createOscillator();
    const lfoGain = audioCtx.createGain();
    lfo.frequency.value = 5.4;
    lfoGain.gain.value = baseFreq * 0.008;
    lfo.connect(lfoGain); lfoGain.connect(o1.frequency); lfoGain.connect(o2.frequency);

    const f1 = audioCtx.createBiquadFilter();
    f1.type = "bandpass"; f1.frequency.value = 1150; f1.Q.value = 2.4;
    const f2 = audioCtx.createBiquadFilter();
    f2.type = "peaking"; f2.frequency.value = 2850; f2.gain.value = 8; f2.Q.value = 2.2;

    o1.connect(f1); o2.connect(f1);
    f1.connect(f2); f2.connect(gain);
    gain.connect(masterGain); masterGain.connect(audioCtx.destination);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(1.0, now + 0.045);
    gain.gain.exponentialRampToValueAtTime(0.75, now + 0.25);

    o1.start(now); o2.start(now); lfo.start(now);
    oscEntries.push({ osc: o1, mult: 1 }, { osc: o2, mult: 1.003 });
    stopFn = () => {
      const t = audioCtx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setTargetAtTime(0.0001, t, 0.035);
      setTimeout(() => { try { o1.stop(); o2.stop(); lfo.stop(); } catch {} }, 180);
    };
  } else if (state.timbre === "piano") {
    const o1 = audioCtx.createOscillator();
    const o2 = audioCtx.createOscillator();
    o1.type = "triangle"; o2.type = "sine";
    o1.frequency.setValueAtTime(baseFreq, now);
    o2.frequency.setValueAtTime(baseFreq * 2, now);

    const g2 = audioCtx.createGain();
    g2.gain.setValueAtTime(0.32, now);
    g2.gain.exponentialRampToValueAtTime(0.03, now + 0.45);

    const lp = audioCtx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(Math.min(5200, baseFreq * 7.5), now);
    lp.frequency.exponentialRampToValueAtTime(Math.max(480, baseFreq * 1.8), now + 0.85);

    o1.connect(lp); o2.connect(g2); g2.connect(lp);
    lp.connect(gain); gain.connect(masterGain); masterGain.connect(audioCtx.destination);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(1.0, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.28, now + 1.25);

    o1.start(now); o2.start(now);
    oscEntries.push({ osc: o1, mult: 1 }, { osc: o2, mult: 2 });
    stopFn = () => {
      const t = audioCtx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setTargetAtTime(0.0001, t, 0.06);
      setTimeout(() => { try { o1.stop(); o2.stop(); } catch {} }, 250);
    };
  } else if (state.timbre === "epiano") {
    const carrier = audioCtx.createOscillator();
    const mod = audioCtx.createOscillator();
    const modGain = audioCtx.createGain();
    carrier.type = "sine"; mod.type = "sine";
    carrier.frequency.setValueAtTime(baseFreq, now);
    mod.frequency.setValueAtTime(baseFreq * 7, now);
    modGain.gain.setValueAtTime(baseFreq * 1.2, now);
    modGain.gain.exponentialRampToValueAtTime(0.01, now + 0.25);

    mod.connect(modGain); modGain.connect(carrier.frequency);
    carrier.connect(gain); gain.connect(masterGain); masterGain.connect(audioCtx.destination);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(1.0, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.35, now + 1.1);

    carrier.start(now); mod.start(now);
    oscEntries.push({ osc: carrier, mult: 1 });
    stopFn = () => {
      const t = audioCtx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setTargetAtTime(0.0001, t, 0.07);
      setTimeout(() => { try { carrier.stop(); mod.stop(); } catch {} }, 280);
    };
  } else if (state.timbre === "organ") {
    const harms = [[1, 0.55], [2, 0.28], [3, 0.14], [4, 0.08]];
    harms.forEach(([h, w]) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(baseFreq * h, now);
      g.gain.value = w;
      o.connect(g); g.connect(gain);
      o.start(now);
      oscEntries.push({ osc: o, mult: h });
    });
    gain.connect(masterGain); masterGain.connect(audioCtx.destination);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(1.0, now + 0.012);
    stopFn = () => {
      const t = audioCtx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setTargetAtTime(0.0001, t, 0.025);
      setTimeout(() => oscEntries.forEach(e => { try { e.osc.stop(); } catch {} }), 140);
    };
  } else {
    const o1 = audioCtx.createOscillator();
    o1.type = "sawtooth";
    o1.frequency.setValueAtTime(baseFreq, now);
    const lp = audioCtx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(baseFreq * 8, now);
    lp.frequency.exponentialRampToValueAtTime(baseFreq * 1.3, now + 0.35);

    o1.connect(lp); lp.connect(gain);
    gain.connect(masterGain); masterGain.connect(audioCtx.destination);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(1.0, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    o1.start(now);
    oscEntries.push({ osc: o1, mult: 1 });
    stopFn = () => {
      const t = audioCtx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setTargetAtTime(0.0001, t, 0.03);
      setTimeout(() => { try { o1.stop(); } catch {} }, 150);
    };
  }

  activeVoices.set(voiceId, {
    midi,
    stop: stopFn,
    setBend(semitones) {
      const f = midiToFreq(midi + semitones);
      oscEntries.forEach(e => e.osc.frequency.setTargetAtTime(f * e.mult, audioCtx.currentTime, 0.01));
    }
  });
}

export function stopVoice(voiceId) {
  const v = activeVoices.get(voiceId);
  if (v) { v.stop(); activeVoices.delete(voiceId); }
}

export function hasActiveVoice(voiceId) {
  return activeVoices.has(voiceId);
}

export function setChannelBend(ch, semis, mpe) {
  for (const [id, v] of activeVoices.entries()) {
    if (!mpe || id.startsWith(`mpe_ch${ch}_`)) v.setBend(semis);
  }
}

export function releaseVoiceIds(voiceIds) {
  voiceIds.forEach(id => stopVoice(id));
}
