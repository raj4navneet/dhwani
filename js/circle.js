import {
  state, NOTE_SHARP, NOTE_FLAT, SOLFEGE, DEGREES, CHINESE_PENT,
  getScaleMeta, getActiveRelPcs
} from "./state.js";

let circleCbs = {
  getTitle: () => "",
  onPlayMidi: () => {},
  onToggleCustomPc: () => {}
};

export function initCircleCallbacks(cbs) {
  circleCbs = { ...circleCbs, ...cbs };
}

function getNodeLabel(relPc) {
  const absPc = (state.root + relPc) % 12;
  const meta = getScaleMeta(state.scaleAId);
  if (state.labelMode === "solfege") {
    if (state.practiceMode === "scale" && meta.chinese && CHINESE_PENT[relPc]) return CHINESE_PENT[relPc].split(" ")[0];
    return SOLFEGE[relPc];
  }
  if (state.labelMode === "degrees") return DEGREES[relPc];
  if (state.labelMode === "semitones") return String(relPc);
  return (meta.useFlats ? NOTE_FLAT : NOTE_SHARP)[absPc];
}

function polar(relPc, radius) {
  const angle = (relPc / 12) * Math.PI * 2 - Math.PI / 2;
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
}

function octRadius(oct, baseR) {
  if (oct <= 5) return 32 + (oct + 1) * 17; // C-1 (32) .. C5 (134)
  return baseR + 30 + (oct - 6) * 18;       // C6 (192), C7 (210), ...
}

export function renderCircle() {
  const svg = document.getElementById("circleSvg");
  if (!svg) return;
  const R = 162;
  const pcsA = getActiveRelPcs();
  const setA = new Set(pcsA);
  const pcsB = [...state.scaleBPcs].sort((a, b) => a - b);
  const setB = new Set(pcsB);

  const curStep = (state.tutorActive && state.tutorIdx < state.tutorSteps.length) ? state.tutorSteps[state.tutorIdx] : null;
  const targetMidis = curStep ? curStep.notes : [];

  const activeOcts = new Set();
  let maxOct = 5;
  state.playingMidiNotes.forEach(m => {
    const oct = Math.floor(m / 12) - 1;
    activeOcts.add(oct);
    if (oct > maxOct) maxOct = oct;
  });
  targetMidis.forEach(m => {
    const oct = Math.floor(m / 12) - 1;
    if (oct > maxOct) maxOct = oct;
  });

  const outermostR = maxOct > 5 ? octRadius(maxOct, R) : R;
  const halfBox = Math.max(228, outermostR + 18);
  svg.setAttribute("viewBox", `${-halfBox} ${-halfBox} ${halfBox * 2} ${halfBox * 2}`);

  let html = `
    <defs>
      <filter id="glowCyan" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="4" result="blur"/>
        <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
    </defs>
    <circle cx="0" cy="0" r="${R}" fill="rgba(12,17,30,0.52)" stroke="#26324d" stroke-width="2" />
  `;

  const innerR = octRadius(-1, R);
  for (let i = 0; i < 12; i++) {
    const p1 = polar(i, innerR);
    const p2 = polar(i, outermostR);
    const inScale = setA.has(i);
    html += `<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="${inScale ? "#2d3b59" : "#182032"}" stroke-width="${inScale ? 1.2 : 0.9}" />`;
  }

  for (let oct = -1; oct <= maxOct; oct++) {
    const rOct = octRadius(oct, R);
    const isActiveOct = activeOcts.has(oct);
    const isExtended = oct >= 6;
    const isRef = oct === 4;
    const strokeCol = isActiveOct ? state.scaleColor : isExtended ? "rgba(34,211,238,0.55)" : isRef ? "#3b4c70" : "#212b42";
    const dash = isExtended ? 'stroke-dasharray="5 4"' : "";

    html += `<circle cx="0" cy="0" r="${rOct}" fill="none" stroke="${strokeCol}" stroke-width="${isActiveOct ? 1.8 : isRef ? 1.3 : 1}" ${dash} />`;
    const lblPt = polar(0.5, rOct);
    html += `<text x="${lblPt.x.toFixed(1)}" y="${(lblPt.y + 3).toFixed(1)}" text-anchor="middle" fill="${isActiveOct ? "#fff" : isExtended ? state.scaleColor : "#64748b"}" font-size="8.5" font-weight="${isActiveOct || isRef ? 700 : 600}" pointer-events="none">C${oct}</text>`;

    for (const relPc of pcsA) {
      const absPc = (state.root + relPc) % 12;
      const midi = (oct + 1) * 12 + absPc;
      if (midi < 0 || midi > 127) continue;
      const dotPt = polar(relPc, rOct);
      const dotCol = relPc === 0 ? state.rootColor : state.scaleColor;
      html += `<circle class="ring-dot" data-midi="${midi}" cx="${dotPt.x.toFixed(1)}" cy="${dotPt.y.toFixed(1)}" r="${relPc === 0 ? 3.4 : 2.5}" fill="${dotCol}" opacity="${isActiveOct ? 0.8 : 0.35}" />`;
    }
  }

  if (state.compareOpen && pcsB.length >= 2) {
    const ptsB = pcsB.map(p => { const pt = polar(p, R); return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`; }).join(" ");
    html += `<polygon points="${ptsB}" fill="rgba(245,158,11,0.09)" stroke="#f59e0b" stroke-width="2.2" stroke-dasharray="7 5" stroke-linejoin="round" pointer-events="none" />`;
  }
  if (pcsA.length >= 2) {
    const ptsA = pcsA.map(p => { const pt = polar(p, R); return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`; }).join(" ");
    html += `<polygon points="${ptsA}" fill="rgba(34,211,238,0.08)" stroke="${state.scaleColor}" stroke-width="2.6" stroke-linejoin="round" filter="url(#glowCyan)" pointer-events="none" />`;
  }
  if (state.hoverChordPcs && state.hoverChordPcs.length >= 3) {
    const ptsC = state.hoverChordPcs.map(p => { const pt = polar(p, R); return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`; }).join(" ");
    html += `<polygon points="${ptsC}" fill="rgba(167,139,250,0.26)" stroke="#a78bfa" stroke-width="2.4" stroke-linejoin="round" pointer-events="none" />`;
  }

  targetMidis.forEach(m => {
    const rel = ((m - state.root) % 12 + 12) % 12;
    const oct = Math.floor(m / 12) - 1;
    const pt = polar(rel, octRadius(oct, R));
    html += `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="10" fill="rgba(52,211,153,0.22)" stroke="#34d399" stroke-width="2.2" pointer-events="none" />`;
  });

  const activeRelPcs = new Set();
  const sortedPlaying = [...state.playingMidiNotes].sort((a, b) => a - b);
  if (sortedPlaying.length >= 2) {
    const livePts = sortedPlaying.map(m => {
      const rel = ((m - state.root) % 12 + 12) % 12;
      const oct = Math.floor(m / 12) - 1;
      const pt = polar(rel, octRadius(oct, R));
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    }).join(" ");
    html += `<polyline points="${livePts}" fill="none" stroke="${state.playColor}" stroke-width="1.6" stroke-opacity="0.58" pointer-events="none" />`;
  }
  sortedPlaying.forEach(m => {
    const rel = ((m - state.root) % 12 + 12) % 12;
    const oct = Math.floor(m / 12) - 1;
    activeRelPcs.add(rel);
    const pt = polar(rel, octRadius(oct, R));
    html += `
      <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="9" fill="none" stroke="${state.playColor}" stroke-width="1.8" opacity="0.7" pointer-events="none" />
      <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="5.5" fill="${state.playColor}" stroke="#07090f" stroke-width="1.4" pointer-events="none" />
    `;
  });

  for (let i = 0; i < 12; i++) {
    const pt = polar(i, R);
    const inA = setA.has(i);
    const inB = state.compareOpen && setB.has(i);
    const isRoot = i === 0;
    const isSounding = activeRelPcs.has(i);

    let fill = "#151d2e", stroke = "#33415c", textCol = "#64748b", r = 17;
    if (inA) {
      fill = isRoot ? state.rootColor : state.scaleColor;
      stroke = "#ffffff"; textCol = "#07090f"; r = isRoot ? 20 : 18;
    } else if (inB) {
      fill = "rgba(245,158,11,0.24)"; stroke = "#f59e0b"; textCol = "#fde68a";
    }

    html += `<g class="node-group" data-pc="${i}" transform="translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})">`;
    if (isSounding) html += `<circle r="${r + 7}" fill="none" stroke="${state.playColor}" stroke-width="2.2" opacity="0.9"/>`;
    if (inA && inB) html += `<circle r="${r + 4}" fill="none" stroke="#f59e0b" stroke-width="2" stroke-dasharray="4 3"/>`;
    html += `
      <circle class="node-ring" r="${r}" fill="${isSounding ? state.playColor : fill}" stroke="${stroke}" stroke-width="${inA ? 2 : 1.5}" />
      <text y="4" text-anchor="middle" fill="${isSounding ? "#07090f" : textCol}" font-size="11" font-weight="700" pointer-events="none">${getNodeLabel(i)}</text>
    </g>`;
  }

  svg.innerHTML = html;

  const titleEl = document.getElementById("circleTitle");
  if (titleEl) {
    titleEl.innerHTML = `<strong>${circleCbs.getTitle()}</strong><span>${pcsA.length} pitch classes • Rings C-1–C${maxOct}${maxOct > 5 ? " (Extended)" : ""}</span>`;
  }

  svg.querySelectorAll(".ring-dot").forEach(dot => {
    dot.addEventListener("click", () => circleCbs.onPlayMidi(parseInt(dot.dataset.midi, 10), 380));
  });
  svg.querySelectorAll(".node-group").forEach(g => {
    g.addEventListener("click", () => circleCbs.onToggleCustomPc(parseInt(g.dataset.pc, 10)));
  });
}
