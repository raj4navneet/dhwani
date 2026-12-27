/**
 * Musical Humanization Engine for Dhwani
 * Replaces robotic 100% velocity & quantized playback with expressive pianist dynamics:
 * - Metric beat weighting (downbeat weight, weak-beat lift)
 * - Phrase arch shaping (natural crescendo toward phrase apex, tapered cadence)
 * - Voice leading balance (RH melody sings slightly brighter than LH accompaniment)
 * - Chord voicing & micro-roll stagger (subtle top-note emphasis, 10–22ms natural arpeggiation)
 * - Gaussian micro-timing & velocity variance (never clipping to robotic 1.0)
 */

export const HUMANIZE_PRESETS = {
  natural: {
    id: "natural",
    label: "Concert Natural",
    baseVel: 0.68,
    minVel: 0.44,
    maxVel: 0.86,
    velJitter: 0.055,
    timingJitterMs: 8,
    chordRollMs: 14,
    lhAttenuation: 0.86,
    phraseDepth: 0.09,
    gateVariance: 0.06
  },
  expressive: {
    id: "expressive",
    label: "Expressive Rubato",
    baseVel: 0.66,
    minVel: 0.38,
    maxVel: 0.90,
    velJitter: 0.08,
    timingJitterMs: 14,
    chordRollMs: 22,
    lhAttenuation: 0.82,
    phraseDepth: 0.14,
    gateVariance: 0.10
  },
  subtle: {
    id: "subtle",
    label: "Subtle Studio",
    baseVel: 0.72,
    minVel: 0.56,
    maxVel: 0.85,
    velJitter: 0.032,
    timingJitterMs: 4,
    chordRollMs: 9,
    lhAttenuation: 0.90,
    phraseDepth: 0.05,
    gateVariance: 0.03
  },
  strict: {
    id: "strict",
    label: "Strict Quantized",
    baseVel: 0.78,
    minVel: 0.74,
    maxVel: 0.82,
    velJitter: 0,
    timingJitterMs: 0,
    chordRollMs: 0,
    lhAttenuation: 0.95,
    phraseDepth: 0,
    gateVariance: 0
  }
};

export function getHumanizePreset(presetId = "natural") {
  return HUMANIZE_PRESETS[presetId] || HUMANIZE_PRESETS.natural;
}

/**
 * Box-Muller approximate Gaussian random in [-1, 1] (clamped at 2.2 sigma).
 * Uses optional rng() for deterministic testing.
 */
export function gaussianUnit(rng = Math.random) {
  const u = Math.max(1e-7, Math.min(1 - 1e-7, Number(rng()) || 0.5));
  const v = Math.max(1e-7, Math.min(1 - 1e-7, Number(rng()) || 0.5));
  const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  return Math.max(-1, Math.min(1, z / 2.2));
}

/**
 * Compute natural pianist velocity, micro-timing delay (ms), and duration multiplier.
 */
export function humanizeNote({
  midi = 60,
  baseVelocity = null,
  stepIndex = 0,
  totalSteps = 8,
  beatInBar = 0,
  beatsPerBar = 4,
  hand = null,          // "lh" | "rh" | null (auto-inferred from midi < 60)
  chordIndex = 0,       // index inside simultaneous chord (0 = lowest)
  chordSize = 1,
  isCadence = false,
  presetId = "natural",
  rng = Math.random
} = {}) {
  const cfg = getHumanizePreset(presetId);
  const resolvedHand = hand || (midi < 60 ? "lh" : "rh");

  if (cfg.id === "strict") {
    const v = Math.max(0.3, Math.min(0.82, (baseVelocity ?? cfg.baseVel) * (resolvedHand === "lh" ? cfg.lhAttenuation : 1)));
    return {
      velocity: Number(v.toFixed(3)),
      delayMs: 0,
      durationScale: 1.0
    };
  }

  let vel = baseVelocity !== null && Number.isFinite(baseVelocity)
    ? Math.min(cfg.maxVel, baseVelocity * 0.9)
    : cfg.baseVel;

  // 1. Metric weight: gentle downbeat emphasis, secondary beat support, lighter off-beats
  const beatPos = ((beatInBar % beatsPerBar) + beatsPerBar) % beatsPerBar;
  if (beatPos < 0.08) {
    vel += 0.065;
  } else if (beatsPerBar === 4 && Math.abs(beatPos - 2) < 0.08) {
    vel += 0.03;
  } else if (Math.abs(beatPos - Math.round(beatPos)) > 0.15) {
    vel -= 0.055; // upbeat / eighth-note subdivision
  } else {
    vel -= 0.02;
  }

  // 2. Phrase arch: natural sine swell peaking ~60% through phrase, gentle taper at cadence
  if (totalSteps > 2) {
    const phase = Math.max(0, Math.min(1, stepIndex / Math.max(1, totalSteps - 1)));
    const arch = Math.sin(phase * Math.PI);
    vel += (arch - 0.45) * cfg.phraseDepth;
  }
  if (isCadence) {
    vel -= 0.05;
  }

  // 3. Hand & voice-leading balance: RH melody sings clearly above warm LH harmony
  if (resolvedHand === "lh") {
    vel *= cfg.lhAttenuation;
  } else if (chordSize > 1) {
    // Top voice of a chord projects melody slightly brighter; inner voices slightly softer
    const topRatio = chordIndex / Math.max(1, chordSize - 1);
    vel += (topRatio - 0.5) * 0.075;
  }

  // 4. Register warmth: very high notes gently moderated, bass fundamentals rounded
  if (midi >= 76) vel -= 0.03;
  else if (midi <= 44) vel -= 0.02;

  // 5. Micro velocity jitter (Gaussian)
  vel += gaussianUnit(rng) * cfg.velJitter;
  vel = Math.max(cfg.minVel, Math.min(cfg.maxVel, vel));

  // 6. Micro-timing offset: non-negative delay for setTimeout scheduling
  //    Simultaneous chord notes get a tiny organic upward roll + jitter.
  const jitter = Math.round((gaussianUnit(rng) + 0.55) * cfg.timingJitterMs);
  const chordRoll = chordSize > 1
    ? Math.round(chordIndex * cfg.chordRollMs * (0.8 + 0.35 * rng()))
    : 0;
  const delayMs = Math.max(0, jitter + chordRoll);

  // 7. Subtle legato/gate breathing
  const durationScale = Math.max(0.82, Math.min(1.06, 1 + gaussianUnit(rng) * cfg.gateVariance));

  return {
    velocity: Number(vel.toFixed(3)),
    delayMs,
    durationScale: Number(durationScale.toFixed(3))
  };
}

/**
 * Convenience helper for single ad-hoc note clicks (virtual keys, circle nodes, computer keys).
 */
export function humanizeSingleTouch(midi, presetId = "natural", rng = Math.random) {
  return humanizeNote({
    midi,
    stepIndex: 0,
    totalSteps: 1,
    beatInBar: 0.5,
    hand: midi < 60 ? "lh" : "rh",
    presetId,
    rng
  });
}
