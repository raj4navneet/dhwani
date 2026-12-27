/**
 * Spotless Auto-Hand Detection Engine for Dhwani
 *
 * Keyboard Zone Rule (49-key C2..C6, MIDI 36..84):
 *   - Left 2 octaves  (C2..B3, MIDI < 60)  -> Left Hand (LH)
 *   - Right 2 octaves (C4..C6, MIDI >= 60) -> Right Hand (RH)
 *
 * 24-key fallback (C3..B4, MIDI 48..71):
 *   - Left octave  (C3..B3, MIDI < 60)  -> Left Hand (LH)
 *   - Right octave (C4..B4, MIDI >= 60) -> Right Hand (RH)
 *
 * Design guarantees:
 *   1. Deterministic zone split at Middle C (MIDI 60).
 *   2. Simultaneous notes across both zones OR rapid bi-manual alternating notes
 *      within the co-occurrence window seamlessly classify as "both".
 *   3. Grace-period promotion on Step 0: if a player starts a two-hand exercise
 *      with LH 45ms before RH, it promotes cleanly from "lh" -> "both" without
 *      corrupting progress.
 *   4. Mid-run protection: while a run is actively in progress (tutorIdx > 0),
 *      a single stray bump or 1-semitone boundary crossover (B3/C4) NEVER hijacks
 *      the active hand; requires deliberate sustained intent (>= 2 consecutive
 *      notes cleanly in the opposite zone) to switch mid-run.
 *   5. Manual override ("lh" | "rh" | "both") is always respected 100%;
 *      auto-detection runs exclusively when mode === "auto".
 */

export const HAND_SPLIT_MIDI = 60; // C4 (Middle C): <60 = left 2 octaves (LH), >=60 = right 2 octaves (RH)

export function classifyMidiZone(midi, splitMidi = HAND_SPLIT_MIDI) {
  return midi < splitMidi ? "lh" : "rh";
}

export function createAutoHandDetector({
  splitMidi = HAND_SPLIT_MIDI,
  bothWindowMs = 650,
  idleResetMs = 2600,
  midRunSwitchCount = 2,
  nowFn = () => Date.now()
} = {}) {
  const held = { lh: new Set(), rh: new Set() };
  /** @type {Array<{ midi: number, zone: "lh"|"rh", ts: number }>} */
  let recent = [];
  let detectedHand = "rh";
  let oppositeStreak = 0;
  let lastEventTs = 0;

  function prune(now) {
    const cutoff = now - Math.max(bothWindowMs * 2, idleResetMs);
    if (recent.length > 0 && recent[0].ts < cutoff) {
      recent = recent.filter(e => e.ts >= cutoff);
    }
  }

  function clearStaleHeld(now) {
    if (lastEventTs > 0 && now - lastEventTs > 8000) {
      held.lh.clear();
      held.rh.clear();
    }
  }

  return {
    getDetectedHand() {
      return detectedHand;
    },

    setDetectedHand(hand) {
      if (hand === "lh" || hand === "rh" || hand === "both") {
        detectedHand = hand;
        oppositeStreak = 0;
      }
    },

    reset() {
      held.lh.clear();
      held.rh.clear();
      recent = [];
      oppositeStreak = 0;
      lastEventTs = 0;
    },

    noteOff(midi) {
      held.lh.delete(midi);
      held.rh.delete(midi);
    },

    /**
     * Process a physical/MIDI NoteOn and return { hand, changed, zone, reason }.
     * @param {number} midi
     * @param {{ isRunInProgress?: boolean, activeTargetMidis?: number[] }} ctx
     */
    noteOn(midi, ctx = {}) {
      const now = nowFn();
      const isRunInProgress = Boolean(ctx.isRunInProgress);
      const activeTargets = Array.isArray(ctx.activeTargetMidis) ? ctx.activeTargetMidis : [];

      clearStaleHeld(now);
      prune(now);

      const zone = classifyMidiZone(midi, splitMidi);
      const otherZone = zone === "lh" ? "rh" : "lh";
      const idleGap = lastEventTs > 0 ? (now - lastEventTs) : Infinity;

      held[zone].add(midi);
      recent.push({ midi, zone, ts: now });
      if (recent.length > 16) recent.shift();
      lastEventTs = now;

      // If this note is explicitly one of the current expected targets:
      // - Mid-run: never trigger a spurious hand switch (handles hand crossings near Middle C)
      // - Step 0 in "both" mode (e.g. Fur Elise, Prelude in C, Moonlight Sonata): playing the
      //   opening single-hand pickup note must NOT delete the other hand!
      if (activeTargets.includes(midi) && (isRunInProgress || detectedHand === "both")) {
        oppositeStreak = 0;
        return { hand: detectedHand, changed: false, zone, reason: "matches-active-target" };
      }

      const bothHeldNow = held.lh.size > 0 && held.rh.size > 0;
      const recentOther = recent.some(e => e.zone === otherZone && (now - e.ts) <= bothWindowMs);
      const recentSameCount = recent.filter(e => e.zone === zone && (now - e.ts) <= idleResetMs).length;

      let nextHand = detectedHand;
      let reason = "steady";

      if (bothHeldNow || recentOther) {
        // Simultaneous keys in both left-2-octaves and right-2-octaves, OR bi-manual play within window
        if (isRunInProgress && detectedHand !== "both") {
          // Guard against accidental single-key bump on the split boundary (B3=59 / C4=60) mid-run
          const isBoundaryBump = !bothHeldNow && Math.abs(midi - splitMidi) <= 1;
          if (!isBoundaryBump) {
            oppositeStreak++;
            if (bothHeldNow || oppositeStreak >= midRunSwitchCount) {
              nextHand = "both";
              reason = bothHeldNow ? "simultaneous-both" : "bimanual-window";
              oppositeStreak = 0;
            }
          }
        } else {
          nextHand = "both";
          reason = bothHeldNow ? "simultaneous-both" : "bimanual-window";
          oppositeStreak = 0;
        }
      } else {
        // Strictly single-zone activity (no keys held or recently struck in the opposite zone)
        if (!isRunInProgress) {
          // Idle / starting a fresh rep: immediately honor the zone the player chose!
          nextHand = zone;
          reason = "idle-zone-select";
          oppositeStreak = 0;
        } else if (detectedHand === "both") {
          // Currently in "both" mid-run: only demote to single hand if player plays
          // >= 3 consecutive single-zone notes with zero opposite-zone activity (never on a reading pause alone)
          const oppositeQuiet = !recent.some(e => e.zone === otherZone && (now - e.ts) <= bothWindowMs * 1.6);
          if (oppositeQuiet && recentSameCount >= 3) {
            nextHand = zone;
            reason = "demote-from-both";
            oppositeStreak = 0;
          }
        } else if (detectedHand !== zone) {
          // Mid-run opposite hand note: require deliberate consecutive intent (protect against stray bumps)
          oppositeStreak++;
          if (oppositeStreak >= midRunSwitchCount) {
            nextHand = zone;
            reason = "deliberate-midrun-switch";
            oppositeStreak = 0;
          }
        } else {
          oppositeStreak = 0;
        }
      }

      const changed = nextHand !== detectedHand;
      detectedHand = nextHand;
      return { hand: detectedHand, changed, zone, reason };
    }
  };
}
