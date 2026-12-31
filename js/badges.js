/**
 * Dhwani Collectible Pokémon-Style Geometric Badge Engine
 *
 * Mastery tiers grounded in real conservatory & piano pedagogy:
 *   - Bronze (5 reps,  >=85% acc): The "5 Pennies" / Molly Gebrian & Suzuki Rule of 5
 *   - Silver (10 reps, >=90% acc): Conservatory "Rule of 10" (Taubman / Bernstein)
 *   - Gold   (21 reps, >=92% acc): The 3-7-21 Myelin Consolidation Rule
 *   - Prism  (50 reps, >=95% acc): 50-Rep Recital Virtuoso Benchmark
 *
 * Each category forges a genuinely distinct Pokémon-Gym-style geometric crest:
 *   - Scales:    Actual 12-tone pitch-class polygon inside an octagonal medallion
 *   - Chords:    Faceted harmonic diamond crystal encoding interval stack
 *   - Arpeggios: Kinetic shield crest tracing the arpeggio's actual melodic contour
 *   - Songs:     Sonata laurel medallion engraving the piece's opening motif
 *   - Theory:    Embossed scalloped Clef & Theory Seal
 */

export const BADGE_TIERS = [
  {
    id: "bronze",
    label: "Bronze",
    title: "Penny Badge",
    minReps: 5,
    minAcc: 85,
    pedagogy: "Rule of 5 (\"5 Pennies\" — Molly Gebrian & Suzuki): 5 accurate reps encodes the initial motor pattern.",
    foilA: "#e8a87c",
    foilB: "#9b5526",
    rim: "#f6c9a2",
    glow: "rgba(217, 132, 72, 0.42)"
  },
  {
    id: "silver",
    label: "Silver",
    title: "Studio Badge",
    minReps: 10,
    minAcc: 90,
    pedagogy: "Conservatory Rule of 10 (Taubman & Bernstein): 10 deliberate reps consolidates hand shape & tone.",
    foilA: "#f1f5f9",
    foilB: "#7b8798",
    rim: "#ffffff",
    glow: "rgba(203, 213, 225, 0.45)"
  },
  {
    id: "gold",
    label: "Gold",
    title: "Myelin Badge",
    minReps: 21,
    minAcc: 92,
    pedagogy: "3–7–21 Spaced Repetition Rule: 21 verified reps locks automatic muscle memory under performance pressure.",
    foilA: "#ffe57f",
    foilB: "#c8860b",
    rim: "#fff5c2",
    glow: "rgba(255, 196, 46, 0.52)"
  },
  {
    id: "prism",
    label: "Prism Holo",
    title: "Virtuoso Holo",
    minReps: 50,
    minAcc: 95,
    pedagogy: "Conservatory 50-Rep Recital Benchmark: concert-ready mastery across keys and tempos.",
    foilA: "#ff4f8b",
    foilB: "#00c8ff",
    foilC: "#9b5cf6",
    rim: "#ffffff",
    glow: "rgba(0, 200, 255, 0.58)"
  }
];

let badgeSvgCounter = 0;

/**
 * Evaluate earned badge tier + progress toward next tier for aggregated reps & accuracy.
 */
export function evaluateBadgeTier(totalReps = 0, bestAcc = 0) {
  const reps = Math.max(0, Number(totalReps) || 0);
  const acc = Math.max(0, Math.min(100, Number(bestAcc) || 0));
  let earned = null;
  let nextTier = BADGE_TIERS[0];

  for (let i = 0; i < BADGE_TIERS.length; i++) {
    const t = BADGE_TIERS[i];
    if (reps >= t.minReps && acc >= t.minAcc) {
      earned = t;
      nextTier = BADGE_TIERS[i + 1] || null;
    } else {
      if (!earned) nextTier = t;
      break;
    }
  }

  const targetReps = nextTier ? nextTier.minReps : BADGE_TIERS[BADGE_TIERS.length - 1].minReps;
  const pct = nextTier
    ? Math.max(0, Math.min(100, Math.round((reps / nextTier.minReps) * 100)))
    : 100;

  return {
    earned,        // null or tier object
    tierId: earned ? earned.id : "locked",
    nextTier,      // null if max Prism Holo earned
    reps,
    bestAcc: acc,
    targetReps,
    progressPct: pct
  };
}

export const BADGE_KEY_NAMES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
const BADGE_KEY_FLATS = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];

export function isKeyedBadgeType(type) {
  return type === "scale" || type === "chord" || type === "arpeggio";
}

export function formatBadgeKeyName(root, useFlats = false) {
  const idx = ((parseInt(root, 10) || 0) % 12 + 12) % 12;
  return (useFlats ? BADGE_KEY_FLATS : BADGE_KEY_NAMES)[idx];
}

function extractRecordRoot(rec) {
  if (rec && typeof rec.root === "number" && Number.isInteger(rec.root) && rec.root >= 0 && rec.root <= 11) {
    return rec.root;
  }
  if (rec && typeof rec.key === "string") {
    const m = rec.key.match(/:(\d+)$/);
    if (m) {
      const parsed = parseInt(m[1], 10);
      if (parsed >= 0 && parsed <= 11) return parsed;
    }
  }
  return null;
}

/**
 * Aggregate progress records matching a library item.
 * For keyed categories (scale, chord, arpeggio), pass `root` (0..11) to compute
 * that specific key's badge progress (e.g., D Harmonic Minor vs A Harmonic Minor).
 * Pass `root = null` to aggregate across all keys.
 */
export function getProgressStatsForItem(progress, type, itemId, root = null) {
  const records = Object.values(progress?.records || {});
  const keyed = isKeyedBadgeType(type);
  const filterByRoot = keyed && root !== null && root !== undefined && Number.isFinite(Number(root));
  const targetRoot = filterByRoot ? (((parseInt(root, 10) || 0) % 12) + 12) % 12 : null;

  const prefix = !keyed
    ? `${type}:${itemId}`
    : `${type}:${itemId}:`;

  let totalReps = 0;
  let bestAcc = 0;
  let bestBpm = 0;
  for (const r of records) {
    if (!r || typeof r.key !== "string") continue;
    const match = !keyed
      ? (r.key === prefix || r.key.startsWith(`${prefix}:`))
      : r.key.startsWith(prefix);
    if (!match) continue;
    if (filterByRoot) {
      const recRoot = extractRecordRoot(r);
      if (recRoot !== targetRoot) continue;
    }
    totalReps += Math.max(0, Number(r.count) || 0);
    const recAcc = Math.max(Number(r.bestAcc) || 0, Number(r.lastAcc) || 0);
    if (recAcc > bestAcc) bestAcc = recAcc;
    if ((Number(r.bestBpm) || 0) > bestBpm) bestBpm = Number(r.bestBpm) || 0;
  }
  return {
    totalReps,
    bestAcc,
    bestBpm,
    ...evaluateBadgeTier(totalReps, bestAcc)
  };
}

function polarPoint(angleRad, r, cx = 40, cy = 40) {
  return {
    x: cx + Math.cos(angleRad) * r,
    y: cy + Math.sin(angleRad) * r
  };
}

function buildScaleInnerArtwork(item, strokeCol, accentCol, unlocked) {
  const pcs = Array.isArray(item?.pcs) && item.pcs.length >= 2 ? item.pcs : [0, 2, 4, 5, 7, 9, 11];
  const pts = pcs.map(p => polarPoint((p / 12) * Math.PI * 2 - Math.PI / 2, 22));
  const poly = pts.map(pt => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ");
  let dots = "";
  pts.forEach((pt, idx) => {
    const isRoot = pcs[idx] === 0;
    dots += `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${isRoot ? 3.5 : 2.1}" fill="${isRoot ? accentCol : strokeCol}" />`;
  });
  return `
    <circle cx="40" cy="40" r="22" fill="none" stroke="${strokeCol}" stroke-opacity="0.24" stroke-width="1" stroke-dasharray="2 3" />
    <polygon points="${poly}" fill="${strokeCol}" fill-opacity="${unlocked ? "0.26" : "0.10"}" stroke="${strokeCol}" stroke-width="2.2" stroke-linejoin="round" />
    ${dots}
  `;
}

function buildChordInnerArtwork(item, strokeCol, accentCol, unlocked) {
  const ivs = Array.isArray(item?.intervals) && item.intervals.length >= 2 ? item.intervals : [0, 4, 7];
  const maxIv = Math.max(12, ...ivs);
  // Faceted crystal prism whose inner rungs encode the exact interval stack
  let rungs = "";
  ivs.forEach((iv, i) => {
    const ratio = iv / maxIv;
    const y = 58 - ratio * 36;
    const spread = 18 - Math.abs(ratio - 0.5) * 20;
    rungs += `<line x1="${(40 - spread).toFixed(1)}" y1="${y.toFixed(1)}" x2="${(40 + spread).toFixed(1)}" y2="${y.toFixed(1)}" stroke="${i === 0 ? accentCol : strokeCol}" stroke-width="${i === 0 ? 2.4 : 1.7}" stroke-linecap="round" />`;
    rungs += `<circle cx="40" cy="${y.toFixed(1)}" r="${i === 0 ? 3.2 : 2.2}" fill="${i === 0 ? accentCol : strokeCol}" />`;
  });
  return `
    <polygon points="40,14 60,40 40,66 20,40" fill="${strokeCol}" fill-opacity="${unlocked ? "0.22" : "0.08"}" stroke="${strokeCol}" stroke-width="2.2" stroke-linejoin="round" />
    <line x1="40" y1="14" x2="40" y2="66" stroke="${strokeCol}" stroke-opacity="0.35" stroke-width="1.2" />
    ${rungs}
  `;
}

function buildArpInnerArtwork(item, strokeCol, accentCol, unlocked) {
  const degs = Array.isArray(item?.degrees) && item.degrees.length >= 2 ? item.degrees.slice(0, 10) : [0, 2, 4, 7, 4, 2];
  const minD = Math.min(...degs);
  const maxD = Math.max(minD + 1, ...degs);
  const pts = degs.map((d, i) => {
    const x = 18 + (i / Math.max(1, degs.length - 1)) * 44;
    const y = 55 - ((d - minD) / (maxD - minD)) * 30;
    return { x, y };
  });
  const pathD = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1];
  return `
    <path d="M 18 57 L 62 57" stroke="${strokeCol}" stroke-opacity="0.22" stroke-width="1" />
    <path d="${pathD}" fill="none" stroke="${strokeCol}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" opacity="${unlocked ? "1" : "0.5"}" />
    <circle cx="${pts[0].x.toFixed(1)}" cy="${pts[0].y.toFixed(1)}" r="3.2" fill="${accentCol}" />
    <circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="3" fill="${strokeCol}" />
  `;
}

function buildSongInnerArtwork(item, strokeCol, accentCol, unlocked) {
  const events = Array.isArray(item?.events) ? item.events.filter(e => e.hand === "rh").slice(0, 10) : [];
  const midis = events.length >= 2 ? events.map(e => e.midi) : [64, 64, 65, 67, 67, 65, 64, 62];
  const minM = Math.min(...midis);
  const maxM = Math.max(minM + 2, ...midis);
  const pts = midis.map((m, i) => {
    const x = 20 + (i / Math.max(1, midis.length - 1)) * 40;
    const y = 52 - ((m - minM) / (maxM - minM)) * 22;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  return `
    <path d="M 18 54 C 12 40, 16 24, 28 18" fill="none" stroke="${accentCol}" stroke-width="2" stroke-linecap="round" opacity="${unlocked ? "0.85" : "0.35"}" />
    <path d="M 62 54 C 68 40, 64 24, 52 18" fill="none" stroke="${accentCol}" stroke-width="2" stroke-linecap="round" opacity="${unlocked ? "0.85" : "0.35"}" />
    <polyline points="${pts}" fill="none" stroke="${strokeCol}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
    <circle cx="40" cy="60" r="3" fill="${accentCol}" />
  `;
}

function buildTheoryInnerArtwork(item, strokeCol, accentCol, unlocked) {
  const glyph = item?.clef === "bass" ? "𝄢" : "𝄞";
  return `
    <line x1="20" y1="31" x2="60" y2="31" stroke="${strokeCol}" stroke-opacity="0.3" stroke-width="1" />
    <line x1="20" y1="37" x2="60" y2="37" stroke="${strokeCol}" stroke-opacity="0.3" stroke-width="1" />
    <line x1="20" y1="43" x2="60" y2="43" stroke="${strokeCol}" stroke-opacity="0.3" stroke-width="1" />
    <line x1="20" y1="49" x2="60" y2="49" stroke="${strokeCol}" stroke-opacity="0.3" stroke-width="1" />
    <text x="40" y="51" text-anchor="middle" font-size="34" fill="${unlocked ? accentCol : strokeCol}" font-family="'Noto Music','Apple Symbols','Segoe UI Symbol',serif">${glyph}</text>
  `;
}

function buildOuterFrame(type, fillRef, rimCol) {
  if (type === "chord") {
    // Faceted Hexagonal Crystal Frame
    return `<polygon points="40,4 70,22 70,58 40,76 10,58 10,22" fill="${fillRef}" stroke="${rimCol}" stroke-width="2.6" stroke-linejoin="round" />`;
  }
  if (type === "arpeggio") {
    // Heraldic Shield Frame
    return `<path d="M 40 5 L 68 15 L 65 48 C 63 60 52 69 40 75 C 28 69 17 60 15 48 L 12 15 Z" fill="${fillRef}" stroke="${rimCol}" stroke-width="2.6" stroke-linejoin="round" />`;
  }
  if (type === "song") {
    // Classic Circular Sonata Medallion
    return `<circle cx="40" cy="40" r="35" fill="${fillRef}" stroke="${rimCol}" stroke-width="2.8" /><circle cx="40" cy="40" r="30.5" fill="none" stroke="${rimCol}" stroke-opacity="0.35" stroke-width="1" />`;
  }
  if (type === "theory") {
    // 12-Point Scalloped Theory Seal
    const pts = [];
    for (let i = 0; i < 24; i++) {
      const r = i % 2 === 0 ? 36 : 31.5;
      const p = polarPoint((i / 24) * Math.PI * 2 - Math.PI / 2, r);
      pts.push(`${p.x.toFixed(1)},${p.y.toFixed(1)}`);
    }
    return `<polygon points="${pts.join(" ")}" fill="${fillRef}" stroke="${rimCol}" stroke-width="2.2" stroke-linejoin="round" />`;
  }
  // Scales: Iconic Octagonal Pokémon Gym Badge Frame
  const octPts = Array.from({ length: 8 }, (_, i) => {
    const p = polarPoint((i / 8) * Math.PI * 2 - Math.PI / 8, 35.5);
    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  }).join(" ");
  return `<polygon points="${octPts}" fill="${fillRef}" stroke="${rimCol}" stroke-width="2.6" stroke-linejoin="round" />`;
}

/**
 * Render a unique procedural Pokémon-style geometric SVG badge for any scale, chord, arpeggio, song, or theory drill.
 */
export function renderBadgeSvg(type, item, tierObj = null, size = 64) {
  const uid = `b_${++badgeSvgCounter}`;
  const unlocked = Boolean(tierObj);
  const isPrism = tierObj?.id === "prism";

  const gradStops = !unlocked
    ? `<stop offset="0%" stop-color="#2a2d3a"/><stop offset="100%" stop-color="#151720"/>`
    : isPrism
      ? `<stop offset="0%" stop-color="#ff4f8b"/><stop offset="48%" stop-color="#00c8ff"/><stop offset="100%" stop-color="#9b5cf6"/>`
      : `<stop offset="0%" stop-color="${tierObj.foilA}"/><stop offset="100%" stop-color="${tierObj.foilB}"/>`;

  const rimCol = unlocked ? tierObj.rim : "rgba(255,255,255,0.16)";
  const strokeCol = unlocked ? "#0d0f16" : "rgba(255,255,255,0.28)";
  const accentCol = unlocked ? "#ffffff" : "rgba(255,255,255,0.42)";

  let inner = "";
  if (type === "scale") inner = buildScaleInnerArtwork(item, strokeCol, accentCol, unlocked);
  else if (type === "chord") inner = buildChordInnerArtwork(item, strokeCol, accentCol, unlocked);
  else if (type === "arpeggio") inner = buildArpInnerArtwork(item, strokeCol, accentCol, unlocked);
  else if (type === "song") inner = buildSongInnerArtwork(item, strokeCol, accentCol, unlocked);
  else inner = buildTheoryInnerArtwork(item, strokeCol, accentCol, unlocked);

  return `
    <svg class="badge-svg ${unlocked ? `tier-${tierObj.id}` : "tier-locked"}" viewBox="0 0 80 80" width="${size}" height="${size}" aria-hidden="true">
      <defs>
        <linearGradient id="${uid}_foil" x1="0" y1="0" x2="1" y2="1">
          ${gradStops}
        </linearGradient>
        <linearGradient id="${uid}_shine" x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stop-color="rgba(255,255,255,0.48)"/>
          <stop offset="45%" stop-color="rgba(255,255,255,0.06)"/>
          <stop offset="100%" stop-color="rgba(0,0,0,0.22)"/>
        </linearGradient>
      </defs>
      ${buildOuterFrame(type, `url(#${uid}_foil)`, rimCol)}
      ${unlocked ? buildOuterFrame(type, `url(#${uid}_shine)`, "transparent") : ""}
      ${inner}
    </svg>
  `;
}

/**
 * Build the per-key collectible Badge Case catalog across all 5 categories.
 * - Scales, Chords, and Arpeggios earn an independent badge for EACH of the 12 keys
 *   (e.g., "D Harmonic Minor" vs "A Harmonic Minor").
 * - Songs and Theory drills earn one badge per exercise.
 *
 * Options:
 * - `keyFilter`: `"all"` (default) shows every practiced/earned per-key badge across all 12 keys
 *   plus 1 preview card in `defaultRoot` for unpracticed items; or pass `0..11` to inspect all
 *   140 badges for that exact tonic key.
 * - `defaultRoot`: active studio root (0..11) used for unpracticed preview cards in `"all"` view.
 */
export function buildBadgeCaseCatalog(library, progress, { keyFilter = "all", defaultRoot = 0 } = {}) {
  const entries = [];
  const safeDefaultRoot = ((parseInt(defaultRoot, 10) || 0) % 12 + 12) % 12;
  const specificKey = (keyFilter !== "all" && keyFilter !== null && keyFilter !== undefined && Number.isFinite(Number(keyFilter)))
    ? (((parseInt(keyFilter, 10) || 0) % 12) + 12) % 12
    : null;

  let totalPossibleCount = 0;
  let totalUnlockedAllKeys = 0;

  const pushKeyed = (type, list) => {
    (list || []).forEach(item => {
      totalPossibleCount += 12;
      const useFlats = Boolean(item?.useFlats);

      if (specificKey !== null) {
        for (let r = 0; r < 12; r++) {
          const st = getProgressStatsForItem(progress, type, item.id, r);
          if (st.earned) totalUnlockedAllKeys += 1;
          if (r === specificKey) {
            const keyLabel = formatBadgeKeyName(r, useFlats);
            entries.push({
              type,
              id: item.id,
              root: r,
              keyLabel,
              baseName: item.name,
              name: `${keyLabel} ${item.name}`,
              badgeKey: `${type}:${item.id}:${r}`,
              group: item.group || type,
              item,
              ...st
            });
          }
        }
        return;
      }

      // "all" keys view: surface EVERY key with any practice reps (> 0) as its own badge card;
      // if no key has been practiced yet, include 1 locked preview card in defaultRoot.
      let addedAnyPracticedKey = false;
      for (let r = 0; r < 12; r++) {
        const st = getProgressStatsForItem(progress, type, item.id, r);
        if (st.earned) totalUnlockedAllKeys += 1;
        if (st.reps > 0) {
          addedAnyPracticedKey = true;
          const keyLabel = formatBadgeKeyName(r, useFlats);
          entries.push({
            type,
            id: item.id,
            root: r,
            keyLabel,
            baseName: item.name,
            name: `${keyLabel} ${item.name}`,
            badgeKey: `${type}:${item.id}:${r}`,
            group: item.group || type,
            item,
            ...st
          });
        }
      }
      if (!addedAnyPracticedKey) {
        const keyLabel = formatBadgeKeyName(safeDefaultRoot, useFlats);
        const st = getProgressStatsForItem(progress, type, item.id, safeDefaultRoot);
        entries.push({
          type,
          id: item.id,
          root: safeDefaultRoot,
          keyLabel,
          baseName: item.name,
          name: `${keyLabel} ${item.name}`,
          badgeKey: `${type}:${item.id}:${safeDefaultRoot}`,
          group: item.group || type,
          item,
          ...st
        });
      }
    });
  };

  const pushFixed = (type, list) => {
    (list || []).forEach(item => {
      totalPossibleCount += 1;
      const st = getProgressStatsForItem(progress, type, item.id, null);
      if (st.earned) totalUnlockedAllKeys += 1;
      entries.push({
        type,
        id: item.id,
        root: null,
        keyLabel: "",
        baseName: item.name,
        name: item.name,
        badgeKey: `${type}:${item.id}`,
        group: item.group || type,
        item,
        ...st
      });
    });
  };

  pushKeyed("scale", library.scales);
  pushKeyed("chord", library.chords);
  pushKeyed("arpeggio", library.arpeggios);
  pushFixed("song", library.pieces);
  pushFixed("theory", library.theoryDrills);

  // Sort unlocked badges first (highest tier first, then reps), then in-progress, then locked
  const tierRank = { prism: 4, gold: 3, silver: 2, bronze: 1, locked: 0 };
  entries.sort((a, b) => {
    const tr = (tierRank[b.tierId] || 0) - (tierRank[a.tierId] || 0);
    if (tr !== 0) return tr;
    if (b.reps !== a.reps) return b.reps - a.reps;
    return a.name.localeCompare(b.name);
  });

  const unlockedInView = entries.filter(e => e.earned).length;
  return {
    entries,
    unlockedCount: specificKey !== null ? unlockedInView : totalUnlockedAllKeys,
    totalCount: entries.length,
    totalPossibleCount,
    totalUnlockedAllKeys
  };
}
