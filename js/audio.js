import { state } from "./state.js";

export const INSTRUMENTS = [
  { id: "grand_piano",     name: "Grand Piano",     group: "Keys" },
  { id: "jazz_piano",      name: "Jazz Piano",      group: "Keys" },
  { id: "violin",          name: "Violin",          group: "Strings" },
  { id: "acoustic_guitar", name: "Acoustic Guitar", group: "Strings" },
  { id: "electric_guitar", name: "Electric Guitar", group: "Strings" },
  { id: "bass_guitar",     name: "Bass Guitar",     group: "Strings" },
  { id: "oboe",            name: "Oboe",            group: "Winds" },
  { id: "flute",           name: "Flute",           group: "Winds" },
  { id: "duduk",           name: "Duduk",           group: "Winds" },
  { id: "mute",            name: "Mute (External)", group: "Utility" }
];

const LEGACY_TIMBRE_MAP = {
  piano: "grand_piano",
  epiano: "jazz_piano",
  pluck: "acoustic_guitar",
  organ: "jazz_piano"
};

export function normalizeTimbreId(id) {
  const mapped = LEGACY_TIMBRE_MAP[id] || id;
  return INSTRUMENTS.some(inst => inst.id === mapped) ? mapped : "grand_piano";
}

let audioCtx = null;
let masterDry = null;
let masterReverb = null;
let noiseBuffer = null;
let tubeCurve = null;
let waves = null;

const activeVoices = new Map();

function createHallImpulse(ctx, seconds = 2.1, decay = 2.6) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.pow(1 - t, decay) * (i < sr * 0.018 ? i / (sr * 0.018) : 1);
      const raw = (Math.random() * 2 - 1) * env;
      // Progressive high-frequency air absorption
      const damp = 0.22 + 0.55 * t;
      lp = lp * damp + raw * (1 - damp);
      data[i] = lp * 0.72;
    }
  }
  return buf;
}

function createNoiseBuffer(ctx, seconds = 2.0) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function createSoftTubeCurve(drive = 1.8) {
  const n = 1024;
  const curve = new Float32Array(n);
  const norm = Math.tanh(drive);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve;
}

function buildWave(ctx, partials) {
  const real = new Float32Array(partials.length + 1);
  const imag = new Float32Array(partials.length + 1);
  for (let i = 0; i < partials.length; i++) imag[i + 1] = partials[i];
  return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
}

function initStudioBus(ctx) {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 18;
  comp.ratio.value = 4;
  comp.attack.value = 0.004;
  comp.release.value = 0.16;

  const outGain = ctx.createGain();
  outGain.gain.value = 0.92;

  masterDry = ctx.createGain();
  masterDry.gain.value = 1.0;

  masterReverb = ctx.createGain();
  masterReverb.gain.value = 1.0;

  const convolver = ctx.createConvolver();
  convolver.buffer = createHallImpulse(ctx, 2.2, 2.7);

  const reverbReturn = ctx.createGain();
  reverbReturn.gain.value = 0.42;

  masterDry.connect(comp);
  masterReverb.connect(convolver);
  convolver.connect(reverbReturn);
  reverbReturn.connect(comp);

  comp.connect(outGain);
  outGain.connect(ctx.destination);

  noiseBuffer = createNoiseBuffer(ctx, 2.0);
  tubeCurve = createSoftTubeCurve(2.1);
  waves = {
    // Rich concert grand spectrum with strong lower partials and smooth treble taper
    grand: buildWave(ctx, [1.0, 0.56, 0.34, 0.21, 0.14, 0.095, 0.06, 0.038, 0.022, 0.012]),
    // Warmer felt-hammer club jazz piano spectrum
    jazz: buildWave(ctx, [1.0, 0.46, 0.22, 0.11, 0.055, 0.028, 0.014, 0.006]),
    // Bowed string rich sawtooth-derived harmonic profile
    violin: buildWave(ctx, [1.0, 0.68, 0.54, 0.38, 0.31, 0.24, 0.18, 0.14, 0.10, 0.075, 0.05, 0.035]),
    // Double-reed oboe spectrum with prominent 2nd-5th nasal formants
    oboe: buildWave(ctx, [0.72, 1.0, 0.88, 0.66, 0.48, 0.32, 0.22, 0.14, 0.09, 0.05, 0.03]),
    // Armenian duduk: cylindrical bore emphasizes odd harmonics (1, 3, 5, 7) with velvety warmth
    duduk: buildWave(ctx, [1.0, 0.22, 0.68, 0.14, 0.34, 0.07, 0.15, 0.03, 0.06]),
    // Pure warm flute with gentle 2nd & 3rd overtones
    flute: buildWave(ctx, [1.0, 0.28, 0.09, 0.025, 0.008]),
    // Deep bass fundamental + warm 2nd/3rd reinforcement
    bassSub: buildWave(ctx, [1.0, 0.36, 0.14, 0.04])
  };
}

export function ensureAudio() {
  if (!audioCtx && typeof window !== "undefined") {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    initStudioBus(audioCtx);
  }
  if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
  return audioCtx;
}

/**
 * Ensure AudioContext is created and resumed before starting sample-accurate song playback.
 */
export async function ensureAudioReady() {
  const ctx = ensureAudio();
  if (ctx && ctx.state === "suspended") {
    try { await ctx.resume(); } catch {}
  }
  return ctx;
}

/**
 * Return the active hardware Web Audio clock time in seconds (or monotonic performance.now fallback).
 */
export function getAudioClockTime() {
  if (audioCtx) return audioCtx.currentTime;
  return (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
}

if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", () => ensureAudio(), { once: true });
}

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Fractional-delay Karplus-Strong physical string waveguide generator.
 * Produces authentic plucked string acoustics with pick-position comb filtering
 * and natural frequency-dependent high-harmonic damping.
 */
export function generatePluckedStringSamples(freq, sampleRate, opts = {}) {
  const {
    duration = 2.4,
    pickPos = 0.18,
    brightness = 0.45,
    decay = 0.9968,
    stiffness = 0.18
  } = opts;

  const length = Math.max(512, Math.floor(sampleRate * duration));
  const out = new Float32Array(length);

  // Compensate for the ~0.5 sample phase delay of the 1-pole loop filter
  const exactDelay = Math.max(4, sampleRate / freq - 0.5);
  const delayInt = Math.floor(exactDelay);
  const frac = exactDelay - delayInt;
  const ringSize = delayInt + 4;
  const ring = new Float32Array(ringSize);

  // Excite string with smoothed noise burst + pick-position comb notch
  const raw = new Float32Array(delayInt);
  let lpInit = 0;
  const initSmooth = 1 - Math.max(0.08, Math.min(0.95, brightness));
  let dcSum = 0;
  for (let i = 0; i < delayInt; i++) {
    const r = Math.random() * 2 - 1;
    lpInit = lpInit * initSmooth + r * (1 - initSmooth);
    raw[i] = lpInit;
    dcSum += lpInit;
  }
  const dcMean = dcSum / delayInt;
  const pickDelay = Math.max(1, Math.min(delayInt - 1, Math.round(delayInt * pickPos)));
  for (let i = 0; i < delayInt; i++) {
    const s = raw[i] - dcMean;
    const delayed = i >= pickDelay ? (raw[i - pickDelay] - dcMean) : 0;
    ring[i] = s - 0.72 * delayed;
  }

  // Normalize excitation peak to 1.0
  let peak = 0;
  for (let i = 0; i < delayInt; i++) {
    const a = Math.abs(ring[i]);
    if (a > peak) peak = a;
  }
  const invPeak = peak > 1e-6 ? 0.92 / peak : 1;
  for (let i = 0; i < delayInt; i++) ring[i] *= invPeak;

  // Pitch-compensated damping so high notes decay naturally while bass rings cleanly
  const freqFactor = Math.min(1, Math.max(0, (freq - 80) / 1400));
  const effDecay = Math.min(0.9993, Math.max(0.985, decay - freqFactor * 0.0028));
  const lpCoef = Math.max(0.05, Math.min(0.75, stiffness + freqFactor * 0.14));

  let writeIdx = delayInt;
  let prevSample = 0;
  for (let i = 0; i < length; i++) {
    const rPos = writeIdx - exactDelay;
    const r0 = ((Math.floor(rPos) % ringSize) + ringSize) % ringSize;
    const r1 = (r0 + 1) % ringSize;
    const delayed = ring[r0] * (1 - frac) + ring[r1] * frac;

    const filtered = (delayed * (1 - lpCoef) + prevSample * lpCoef) * effDecay;
    prevSample = delayed;

    ring[writeIdx % ringSize] = filtered;
    out[i] = filtered;
    writeIdx++;
  }
  return out;
}

function createPluckedBuffer(ctx, freq, opts) {
  const samples = generatePluckedStringSamples(freq, ctx.sampleRate, opts);
  const buf = ctx.createBuffer(1, samples.length, ctx.sampleRate);
  buf.copyToChannel(samples, 0);
  return buf;
}

function connectVoiceOutput(ctx, voiceNode, midi, dryLevel, reverbLevel, panSpread = 0.2) {
  const dryG = ctx.createGain();
  dryG.gain.value = dryLevel;
  const revG = ctx.createGain();
  revG.gain.value = reverbLevel;

  if (ctx.createStereoPanner && panSpread > 0) {
    const pan = ctx.createStereoPanner();
    const norm = Math.max(-1, Math.min(1, (midi - 60) / 24));
    pan.pan.value = norm * panSpread;
    voiceNode.connect(pan);
    pan.connect(dryG);
    pan.connect(revG);
  } else {
    voiceNode.connect(dryG);
    voiceNode.connect(revG);
  }
  dryG.connect(masterDry);
  revG.connect(masterReverb);
}

function spawnNoiseBurst(ctx, dest, now, { dur = 0.025, freq = 1800, q = 1.2, gain = 0.12, type = "bandpass" }) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const flt = ctx.createBiquadFilter();
  flt.type = type;
  flt.frequency.setValueAtTime(freq, now);
  flt.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  src.connect(flt);
  flt.connect(g);
  g.connect(dest);
  src.start(now, Math.random() * 1.2, dur + 0.02);
  return src;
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
  gain.connect(masterDry);
  osc.start(now);
  osc.stop(now + 0.05);

  const pulse = document.getElementById("beatPulse");
  if (pulse) {
    pulse.className = "beat-pulse " + (isAccent ? "accent" : "tick");
    setTimeout(() => { pulse.className = "beat-pulse"; }, 110);
  }
}

export function startVoice(voiceId, midi, velocity = 0.78, opts = {}) {
  const timbre = normalizeTimbreId(state.timbre);
  if (timbre === "mute") return;
  const ctx = ensureAudio();
  if (!ctx) return;

  const now = (typeof opts.startTime === "number" && Number.isFinite(opts.startTime))
    ? Math.max(ctx.currentTime, opts.startTime)
    : ctx.currentTime;
  const durationSec = (typeof opts.durationSec === "number" && Number.isFinite(opts.durationSec) && opts.durationSec > 0)
    ? opts.durationSec
    : null;

  stopVoice(voiceId, now > ctx.currentTime ? Math.max(ctx.currentTime, now - 0.008) : null);

  const vel = Math.max(0.14, Math.min(1, velocity));
  const baseFreq = midiToFreq(midi);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, ctx.currentTime);
  const velGain = ctx.createGain();
  const stopNodes = [];
  const oscEntries = [];
  const rateNodes = [];
  let releaseTau = 0.06;

  if (timbre === "grand_piano" || timbre === "jazz_piano") {
    const isJazz = timbre === "jazz_piano";
    velGain.gain.value = (isJazz ? 0.30 : 0.28) * vel;

    // 3 detuned unison strings (authentic piano trichord shimmer)
    const detunes = isJazz ? [-3.4, 0, 3.4] : [-1.9, 0, 1.9];
    const stringSum = ctx.createGain();
    stringSum.gain.value = 0.42;

    detunes.forEach((cents, idx) => {
      const o = ctx.createOscillator();
      o.setPeriodicWave(isJazz ? waves.jazz : waves.grand);
      o.frequency.setValueAtTime(baseFreq, now);
      o.detune.setValueAtTime(cents, now);
      const g = ctx.createGain();
      g.gain.value = idx === 1 ? 1.0 : 0.62;
      o.connect(g);
      g.connect(stringSum);
      o.start(now);
      oscEntries.push({ osc: o, mult: 1 });
      stopNodes.push(o);
    });

    // Subtle stiff-wire inharmonic upper partial (2.0016x / 3.005x)
    const bright = ctx.createOscillator();
    bright.type = "sine";
    bright.frequency.setValueAtTime(baseFreq * (isJazz ? 2.001 : 2.0018), now);
    const brightG = ctx.createGain();
    brightG.gain.setValueAtTime((isJazz ? 0.14 : 0.24) * vel, now);
    brightG.gain.exponentialRampToValueAtTime(0.008, now + (isJazz ? 0.55 : 0.72));
    bright.connect(brightG);
    brightG.connect(stringSum);
    bright.start(now);
    oscEntries.push({ osc: bright, mult: isJazz ? 2.001 : 2.0018 });
    stopNodes.push(bright);

    // Felt hammer strike transient
    spawnNoiseBurst(ctx, stringSum, now, {
      dur: isJazz ? 0.022 : 0.016,
      freq: Math.min(3400, baseFreq * (isJazz ? 2.6 : 4.2) + 420),
      q: 1.4,
      gain: (isJazz ? 0.08 : 0.14) * vel
    });

    // Soundboard warmth + velocity-sensitive dynamic lowpass
    const bodyEq = ctx.createBiquadFilter();
    bodyEq.type = "peaking";
    bodyEq.frequency.value = isJazz ? 310 : 240;
    bodyEq.Q.value = 0.9;
    bodyEq.gain.value = isJazz ? 4.2 : 2.8;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    const startCut = Math.min(isJazz ? 4200 : 8800, baseFreq * ((isJazz ? 4.0 : 6.8) + vel * (isJazz ? 3.5 : 6.0)));
    const endCut = Math.max(isJazz ? 380 : 480, baseFreq * (isJazz ? 1.55 : 2.1));
    lp.frequency.setValueAtTime(startCut, now);
    lp.frequency.exponentialRampToValueAtTime(endCut, now + (isJazz ? 1.15 : 1.55));
    lp.Q.value = 0.65;

    stringSum.connect(bodyEq);
    bodyEq.connect(lp);
    lp.connect(env);
    env.connect(velGain);
    connectVoiceOutput(ctx, velGain, midi, 0.95, isJazz ? 0.24 : 0.30, 0.34);

    // Natural piano amplitude contour (register-aware decay)
    const decaySec = Math.max(1.2, 3.4 - Math.max(0, midi - 48) * 0.048);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(1.0, now + (isJazz ? 0.009 : 0.005));
    env.gain.exponentialRampToValueAtTime(0.42, now + 0.32);
    env.gain.exponentialRampToValueAtTime(0.045, now + decaySec);
    releaseTau = isJazz ? 0.075 : 0.065;
  } else if (timbre === "violin") {
    velGain.gain.value = 0.26 * vel;

    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o1.setPeriodicWave(waves.violin);
    o2.setPeriodicWave(waves.violin);
    o1.frequency.setValueAtTime(baseFreq, now);
    o2.frequency.setValueAtTime(baseFreq, now);
    o2.detune.setValueAtTime(4.5, now);

    const g2 = ctx.createGain();
    g2.gain.value = 0.38;

    // Delayed natural human vibrato (fades in after 0.2s)
    const vib = ctx.createOscillator();
    const vibGain = ctx.createGain();
    vib.frequency.value = 5.6;
    vibGain.gain.setValueAtTime(0.0001, now);
    vibGain.gain.setValueAtTime(0.0001, now + 0.18);
    vibGain.gain.linearRampToValueAtTime(baseFreq * 0.0095, now + 0.62);
    vib.connect(vibGain);
    vibGain.connect(o1.frequency);
    vibGain.connect(o2.frequency);

    // 3-formant Stradivarius wooden body resonance (A0 air + B1 wood + bridge hill)
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = Math.max(160, baseFreq * 0.72);

    const fAir = ctx.createBiquadFilter();
    fAir.type = "peaking"; fAir.frequency.value = 285; fAir.Q.value = 2.4; fAir.gain.value = 4.5;

    const fWood = ctx.createBiquadFilter();
    fWood.type = "peaking"; fWood.frequency.value = 530; fWood.Q.value = 2.2; fWood.gain.value = 5.0;

    const fBridge = ctx.createBiquadFilter();
    fBridge.type = "peaking"; fBridge.frequency.value = 2500; fBridge.Q.value = 1.8; fBridge.gain.value = 6.5;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(Math.min(6200, baseFreq * 6.5 + 1400), now);
    lp.Q.value = 0.7;

    // Subtle bow rosin catch noise
    spawnNoiseBurst(ctx, fBridge, now, { dur: 0.09, freq: 3100, q: 2.2, gain: 0.065 * vel });

    o1.connect(hp);
    o2.connect(g2); g2.connect(hp);
    hp.connect(fAir); fAir.connect(fWood); fWood.connect(fBridge); fBridge.connect(lp);
    lp.connect(env);
    env.connect(velGain);
    connectVoiceOutput(ctx, velGain, midi, 0.88, 0.38, 0.14);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.92, now + 0.095);
    env.gain.linearRampToValueAtTime(1.0, now + 0.22);

    o1.start(now); o2.start(now); vib.start(now);
    oscEntries.push({ osc: o1, mult: 1 }, { osc: o2, mult: 1 });
    stopNodes.push(o1, o2, vib);
    releaseTau = 0.085;
  } else if (timbre === "acoustic_guitar") {
    velGain.gain.value = 0.56 * vel;

    const ksBuf = createPluckedBuffer(ctx, baseFreq, {
      duration: 2.5,
      pickPos: 0.18,
      brightness: 0.42 + vel * 0.34,
      decay: 0.9968,
      stiffness: 0.16
    });
    const src = ctx.createBufferSource();
    src.buffer = ksBuf;

    // Spruce dreadnought body cavity & top plate resonance
    const bodyLow = ctx.createBiquadFilter();
    bodyLow.type = "peaking"; bodyLow.frequency.value = 115; bodyLow.Q.value = 2.0; bodyLow.gain.value = 4.2;

    const bodyMid = ctx.createBiquadFilter();
    bodyMid.type = "peaking"; bodyMid.frequency.value = 235; bodyMid.Q.value = 1.8; bodyMid.gain.value = 3.5;

    const sparkle = ctx.createBiquadFilter();
    sparkle.type = "peaking"; sparkle.frequency.value = 2900; sparkle.Q.value = 1.2; sparkle.gain.value = 3.2;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(6800, now);

    // Crisp pick-on-steel transient
    spawnNoiseBurst(ctx, sparkle, now, { dur: 0.011, freq: 3400, q: 1.5, gain: 0.06 * vel });

    src.connect(bodyLow); bodyLow.connect(bodyMid); bodyMid.connect(sparkle); sparkle.connect(lp);
    lp.connect(env);
    env.connect(velGain);
    connectVoiceOutput(ctx, velGain, midi, 0.95, 0.24, 0.18);

    env.gain.setValueAtTime(1.0, now);
    src.start(now);
    rateNodes.push(src);
    stopNodes.push(src);
    releaseTau = 0.055;
  } else if (timbre === "electric_guitar") {
    velGain.gain.value = 0.48 * vel;

    const ksBuf = createPluckedBuffer(ctx, baseFreq, {
      duration: 2.8,
      pickPos: 0.13,
      brightness: 0.50 + vel * 0.32,
      decay: 0.9981,
      stiffness: 0.12
    });
    const src = ctx.createBufferSource();
    src.buffer = ksBuf;

    // Warm Fender-style single-coil pickup + clean tube preamp + 2x12 cab
    const preGain = ctx.createGain();
    preGain.gain.value = 1.35 + vel * 0.55;

    const tube = ctx.createWaveShaper();
    tube.curve = tubeCurve;
    tube.oversample = "2x";

    const midChime = ctx.createBiquadFilter();
    midChime.type = "peaking"; midChime.frequency.value = 1250; midChime.Q.value = 1.3; midChime.gain.value = 4.0;

    const cabLp = ctx.createBiquadFilter();
    cabLp.type = "lowpass"; cabLp.frequency.value = 4100; cabLp.Q.value = 0.9;

    const cabHp = ctx.createBiquadFilter();
    cabHp.type = "highpass"; cabHp.frequency.value = 85;

    src.connect(preGain); preGain.connect(tube); tube.connect(midChime); midChime.connect(cabLp); cabLp.connect(cabHp);
    cabHp.connect(env);
    env.connect(velGain);
    connectVoiceOutput(ctx, velGain, midi, 0.92, 0.30, 0.16);

    env.gain.setValueAtTime(1.0, now);
    src.start(now);
    rateNodes.push(src);
    stopNodes.push(src);
    releaseTau = 0.06;
  } else if (timbre === "bass_guitar") {
    // Shift middle/high notes down an octave so bass guitar sits in true deep bass register
    const bassMidi = midi >= 48 ? midi - 12 : midi;
    const bassFreq = midiToFreq(bassMidi);
    velGain.gain.value = 0.64 * vel;

    const ksBuf = createPluckedBuffer(ctx, bassFreq, {
      duration: 2.2,
      pickPos: 0.28,
      brightness: 0.28 + vel * 0.24,
      decay: 0.9974,
      stiffness: 0.28
    });
    const src = ctx.createBufferSource();
    src.buffer = ksBuf;

    // Warm sub-fundamental blend for solid studio bass weight
    const sub = ctx.createOscillator();
    sub.setPeriodicWave(waves.bassSub);
    sub.frequency.setValueAtTime(bassFreq, now);
    const subG = ctx.createGain();
    subG.gain.setValueAtTime(0.32, now);
    subG.gain.exponentialRampToValueAtTime(0.06, now + 1.4);

    // Finger-on-string transient
    spawnNoiseBurst(ctx, env, now, { dur: 0.016, freq: 520, q: 1.5, gain: 0.08 * vel });

    const bassShelf = ctx.createBiquadFilter();
    bassShelf.type = "lowshelf"; bassShelf.frequency.value = 115; bassShelf.gain.value = 5.0;

    const growl = ctx.createBiquadFilter();
    growl.type = "peaking"; growl.frequency.value = 680; growl.Q.value = 1.4; growl.gain.value = 3.2;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(1550 + vel * 950, now);
    lp.frequency.exponentialRampToValueAtTime(380, now + 0.7);

    src.connect(bassShelf);
    sub.connect(subG); subG.connect(bassShelf);
    bassShelf.connect(growl); growl.connect(lp); lp.connect(env);
    env.connect(velGain);
    connectVoiceOutput(ctx, velGain, midi, 1.0, 0.09, 0.0);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(1.0, now + 0.007);
    env.gain.exponentialRampToValueAtTime(0.45, now + 0.95);

    src.start(now); sub.start(now);
    rateNodes.push(src);
    oscEntries.push({ osc: sub, mult: bassFreq / baseFreq });
    stopNodes.push(src, sub);
    releaseTau = 0.05;
  } else if (timbre === "oboe") {
    velGain.gain.value = 0.28 * vel;

    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o1.setPeriodicWave(waves.oboe);
    o2.setPeriodicWave(waves.oboe);
    o1.frequency.setValueAtTime(baseFreq, now);
    o2.frequency.setValueAtTime(baseFreq, now);
    o2.detune.setValueAtTime(3.2, now);

    const g2 = ctx.createGain();
    g2.gain.value = 0.35;

    // Delayed singing vibrato
    const vib = ctx.createOscillator();
    const vibGain = ctx.createGain();
    vib.frequency.value = 5.4;
    vibGain.gain.setValueAtTime(0.0001, now);
    vibGain.gain.setValueAtTime(0.0001, now + 0.22);
    vibGain.gain.linearRampToValueAtTime(baseFreq * 0.0075, now + 0.65);
    vib.connect(vibGain);
    vibGain.connect(o1.frequency);
    vibGain.connect(o2.frequency);

    // Authentic oboe double-reed formant profile (~1100Hz + ~2800Hz)
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass"; hp.frequency.value = 220;

    const f1 = ctx.createBiquadFilter();
    f1.type = "peaking"; f1.frequency.value = 1120; f1.Q.value = 2.6; f1.gain.value = 7.5;

    const f2 = ctx.createBiquadFilter();
    f2.type = "peaking"; f2.frequency.value = 2850; f2.Q.value = 2.4; f2.gain.value = 6.5;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.value = 5400;

    o1.connect(hp); o2.connect(g2); g2.connect(hp);
    hp.connect(f1); f1.connect(f2); f2.connect(lp); lp.connect(env);
    env.connect(velGain);
    connectVoiceOutput(ctx, velGain, midi, 0.90, 0.32, 0.08);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(1.0, now + 0.042);
    env.gain.exponentialRampToValueAtTime(0.84, now + 0.24);

    o1.start(now); o2.start(now); vib.start(now);
    oscEntries.push({ osc: o1, mult: 1 }, { osc: o2, mult: 1 });
    stopNodes.push(o1, o2, vib);
    releaseTau = 0.045;
  } else if (timbre === "flute") {
    velGain.gain.value = 0.32 * vel;

    const o1 = ctx.createOscillator();
    o1.setPeriodicWave(waves.flute);
    o1.frequency.setValueAtTime(baseFreq, now);

    // Subtle octave chiff overblow on attack
    const chiffOsc = ctx.createOscillator();
    chiffOsc.type = "sine";
    chiffOsc.frequency.setValueAtTime(baseFreq * 2, now);
    const chiffG = ctx.createGain();
    chiffG.gain.setValueAtTime(0.16 * vel, now);
    chiffG.gain.exponentialRampToValueAtTime(0.015, now + 0.18);

    // Embouchure air-jet breath noise (attack chiff + soft sustained air)
    const airSrc = ctx.createBufferSource();
    airSrc.buffer = noiseBuffer;
    airSrc.loop = true;
    const airBp = ctx.createBiquadFilter();
    airBp.type = "bandpass";
    airBp.frequency.value = Math.min(4800, Math.max(950, baseFreq * 2.1));
    airBp.Q.value = 2.4;
    const airG = ctx.createGain();
    airG.gain.setValueAtTime(0.18 * vel, now);
    airG.gain.exponentialRampToValueAtTime(0.045 * vel, now + 0.14);

    // Delayed gentle lyrical vibrato
    const vib = ctx.createOscillator();
    const vibGain = ctx.createGain();
    vib.frequency.value = 5.1;
    vibGain.gain.setValueAtTime(0.0001, now);
    vibGain.gain.setValueAtTime(0.0001, now + 0.20);
    vibGain.gain.linearRampToValueAtTime(baseFreq * 0.0068, now + 0.60);
    vib.connect(vibGain);
    vibGain.connect(o1.frequency);

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = Math.min(7200, baseFreq * 5.2 + 1200);

    o1.connect(lp);
    chiffOsc.connect(chiffG); chiffG.connect(lp);
    airSrc.connect(airBp); airBp.connect(airG); airG.connect(lp);
    lp.connect(env);
    env.connect(velGain);
    connectVoiceOutput(ctx, velGain, midi, 0.88, 0.36, 0.08);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.95, now + 0.068);
    env.gain.linearRampToValueAtTime(0.86, now + 0.24);

    o1.start(now); chiffOsc.start(now); airSrc.start(now, Math.random()); vib.start(now);
    oscEntries.push({ osc: o1, mult: 1 }, { osc: chiffOsc, mult: 2 });
    stopNodes.push(o1, chiffOsc, airSrc, vib);
    releaseTau = 0.07;
  } else if (timbre === "duduk") {
    // Armenian apricot-wood double reed: velvety, warm, soulful odd-harmonic woodwind
    velGain.gain.value = 0.34 * vel;

    const o1 = ctx.createOscillator();
    o1.setPeriodicWave(waves.duduk);
    // Signature expressive Duduk slight upward vocal scoop (~16 cents) on note onset
    o1.frequency.setValueAtTime(baseFreq * 0.9908, now);
    o1.frequency.exponentialRampToValueAtTime(baseFreq, now + 0.11);

    // Subtle warm body sub-resonance
    const oWarm = ctx.createOscillator();
    oWarm.type = "triangle";
    oWarm.frequency.setValueAtTime(baseFreq * 0.9908, now);
    oWarm.frequency.exponentialRampToValueAtTime(baseFreq, now + 0.11);
    const warmG = ctx.createGain();
    warmG.gain.value = 0.32;

    // Soft wide double-reed breathiness
    const breathSrc = ctx.createBufferSource();
    breathSrc.buffer = noiseBuffer;
    breathSrc.loop = true;
    const breathBp = ctx.createBiquadFilter();
    breathBp.type = "bandpass";
    breathBp.frequency.value = 980;
    breathBp.Q.value = 1.6;
    const breathG = ctx.createGain();
    breathG.gain.setValueAtTime(0.11 * vel, now);
    breathG.gain.exponentialRampToValueAtTime(0.032 * vel, now + 0.22);

    // Slow soulful delayed vibrato
    const vib = ctx.createOscillator();
    const vibGain = ctx.createGain();
    vib.frequency.value = 4.6;
    vibGain.gain.setValueAtTime(0.0001, now);
    vibGain.gain.setValueAtTime(0.0001, now + 0.26);
    vibGain.gain.linearRampToValueAtTime(baseFreq * 0.0082, now + 0.78);
    vib.connect(vibGain);
    vibGain.connect(o1.frequency);
    vibGain.connect(oWarm.frequency);

    // Apricot-wood velvety formants: warm 720Hz core + soft 1450Hz reed nose + dark silky top rolloff
    const fCore = ctx.createBiquadFilter();
    fCore.type = "peaking"; fCore.frequency.value = 720; fCore.Q.value = 1.9; fCore.gain.value = 6.5;

    const fNose = ctx.createBiquadFilter();
    fNose.type = "peaking"; fNose.frequency.value = 1480; fNose.Q.value = 2.2; fNose.gain.value = 3.8;

    const silkLp = ctx.createBiquadFilter();
    silkLp.type = "lowpass";
    silkLp.frequency.setValueAtTime(2200 + vel * 600, now);
    silkLp.Q.value = 0.8;

    o1.connect(fCore);
    oWarm.connect(warmG); warmG.connect(fCore);
    breathSrc.connect(breathBp); breathBp.connect(breathG); breathG.connect(fCore);
    fCore.connect(fNose); fNose.connect(silkLp); silkLp.connect(env);
    env.connect(velGain);
    connectVoiceOutput(ctx, velGain, midi, 0.85, 0.44, 0.06);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.95, now + 0.115);
    env.gain.linearRampToValueAtTime(0.88, now + 0.30);

    o1.start(now); oWarm.start(now); breathSrc.start(now, Math.random()); vib.start(now);
    oscEntries.push({ osc: o1, mult: 1 }, { osc: oWarm, mult: 1 });
    stopNodes.push(o1, oWarm, breathSrc, vib);
    releaseTau = 0.11;
  }

  let cleaned = false;
  let autoCleanupTimer = null;
  let voiceEntry = null;

  const disposeNodes = () => {
    if (cleaned) return;
    cleaned = true;
    if (autoCleanupTimer) {
      clearTimeout(autoCleanupTimer);
      autoCleanupTimer = null;
    }
    stopNodes.forEach(n => { try { n.stop(); } catch {} });
    try { velGain.disconnect(); } catch {}
    if (voiceEntry && activeVoices.get(voiceId) === voiceEntry) {
      activeVoices.delete(voiceId);
    }
  };

  const stopFn = (atTime = null) => {
    if (cleaned) return;
    if (autoCleanupTimer) {
      clearTimeout(autoCleanupTimer);
      autoCleanupTimer = null;
    }
    const cur = ctx.currentTime;
    const t = (typeof atTime === "number" && Number.isFinite(atTime)) ? Math.max(cur, atTime) : cur;
    if (t <= now && now > cur + 0.002) {
      velGain.gain.cancelScheduledValues(cur);
      velGain.gain.setValueAtTime(0.0001, cur);
      disposeNodes();
      return;
    }
    velGain.gain.cancelScheduledValues(t);
    velGain.gain.setTargetAtTime(0.0001, t, Math.min(releaseTau, 0.055));
    const waitMs = Math.max(0, Math.round((t - cur) * 1000)) + Math.round(releaseTau * 4500) + 80;
    autoCleanupTimer = setTimeout(disposeNodes, waitMs);
  };

  if (durationSec !== null) {
    const stopAt = now + Math.max(0.04, durationSec);
    const baseVel = velGain.gain.value;
    velGain.gain.setValueAtTime(baseVel, now);
    velGain.gain.setValueAtTime(baseVel, stopAt);
    velGain.gain.setTargetAtTime(0.0001, stopAt, releaseTau);
    const endTime = stopAt + releaseTau * 5 + 0.06;
    stopNodes.forEach(n => { try { n.stop(endTime); } catch {} });
    autoCleanupTimer = setTimeout(disposeNodes, Math.max(60, Math.round((endTime - ctx.currentTime) * 1000) + 60));
  }

  voiceEntry = {
    midi,
    stop: stopFn,
    setBend(semitones) {
      const t = ctx.currentTime;
      const ratio = Math.pow(2, semitones / 12);
      const f = midiToFreq(midi + semitones);
      oscEntries.forEach(e => e.osc.frequency.setTargetAtTime(f * e.mult, t, 0.01));
      rateNodes.forEach(n => n.playbackRate.setTargetAtTime(ratio, t, 0.01));
    }
  };
  activeVoices.set(voiceId, voiceEntry);
}

export function stopVoice(voiceId, atTime = null) {
  const v = activeVoices.get(voiceId);
  if (v) {
    v.stop(atTime);
    if (atTime === null) activeVoices.delete(voiceId);
  }
}

export function stopVoicesByPrefix(prefix) {
  for (const [id, v] of [...activeVoices.entries()]) {
    if (id.startsWith(prefix)) {
      v.stop(null);
      activeVoices.delete(id);
    }
  }
}

export function hasActiveVoice(voiceId) {
  return activeVoices.has(voiceId);
}

export function setChannelBend(ch, semis, mpe) {
  for (const [id, v] of activeVoices.entries()) {
    if (!mpe || id.startsWith(`mpe_ch${ch}_`) || id.startsWith(`bridge_ch${ch}_`)) v.setBend(semis);
  }
}

export function releaseVoiceIds(voiceIds) {
  voiceIds.forEach(id => stopVoice(id));
}
