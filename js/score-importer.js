/* =========================================================================
   DHWANI ZERO-DEPENDENCY SCORE IMPORTER & METRICS ENGINE
   Isomorphic ES Module (runs in modern browsers AND Node.js v22+).
   Supports:
   - Standard MIDI Files (SMF Format 0 & 1): variable-length deltas, running
     status, tempo/time-sig/key-sig meta events, multi-track RH/LH separation.
   - MusicXML (.musicxml / .xml) & compressed .mxl (ZIP via native
     DecompressionStream("deflate-raw") — zero external dependencies).
   - Ergonomic RH/LH fingering assignment (1..5), beat quantization, and
     49-Key Range (C2–C6, MIDI 36–84) compatibility metrics.
   ========================================================================= */

const IMPORTED_SONGS_KEY = "dhwani_imported_songs_v1";
const KEY_NAMES_SHARP = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
const KEY_NAMES_FLAT = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
const STEP_TO_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/**
 * Convert circle-of-fifths index (-7..+7) and mode ("major"|"minor") to Dhwani key metadata.
 */
export function keyFromFifths(fifths = 0, mode = "major") {
  const f = Math.max(-7, Math.min(7, Math.round(Number(fifths) || 0)));
  const isMinor = String(mode || "").toLowerCase().includes("minor");
  const majorRoot = (((f * 7) % 12) + 12) % 12;
  const root = isMinor ? (majorRoot + 9) % 12 : majorRoot;
  const useFlats = f < 0 || (isMinor && [2, 7, 0, 5, 10, 3, 8].includes(root));
  const label = (useFlats ? KEY_NAMES_FLAT : KEY_NAMES_SHARP)[root];
  return {
    root,
    scaleId: isMinor ? "aeolian" : "ionian",
    key: `${label} ${isMinor ? "Minor" : "Major"}`
  };
}

/**
 * Compute accurate range, bar count, hold count, and 49-key (C2–C6) fit metadata for any piece.
 */
export function computePieceMetrics(pieceOrEvents, timeSig = "4/4") {
  const events = Array.isArray(pieceOrEvents)
    ? pieceOrEvents
    : (Array.isArray(pieceOrEvents?.events) ? pieceOrEvents.events : []);
  const ts = Array.isArray(pieceOrEvents) ? timeSig : (pieceOrEvents?.timeSig || timeSig || "4/4");
  const beatsPerBar = Math.max(1, parseInt(String(ts).split("/")[0], 10) || 4);

  if (events.length === 0) {
    return {
      minMidi: Number.isFinite(pieceOrEvents?.minMidi) ? pieceOrEvents.minMidi : 60,
      maxMidi: Number.isFinite(pieceOrEvents?.maxMidi) ? pieceOrEvents.maxMidi : 60,
      fits49Key: pieceOrEvents?.fits49Key !== undefined ? Boolean(pieceOrEvents.fits49Key) : true,
      bars: Number.isFinite(pieceOrEvents?.bars) ? pieceOrEvents.bars : 0,
      noteCount: Number.isFinite(pieceOrEvents?.noteCount) ? pieceOrEvents.noteCount : 0,
      holdCount: Number.isFinite(pieceOrEvents?.holdCount) ? pieceOrEvents.holdCount : 0,
      durationBeats: 0
    };
  }

  let minMidi = 127;
  let maxMidi = 0;
  let maxEndBeat = 0;
  let holdCount = 0;
  for (const ev of events) {
    const m = Math.round(Number(ev.midi) || 60);
    if (m < minMidi) minMidi = m;
    if (m > maxMidi) maxMidi = m;
    const end = (Number(ev.beat) || 0) + Math.max(0.125, Number(ev.dur) || 0.5);
    if (end > maxEndBeat) maxEndBeat = end;
    if ((Number(ev.dur) || 0) >= 1.5) holdCount += 1;
  }

  return {
    minMidi,
    maxMidi,
    fits49Key: minMidi >= 36 && maxMidi <= 84,
    bars: Math.max(1, Math.ceil(maxEndBeat / beatsPerBar)),
    noteCount: events.length,
    holdCount,
    durationBeats: Math.round(maxEndBeat * 100) / 100
  };
}

/**
 * Assign sensible ergonomic fingerings (integers 1..5) to any event list while preserving
 * existing valid 1..5 fingerings (e.g., from MusicXML <fingering> tags).
 */
export function assignErgonomicHandFingerings(events) {
  if (!Array.isArray(events) || events.length === 0) return [];
  const out = events.map(ev => ({
    beat: Math.round(Math.max(0, Number(ev.beat) || 0) * 1000) / 1000,
    dur: Math.round(Math.max(0.125, Number(ev.dur) || 0.5) * 1000) / 1000,
    midi: Math.max(21, Math.min(108, Math.round(Number(ev.midi) || 60))),
    hand: ev.hand === "lh" ? "lh" : "rh",
    f: (Number.isInteger(ev.f) && ev.f >= 1 && ev.f <= 5) ? ev.f : 0
  }));

  out.sort((a, b) => (a.beat - b.beat) || (a.hand === b.hand ? a.midi - b.midi : (a.hand === "lh" ? -1 : 1)));

  for (const hand of ["rh", "lh"]) {
    const handEvents = out.filter(e => e.hand === hand);
    if (handEvents.length === 0) continue;

    // Group simultaneous notes (chords) per hand
    const groups = [];
    for (const ev of handEvents) {
      const last = groups[groups.length - 1];
      if (last && Math.abs(ev.beat - last[0].beat) <= 0.04) last.push(ev);
      else groups.push([ev]);
    }

    let prevAnchorMidi = groups[0][0].midi;
    let prevFinger = hand === "rh" ? 1 : 5;

    for (const grp of groups) {
      if (grp.length === 1) {
        const ev = grp[0];
        if (!ev.f) {
          const delta = ev.midi - prevAnchorMidi;
          if (delta === 0) {
            ev.f = prevFinger;
          } else if (hand === "rh") {
            if (delta > 0 && delta <= 2 && prevFinger < 5) ev.f = prevFinger + 1;
            else if (delta > 0 && delta <= 5 && prevFinger <= 3) ev.f = Math.min(5, prevFinger + 2);
            else if (delta < 0 && delta >= -2 && prevFinger > 1) ev.f = prevFinger - 1;
            else if (delta < 0 && delta >= -5 && prevFinger >= 3) ev.f = Math.max(1, prevFinger - 2);
            else if (delta >= 6) ev.f = 5;
            else if (delta <= -6) ev.f = 1;
            else ev.f = prevFinger >= 4 ? 1 : 3;
          } else {
            if (delta < 0 && delta >= -2 && prevFinger < 5) ev.f = prevFinger + 1;
            else if (delta < 0 && delta >= -5 && prevFinger <= 3) ev.f = Math.min(5, prevFinger + 2);
            else if (delta > 0 && delta <= 2 && prevFinger > 1) ev.f = prevFinger - 1;
            else if (delta > 0 && delta <= 5 && prevFinger >= 3) ev.f = Math.max(1, prevFinger - 2);
            else if (delta <= -6) ev.f = 5;
            else if (delta >= 6) ev.f = 1;
            else ev.f = prevFinger >= 4 ? 1 : 3;
          }
        }
        prevAnchorMidi = ev.midi;
        prevFinger = ev.f;
      } else {
        // Chord voicing: RH bottom->top [1,2,3,5], LH top->bottom [1,2,3,5]
        const sorted = hand === "rh"
          ? [...grp].sort((a, b) => a.midi - b.midi)
          : [...grp].sort((a, b) => b.midi - a.midi);
        const span = Math.abs(sorted[sorted.length - 1].midi - sorted[0].midi);
        const templates = {
          2: span >= 9 ? [1, 5] : (span >= 5 ? [1, 3] : [1, 2]),
          3: span >= 10 ? [1, 2, 5] : [1, 3, 5],
          4: [1, 2, 3, 5],
          5: [1, 2, 3, 4, 5]
        };
        const tpl = templates[Math.min(5, sorted.length)] || [1, 2, 3, 4, 5];
        sorted.forEach((ev, idx) => {
          if (!ev.f) ev.f = tpl[Math.min(idx, tpl.length - 1)];
        });
        prevAnchorMidi = sorted[0].midi;
        prevFinger = sorted[0].f;
      }
    }
  }

  return out;
}

/**
 * Quantize beat offsets and durations cleanly to a 1/24-beat grid (exact for quarters, eighths,
 * 16ths, 32nds, 8th triplets, and 16th triplets) while trimming any leading silence so the piece opens cleanly.
 */
function quantizeAndTrimEvents(rawEvents, { maxBars = 0, maxEvents = 900, beatsPerBar = 4 } = {}) {
  if (!rawEvents.length) return [];

  const qBeat = v => Math.round(Math.round(v * 24) / 24 * 10000) / 10000;

  let minBeat = Infinity;
  const pre = rawEvents
    .filter(e => e && Number.isFinite(e.midi) && e.midi >= 21 && e.midi <= 108 && (Number(e.dur) || 0) >= 0.04)
    .map(e => {
      const b = Math.max(0, qBeat(Number(e.beat) || 0));
      if (b < minBeat) minBeat = b;
      return {
        beat: b,
        dur: Math.max(0.125, Math.min(8, qBeat(Math.max(0.125, Number(e.dur) || 0.5)))),
        midi: Math.round(e.midi),
        hand: e.hand === "lh" ? "lh" : (e.hand === "rh" ? "rh" : (e.midi < 60 ? "lh" : "rh")),
        f: (Number.isInteger(e.f) && e.f >= 1 && e.f <= 5) ? e.f : 0
      };
    });

  if (!pre.length) return [];

  // Trim whole bars of leading silence (or exact start if >= 0.5 beats of dead air)
  const trimOffset = minBeat >= 0.5 ? minBeat : 0;
  const shifted = pre.map(e => ({ ...e, beat: Math.round(Math.max(0, e.beat - trimOffset) * 1000) / 1000 }));

  // Deduplicate exact (beat, midi, hand) collisions keeping longer duration
  const seen = new Map();
  for (const ev of shifted) {
    const k = `${ev.beat.toFixed(2)}:${ev.midi}:${ev.hand}`;
    const prev = seen.get(k);
    if (!prev || ev.dur > prev.dur) seen.set(k, ev);
  }
  let clean = [...seen.values()].sort((a, b) => (a.beat - b.beat) || (a.midi - b.midi));

  if (maxBars > 0) {
    const maxBeat = maxBars * beatsPerBar;
    clean = clean.filter(e => e.beat < maxBeat);
  }
  if (maxEvents > 0 && clean.length > maxEvents) {
    // Cut neatly at a bar boundary rather than slicing mid-chord when possible
    const cutoffBeat = Math.floor(clean[maxEvents - 1].beat / beatsPerBar) * beatsPerBar;
    const barCut = cutoffBeat >= beatsPerBar * 4
      ? clean.filter(e => e.beat < cutoffBeat)
      : clean.slice(0, maxEvents);
    clean = barCut.length >= 16 ? barCut : clean.slice(0, maxEvents);
  }

  return assignErgonomicHandFingerings(clean);
}

function slugifyId(name, prefix = "import") {
  const base = String(name || "piece")
    .toLowerCase()
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40) || "piece";
  return `${prefix}_${base}`;
}

function prettyTitleFromFilename(name) {
  return String(name || "Imported Piece")
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, ch => ch.toUpperCase());
}

/* ================= STANDARD MIDI FILE (SMF 0 & 1) PARSER ================= */

function readUint32BE(bytes, pos) {
  return ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
}

function readUint16BE(bytes, pos) {
  return (bytes[pos] << 8) | bytes[pos + 1];
}

function readVLQ(bytes, pos, end) {
  let val = 0;
  let cur = pos;
  while (cur < end) {
    const b = bytes[cur++];
    val = (val << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) break;
  }
  return { val, pos: cur };
}

function decodeAscii(bytes, start, len) {
  let s = "";
  const end = Math.min(bytes.length, start + len);
  for (let i = start; i < end; i++) s += String.fromCharCode(bytes[i]);
  return s;
}

/**
 * Parse a Standard MIDI File (ArrayBuffer or Uint8Array) into a complete Dhwani piece object.
 */
export function parseMidiToPiece(input, meta = {}) {
  const bytes = input instanceof Uint8Array
    ? input
    : new Uint8Array(input instanceof ArrayBuffer ? input : input.buffer);
  if (bytes.length < 14 || decodeAscii(bytes, 0, 4) !== "MThd") {
    throw new Error("Invalid MIDI file: missing MThd header.");
  }

  const headerLen = readUint32BE(bytes, 4);
  const format = readUint16BE(bytes, 8);
  const numTracks = readUint16BE(bytes, 10);
  const division = readUint16BE(bytes, 12);
  if ((division & 0x8000) !== 0) {
    throw new Error("SMPTE timecode MIDI files are not supported yet; export with PPQ ticks.");
  }
  const tpq = Math.max(1, division);

  let pos = 8 + headerLen;
  let bpm = 0;
  let timeSig = "4/4";
  let keyMeta = null;
  const parsedTracks = [];

  for (let t = 0; t < numTracks && pos + 8 <= bytes.length; t++) {
    const chunkId = decodeAscii(bytes, pos, 4);
    const chunkLen = readUint32BE(bytes, pos + 4);
    const trkStart = pos + 8;
    const trkEnd = Math.min(bytes.length, trkStart + chunkLen);
    pos = trkEnd;
    if (chunkId !== "MTrk") continue;

    let cur = trkStart;
    let tick = 0;
    let runningStatus = 0;
    let trackName = "";
    const active = new Map();
    const notes = [];

    while (cur < trkEnd) {
      const deltaRes = readVLQ(bytes, cur, trkEnd);
      tick += deltaRes.val;
      cur = deltaRes.pos;
      if (cur >= trkEnd) break;

      let status = bytes[cur];
      if (status < 0x80) {
        if (!runningStatus) break;
        status = runningStatus;
      } else {
        cur++;
        if (status < 0xf0) runningStatus = status;
      }

      if (status === 0xff) {
        // Meta event
        if (cur >= trkEnd) break;
        const metaType = bytes[cur++];
        const lenRes = readVLQ(bytes, cur, trkEnd);
        const len = lenRes.val;
        cur = lenRes.pos;
        const dStart = cur;
        cur = Math.min(trkEnd, cur + len);

        if (metaType === 0x03 && !trackName) {
          trackName = decodeAscii(bytes, dStart, len).trim();
        } else if (metaType === 0x51 && len === 3 && bpm === 0) {
          const mpqn = (bytes[dStart] << 16) | (bytes[dStart + 1] << 8) | bytes[dStart + 2];
          if (mpqn > 0) bpm = Math.max(40, Math.min(240, Math.round(60000000 / mpqn)));
        } else if (metaType === 0x58 && len >= 2) {
          const nn = bytes[dStart];
          const dd = Math.pow(2, bytes[dStart + 1]);
          if (nn > 0 && dd > 0) timeSig = `${nn}/${dd}`;
        } else if (metaType === 0x59 && len >= 2 && !keyMeta) {
          const sf = bytes[dStart] > 127 ? bytes[dStart] - 256 : bytes[dStart];
          const mi = bytes[dStart + 1];
          keyMeta = keyFromFifths(sf, mi === 1 ? "minor" : "major");
        } else if (metaType === 0x2f) {
          break;
        }
        continue;
      }

      if (status === 0xf0 || status === 0xf7) {
        const lenRes = readVLQ(bytes, cur, trkEnd);
        cur = Math.min(trkEnd, lenRes.pos + lenRes.val);
        continue;
      }

      const type = status & 0xf0;
      const ch = status & 0x0f;
      const dataLen = (type === 0xc0 || type === 0xd0) ? 1 : 2;
      if (cur + dataLen > trkEnd) break;
      const d1 = bytes[cur++];
      const d2 = dataLen === 2 ? bytes[cur++] : 0;

      // Skip percussion channel 10
      if (ch === 9) continue;

      const noteKey = `${ch}:${d1}`;
      if (type === 0x90 && d2 > 0) {
        if (active.has(noteKey)) {
          const prev = active.get(noteKey);
          notes.push({ beat: prev.tick / tpq, dur: Math.max(0.1, (tick - prev.tick) / tpq), midi: prev.midi, ch });
        }
        active.set(noteKey, { tick, midi: d1 });
      } else if (type === 0x80 || (type === 0x90 && d2 === 0)) {
        const prev = active.get(noteKey);
        if (prev) {
          active.delete(noteKey);
          notes.push({ beat: prev.tick / tpq, dur: Math.max(0.1, (tick - prev.tick) / tpq), midi: prev.midi, ch });
        }
      }
    }

    // Flush any hanging notes at track end
    for (const prev of active.values()) {
      notes.push({ beat: prev.tick / tpq, dur: Math.max(0.5, (tick - prev.tick) / tpq), midi: prev.midi, ch: 0 });
    }

    if (notes.length > 0) {
      const sortedPitch = notes.map(n => n.midi).sort((a, b) => a - b);
      const medianMidi = sortedPitch[Math.floor(sortedPitch.length / 2)];
      parsedTracks.push({ index: t, name: trackName, notes, medianMidi });
    }
  }

  if (parsedTracks.length === 0) {
    throw new Error("No playable piano note events found in MIDI file.");
  }

  // Assign RH / LH per track when multi-track, otherwise smart pitch split
  const combined = [];
  if (parsedTracks.length >= 2) {
    const byMedian = [...parsedTracks].sort((a, b) => a.medianMidi - b.medianMidi);
    const lowestIdx = byMedian[0].index;
    const highestIdx = byMedian[byMedian.length - 1].index;
    for (const tr of parsedTracks) {
      const nm = tr.name.toLowerCase();
      let hand;
      if (/\b(lh|left|bass|lower|accompaniment|mano\s*sin|main\s*gauche)\b/.test(nm)) hand = "lh";
      else if (/\b(rh|right|treble|upper|melody|soprano|mano\s*dest|main\s*droite)\b/.test(nm)) hand = "rh";
      else if (parsedTracks.length === 2) hand = tr.index === lowestIdx && lowestIdx !== highestIdx ? "lh" : "rh";
      else hand = tr.medianMidi < 58 ? "lh" : "rh";

      for (const n of tr.notes) {
        combined.push({ beat: n.beat, dur: n.dur, midi: n.midi, hand });
      }
    }
  } else {
    for (const n of parsedTracks[0].notes) {
      combined.push({ beat: n.beat, dur: n.dur, midi: n.midi, hand: n.midi < 60 ? "lh" : "rh" });
    }
  }

  const beatsPerBar = Math.max(1, parseInt(timeSig.split("/")[0], 10) || 4);
  const events = quantizeAndTrimEvents(combined, {
    maxBars: meta.maxBars ?? 0,
    maxEvents: meta.maxEvents ?? 1000,
    beatsPerBar
  });
  if (events.length === 0) {
    throw new Error("MIDI file contained no valid piano notes in range (A0–C8).");
  }

  const inferredKey = keyMeta || inferKeyFromEvents(events);
  const metrics = computePieceMetrics(events, timeSig);
  const pieceName = meta.name || prettyTitleFromFilename(meta.fileName || "Imported MIDI Piece");
  const finalTimeSig = meta.timeSig || timeSig;

  return {
    id: meta.id || slugifyId(pieceName, meta.idPrefix || "import"),
    name: pieceName,
    composer: meta.composer || "Imported Score",
    group: meta.group || "My Imported Songs",
    level: meta.level || estimateLevelFromEvents(events, bpm || 96),
    key: meta.key || inferredKey.key,
    root: meta.root !== undefined ? meta.root : inferredKey.root,
    scaleId: meta.scaleId || inferredKey.scaleId,
    bpm: meta.bpm || bpm || 96,
    timeSig: finalTimeSig,
    source: meta.source || "My Imports",
    license: meta.license || "User Provided",
    sourceUrl: meta.sourceUrl || "",
    desc: meta.desc || `Imported from Standard MIDI (Format ${format}, ${parsedTracks.length} track${parsedTracks.length === 1 ? "" : "s"}).`,
    tip: meta.tip || "Practice hands separately (LH / RH) first, then lock in both hands at a relaxed tempo.",
    imported: meta.imported !== undefined ? Boolean(meta.imported) : true,
    ...metrics,
    events
  };
}

/* ================= MUSICXML (.musicxml / .xml / .mxl) PARSER ================= */

function isZipBuffer(bytes) {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

async function inflateRawBytes(compressed) {
  if (typeof DecompressionStream !== "undefined") {
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    writer.write(compressed);
    writer.close();
    const res = new Response(ds.readable);
    return new Uint8Array(await res.arrayBuffer());
  }
  throw new Error("This environment does not support DecompressionStream for .mxl extraction.");
}

async function extractMxlEntries(bytes) {
  const entries = new Map();
  let off = 0;
  while (off + 30 <= bytes.length) {
    const sig = readUint32BE(bytes, off);
    if (sig !== 0x504b0304) break;
    const method = bytes[off + 8] | (bytes[off + 9] << 8);
    const flags = bytes[off + 6] | (bytes[off + 7] << 8);
    const compSize = (bytes[off + 18] | (bytes[off + 19] << 8) | (bytes[off + 20] << 16) | (bytes[off + 21] << 24)) >>> 0;
    const nameLen = bytes[off + 26] | (bytes[off + 27] << 8);
    const extraLen = bytes[off + 28] | (bytes[off + 29] << 8);
    const name = decodeAscii(bytes, off + 30, nameLen);
    const dataStart = off + 30 + nameLen + extraLen;

    let actualCompSize = compSize;
    if ((flags & 0x08) && actualCompSize === 0) {
      // Locate next local file header or central directory signature
      let scan = dataStart;
      while (scan + 4 <= bytes.length) {
        const s = readUint32BE(bytes, scan);
        if (s === 0x504b0708 || s === 0x504b0304 || s === 0x504b0102) break;
        scan++;
      }
      actualCompSize = Math.max(0, scan - dataStart);
    }

    const slice = bytes.subarray(dataStart, dataStart + actualCompSize);
    if (!name.endsWith("/") && actualCompSize > 0) {
      if (method === 0) entries.set(name, slice);
      else if (method === 8) entries.set(name, await inflateRawBytes(slice));
    }

    off = dataStart + actualCompSize;
    if (flags & 0x08 && off + 4 <= bytes.length && readUint32BE(bytes, off) === 0x504b0708) {
      off += 16;
    }
  }
  return entries;
}

function unescapeXml(s) {
  return String(s || "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function getTagText(block, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = re.exec(block);
  return m ? unescapeXml(m[1].trim()) : "";
}

function getTagAttr(attrs, name) {
  const re = new RegExp(`(?:^|\\s)${name}=["']([^"']+)["']`, "i");
  const m = re.exec(attrs || "");
  return m ? unescapeXml(m[1]) : "";
}

function findScoreParts(xml) {
  const parts = [];
  const re = /<score-part(?:\s+([^>]*))?>([\s\S]*?)<\/score-part>/gi;
  let m;
  while ((m = re.exec(xml)) !== null) {
    parts.push({
      id: getTagAttr(m[1] || "", "id"),
      name: getTagText(m[2], "part-name") || "",
      inst: getTagText(m[2], "instrument-name") || ""
    });
  }
  return parts;
}

function selectKeyboardPartId(xml, metaParts) {
  const kbScore = p => {
    const label = `${p.name} ${p.inst}`.toLowerCase();
    if (/piano|klavier|pianoforte|harpsichord|cembalo|clavecin|keyboard/.test(label)) return 3;
    if (/organ|celesta|synth/.test(label)) return 2;
    if (/voice|vocal|tenor|soprano|alto|bass|baritone|choir|violin|cello|flute/.test(label)) return -1;
    return 0;
  };
  const ranked = [...metaParts].sort((a, b) => kbScore(b) - kbScore(a));
  if (ranked.length > 0 && kbScore(ranked[0]) > 0) return ranked[0].id;
  // Fallback: prefer the part with the most <staff>2</staff> tags (Grand Staff)
  let bestId = ranked[0]?.id || "";
  let bestScore = -1;
  const partRe = /<part(?:\s+([^>]*))?>([\s\S]*?)<\/part>/gi;
  let m;
  while ((m = partRe.exec(xml)) !== null) {
    const id = getTagAttr(m[1] || "", "id");
    const staff2Count = (m[2].match(/<staff>\s*2\s*<\/staff>/gi) || []).length;
    const noteCount = (m[2].match(/<note(?=\s|\/?>)/gi) || []).length;
    const sc = staff2Count * 10 + noteCount;
    if (sc > bestScore) { bestScore = sc; bestId = id; }
  }
  return bestId;
}

function extractXmlTextFromMxlOrString(input) {
  if (typeof input === "string") return Promise.resolve(input);
  const bytes = input instanceof Uint8Array
    ? input
    : new Uint8Array(input instanceof ArrayBuffer ? input : input.buffer);
  if (!isZipBuffer(bytes)) {
    return Promise.resolve(new TextDecoder("utf-8").decode(bytes));
  }
  return extractMxlEntries(bytes).then(entries => {
    const decoder = new TextDecoder("utf-8");
    const containerBytes = entries.get("META-INF/container.xml");
    let rootFilePath = "";
    if (containerBytes) {
      const containerXml = decoder.decode(containerBytes);
      const m = /full-path=["']([^"']+)["']/i.exec(containerXml);
      if (m) rootFilePath = m[1];
    }
    if (rootFilePath && entries.has(rootFilePath)) {
      return decoder.decode(entries.get(rootFilePath));
    }
    for (const [name, data] of entries.entries()) {
      if (!name.startsWith("META-INF/") && /\.(musicxml|xml)$/i.test(name)) {
        return decoder.decode(data);
      }
    }
    throw new Error("Could not find a MusicXML score inside .mxl archive.");
  });
}

/**
 * Parse MusicXML (.musicxml / .xml text or .mxl ArrayBuffer/Uint8Array) into a Dhwani piece object.
 * Works identically in Node.js and modern browsers with zero external dependencies.
 */
export async function parseMusicXmlToPiece(input, meta = {}) {
  const xml = await extractXmlTextFromMxlOrString(input);
  if (!/<score-partwise(?=\s|>)/i.test(xml)) {
    throw new Error("Invalid MusicXML: only score-partwise MusicXML documents are supported.");
  }

  const workTitle = getTagText(xml, "work-title") || getTagText(xml, "movement-title");
  const creatorMatch = /<creator(?=\s|>)[^>]*\stype=["']composer["'][^>]*>([\s\S]*?)<\/creator>/i.exec(xml);
  const xmlComposer = creatorMatch ? unescapeXml(creatorMatch[1].trim()) : "";

  const metaParts = findScoreParts(xml);
  const targetPartId = meta.partId || selectKeyboardPartId(xml, metaParts);

  // Extract chosen <part> body
  let partBody = "";
  const partRe = /<part(?:\s+([^>]*))?>([\s\S]*?)<\/part>/gi;
  let pm;
  while ((pm = partRe.exec(xml)) !== null) {
    const id = getTagAttr(pm[1] || "", "id");
    if (!targetPartId || id === targetPartId) {
      partBody = pm[2];
      if (id === targetPartId) break;
    }
  }
  if (!partBody) {
    throw new Error("Could not locate a playable instrument part inside MusicXML file.");
  }

  let divisions = 1;
  let beatsPerBar = 4;
  let beatType = 4;
  let bpm = 0;
  let keyMeta = null;
  let curBeat = 0;
  const events = [];
  const openTies = new Map(); // `${midi}:${staff}` -> event ref

  // Process measures sequentially
  const measureRe = /<measure(?:\s[^>]*)?>([\s\S]*?)<\/measure>/gi;
  let mm;
  while ((mm = measureRe.exec(partBody)) !== null) {
    const mXml = mm[1];
    const measureStartBeat = curBeat;
    let lastNoteStartBeat = curBeat;
    let measureMaxBeat = curBeat;

    // Scan attributes, sound, direction, backup, forward, note tokens in document order
    const tokRe = /<(attributes|direction|sound|backup|forward|note)(?=\s|\/?>)([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/gi;
    let tm;
    while ((tm = tokRe.exec(mXml)) !== null) {
      const tag = tm[1].toLowerCase();
      const attrs = tm[2] || "";
      const body = tm[3] || "";

      if (tag === "attributes") {
        const divTxt = getTagText(body, "divisions");
        if (divTxt) divisions = Math.max(1, parseFloat(divTxt) || 1);
        const fifthsTxt = getTagText(body, "fifths");
        if (fifthsTxt !== "" && !keyMeta) {
          const modeTxt = getTagText(body, "mode") || "major";
          keyMeta = keyFromFifths(parseInt(fifthsTxt, 10), modeTxt);
        }
        const beatsTxt = getTagText(body, "beats");
        const btTxt = getTagText(body, "beat-type");
        if (beatsTxt && btTxt) {
          beatsPerBar = Math.max(1, parseInt(beatsTxt, 10) || 4);
          beatType = Math.max(1, parseInt(btTxt, 10) || 4);
        }
      } else if (tag === "sound") {
        const tempoAttr = getTagAttr(attrs, "tempo");
        if (tempoAttr && bpm === 0) {
          const tVal = Math.round(parseFloat(tempoAttr));
          if (tVal >= 40 && tVal <= 240) bpm = tVal;
        }
      } else if (tag === "direction") {
        const tempoAttrMatch = /<sound(?=\s)[^>]*\stempo=["']([^"']+)["']/i.exec(body);
        const perMin = getTagText(body, "per-minute");
        if (bpm === 0) {
          const rawT = tempoAttrMatch ? parseFloat(tempoAttrMatch[1]) : parseFloat(perMin);
          if (Number.isFinite(rawT) && rawT >= 40 && rawT <= 240) bpm = Math.round(rawT);
        }
      } else if (tag === "backup") {
        const dur = parseFloat(getTagText(body, "duration")) || 0;
        curBeat = Math.max(measureStartBeat, curBeat - dur / divisions);
      } else if (tag === "forward") {
        const dur = parseFloat(getTagText(body, "duration")) || 0;
        curBeat += dur / divisions;
        if (curBeat > measureMaxBeat) measureMaxBeat = curBeat;
      } else if (tag === "note") {
        if (/<grace(?=\s|\/?>)/i.test(body)) continue;
        const isChord = /<chord(?=\s|\/?>)/i.test(body);
        const isRest = /<rest(?=\s|\/?>)/i.test(body);
        const durDiv = parseFloat(getTagText(body, "duration")) || 0;
        const durBeats = durDiv / divisions;
        const onsetBeat = isChord ? lastNoteStartBeat : curBeat;

        if (!isRest) {
          const pitchBlock = /<pitch(?:\s[^>]*)?>([\s\S]*?)<\/pitch>/i.exec(body);
          if (pitchBlock) {
            const step = getTagText(pitchBlock[1], "step").toUpperCase();
            const alter = parseFloat(getTagText(pitchBlock[1], "alter")) || 0;
            const octave = parseInt(getTagText(pitchBlock[1], "octave"), 10);
            if (STEP_TO_PC[step] !== undefined && Number.isFinite(octave)) {
              const midi = Math.round((octave + 1) * 12 + STEP_TO_PC[step] + alter);
              const staffNum = parseInt(getTagText(body, "staff"), 10);
              const hand = staffNum === 2 ? "lh" : (staffNum === 1 ? "rh" : (midi < 60 ? "lh" : "rh"));
              const fTxt = getTagText(body, "fingering");
              const parsedF = parseInt(fTxt, 10);
              const f = (Number.isInteger(parsedF) && parsedF >= 1 && parsedF <= 5) ? parsedF : 0;

              const hasTieStop = /<tie(?=\s)[^>]*\stype=["']stop["']/i.test(body);
              const hasTieStart = /<tie(?=\s)[^>]*\stype=["']start["']/i.test(body);
              const tieKey = `${midi}:${hand}`;

              if (hasTieStop && openTies.has(tieKey)) {
                const prev = openTies.get(tieKey);
                prev.dur += Math.max(0.125, durBeats);
                if (!hasTieStart) openTies.delete(tieKey);
              } else {
                const ev = { beat: onsetBeat, dur: Math.max(0.125, durBeats || 0.5), midi, hand, f };
                events.push(ev);
                if (hasTieStart) openTies.set(tieKey, ev);
              }
            }
          }
        }

        if (!isChord) {
          lastNoteStartBeat = curBeat;
          curBeat += durBeats;
          if (curBeat > measureMaxBeat) measureMaxBeat = curBeat;
        }
      }
    }
    curBeat = Math.max(curBeat, measureMaxBeat);
  }

  // Multi-part scores (e.g. OpenScore Lieder) often place <sound tempo="..."> in Part 1 (Voice)
  if (bpm === 0) {
    const docTempoMatch = /<sound(?=\s)[^>]*\stempo=["']([^"']+)["']/i.exec(xml);
    const docPerMin = getTagText(xml, "per-minute");
    const rawT = docTempoMatch ? parseFloat(docTempoMatch[1]) : parseFloat(docPerMin);
    if (Number.isFinite(rawT) && rawT >= 40 && rawT <= 240) bpm = Math.round(rawT);
  }

  const timeSig = `${beatsPerBar}/${beatType}`;
  const cleanEvents = quantizeAndTrimEvents(events, {
    maxBars: meta.maxBars ?? 0,
    maxEvents: meta.maxEvents ?? 1000,
    beatsPerBar
  });
  if (cleanEvents.length === 0) {
    throw new Error("MusicXML file contained no playable piano notes.");
  }

  const inferredKey = keyMeta || inferKeyFromEvents(cleanEvents);
  const metrics = computePieceMetrics(cleanEvents, timeSig);
  const pieceName = meta.name || workTitle || prettyTitleFromFilename(meta.fileName || "Imported MusicXML");

  return {
    id: meta.id || slugifyId(pieceName, meta.idPrefix || "import"),
    name: pieceName,
    composer: meta.composer || xmlComposer || "Imported Score",
    group: meta.group || "My Imported Songs",
    level: meta.level || estimateLevelFromEvents(cleanEvents, bpm || 92),
    key: meta.key || inferredKey.key,
    root: meta.root !== undefined ? meta.root : inferredKey.root,
    scaleId: meta.scaleId || inferredKey.scaleId,
    bpm: meta.bpm || bpm || 92,
    timeSig: meta.timeSig || timeSig,
    source: meta.source || "My Imports",
    license: meta.license || "User Provided",
    sourceUrl: meta.sourceUrl || "",
    desc: meta.desc || `Imported from MusicXML score (${metrics.bars} bars, ${metrics.noteCount} notes).`,
    tip: meta.tip || "Keep both staves relaxed; review the Grand Staff view to read exact RH/LH voice separation.",
    imported: meta.imported !== undefined ? Boolean(meta.imported) : true,
    ...metrics,
    events: cleanEvents
  };
}

/**
 * Simple Krumhansl-style pitch-class histogram fallback when a MIDI/XML lacks a key signature.
 */
function inferKeyFromEvents(events) {
  const hist = Array(12).fill(0);
  for (const ev of events) {
    hist[((ev.midi % 12) + 12) % 12] += Math.max(0.25, ev.dur || 0.5);
  }
  const majProfile = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const minProfile = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  let best = { score: -Infinity, root: 0, mode: "major" };
  for (let r = 0; r < 12; r++) {
    let majScore = 0, minScore = 0;
    for (let i = 0; i < 12; i++) {
      majScore += hist[(r + i) % 12] * majProfile[i];
      minScore += hist[(r + i) % 12] * minProfile[i];
    }
    if (majScore > best.score) best = { score: majScore, root: r, mode: "major" };
    if (minScore > best.score) best = { score: minScore, root: r, mode: "minor" };
  }
  const useFlats = [1, 3, 5, 8, 10].includes(best.root);
  const label = (useFlats ? KEY_NAMES_FLAT : KEY_NAMES_SHARP)[best.root];
  return {
    root: best.root,
    scaleId: best.mode === "minor" ? "aeolian" : "ionian",
    key: `${label} ${best.mode === "minor" ? "Minor" : "Major"}`
  };
}

function estimateLevelFromEvents(events, bpm = 96) {
  const distinctBeats = new Set(events.map(e => Math.round((e.beat || 0) * 4) / 4));
  const dur = Math.max(1, events[events.length - 1].beat - events[0].beat);
  const onsetsPerSec = (distinctBeats.size / dur) * (bpm / 60);
  const notesPerOnset = events.length / Math.max(1, distinctBeats.size);
  const hasBlack = events.filter(e => [1, 3, 6, 8, 10].includes(e.midi % 12)).length / events.length;
  let score = 0;
  if (onsetsPerSec >= 4.2) score += 3;
  else if (onsetsPerSec >= 2.8) score += 2;
  else if (onsetsPerSec >= 1.8) score += 1;

  if (notesPerOnset >= 3.2) score += 2;
  else if (notesPerOnset >= 2.1) score += 1;

  if (hasBlack >= 0.34) score += 1.5;
  else if (hasBlack >= 0.18) score += 0.5;

  const rhSpan = (() => {
    const rh = events.filter(e => e.hand === "rh").map(e => e.midi);
    return rh.length ? Math.max(...rh) - Math.min(...rh) : 0;
  })();
  if (rhSpan >= 28) score += 0.5;

  if (score >= 4.5) return "Virtuoso";
  if (score >= 3.0) return "Advanced";
  if (score >= 1.5) return "Intermediate";
  return "Beginner";
}

/**
 * Convenience dispatcher that detects file extension / magic bytes and returns a parsed Dhwani piece.
 */
export async function parseScoreFileToPiece(fileName, arrayBuffer, meta = {}) {
  const lower = String(fileName || "").toLowerCase();
  const bytes = new Uint8Array(arrayBuffer);
  if (lower.endsWith(".mid") || lower.endsWith(".midi") || (bytes.length >= 4 && decodeAscii(bytes, 0, 4) === "MThd")) {
    return parseMidiToPiece(bytes, { fileName, ...meta });
  }
  if (lower.endsWith(".mxl") || lower.endsWith(".musicxml") || lower.endsWith(".xml") || isZipBuffer(bytes)) {
    return parseMusicXmlToPiece(bytes, { fileName, ...meta });
  }
  throw new Error("Unsupported score format. Choose a .mid, .midi, .musicxml, .xml, or .mxl file.");
}

/* ================= BROWSER PERSISTENCE (localStorage) ================= */

export function loadImportedPieces() {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(IMPORTED_SONGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(p => p && p.id && p.name && Array.isArray(p.events) && p.events.length > 0);
  } catch {
    return [];
  }
}

export function saveImportedPieces(list) {
  try {
    if (typeof localStorage === "undefined") return false;
    localStorage.setItem(IMPORTED_SONGS_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export function upsertImportedPiece(piece) {
  const list = loadImportedPieces();
  const next = list.filter(p => p.id !== piece.id);
  next.unshift(piece);
  const ok = saveImportedPieces(next);
  return { ok, list: next };
}

export function deleteImportedPiece(id) {
  const list = loadImportedPieces();
  const next = list.filter(p => p.id !== id);
  const ok = saveImportedPieces(next);
  return { ok, list: next };
}
