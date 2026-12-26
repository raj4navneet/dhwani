import { NOTE_SHARP, BLACK_PCS, library, scaleDegreeToMidi } from "./state.js";

/* =========================================================================
   VERIFIED 3-TIER PIANO FINGERING ENGINE
   Tier 1: ABRSM / Alfred Standard 12-Key Tables (Major, Nat/Harm/Mel Minor, Chromatic)
   Tier 2: Parent-Scale Modal Rotation (Church, Melodic Minor & Harmonic Minor Modes)
   Tier 3: Dynamic Programming Ergonomic Solver (World, Pentatonic, Symmetrical, Custom)
   ========================================================================= */
export const ABRSM_TABLES = {
  major: {
    label: "Major",
    pcs: [0,2,4,5,7,9,11],
    rh: {
      0:[1,2,3,1,2,3,4,5], 1:[2,3,1,2,3,4,1,2], 2:[1,2,3,1,2,3,4,5], 3:[3,1,2,3,4,1,2,3],
      4:[1,2,3,1,2,3,4,5], 5:[1,2,3,4,1,2,3,4], 6:[2,3,4,1,2,3,1,2], 7:[1,2,3,1,2,3,4,5],
      8:[3,4,1,2,3,1,2,3], 9:[1,2,3,1,2,3,4,5], 10:[4,1,2,3,1,2,3,4], 11:[1,2,3,1,2,3,4,5]
    },
    lh: {
      0:[5,4,3,2,1,3,2,1], 1:[3,2,1,4,3,2,1,3], 2:[5,4,3,2,1,3,2,1], 3:[3,2,1,4,3,2,1,3],
      4:[5,4,3,2,1,3,2,1], 5:[5,4,3,2,1,3,2,1], 6:[4,3,2,1,3,2,1,4], 7:[5,4,3,2,1,3,2,1],
      8:[3,2,1,4,3,2,1,3], 9:[5,4,3,2,1,3,2,1], 10:[3,2,1,4,3,2,1,3], 11:[4,3,2,1,4,3,2,1]
    }
  },
  natural_minor: {
    label: "Natural Minor",
    pcs: [0,2,3,5,7,8,10],
    rh: {
      0:[1,2,3,1,2,3,4,5], 1:[3,4,1,2,3,1,2,3], 2:[1,2,3,1,2,3,4,5], 3:[3,1,2,3,4,1,2,3],
      4:[1,2,3,1,2,3,4,5], 5:[1,2,3,4,1,2,3,4], 6:[2,3,1,2,3,1,2,3], 7:[1,2,3,1,2,3,4,5],
      8:[3,4,1,2,3,1,2,3], 9:[1,2,3,1,2,3,4,5], 10:[4,1,2,3,1,2,3,4], 11:[1,2,3,1,2,3,4,5]
    },
    lh: {
      0:[5,4,3,2,1,3,2,1], 1:[3,2,1,4,3,2,1,3], 2:[5,4,3,2,1,3,2,1], 3:[2,1,4,3,2,1,3,2],
      4:[5,4,3,2,1,3,2,1], 5:[5,4,3,2,1,3,2,1], 6:[4,3,2,1,3,2,1,4], 7:[5,4,3,2,1,3,2,1],
      8:[3,2,1,3,2,1,4,3], 9:[5,4,3,2,1,3,2,1], 10:[2,1,3,2,1,4,3,2], 11:[4,3,2,1,4,3,2,1]
    }
  },
  harmonic_minor: {
    label: "Harmonic Minor",
    pcs: [0,2,3,5,7,8,11],
    rh: {
      0:[1,2,3,1,2,3,4,5], 1:[3,4,1,2,3,1,2,3], 2:[1,2,3,1,2,3,4,5], 3:[3,1,2,3,4,1,2,3],
      4:[1,2,3,1,2,3,4,5], 5:[1,2,3,4,1,2,3,4], 6:[2,3,1,2,3,1,2,3], 7:[1,2,3,1,2,3,4,5],
      8:[3,4,1,2,3,1,2,3], 9:[1,2,3,1,2,3,4,5], 10:[4,1,2,3,1,2,3,4], 11:[1,2,3,1,2,3,4,5]
    },
    lh: {
      0:[5,4,3,2,1,3,2,1], 1:[3,2,1,4,3,2,1,3], 2:[5,4,3,2,1,3,2,1], 3:[2,1,4,3,2,1,3,2],
      4:[5,4,3,2,1,3,2,1], 5:[5,4,3,2,1,3,2,1], 6:[4,3,2,1,3,2,1,4], 7:[5,4,3,2,1,3,2,1],
      8:[3,2,1,4,3,2,1,3], 9:[5,4,3,2,1,3,2,1], 10:[2,1,3,2,1,4,3,2], 11:[4,3,2,1,4,3,2,1]
    }
  },
  melodic_minor: {
    label: "Melodic Minor",
    pcs: [0,2,3,5,7,9,11],
    rh: {
      0:[1,2,3,1,2,3,4,5], 1:[2,3,1,2,3,4,1,2], 2:[1,2,3,1,2,3,4,5], 3:[3,1,2,3,4,1,2,3],
      4:[1,2,3,1,2,3,4,5], 5:[1,2,3,4,1,2,3,4], 6:[2,3,1,2,3,4,1,2], 7:[1,2,3,1,2,3,4,5],
      8:[3,4,1,2,3,1,2,3], 9:[1,2,3,1,2,3,4,5], 10:[4,1,2,3,1,2,3,4], 11:[1,2,3,1,2,3,4,5]
    },
    lh: {
      0:[5,4,3,2,1,3,2,1], 1:[3,2,1,4,3,2,1,3], 2:[5,4,3,2,1,3,2,1], 3:[2,1,4,3,2,1,3,2],
      4:[5,4,3,2,1,3,2,1], 5:[5,4,3,2,1,3,2,1], 6:[4,3,2,1,3,2,1,4], 7:[5,4,3,2,1,3,2,1],
      8:[3,2,1,4,3,2,1,3], 9:[5,4,3,2,1,3,2,1], 10:[2,1,3,2,1,4,3,2], 11:[4,3,2,1,4,3,2,1]
    }
  }
};

export function findRoliFirmwareMatch(relPcs, root) {
  const target = [...new Set(relPcs)].sort((a, b) => a - b).join(",");
  for (const s of library.roliFirmwareScales) {
    if (s.pcs.join(",") === target) return { mode: "exact", scaleId: s.id, key: root, name: s.name };
  }
  for (const s of library.roliFirmwareScales) {
    for (let shift = 1; shift < 12; shift++) {
      const rot = s.pcs.map(p => (p + shift) % 12).sort((a, b) => a - b).join(",");
      if (rot === target) return { mode: "rotated", scaleId: s.id, key: (root + shift) % 12, shift, name: s.name };
    }
  }
  return null;
}

function fingeringToCycle(f8, hand) {
  if (f8[0] === f8[7]) return f8.slice(0, 7);
  if (hand === "rh") return f8.slice(0, 7);
  if (f8[0] === 5 && f8[7] === 1) return [1, ...f8.slice(1, 7)];
  if (f8[0] === 4 && f8[7] === 1) return [1, 3, 2, 1, 4, 3, 2];
  return f8.slice(0, 7);
}

function rotateParentFingering(f8, modeIdx, hand, absNotes) {
  const cyc = fingeringToCycle(f8, hand);
  const rot = Array.from({ length: 7 }, (_, i) => cyc[(modeIdx + i) % 7]);
  const res = [...rot, rot[0]];
  if (hand === "rh" && res[7] === 1 && res[6] === 4 && !BLACK_PCS.has(absNotes[7])) res[7] = 5;
  if (hand === "lh" && res[0] === 1 && res[1] === 4 && !BLACK_PCS.has(absNotes[0])) res[0] = 5;
  return res;
}

export function solveErgonomicFingering(midis, hand = "rh") {
  const n = midis.length;
  if (n === 0) return [];
  const INF = 1e9;
  const dp = Array.from({ length: n }, () => Array(6).fill(INF));
  const parent = Array.from({ length: n }, () => Array(6).fill(1));
  const isBlack = midis.map(m => BLACK_PCS.has(m % 12));

  function stepCost(i, fPrev, fCur) {
    const semis = midis[i] - midis[i - 1];
    const bPrev = isBlack[i - 1], bCur = isBlack[i];
    let cost = 0;
    if (fPrev === fCur) return INF;

    if (hand === "rh") {
      if (fCur > fPrev) {
        const df = fCur - fPrev;
        if (semis <= 2) cost += df === 1 ? 0 : 3.5 * (df - 1);
        else if (semis === 3) cost += (df === 1 || df === 2) ? 0.5 : 4.0;
        else cost += df >= 2 ? 0.5 : 3.5;
        if ((fPrev === 3 && fCur === 4 || fPrev === 4 && fCur === 5) && semis >= 4) cost += 4;
      } else if (fCur === 1 && fPrev >= 2 && fPrev <= 4) {
        cost += fPrev === 3 ? 2.2 : (fPrev === 4 ? 2.6 : 4.2);
        if (bPrev && !bCur) cost -= 0.8;
        if (!bPrev && bCur) cost += 25.0;
        if (semis >= 4) cost += 2.0;
      } else return INF;
    } else {
      if (fCur < fPrev) {
        const df = fPrev - fCur;
        if (semis <= 2) cost += df === 1 ? 0 : 3.5 * (df - 1);
        else if (semis === 3) cost += (df === 1 || df === 2) ? 0.5 : 4.0;
        else cost += df >= 2 ? 0.5 : 3.5;
        if ((fPrev === 4 && fCur === 3 || fPrev === 5 && fCur === 4) && semis >= 4) cost += 4;
      } else if (fPrev === 1 && fCur >= 2 && fCur <= 4) {
        cost += fCur === 3 ? 2.2 : (fCur === 4 ? 2.6 : 4.2);
        if (!bPrev && bCur) cost -= 0.8;
        if (bPrev && !bCur) cost += 25.0;
        if (semis >= 4) cost += 2.0;
      } else return INF;
    }

    if (bCur) {
      if (fCur === 1) cost += 22.0;
      if (fCur === 5) cost += 12.0;
    } else {
      if (hand === "rh" && fCur === 5 && i < n - 1) cost += 14.0;
      if (hand === "lh" && fCur === 5 && i > 0) cost += 14.0;
    }
    return cost;
  }

  for (let f = 1; f <= 5; f++) {
    let c = 0;
    if (isBlack[0]) {
      if (f === 1) c += 22.0;
      if (f === 5) c += 12.0;
      if (hand === "rh" && f === 2) c -= 0.5;
      if (hand === "lh" && (f === 3 || f === 4)) c -= 0.5;
    } else {
      c += hand === "rh" ? (f === 1 ? 0 : 3.0 + f) : (f === 5 ? 0 : 3.0 + (5 - f));
    }
    dp[0][f] = c;
  }

  for (let i = 1; i < n; i++) {
    for (let fCur = 1; fCur <= 5; fCur++) {
      for (let fPrev = 1; fPrev <= 5; fPrev++) {
        if (dp[i - 1][fPrev] >= INF) continue;
        const sc = stepCost(i, fPrev, fCur);
        if (dp[i - 1][fPrev] + sc < dp[i][fCur]) {
          dp[i][fCur] = dp[i - 1][fPrev] + sc;
          parent[i][fCur] = fPrev;
        }
      }
    }
  }

  let bestF = 1, bestC = INF;
  for (let f = 1; f <= 5; f++) {
    let endBonus = 0;
    if (!isBlack[n - 1]) {
      if (hand === "rh" && f === 5) endBonus = -3.0;
      if (hand === "lh" && f === 1) endBonus = -3.0;
    }
    if (dp[n - 1][f] + endBonus < bestC) {
      bestC = dp[n - 1][f] + endBonus;
      bestF = f;
    }
  }

  const res = Array(n).fill(1);
  let cur = bestF;
  for (let i = n - 1; i >= 0; i--) {
    res[i] = cur;
    cur = parent[i][cur];
  }
  return res;
}

export function generateScaleFingerings(pcs, root) {
  const sorted = [...new Set(pcs)].sort((a, b) => a - b);
  const ascRel = [...sorted, 12];
  const absNotes = ascRel.map(p => (root + p) % 12);
  const targetStr = sorted.join(",");

  // Tier 1A: Exact ABRSM / Alfred 12-key table match
  for (const tbl of Object.values(ABRSM_TABLES)) {
    if (tbl.pcs.join(",") === targetStr) {
      const rh = [...tbl.rh[root]];
      const lh = [...tbl.lh[root]];
      const rhThumbIdx = rh.findIndex((f, i) => i > 0 && f === 1);
      const lhCrossIdx = lh.findIndex((f, i) => i > 0 && lh[i - 1] === 1 && f >= 3);
      return {
        rh, lh,
        tier: "verified",
        sourceLabel: "✓ ABRSM / Alfred Standard",
        tip: `Verified ${NOTE_SHARP[root]} ${tbl.label} fingering: RH passes thumb (1) onto ${NOTE_SHARP[absNotes[rhThumbIdx >= 0 ? rhThumbIdx : 3]]}; LH crosses finger ${lhCrossIdx >= 0 ? lh[lhCrossIdx] : 3} over thumb onto ${NOTE_SHARP[absNotes[lhCrossIdx >= 0 ? lhCrossIdx : 5]]}.`
      };
    }
  }

  // Tier 1B: Standard Chromatic Scale
  if (sorted.length === 12) {
    const rh = absNotes.map((pc, idx) => BLACK_PCS.has(pc) ? 3 : (idx > 0 && !BLACK_PCS.has(absNotes[idx - 1]) ? 2 : 1));
    const lh = absNotes.map((pc, idx) => BLACK_PCS.has(pc) ? 3 : (idx > 0 && !BLACK_PCS.has(absNotes[idx - 1]) ? 2 : 1));
    return {
      rh, lh,
      tier: "verified",
      sourceLabel: "✓ ABRSM / Alfred Chromatic",
      tip: "Standard Chromatic fingering: finger 3 on every black key, thumb (1) on white keys, and finger 2 on the second of adjacent white keys (E–F, B–C)."
    };
  }

  // Tier 2: Parent-Scale Modal Rotation
  if (sorted.length === 7) {
    for (const tbl of Object.values(ABRSM_TABLES)) {
      for (let modeIdx = 1; modeIdx < 7; modeIdx++) {
        const shift = tbl.pcs[modeIdx];
        const rotPcs = tbl.pcs.map(p => (p - shift + 12) % 12).sort((a, b) => a - b);
        if (rotPcs.join(",") === targetStr) {
          const parentRoot = (root - shift + 12) % 12;
          const rh = rotateParentFingering(tbl.rh[parentRoot], modeIdx, "rh", absNotes);
          const lh = rotateParentFingering(tbl.lh[parentRoot], modeIdx, "lh", absNotes);
          return {
            rh, lh,
            tier: "derived",
            sourceLabel: `↻ Parent Rotation (${NOTE_SHARP[parentRoot]} ${tbl.label})`,
            tip: `Mode ${modeIdx + 1} of ${NOTE_SHARP[parentRoot]} ${tbl.label}: inherits its verified ABRSM/Alfred parent fingering so thumbs stay strictly off black keys.`
          };
        }
      }
    }
  }

  // Tier 3: Ergonomic DP Solver
  const midis = ascRel.map(p => 60 + root + p);
  const rh = solveErgonomicFingering(midis, "rh");
  const lh = solveErgonomicFingering(midis, "lh");
  return {
    rh, lh,
    tier: "solver",
    sourceLabel: "⚙ Ergonomic Piano Solver",
    tip: "Computed by black-key ergonomic rules (keeps thumbs/pinkies off black keys and balances 3- and 4-finger groups)."
  };
}

export function getChordVoicingNotes(chord, root, inversion = 0, baseOctMidi = 60) {
  let notes = chord.intervals.map(iv => baseOctMidi + root + iv);
  const maxInv = Math.min(inversion, notes.length - 1);
  for (let i = 0; i < maxInv; i++) {
    notes[0] += 12;
    notes.sort((a, b) => a - b);
  }
  while (notes[notes.length - 1] > 84) notes = notes.map(n => n - 12);
  while (notes[0] < 36) notes = notes.map(n => n + 12);
  return notes;
}

export function getChordFingerings(count, hand, inversion = 0) {
  if (count === 3) {
    if (hand === "rh") return inversion === 1 ? [1, 2, 5] : [1, 3, 5];
    return inversion === 2 ? [5, 2, 1] : [5, 3, 1];
  }
  if (count === 4) return hand === "rh" ? [1, 2, 3, 5] : [5, 3, 2, 1];
  if (count <= 2) return hand === "rh" ? [1, 5].slice(0, count) : [5, 1].slice(0, count);
  return hand === "rh" ? [1, 2, 3, 4, 5].slice(0, count) : [5, 4, 3, 2, 1].slice(0, count);
}

export function getArpFingeringsForKey(arp, pcs, root) {
  if (arp.id === "triad_up" || arp.id === "triad_updown") {
    const rootMidi = 60 + root;
    const thirdMidi = scaleDegreeToMidi(pcs, root, 2, 60);
    const fifthMidi = scaleDegreeToMidi(pcs, root, 4, 60);
    const rBlk = BLACK_PCS.has(rootMidi % 12);
    const tBlk = BLACK_PCS.has(thirdMidi % 12);
    const fBlk = BLACK_PCS.has(fifthMidi % 12);
    if (rBlk && !tBlk) {
      const rhAsc = [2, 1, 2, 4];
      const lhAsc = [2, 1, 4, 2];
      return {
        rhF: arp.id === "triad_up" ? rhAsc : [...rhAsc, 2, 1, 2],
        lhF: arp.id === "triad_up" ? lhAsc : [...lhAsc, 4, 1, 2],
        sourceLabel: "✓ ABRSM Black-Key Arpeggio",
        tip: "Starts on a black key with a white 3rd: begin with finger 2 so your thumb (1) lands cleanly on the white 3rd."
      };
    }
    if (rBlk && tBlk && !fBlk) {
      const rhAsc = [2, 3, 1, 2];
      const lhAsc = [3, 2, 1, 3];
      return {
        rhF: arp.id === "triad_up" ? rhAsc : [...rhAsc, 1, 3, 2],
        lhF: arp.id === "triad_up" ? lhAsc : [...lhAsc, 1, 2, 3],
        sourceLabel: "✓ ABRSM Black-Key Arpeggio",
        tip: "Root & 3rd are black keys: use fingers 2–3 (RH) or 3–2 (LH) and place thumb (1) on the white 5th."
      };
    }
  }
  return { rhF: arp.rhF, lhF: arp.lhF, sourceLabel: "✓ Standard Pattern Fingering", tip: arp.tip };
}
