/**
 * Dhwani Live Open-Library Search & One-Click Auto-Importer (zero dependencies)
 *
 * Searches across open music libraries directly from the browser (CORS-enabled):
 *   - OpenScore Lieder (CC0-1.0, 1,356 scores via corpus_conversion.json)
 *   - ASAP / MuseScore Public Domain (CC BY-NC-SA 4.0, ~222 classical piano scores via metadata.csv)
 *   - BitMidi (113,000+ community MIDIs via live JSON search API)
 *
 * And when running via the optional local Dhwani Studio Server (scripts/dhwani_server.mjs),
 * automatically unlocks:
 *   - Mutopia Project live Piano search & CORS-free MIDI fetching
 *   - Downloads Inbox watcher (account-gated portal handoff for MuseScore / Musopen / Musicnotes)
 *   - Hybrid local disk persistence (data/scores/user/) beyond browser localStorage quotas
 */

import { parseScoreFileToPiece } from "./score-importer.js";

const OPENSCORE_CORPUS_URL = "https://raw.githubusercontent.com/OpenScore/Lieder/main/data/corpus_conversion.json";
const ASAP_CSV_URL = "https://raw.githubusercontent.com/fosfrancesco/asap-dataset/master/metadata.csv";
const BITMIDI_SEARCH_URL = "https://bitmidi.com/api/midi/search";

const COMPOSER_MAP = {
  Bach: "J. S. Bach",
  Balakirev: "Mily Balakirev",
  Beethoven: "Ludwig van Beethoven",
  Brahms: "Johannes Brahms",
  Chopin: "Frédéric Chopin",
  Debussy: "Claude Debussy",
  Glinka: "Mikhail Glinka",
  Haydn: "Joseph Haydn",
  Liszt: "Franz Liszt",
  Mozart: "W. A. Mozart",
  Rachmaninoff: "Sergei Rachmaninoff",
  Ravel: "Maurice Ravel",
  Schubert: "Franz Schubert",
  Schumann: "Robert Schumann",
  Scriabin: "Alexander Scriabin"
};

let cachedOpenScore = null;
let inflightOpenScore = null;
let cachedAsap = null;
let inflightAsap = null;
let cachedRouterInfo = null;
let inflightRouterInfo = null;

function slugify(str) {
  return String(str || "score")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 56) || "score";
}

function encodePathSegments(relPath) {
  return String(relPath || "")
    .split("/")
    .map(seg => encodeURIComponent(seg))
    .join("/");
}

function formatOpenScoreComposer(folderSeg) {
  const clean = String(folderSeg || "").replace(/_/g, " ").trim();
  if (!clean) return "OpenScore Archive";
  const parts = clean.split(",");
  if (parts.length >= 2) {
    const last = parts[0].trim();
    const first = parts.slice(1).join(",").trim();
    return `${first} ${last}`.replace(/\s+/g, " ").trim();
  }
  return clean;
}

function cleanSegmentLabel(seg) {
  return String(seg || "")
    .replace(/^\d+[a-z]?_+/i, "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parse OpenScore/Lieder data/corpus_conversion.json into searchable catalog entries.
 */
export function parseOpenScoreCorpusEntries(jsonArray) {
  if (!Array.isArray(jsonArray)) return [];
  const results = [];
  const seen = new Set();

  for (const row of jsonArray) {
    const outPath = String(row?.out || "").replace(/^\.\.\//, "").trim();
    if (!outPath || !outPath.endsWith(".mxl")) continue;
    if (seen.has(outPath)) continue;
    seen.add(outPath);

    const segs = outPath.split("/");
    // Expected: scores/<Composer>/<Set>/<Title>/<file>.mxl
    const scoresIdx = segs.indexOf("scores");
    const composerSeg = scoresIdx >= 0 ? (segs[scoresIdx + 1] || "") : (segs[0] || "");
    const setSeg = scoresIdx >= 0 ? (segs[scoresIdx + 2] || "") : "";
    const titleSeg = scoresIdx >= 0 ? (segs[scoresIdx + 3] || "") : (segs[segs.length - 2] || "");
    const fileName = segs[segs.length - 1] || "score.mxl";

    const composer = formatOpenScoreComposer(composerSeg);
    const setName = (setSeg && setSeg !== "_") ? cleanSegmentLabel(setSeg) : "";
    const baseTitle = cleanSegmentLabel(titleSeg) || fileName.replace(/\.mxl$/i, "");
    const name = setName && !baseTitle.toLowerCase().includes(setName.toLowerCase().slice(0, 10))
      ? `${baseTitle} (${setName})`
      : baseTitle;

    const dirRel = segs.slice(0, -1).join("/");
    const encOut = encodePathSegments(outPath);
    const encDir = encodePathSegments(dirRel);

    results.push({
      id: `os_${slugify(`${composer}_${baseTitle}`)}`,
      name: name.slice(0, 88),
      composer,
      set: setName,
      source: "OpenScore",
      license: "CC0-1.0",
      format: "mxl",
      fileName,
      downloadUrl: `https://raw.githubusercontent.com/OpenScore/Lieder/main/${encOut}`,
      sourceUrl: `https://github.com/OpenScore/Lieder/tree/main/${encDir}`,
      viaRouter: false
    });
  }
  return results;
}

/**
 * Parse fosfrancesco/asap-dataset metadata.csv into searchable classical piano entries.
 */
export function parseAsapCsvEntries(csvText) {
  const lines = String(csvText || "").trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const results = [];
  const seen = new Set();

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",");
    if (cols.length < 5) continue;
    const rawComp = (cols[0] || "").trim();
    const rawTitle = (cols[1] || "").trim();
    const folder = (cols[2] || "").trim();
    const xmlScore = (cols[3] || "").trim();
    const midiScore = (cols[4] || "").trim();

    if (!folder || rawComp === "Prokofiev") continue;
    const dedupeKey = `${rawComp}:${rawTitle}`.toLowerCase();
    if (seen.has(folder) || seen.has(dedupeKey)) continue;
    seen.add(folder);
    seen.add(dedupeKey);

    const composer = COMPOSER_MAP[rawComp] || rawComp;
    const title = rawTitle.replace(/_/g, " ").replace(/\s+/g, " ").trim();
    const primaryPath = xmlScore || midiScore;
    if (!primaryPath) continue;
    const fileName = primaryPath.split("/").pop() || "score.musicxml";

    results.push({
      id: `ms_${slugify(`${rawComp}_${title}`)}`,
      name: title.slice(0, 88),
      composer,
      set: "",
      source: "MuseScore PD",
      license: "CC BY-NC-SA 4.0 (ASAP)",
      format: xmlScore ? "musicxml" : "mid",
      fileName,
      downloadUrl: `https://raw.githubusercontent.com/fosfrancesco/asap-dataset/master/${encodePathSegments(primaryPath)}`,
      fallbackDownloadUrl: (xmlScore && midiScore)
        ? `https://raw.githubusercontent.com/fosfrancesco/asap-dataset/master/${encodePathSegments(midiScore)}`
        : "",
      sourceUrl: `https://github.com/fosfrancesco/asap-dataset/tree/master/${encodePathSegments(folder)}`,
      viaRouter: false
    });
  }
  return results;
}

/**
 * Parse BitMidi JSON search response into Dhwani online-search items.
 */
export function parseBitMidiResults(apiJson, limit = 15) {
  const rawList = apiJson?.result?.results;
  if (!Array.isArray(rawList)) return [];
  const results = [];

  for (const r of rawList) {
    if (results.length >= limit) break;
    if (!r || !r.downloadUrl) continue;
    const cleanName = String(r.name || r.slug || `MIDI ${r.id}`)
      .replace(/\.(mid|midi)$/i, "")
      .replace(/_/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const downloadUrl = r.downloadUrl.startsWith("http")
      ? r.downloadUrl
      : `https://bitmidi.com${r.downloadUrl.startsWith("/") ? "" : "/"}${r.downloadUrl}`;
    const sourceUrl = r.url
      ? (r.url.startsWith("http") ? r.url : `https://bitmidi.com${r.url.startsWith("/") ? "" : "/"}${r.url}`)
      : "https://bitmidi.com/";

    results.push({
      id: `bitmidi_${r.id}`,
      name: cleanName.slice(0, 88),
      composer: "BitMidi Community",
      set: r.plays ? `${Number(r.plays).toLocaleString()} plays` : "",
      source: "BitMidi",
      license: "Community MIDI",
      format: "mid",
      fileName: `${r.slug || `bitmidi_${r.id}`}.mid`,
      downloadUrl,
      sourceUrl,
      plays: Number(r.plays) || 0,
      viaRouter: false
    });
  }
  return results;
}

/**
 * Tokenized multi-word search & ranking over an in-memory remote catalog index.
 */
export function matchOnlineCatalog(entries, query, limit = 18) {
  const q = String(query || "").trim().toLowerCase();
  if (q.length < 2 || !Array.isArray(entries)) return [];
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];

  const scored = [];
  for (const item of entries) {
    const nameL = (item.name || "").toLowerCase();
    const compL = (item.composer || "").toLowerCase();
    const setL = (item.set || "").toLowerCase();
    const hay = `${nameL} ${compL} ${setL} ${(item.source || "").toLowerCase()}`;
    let ok = true;
    for (const tok of tokens) {
      if (!hay.includes(tok)) { ok = false; break; }
    }
    if (!ok) continue;

    let score = 0;
    if (nameL === q) score += 100;
    else if (nameL.startsWith(q)) score += 60;
    else if (nameL.includes(q)) score += 35;
    if (compL.includes(q)) score += 25;
    for (const tok of tokens) {
      if (nameL.startsWith(tok)) score += 12;
      else if (nameL.includes(tok)) score += 6;
      if (compL.includes(tok)) score += 5;
    }
    scored.push({ item, score });
  }

  scored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
  return scored.slice(0, limit).map(x => x.item);
}

/**
 * Check if an online search result is already bundled or imported in Dhwani's local library.
 */
export function findExistingLibraryPiece(result, pieces) {
  if (!result || !Array.isArray(pieces)) return null;
  const normUrl = u => String(u || "").trim().replace(/\/+$/, "").toLowerCase();
  const rUrl = normUrl(result.sourceUrl);
  const rName = String(result.name || "").trim().toLowerCase();
  const rComp = String(result.composer || "").trim().toLowerCase();

  for (const p of pieces) {
    if (!p) continue;
    if (p.id === result.id) return p;
    if (rUrl && p.sourceUrl && normUrl(p.sourceUrl) === rUrl) return p;
    if (result.viaInbox && p.inboxFileName && p.inboxFileName === result.fileName) return p;
    // Distinct URLs from community archives (e.g. multiple arrangements of the same song on FreeMidi/BitMidi) stay separate
    if (rUrl && p.sourceUrl && normUrl(p.sourceUrl) !== rUrl) continue;
    if (rName && p.name && p.name.trim().toLowerCase() === rName) {
      if (!rComp || rComp === "bitmidi community" || rComp === "freemidi archive" || rComp === "downloads inbox" || (p.composer || "").trim().toLowerCase() === rComp) {
        return p;
      }
    }
  }
  return null;
}

/**
 * Detect whether a user-entered search string or pasted URL targets a freemidi.org song, getter, or artist page.
 */
export function isFreeMidiUrl(text) {
  const s = String(text || "").trim();
  if (!s) return false;
  return /^(?:https?:\/\/)?(?:www\.)?freemidi\.org\/(?:download3?-\d+|getter-\d+|artist-\d+)/i.test(s);
}

/**
 * Resolve a freemidi.org song or artist URL via the local Dhwani Studio Router.
 */
export async function resolveFreeMidiUrl(rawUrl, { signal, routerConnected = getCachedRouterInfo().connected } = {}) {
  const clean = String(rawUrl || "").trim();
  if (!isFreeMidiUrl(clean)) {
    throw new Error("Paste a valid freemidi.org song (download3-...) or artist (artist-...) URL.");
  }
  if (!routerConnected) {
    throw new Error("Start Dhwani's local router ('node scripts/dhwani_server.mjs') to import directly from freemidi.org (freemidi.org blocks direct browser CORS and requires a session handshake).");
  }
  const normalized = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
  const res = await fetch(`./api/online/resolve?url=${encodeURIComponent(normalized)}`, { signal, cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `FreeMidi resolve failed (HTTP ${res.status})`);
  }
  return {
    type: data.type || "song",
    artist: data.artist || "",
    items: Array.isArray(data.items) ? data.items : []
  };
}

/**
 * Build pre-filled deep search links for external & account-gated portals (FreeMidi, MuseScore, Musopen, etc.).
 */
export function buildPortalSearchLinks(query) {
  const q = String(query || "").trim();
  const enc = encodeURIComponent(q);
  return [
    {
      label: q ? `Search "${q}" on FreeMidi.org` : "FreeMidi.org Archive",
      url: q ? `https://freemidi.org/search?q=${enc}` : "https://freemidi.org/",
      note: "100k+ Pop, Rock, Classical & Anime MIDIs — copy any song URL to import straight into Dhwani"
    },
    {
      label: q ? `Search "${q}" on MuseScore` : "MuseScore Piano",
      url: q
        ? `https://musescore.com/sheetmusic?text=${enc}&instrumentation=114`
        : "https://musescore.com/sheetmusic?instrumentation=114",
      note: "Account / Pro+ for pop & copyrighted scores"
    },
    {
      label: q ? `Search "${q}" on Musopen` : "Musopen Sheet Music",
      url: q ? `https://musopen.org/music/?q=${enc}` : "https://musopen.org/music/",
      note: "Free account / public domain"
    },
    {
      label: q ? `Search "${q}" on Mutopia` : "Mutopia Project",
      url: q
        ? `https://www.mutopiaproject.org/cgibin/make-table.cgi?searchingfor=${enc}&Instrument=Piano`
        : "https://www.mutopiaproject.org/browse.html",
      note: "Public Domain & CC"
    },
    {
      label: "OpenScore (CC0)",
      url: "https://fourscoreandmore.org/openscore/",
      note: "CC0-1.0"
    }
  ];
}

/* ================= RUNTIME ROUTER & NETWORK HELPERS ================= */

export async function detectLocalRouter({ force = false } = {}) {
  if (!force && cachedRouterInfo) return cachedRouterInfo;
  if (!force && inflightRouterInfo) return inflightRouterInfo;

  const fallback = { connected: false, capabilities: [], inboxDir: "", inboxCount: 0 };
  inflightRouterInfo = (async () => {
    try {
      const res = await fetch("./api/health", {
        cache: "no-store",
        signal: AbortSignal.timeout(2000)
      });
      if (!res.ok) return fallback;
      const ct = res.headers.get("content-type") || "";
      if (!ct.includes("application/json")) return fallback;
      const data = await res.json();
      if (data && data.ok && data.server === "dhwani-studio-router") {
        return {
          connected: true,
          capabilities: Array.isArray(data.capabilities) ? data.capabilities : [],
          inboxDir: data.inboxDir || "",
          inboxCount: Number(data.inboxCount) || 0
        };
      }
      return fallback;
    } catch {
      return fallback;
    } finally {
      inflightRouterInfo = null;
    }
  })();

  cachedRouterInfo = await inflightRouterInfo;
  return cachedRouterInfo;
}

export function getCachedRouterInfo() {
  return cachedRouterInfo || { connected: false, capabilities: [], inboxDir: "", inboxCount: 0 };
}

export async function loadRouterUserSongs() {
  const info = await detectLocalRouter();
  if (!info.connected) return [];
  try {
    const res = await fetch("./api/user-songs", { cache: "no-store", signal: AbortSignal.timeout(4000) });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.pieces) ? data.pieces : [];
  } catch {
    return [];
  }
}

export async function saveRouterUserSong(piece) {
  const info = getCachedRouterInfo();
  if (!info.connected) return { ok: false, skipped: true };
  try {
    const res = await fetch("./api/user-songs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(piece)
    });
    return { ok: res.ok };
  } catch {
    return { ok: false };
  }
}

export async function deleteRouterUserSong(id) {
  const info = getCachedRouterInfo();
  if (!info.connected) return { ok: false, skipped: true };
  try {
    const res = await fetch(`./api/user-songs?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    return { ok: res.ok };
  } catch {
    return { ok: false };
  }
}

export async function fetchDownloadsInbox() {
  const info = getCachedRouterInfo();
  if (!info.connected) return { connected: false, inboxDir: "", items: [] };
  try {
    const res = await fetch("./api/inbox/list", { cache: "no-store", signal: AbortSignal.timeout(4000) });
    if (!res.ok) return { connected: true, inboxDir: info.inboxDir, items: [] };
    const data = await res.json();
    const rawItems = Array.isArray(data?.items) ? data.items : [];
    const items = rawItems.map(f => {
      const cleanName = f.fileName
        .replace(/\.(mid|midi|musicxml|xml|mxl)$/i, "")
        .replace(/[_-]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      return {
        id: `inbox_${slugify(f.fileName)}`,
        name: cleanName || f.fileName,
        composer: "Downloads Inbox",
        set: `${Math.max(1, Math.round((f.sizeBytes || 0) / 1024))} KB`,
        source: "Downloads Inbox",
        license: "User Downloaded",
        format: f.format || "mid",
        fileName: f.fileName,
        downloadUrl: `./api/inbox/file?name=${encodeURIComponent(f.fileName)}`,
        sourceUrl: "",
        mtimeMs: f.mtimeMs || 0,
        viaInbox: true,
        viaRouter: true
      };
    });
    return { connected: true, inboxDir: data?.inboxDir || info.inboxDir, items };
  } catch {
    return { connected: true, inboxDir: info.inboxDir, items: [] };
  }
}

async function getOpenScoreCatalog(signal) {
  if (cachedOpenScore) return cachedOpenScore;
  if (!inflightOpenScore) {
    inflightOpenScore = fetch(OPENSCORE_CORPUS_URL, { signal })
      .then(r => {
        if (!r.ok) throw new Error(`OpenScore catalog HTTP ${r.status}`);
        return r.json();
      })
      .then(json => {
        cachedOpenScore = parseOpenScoreCorpusEntries(json);
        return cachedOpenScore;
      })
      .finally(() => { inflightOpenScore = null; });
  }
  return inflightOpenScore;
}

async function getAsapCatalog(signal) {
  if (cachedAsap) return cachedAsap;
  if (!inflightAsap) {
    inflightAsap = fetch(ASAP_CSV_URL, { signal })
      .then(r => {
        if (!r.ok) throw new Error(`ASAP catalog HTTP ${r.status}`);
        return r.text();
      })
      .then(csv => {
        cachedAsap = parseAsapCsvEntries(csv);
        return cachedAsap;
      })
      .finally(() => { inflightAsap = null; });
  }
  return inflightAsap;
}

/**
 * Search across all enabled open music libraries in parallel.
 */
export async function searchOnlineLibraries(query, {
  enabledSources = { openscore: true, asap: true, mutopia: true, freemidi: true, bitmidi: true },
  signal,
  routerConnected = getCachedRouterInfo().connected
} = {}) {
  const q = String(query || "").trim();
  if (q.length < 2) {
    return { query: q, groups: [], totalCount: 0, errors: [], routerConnected };
  }

  // Direct freemidi.org URL pasted into the search box
  if (isFreeMidiUrl(q)) {
    try {
      const resolved = await resolveFreeMidiUrl(q, { signal, routerConnected });
      const title = resolved.type === "artist"
        ? `FreeMidi.org Artist — ${resolved.artist || "Catalog"}`
        : "FreeMidi.org Direct Song Link";
      const groups = resolved.items.length > 0 ? [{ key: "freemidi", title, items: resolved.items }] : [];
      return { query: q, groups, totalCount: resolved.items.length, errors: [], routerConnected };
    } catch (err) {
      if (err?.name === "AbortError") throw err;
      return {
        query: q,
        groups: [],
        totalCount: 0,
        errors: [{ key: "freemidi", title: "FreeMidi.org Direct Link", message: err?.message || "Resolve failed" }],
        routerConnected
      };
    }
  }

  const tasks = [];

  if (enabledSources.freemidi !== false && routerConnected) {
    tasks.push({
      key: "freemidi",
      title: "FreeMidi.org (Pop, Rock & Community MIDIs)",
      run: async () => {
        const res = await fetch(`./api/online/search?source=freemidi&q=${encodeURIComponent(q)}&limit=14`, { signal });
        if (!res.ok) throw new Error(`FreeMidi router HTTP ${res.status}`);
        const data = await res.json();
        return Array.isArray(data?.results) ? data.results : [];
      }
    });
  }

  if (enabledSources.openscore !== false) {
    tasks.push({
      key: "openscore",
      title: "OpenScore Lieder (CC0-1.0)",
      run: async () => matchOnlineCatalog(await getOpenScoreCatalog(signal), q, 14)
    });
  }

  if (enabledSources.asap !== false) {
    tasks.push({
      key: "asap",
      title: "ASAP / MuseScore Public Domain",
      run: async () => matchOnlineCatalog(await getAsapCatalog(signal), q, 14)
    });
  }

  if (enabledSources.mutopia !== false && routerConnected) {
    tasks.push({
      key: "mutopia",
      title: "Mutopia Project (Live Piano Search)",
      run: async () => {
        const res = await fetch(`./api/online/search?source=mutopia&q=${encodeURIComponent(q)}&limit=14`, { signal });
        if (!res.ok) throw new Error(`Mutopia router HTTP ${res.status}`);
        const data = await res.json();
        return Array.isArray(data?.results) ? data.results : [];
      }
    });
  }

  if (enabledSources.bitmidi !== false) {
    tasks.push({
      key: "bitmidi",
      title: "BitMidi (Community MIDI Archive)",
      run: async () => {
        const res = await fetch(`${BITMIDI_SEARCH_URL}?q=${encodeURIComponent(q)}`, { signal });
        if (!res.ok) throw new Error(`BitMidi HTTP ${res.status}`);
        const data = await res.json();
        return parseBitMidiResults(data, 12);
      }
    });
  }

  const settled = await Promise.allSettled(tasks.map(t => t.run()));
  const groups = [];
  const errors = [];
  let totalCount = 0;

  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    const outcome = settled[i];
    if (outcome.status === "fulfilled") {
      const items = outcome.value || [];
      if (items.length > 0) {
        groups.push({ key: task.key, title: task.title, items });
        totalCount += items.length;
      }
    } else if (outcome.reason?.name !== "AbortError") {
      errors.push({ key: task.key, title: task.title, message: outcome.reason?.message || "Fetch error" });
    }
  }

  return { query: q, groups, totalCount, errors, routerConnected };
}

async function fetchScoreBytes(url, { viaRouter = false, routerConnected = false } = {}) {
  if (viaRouter && !url.startsWith("./api/")) {
    const proxied = `./api/online/fetch?url=${encodeURIComponent(url)}`;
    const r = await fetch(proxied);
    if (!r.ok) {
      let detail = `Router fetch failed (HTTP ${r.status})`;
      try {
        const j = await r.json();
        if (j?.error) detail = j.error;
      } catch {}
      throw new Error(detail);
    }
    return r.arrayBuffer();
  }
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Score download failed (HTTP ${r.status})`);
    return r.arrayBuffer();
  } catch (err) {
    if (routerConnected && !url.startsWith("./api/")) {
      const proxied = `./api/online/fetch?url=${encodeURIComponent(url)}`;
      const r2 = await fetch(proxied);
      if (r2.ok) return r2.arrayBuffer();
    }
    throw err;
  }
}

/**
 * Download, parse, and normalize an online or inbox score into a ready-to-play Dhwani piece.
 */
export async function downloadAndParseOnlineScore(item, { routerConnected = getCachedRouterInfo().connected } = {}) {
  if (!item || !item.downloadUrl) {
    throw new Error("Missing score download URL.");
  }

  const baseMeta = {
    id: item.id,
    name: item.name,
    composer: item.composer || "Imported Score",
    group: "My Imported Songs",
    source: item.source || "My Imports",
    license: item.license || "Open License",
    sourceUrl: item.sourceUrl || "",
    imported: true,
    maxEvents: 1000
  };

  let piece;
  try {
    const buf = await fetchScoreBytes(item.downloadUrl, { viaRouter: Boolean(item.viaRouter), routerConnected });
    piece = await parseScoreFileToPiece(item.fileName || item.downloadUrl, buf, baseMeta);
  } catch (primaryErr) {
    if (item.fallbackDownloadUrl) {
      const fbBuf = await fetchScoreBytes(item.fallbackDownloadUrl, { viaRouter: Boolean(item.viaRouter), routerConnected });
      const fbName = item.fallbackDownloadUrl.split("/").pop() || "score.mid";
      piece = await parseScoreFileToPiece(fbName, fbBuf, baseMeta);
    } else {
      throw primaryErr;
    }
  }

  if (item.viaInbox) {
    piece.inboxFileName = item.fileName;
  }
  piece.desc = `${piece.source} (${piece.license}) — ${piece.bars}-bar imported piano score (${piece.noteCount} notes, ${piece.fits49Key ? "49-Key Ready" : "Full 88-Key Concert Range"}).`;
  return piece;
}
