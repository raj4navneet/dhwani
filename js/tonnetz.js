import {
  state, NOTE_SHARP, NOTE_FLAT, SOLFEGE, DEGREES,
  getScaleMeta, getActiveRelPcs, getPitchColor
} from "./state.js";

const SVG_NS = "http://www.w3.org/2000/svg";

let tonnetzCbs = {
  onPlayNote: () => {},
  onPlayTriad: () => {}
};

export function initTonnetzCallbacks(cbs) {
  tonnetzCbs = { ...tonnetzCbs, ...cbs };
}

/**
 * Build an authentic Euler / Neo-Riemannian equilateral triangular Tonnetz lattice centered on `centerRoot`.
 * - Horizontal (+c): Perfect 5th (+7 semitones)
 * - Up-Right   (+r): Major 3rd   (+4 semitones)
 * - Down-Right (+c, -r): Minor 3rd (+3 semitones)
 * - Upward triangles (△): Major triads {root, root+4, root+7}
 * - Downward triangles (▽): Minor triads {root, root+3, root+7}
 */
export function buildTonnetzLattice(centerRoot = 0, { dx = 56, dy = 48.5 } = {}) {
  const root = ((Math.round(centerRoot) % 12) + 12) % 12;
  const coords = [
    // Upper row (r = +1): 4 nodes
    { c: -2, r: 1 }, { c: -1, r: 1 }, { c: 0, r: 1 }, { c: 1, r: 1 },
    // Center row (r = 0): 5 nodes, centered on (0,0) = centerRoot
    { c: -2, r: 0 }, { c: -1, r: 0 }, { c: 0, r: 0 }, { c: 1, r: 0 }, { c: 2, r: 0 },
    // Lower row (r = -1): 4 nodes
    { c: -1, r: -1 }, { c: 0, r: -1 }, { c: 1, r: -1 }, { c: 2, r: -1 }
  ];

  const nodeMap = new Map();
  const nodes = coords.map(({ c, r }) => {
    const key = `${c},${r}`;
    const pc = ((root + c * 7 + r * 4) % 12 + 12) % 12;
    const x = (c + r * 0.5) * dx;
    const y = -r * dy;
    const node = { key, c, r, pc, x, y, isCenter: c === 0 && r === 0 };
    nodeMap.set(key, node);
    return node;
  });

  // Deduplicated undirected lattice edges (P5, M3, m3)
  const edgeSet = new Set();
  const edges = [];
  const addEdge = (a, b, interval) => {
    if (!a || !b) return;
    const ek = a.key < b.key ? `${a.key}|${b.key}` : `${b.key}|${a.key}`;
    if (edgeSet.has(ek)) return;
    edgeSet.add(ek);
    edges.push({ a, b, interval });
  };

  for (const n of nodes) {
    addEdge(n, nodeMap.get(`${n.c + 1},${n.r}`), "P5");
    addEdge(n, nodeMap.get(`${n.c},${n.r + 1}`), "M3");
    addEdge(n, nodeMap.get(`${n.c + 1},${n.r - 1}`), "m3");
  }

  // Build all upward (Major △) and downward (Minor ▽) equilateral triad triangles
  const triangles = [];
  for (const n of nodes) {
    // Upward triangle △: (c,r), (c+1,r), (c,r+1) => {pc, pc+7, pc+4} = Major triad on n.pc
    const right = nodeMap.get(`${n.c + 1},${n.r}`);
    const upRight = nodeMap.get(`${n.c},${n.r + 1}`);
    if (right && upRight) {
      const verts = [n, right, upRight];
      triangles.push({
        id: `maj_${n.key}`,
        quality: "major",
        rootPc: n.pc,
        pcs: [n.pc, upRight.pc, right.pc], // [1, 3, 5]
        verts,
        cx: (verts[0].x + verts[1].x + verts[2].x) / 3,
        cy: (verts[0].y + verts[1].y + verts[2].y) / 3 + 2
      });
    }

    // Downward triangle ▽: (c,r), (c+1,r), (c+1,r-1) => {pc, pc+7, pc+3} = Minor triad on n.pc
    const downRight = nodeMap.get(`${n.c + 1},${n.r - 1}`);
    if (right && downRight) {
      const verts = [n, right, downRight];
      triangles.push({
        id: `min_${n.key}`,
        quality: "minor",
        rootPc: n.pc,
        pcs: [n.pc, downRight.pc, right.pc], // [1, b3, 5]
        verts,
        cx: (verts[0].x + verts[1].x + verts[2].x) / 3,
        cy: (verts[0].y + verts[1].y + verts[2].y) / 3 - 1
      });
    }
  }

  return { root, nodes, edges, triangles };
}

export function findMatchingTonnetzTriangles(lattice, pitchClassSet) {
  if (!lattice || !pitchClassSet || pitchClassSet.size < 3) return [];
  return lattice.triangles.filter(tri => tri.pcs.every(pc => pitchClassSet.has(pc)));
}

function getTonnetzNodeLabel(pc, useFlats) {
  const rel = (pc - state.root + 12) % 12;
  if (state.labelMode === "solfege") return SOLFEGE[rel];
  if (state.labelMode === "degrees") return DEGREES[rel];
  if (state.labelMode === "semitones") return String(rel);
  return (useFlats ? NOTE_FLAT : NOTE_SHARP)[pc];
}

function getTriadLabel(tri, useFlats) {
  const names = useFlats ? NOTE_FLAT : NOTE_SHARP;
  return tri.quality === "minor" ? `${names[tri.rootPc]}m` : names[tri.rootPc];
}

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

export function renderTonnetz() {
  const svg = typeof document !== "undefined" ? document.getElementById("tonnetzSvg") : null;
  if (!svg) return;

  const captionEl = document.getElementById("tonnetzCaption");
  const isLight = document.documentElement?.getAttribute("data-color-mode") === "light";
  const scMeta = getScaleMeta(state.scaleAId);
  const useFlats = Boolean(scMeta?.useFlats);
  const names = useFlats ? NOTE_FLAT : NOTE_SHARP;

  const lattice = buildTonnetzLattice(state.root);
  const relPcs = getActiveRelPcs();
  const activeScalePcs = new Set(relPcs.map(p => (p + state.root) % 12));
  const playingPcs = new Set([...state.playingMidiNotes].map(m => ((m % 12) + 12) % 12));
  const hoverPcs = state.hoverChordPcs ? new Set([...state.hoverChordPcs].map(p => (p + state.root) % 12)) : null;

  // Target pitch classes from current tutor step (especially vivid in Chord mode!)
  const curStep = state.tutorSteps?.[state.tutorIdx];
  const targetPcs = new Set((curStep?.notes || []).map(m => ((m % 12) + 12) % 12));

  // Determine which triangles are live-lit vs chord-target-lit vs diatonic-in-scale
  const liveLitTris = findMatchingTonnetzTriangles(lattice, playingPcs);
  const hoverLitTris = hoverPcs ? findMatchingTonnetzTriangles(lattice, hoverPcs) : [];
  const chordTargetTris = state.practiceMode === "chord"
    ? findMatchingTonnetzTriangles(lattice, activeScalePcs)
    : findMatchingTonnetzTriangles(lattice, targetPcs);

  const liveTriIds = new Set(liveLitTris.map(t => t.id));
  const hoverTriIds = new Set(hoverLitTris.map(t => t.id));
  const chordTargetTriIds = new Set(chordTargetTris.map(t => t.id));

  svg.innerHTML = "";

  // Layer 1: Triangles (Major △ & Minor ▽)
  const triGroup = svgEl("g", { class: "tonnetz-tris" });
  const defaultCaption = (() => {
    if (liveLitTris.length > 0) {
      const uniq = [...new Set(liveLitTris.map(t => getTriadLabel(t, useFlats)))];
      return `Live: <strong>${uniq.join(" + ")}</strong>`;
    }
    if (chordTargetTris.length > 0) {
      const uniq = [...new Set(chordTargetTris.map(t => getTriadLabel(t, useFlats)))];
      return `Active Triad${uniq.length > 1 ? "s" : ""}: <strong>${uniq.join(" + ")}</strong>`;
    }
    return `Centered on <strong>${names[state.root]}</strong> • Click any △ Major or ▽ Minor`;
  })();
  if (captionEl) captionEl.innerHTML = defaultCaption;

  for (const tri of lattice.triangles) {
    const isLive = liveTriIds.has(tri.id);
    const isHover = hoverTriIds.has(tri.id);
    const isTargetTri = chordTargetTriIds.has(tri.id);
    const isDiatonic = tri.pcs.every(pc => activeScalePcs.has(pc));
    const triColor = getPitchColor(tri.rootPc);
    const pts = tri.verts.map(v => `${v.x.toFixed(1)},${v.y.toFixed(1)}`).join(" ");
    const triLabel = getTriadLabel(tri, useFlats);
    const triadNotesStr = tri.pcs.map(p => names[p]).join("–");

    const g = svgEl("g", {
      class: `tonnetz-tri${isLive ? " is-live" : ""}${isTargetTri ? " is-target" : ""}${isDiatonic ? " is-diatonic" : ""}`
    });
    const fillOpacity = isLive ? 0.44 : (isHover ? 0.36 : (isTargetTri ? 0.28 : (isDiatonic ? (isLight ? 0.14 : 0.12) : 0.02)));
    const strokeColor = isLive
      ? "#ffffff"
      : (isTargetTri || isHover ? triColor : (isDiatonic ? triColor : "transparent"));
    const strokeOpacity = isLive ? 0.9 : (isTargetTri || isHover ? 0.72 : (isDiatonic ? 0.32 : 0));

    const poly = svgEl("polygon", {
      points: pts,
      fill: triColor,
      "fill-opacity": fillOpacity,
      stroke: strokeColor,
      "stroke-opacity": strokeOpacity,
      "stroke-width": isLive ? 1.8 : (isTargetTri ? 1.3 : 0.8)
    });
    g.appendChild(poly);

    // Show triad chord symbol inside diatonic, target, hover, or live triangles
    if (isLive || isHover || isTargetTri || isDiatonic) {
      const lbl = svgEl("text", {
        x: tri.cx.toFixed(1),
        y: tri.cy.toFixed(1),
        "text-anchor": "middle",
        "dominant-baseline": "central",
        class: "tonnetz-tri-label",
        fill: isLive
          ? "#ffffff"
          : (isLight ? "#18181b" : "rgba(250,248,244,0.84)"),
        "fill-opacity": isLive || isTargetTri || isHover ? 1 : 0.72,
        "font-size": isLive || isTargetTri ? 9.5 : 8.2,
        "font-weight": isLive || isTargetTri ? 800 : 700
      });
      lbl.textContent = triLabel;
      g.appendChild(lbl);
    }

    const titleEl = svgEl("title");
    titleEl.textContent = `${triLabel} (${tri.quality === "minor" ? "Minor" : "Major"}: ${triadNotesStr}) — Click to play`;
    g.appendChild(titleEl);

    g.addEventListener("mouseenter", () => {
      if (captionEl) {
        captionEl.innerHTML = `${tri.quality === "major" ? "△" : "▽"} <strong>${triLabel}</strong> (${triadNotesStr})`;
      }
    });
    g.addEventListener("mouseleave", () => {
      if (captionEl) captionEl.innerHTML = defaultCaption;
    });
    g.addEventListener("click", () => {
      const rootMidi = 60 + tri.rootPc;
      const intervals = tri.quality === "minor" ? [0, 3, 7] : [0, 4, 7];
      const midis = intervals.map(iv => rootMidi + iv);
      tonnetzCbs.onPlayTriad(midis, triLabel);
    });

    triGroup.appendChild(g);
  }
  svg.appendChild(triGroup);

  // Layer 2: Structural Lattice Web Edges (P5 horizontal, M3 ↗, m3 ↘)
  const edgeGroup = svgEl("g", { class: "tonnetz-edges", "pointer-events": "none" });
  for (const edge of lattice.edges) {
    const bothPlaying = playingPcs.has(edge.a.pc) && playingPcs.has(edge.b.pc);
    const bothInScale = activeScalePcs.has(edge.a.pc) && activeScalePcs.has(edge.b.pc);
    const stroke = bothPlaying
      ? "#ffffff"
      : (bothInScale
        ? (isLight ? "rgba(24,24,27,0.34)" : "rgba(250,248,244,0.32)")
        : (isLight ? "rgba(24,24,27,0.11)" : "rgba(255,255,255,0.09)"));
    const line = svgEl("line", {
      x1: edge.a.x.toFixed(1),
      y1: edge.a.y.toFixed(1),
      x2: edge.b.x.toFixed(1),
      y2: edge.b.y.toFixed(1),
      stroke,
      "stroke-width": bothPlaying ? 2.1 : (bothInScale ? 1.15 : 0.8),
      "stroke-linecap": "round"
    });
    edgeGroup.appendChild(line);
  }
  svg.appendChild(edgeGroup);

  // Layer 3: Interactive Pitch-Class Nodes
  const nodeGroup = svgEl("g", { class: "tonnetz-nodes" });
  for (const n of lattice.nodes) {
    const inScale = activeScalePcs.has(n.pc);
    const isPlaying = playingPcs.has(n.pc);
    const isTarget = targetPcs.has(n.pc);
    const isRoot = n.pc === state.root;
    const col = getPitchColor(n.pc);
    const r = isPlaying ? 13 : (isRoot ? 12.2 : (inScale ? 11.2 : 9.4));

    const ng = svgEl("g", {
      class: `tonnetz-node${isPlaying ? " is-playing" : ""}${inScale ? " in-scale" : ""}`
    });

    if (isPlaying || isTarget) {
      ng.appendChild(svgEl("circle", {
        cx: n.x.toFixed(1),
        cy: n.y.toFixed(1),
        r: (r + 4).toFixed(1),
        fill: isPlaying ? "#ffffff" : col,
        "fill-opacity": isPlaying ? 0.28 : 0.24
      }));
    }

    if (isRoot && n.isCenter) {
      ng.appendChild(svgEl("circle", {
        cx: n.x.toFixed(1),
        cy: n.y.toFixed(1),
        r: (r + 3.2).toFixed(1),
        fill: "none",
        stroke: col,
        "stroke-width": 1.35,
        "stroke-opacity": 0.82
      }));
    }

    ng.appendChild(svgEl("circle", {
      cx: n.x.toFixed(1),
      cy: n.y.toFixed(1),
      r: r.toFixed(1),
      fill: isPlaying
        ? "#ffffff"
        : (inScale ? col : (isLight ? "#eceae4" : "#171923")),
      "fill-opacity": isPlaying ? 1 : (inScale ? 0.94 : 0.92),
      stroke: isPlaying
        ? col
        : (isTarget ? "#ffffff" : (inScale ? "rgba(255,255,255,0.58)" : (isLight ? "rgba(24,24,27,0.22)" : "rgba(255,255,255,0.18)"))),
      "stroke-width": isPlaying || isTarget ? 2 : 1.1
    }));

    const lbl = svgEl("text", {
      x: n.x.toFixed(1),
      y: n.y.toFixed(1),
      "text-anchor": "middle",
      "dominant-baseline": "central",
      class: "tonnetz-node-label",
      fill: isPlaying
        ? "#09090b"
        : (inScale ? "#09090b" : (isLight ? "#52525b" : "rgba(228,228,231,0.58)")),
      "font-size": r >= 11 ? 8.8 : 7.8,
      "font-weight": isPlaying || inScale ? 800 : 600
    });
    lbl.textContent = getTonnetzNodeLabel(n.pc, useFlats);
    ng.appendChild(lbl);

    const nTitle = svgEl("title");
    nTitle.textContent = `${names[n.pc]} — Click to play`;
    ng.appendChild(nTitle);

    ng.addEventListener("click", ev => {
      ev.stopPropagation();
      tonnetzCbs.onPlayNote(60 + n.pc);
    });

    nodeGroup.appendChild(ng);
  }
  svg.appendChild(nodeGroup);
}
