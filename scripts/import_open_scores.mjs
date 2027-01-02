#!/usr/bin/env node
/* =========================================================================
   DHWANI OPEN-SOURCE MULTI-LIBRARY SCORE CURATOR & IMPORTER
   Fetches authentic Public Domain / CC0 / open-licensed piano scores from:
     1. Mutopia Project  (mutopiaproject.org/ftp/.../*.mid)
     2. OpenScore Lieder (github.com/OpenScore/Lieder — CC0-1.0 .mxl)
     3. ASAP / MuseScore PD (github.com/fosfrancesco/asap-dataset — CC BY-NC-SA 4.0)
   Parses every score via Dhwani's own zero-dependency js/score-importer.js,
   writes compact per-piece files to data/scores/<id>.json, and updates
   data/pieces.json while preserving all 22 original inline pieces.
   ========================================================================= */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseMidiToPiece, parseMusicXmlToPiece, computePieceMetrics } from "../js/score-importer.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PIECES_PATH = path.join(ROOT, "data", "pieces.json");
const SCORES_DIR = path.join(ROOT, "data", "scores");

const UA = "DhwaniPianoStudio/1.0 (+https://github.com/raj4navneet/dhwani)";

async function fetchBuffer(url, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA }, signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return new Uint8Array(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

async function fetchText(url, timeoutMs = 15000) {
  const buf = await fetchBuffer(url, timeoutMs);
  return new TextDecoder("utf-8").decode(buf);
}

async function fetchJson(url, timeoutMs = 15000) {
  return JSON.parse(await fetchText(url, timeoutMs));
}

function stripTags(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function slugId(prefix, text) {
  const clean = String(text || "piece")
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 44);
  return `${prefix}_${clean || "score"}`;
}

function classifyGroup(composer, title, source) {
  if (source === "OpenScore") return "OpenScore Lieder Piano (CC0)";
  const c = composer.toLowerCase();
  const t = title.toLowerCase();
  if (/joplin|rag|syncopat|entertainer|maple leaf|cakewalk/.test(c + " " + t)) return "Ragtime, Folk & Hymns";
  if (/burgm|czerny|heller|kuhlau|clementi|hanon|study|etude.*100/.test(c + " " + t)) return "Beginner & Method Studies";
  if (/bach|handel|scarlatti|couperin|rameau|buxtehude|telemann|vivaldi|pachelbel/.test(c)) return "Baroque Keyboard";
  if (/mozart|beethoven|haydn|diabelli/.test(c)) return "Classical Masterworks";
  if (/chopin|schumann|schubert|liszt|brahms|satie|debussy|ravel|grieg|tchaik|tschaik|mendelssohn|scriabin|albeniz|granados|faure|field/.test(c)) {
    return "Romantic & Impressionist";
  }
  return "Classical Masterworks";
}

function prettifyComposer(raw) {
  const map = {
    BurgmullerJFF: "J. F. F. Burgmüller",
    SatieE: "Erik Satie",
    JoplinS: "Scott Joplin",
    SchumannR: "Robert Schumann",
    TchaikovskyPI: "P. I. Tchaikovsky",
    GriegE: "Edvard Grieg",
    BachJS: "J. S. Bach",
    ChopinFF: "Frédéric Chopin",
    BeethovenLv: "Ludwig van Beethoven",
    MozartWA: "W. A. Mozart",
    HandelGF: "G. F. Handel",
    ScarlattiD: "Domenico Scarlatti",
    HaydnFJ: "Joseph Haydn",
    Bach: "J. S. Bach",
    Mozart: "W. A. Mozart",
    Haydn: "Joseph Haydn",
    Beethoven: "Ludwig van Beethoven",
    Chopin: "Frédéric Chopin",
    Schubert: "Franz Schubert",
    Schumann: "Robert Schumann",
    Debussy: "Claude Debussy",
    Liszt: "Franz Liszt",
    Brahms: "Johannes Brahms",
    Ravel: "Maurice Ravel",
    Scriabin: "Alexander Scriabin",
    Balakirev: "Mily Balakirev",
    Glinka: "Mikhail Glinka"
  };
  if (map[raw]) return map[raw];
  const s = String(raw || "").replace(/\s*\([^)]*\)\s*/g, "").trim();
  if (s.includes(",")) {
    const [last, first] = s.split(",").map(x => x.trim());
    return `${first} ${last}`.trim();
  }
  return s || "Unknown Composer";
}

function prettifyAsapTitle(rawTitle) {
  return String(rawTitle || "")
    .replace(/_/g, " ")
    .replace(/\bbwv\b/gi, "BWV")
    .replace(/\bop\.?\s*/gi, "Op. ")
    .replace(/\bd\.?\s*(\d+)/gi, "D. $1")
    .replace(/\s+/g, " ")
    .trim();
}

/* ==================== 1. MUTOPIA PROJECT SCRAPER ==================== */

async function collectMutopiaCandidates() {
  const composers = [
    { key: "BurgmullerJFF", limit: 14, pages: [0, 10] },
    { key: "SatieE",        limit: 5,  pages: [0] },
    { key: "JoplinS",       limit: 7,  pages: [0] },
    { key: "SchumannR",     limit: 8,  pages: [0] },
    { key: "GriegE",        limit: 7,  pages: [0] },
    { key: "TchaikovskyPI", limit: 6,  pages: [0] },
    { key: "HandelGF",      limit: 6,  pages: [0] },
    { key: "ScarlattiD",    limit: 4,  pages: [0] },
    { key: "BachJS",        limit: 5,  pages: [0] },
    { key: "MozartWA",      limit: 4,  pages: [0] },
    { key: "ChopinFF",      limit: 6,  pages: [0] },
    { key: "BeethovenLv",   limit: 4,  pages: [0] }
  ];

  const collected = [];
  const seenUrl = new Set();

  for (const cfg of composers) {
    let added = 0;
    for (const startat of cfg.pages) {
      if (added >= cfg.limit) break;
      const pageUrl = `https://www.mutopiaproject.org/cgibin/make-table.cgi?Composer=${cfg.key}&Instrument=Piano&startat=${startat}`;
      try {
        const html = await fetchText(pageUrl, 12000);
        // Each Mutopia result sits inside <table class="table-bordered result-table"> ... </table>
        const tables = html.split(/<table\b[^>]*class=["']?[^"']*result-table/i).slice(1);
        for (const blk of tables) {
          if (added >= cfg.limit) break;
          const midMatch = /href=["'](https:\/\/www\.mutopiaproject\.org\/ftp\/[^"']+\.mid)["']/i.exec(blk);
          if (!midMatch) continue;
          const midUrl = midMatch[1];
          if (seenUrl.has(midUrl)) continue;
          seenUrl.add(midUrl);

          // Extract title & opus from the first row cells
          const cells = [...blk.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m => stripTags(m[1]));
          const baseTitle = (cells[0] || path.basename(midUrl, ".mid")).trim();
          const opusRaw = (cells[2] || "").replace(/\.$/, "").trim();
          const rawTitle = (opusRaw && opusRaw.length <= 28 && !baseTitle.toLowerCase().includes(opusRaw.toLowerCase()))
            ? `${baseTitle} (${opusRaw})`
            : baseTitle;
          const rawLicense = cells.find(c => /Public Domain|Creative Commons|CC0|CC BY/i.test(c)) || "Public Domain / Creative Commons";
          const license = /Public Domain/i.test(rawLicense)
            ? "Public Domain"
            : /Attribution-ShareAlike/i.test(rawLicense)
              ? "CC BY-SA"
              : /Attribution/i.test(rawLicense)
                ? "CC BY"
                : rawLicense.slice(0, 40);

          const composerName = prettifyComposer(cfg.key);
          const cleanTitle = rawTitle.replace(/\s+/g, " ").trim().slice(0, 76);
          if (/duet|4 hands|four hands|violin|cello|flute|voice|choir|organ|harpsichord.*concert/i.test(cleanTitle)) continue;

          collected.push({
            composer: composerName,
            title: cleanTitle,
            url: midUrl,
            format: "mid",
            source: "Mutopia",
            license,
            sourceUrl: midUrl.replace(/\/[^/]+\.mid$/, "/"),
            group: classifyGroup(composerName, cleanTitle, "Mutopia")
          });
          added++;
        }
      } catch (err) {
        console.warn(`  ! Mutopia ${cfg.key} page ${startat} skipped: ${err.message}`);
      }
    }
    console.log(`Mutopia ${cfg.key}: queued ${added}`);
  }
  return collected;
}

/* ==================== 2. OPENSCORE LIEDER (CC0-1.0) ==================== */

async function collectOpenScoreCandidates() {
  const dirs = [
    { path: "scores/Schubert,_Franz/Winterreise,_D.911", composer: "Franz Schubert", pick: 4 },
    { path: "scores/Schubert,_Franz/Die_schöne_Müllerin,_D.795", composer: "Franz Schubert", pick: 3 },
    { path: "scores/Schumann,_Robert/Dichterliebe,_Op.48", composer: "Robert Schumann", pick: 3 },
    { path: "scores/Schumann,_Clara", composer: "Clara Schumann", pick: 2 },
    { path: "scores/Brahms,_Johannes", composer: "Johannes Brahms", pick: 2 },
    { path: "scores/Beach,_Amy", composer: "Amy Beach", pick: 1 },
    { path: "scores/Bonis,_Mel", composer: "Mel Bonis", pick: 1 }
  ];

  const collected = [];
  const encodePath = p => p.split("/").map(encodeURIComponent).join("/");

  async function walkForMxl(repoPath, composer, maxPick, out) {
    if (out.length >= maxPick) return;
    try {
      const apiUrl = `https://api.github.com/repos/OpenScore/Lieder/contents/${encodePath(repoPath)}`;
      const entries = await fetchJson(apiUrl, 12000);
      if (!Array.isArray(entries)) return;
      const mxl = entries.find(e => e.type === "file" && e.name.endsWith(".mxl"));
      if (mxl) {
        const folderName = path.basename(repoPath).replace(/^\d+_/, "").replace(/_/g, " ").trim();
        out.push({
          composer,
          title: `${folderName} (Piano Accomp.)`,
          url: mxl.download_url,
          format: "mxl",
          source: "OpenScore",
          license: "CC0-1.0",
          sourceUrl: `https://github.com/OpenScore/Lieder/tree/main/${encodePath(repoPath)}`,
          group: "OpenScore Lieder Piano (CC0)"
        });
        return;
      }
      for (const sub of entries) {
        if (out.length >= maxPick) break;
        if (sub.type === "dir") {
          await walkForMxl(sub.path, composer, maxPick, out);
        }
      }
    } catch (err) {
      console.warn(`  ! OpenScore ${repoPath} skipped: ${err.message}`);
    }
  }

  for (const d of dirs) {
    const bucket = [];
    await walkForMxl(d.path, d.composer, d.pick, bucket);
    console.log(`OpenScore ${d.composer}: queued ${bucket.length}`);
    collected.push(...bucket);
  }
  return collected;
}

/* ==================== 3. ASAP / MUSESCORE PUBLIC DOMAIN ==================== */

async function collectAsapCandidates() {
  const csvText = await fetchText("https://raw.githubusercontent.com/fosfrancesco/asap-dataset/master/metadata.csv", 15000);
  const lines = csvText.trim().split(/\r?\n/);
  const seen = new Set();
  const byComp = new Map();

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",");
    if (cols.length < 5) continue;
    const [composer, title, folder, xmlScore, midiScore] = cols;
    const dedupeKey = `${composer}:${title}`.toLowerCase().trim();
    if (!folder || seen.has(folder) || seen.has(dedupeKey) || composer === "Prokofiev") continue;
    seen.add(folder);
    seen.add(dedupeKey);
    if (!byComp.has(composer)) byComp.set(composer, []);
    byComp.get(composer).push({ composer, title, folder, xmlScore, midiScore });
  }

  const quotas = [
    ["Bach", 7],
    ["Mozart", 4],
    ["Haydn", 4],
    ["Beethoven", 6],
    ["Chopin", 7],
    ["Schubert", 4],
    ["Schumann", 3],
    ["Debussy", 2],
    ["Brahms", 1],
    ["Liszt", 2],
    ["Ravel", 2],
    ["Scriabin", 1]
  ];

  const collected = [];
  for (const [comp, maxCount] of quotas) {
    const pool = byComp.get(comp) || [];
    // Prefer iconic shorter works first
    const ranked = [...pool].sort((a, b) => {
      const score = x => {
        let s = 0;
        if (/prelude|moment|impromptu|arabeske|pavane|sonatas_11-3|sonatas_12-|bwv_846|bwv_847|bwv_854|bwv_856|bwv_870|berceuse|mazurka|waltz|nocturne|six_pieces/i.test(x.title)) s += 5;
        if (/fugue_bwv_846|fugue_bwv_848|ballades_|etudes_/i.test(x.title)) s += 2;
        return -s;
      };
      return score(a) - score(b);
    });

    const chosen = ranked.slice(0, maxCount);
    for (const item of chosen) {
      const cleanComp = prettifyComposer(comp);
      const cleanTitle = prettifyAsapTitle(item.title);
      const xmlUrl = item.xmlScore ? `https://raw.githubusercontent.com/fosfrancesco/asap-dataset/master/${item.xmlScore}` : "";
      const midUrl = item.midiScore ? `https://raw.githubusercontent.com/fosfrancesco/asap-dataset/master/${item.midiScore}` : "";
      collected.push({
        composer: cleanComp,
        title: cleanTitle,
        url: xmlUrl || midUrl,
        fallbackMidUrl: midUrl,
        format: xmlUrl ? "musicxml" : "mid",
        source: "MuseScore PD",
        license: "CC BY-NC-SA 4.0 (ASAP)",
        sourceUrl: `https://github.com/fosfrancesco/asap-dataset/tree/master/${item.folder}`,
        group: classifyGroup(cleanComp, cleanTitle, "MuseScore PD")
      });
    }
    console.log(`ASAP / MuseScore PD ${comp}: queued ${chosen.length}`);
  }
  return collected;
}

/* ==================== MAIN PIPELINE ==================== */

async function run() {
  fs.mkdirSync(SCORES_DIR, { recursive: true });

  const existingAll = JSON.parse(fs.readFileSync(PIECES_PATH, "utf8"));
  // Preserve ONLY the original 22 inline ROLI/curated pieces as our bedrock
  const originalInline = existingAll.filter(p => !p.scoreUrl && Array.isArray(p.events) && p.events.length > 0).map(p => {
    const metrics = computePieceMetrics(p.events, p.timeSig);
    return {
      ...p,
      source: p.source || "ROLI Classics",
      license: p.license || "Public Domain / Curated",
      sourceUrl: p.sourceUrl || "",
      minMidi: metrics.minMidi,
      maxMidi: metrics.maxMidi,
      fits49Key: metrics.fits49Key,
      bars: metrics.bars,
      noteCount: metrics.noteCount,
      holdCount: metrics.holdCount
    };
  });

  console.log(`Preserving ${originalInline.length} original inline pieces.`);

  const [mutopia, openscore, asap] = await Promise.all([
    collectMutopiaCandidates(),
    collectOpenScoreCandidates(),
    collectAsapCandidates()
  ]);
  const allCandidates = [...mutopia, ...openscore, ...asap];
  console.log(`\nTotal candidates queued: ${allCandidates.length} (Mutopia=${mutopia.length}, OpenScore=${openscore.length}, ASAP/MuseScore PD=${asap.length})\n`);

  const usedIds = new Set(originalInline.map(p => p.id));
  const importedMeta = [];

  // Process with gentle concurrency (4 workers)
  const queue = [...allCandidates];
  let successCount = 0;
  let failCount = 0;

  async function worker() {
    while (queue.length > 0) {
      const c = queue.shift();
      const prefix = c.source === "Mutopia" ? "mut" : c.source === "OpenScore" ? "os" : "ms";
      let id = slugId(prefix, `${c.composer}_${c.title}`);
      let suffix = 2;
      while (usedIds.has(id)) {
        id = `${slugId(prefix, `${c.composer}_${c.title}`)}_${suffix++}`;
      }

      try {
        let piece;
        if (c.format === "mxl" || c.format === "musicxml") {
          try {
            const buf = await fetchBuffer(c.url, 18000);
            piece = await parseMusicXmlToPiece(buf, {
              id,
              name: c.title,
              composer: c.composer,
              group: c.group,
              source: c.source,
              license: c.license,
              sourceUrl: c.sourceUrl,
              imported: false,
              maxBars: 32,
              maxEvents: 380
            });
          } catch (xmlErr) {
            if (c.fallbackMidUrl) {
              const midBuf = await fetchBuffer(c.fallbackMidUrl, 15000);
              piece = parseMidiToPiece(midBuf, {
                id,
                name: c.title,
                composer: c.composer,
                group: c.group,
                source: c.source,
                license: c.license,
                sourceUrl: c.sourceUrl,
                imported: false,
                maxBars: 32,
                maxEvents: 380
              });
            } else {
              throw xmlErr;
            }
          }
        } else {
          const midBuf = await fetchBuffer(c.url, 15000);
          piece = parseMidiToPiece(midBuf, {
            id,
            name: c.title,
            composer: c.composer,
            group: c.group,
            source: c.source,
            license: c.license,
            sourceUrl: c.sourceUrl,
            imported: false,
            maxBars: 32,
            maxEvents: 380
          });
        }

        if (!piece || !Array.isArray(piece.events) || piece.events.length < 16) {
          throw new Error(`Too few notes (${piece?.events?.length || 0})`);
        }

        // Write compact score JSON file for lazy loading
        const scorePayload = { id, events: piece.events };
        fs.writeFileSync(path.join(SCORES_DIR, `${id}.json`), JSON.stringify(scorePayload));

        // Build lightweight metadata record for data/pieces.json
        const { events: _ev, imported: _imp, ...metaOnly } = piece;
        metaOnly.scoreUrl = `./data/scores/${id}.json`;
        metaOnly.desc = `${c.source} (${c.license}) — ${piece.bars}-bar playable study excerpt (${piece.noteCount} notes, ${piece.fits49Key ? "49-Key Ready" : "Full 88-Key Concert Range"}).`;
        metaOnly.wiki = c.composer.replace(/\s+/g, "_");
        usedIds.add(id);
        importedMeta.push(metaOnly);
        successCount++;
        console.log(`  ✓ [${c.source}] ${piece.name} — ${piece.composer} (${piece.events.length} ev, ${piece.bars} bars, ${piece.level}, ${piece.fits49Key ? "49-key" : "88-key"})`);
      } catch (err) {
        failCount++;
        console.warn(`  ✗ [${c.source}] ${c.composer} — ${c.title}: ${err.message}`);
      }
    }
  }

  await Promise.all([worker(), worker(), worker(), worker()]);

  // Sort imported pieces nicely by group then level then composer then name
  const lvlRank = { Beginner: 0, "Beginner–Intermediate": 1, Intermediate: 2, Advanced: 3, Virtuoso: 4 };
  importedMeta.sort((a, b) => {
    const g = a.group.localeCompare(b.group);
    if (g !== 0) return g;
    const l = (lvlRank[a.level] ?? 9) - (lvlRank[b.level] ?? 9);
    if (l !== 0) return l;
    const comp = a.composer.localeCompare(b.composer);
    if (comp !== 0) return comp;
    return a.name.localeCompare(b.name);
  });

  const merged = [...originalInline, ...importedMeta];
  fs.writeFileSync(PIECES_PATH, JSON.stringify(merged, null, 2) + "\n");

  const stats = {
    total: merged.length,
    inline: originalInline.length,
    imported: successCount,
    failed: failCount,
    bySource: {},
    byLevel: {},
    fits49: merged.filter(p => p.fits49Key).length,
    piecesJsonBytes: fs.statSync(PIECES_PATH).size
  };
  for (const p of merged) {
    stats.bySource[p.source] = (stats.bySource[p.source] || 0) + 1;
    stats.byLevel[p.level] = (stats.byLevel[p.level] || 0) + 1;
  }
  console.log("\n=== OPEN SCORE IMPORT COMPLETE ===");
  console.log(JSON.stringify(stats, null, 2));
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
