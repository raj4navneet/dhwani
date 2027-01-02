#!/usr/bin/env node
/**
 * Dhwani Local Studio Routing Server (zero external dependencies, Node v22+)
 *
 * Serves Dhwani over localhost (127.0.0.1) AND unlocks optional local routing:
 *  - GET  /api/health                        -> router status & capabilities
 *  - GET  /api/online/search?source=mutopia|freemidi&q=... -> live Mutopia / FreeMidi search (CORS-free)
 *  - GET  /api/online/resolve?url=...        -> resolve a freemidi.org song or artist URL for 1-click import
 *  - GET  /api/online/fetch?url=...          -> strictly allowlisted open-library score proxy (incl. FreeMidi session handshake)
 *  - GET  /api/inbox/list                    -> lists recent .mid/.musicxml/.mxl files in Downloads
 *  - GET  /api/inbox/file?name=...           -> safely streams an inbox score file for 1-click import
 *  - GET/POST/DELETE /api/user-songs         -> persists user-imported scores in data/scores/user/
 *
 * Usage:
 *   node scripts/dhwani_server.mjs
 *   PORT=8080 DHWANI_INBOX_DIR=~/Downloads node scripts/dhwani_server.mjs
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT = path.resolve(__dirname, "..");

const BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

const ALLOWED_REMOTE_HOSTS = new Set([
  "www.mutopiaproject.org",
  "mutopiaproject.org",
  "raw.githubusercontent.com",
  "bitmidi.com",
  "freemidi.org",
  "www.freemidi.org"
]);

const SCORE_EXTS = new Set([".mid", ".midi", ".musicxml", ".xml", ".mxl"]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".mid": "audio/midi",
  ".midi": "audio/midi",
  ".mxl": "application/vnd.recordare.musicxml",
  ".musicxml": "application/vnd.recordare.musicxml+xml",
  ".xml": "application/xml; charset=utf-8"
};

/**
 * Strictly validate remote URLs before server-side fetching (prevents SSRF / open-proxy abuse).
 */
export function isAllowedRemoteUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || "").trim());
    if (u.protocol !== "https:") return false;
    if (u.username || u.password) return false;
    if (u.port && u.port !== "443") return false;
    return ALLOWED_REMOTE_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Strictly sanitize user-song IDs for disk storage in data/scores/user/<id>.json.
 */
export function sanitizeUserSongId(rawId) {
  const clean = String(rawId || "").trim().replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 96);
  if (!clean || clean === "." || clean === "..") return "";
  return clean;
}

/**
 * Resolve an inbox file basename safely within inboxDir (blocks path traversal and non-score extensions).
 */
export function safeResolveInboxFile(inboxDir, rawName) {
  if (!inboxDir || !rawName) return null;
  const name = String(rawName).trim();
  if (!name || name.includes("/") || name.includes("\\") || name.includes("\0") || name === "." || name === "..") {
    return null;
  }
  if (path.basename(name) !== name) return null;
  const ext = path.extname(name).toLowerCase();
  if (!SCORE_EXTS.has(ext)) return null;

  try {
    const realDir = fs.realpathSync(inboxDir);
    const candidate = path.resolve(realDir, name);
    if (path.dirname(candidate) !== realDir) return null;
    const realFile = fs.realpathSync(candidate);
    if (!realFile.startsWith(realDir + path.sep)) return null;
    const st = fs.statSync(realFile);
    if (!st.isFile() || st.size <= 0 || st.size > 15 * 1024 * 1024) return null;
    return { fullPath: realFile, name, ext, sizeBytes: st.size, mtimeMs: st.mtimeMs };
  } catch {
    return null;
  }
}

function stripHtmlTags(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parse Mutopia Project make-table.cgi HTML into structured search result items.
 */
export function parseMutopiaSearchHtml(html, limit = 20) {
  const results = [];
  const seen = new Set();
  const blocks = String(html || "").split(/<table\b[^>]*class=["']?[^"']*result-table/i).slice(1);

  for (const blk of blocks) {
    if (results.length >= limit) break;
    const midMatch = /href=["'](https?:\/\/www\.mutopiaproject\.org\/ftp\/[^"']+\.mid)["']/i.exec(blk);
    if (!midMatch) continue;
    const downloadUrl = midMatch[1].replace(/^http:/i, "https:");
    if (seen.has(downloadUrl)) continue;
    seen.add(downloadUrl);

    const cells = [...blk.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m => stripHtmlTags(m[1]));
    const baseTitle = (cells[0] || path.basename(downloadUrl, ".mid")).trim();
    const rawComp = (cells[1] || "")
      .replace(/^by\s+/i, "")
      .replace(/\s*\(\d{4}\s*[-–—]\s*\d{0,4}\)\s*$/i, "")
      .trim();
    const opusRaw = (cells[2] || "").replace(/\.$/, "").trim();
    const fullTitle = (opusRaw && opusRaw.length <= 32 && !baseTitle.toLowerCase().includes(opusRaw.toLowerCase()))
      ? `${baseTitle} (${opusRaw})`
      : baseTitle;

    const rawLicense = cells.find(c => /Public Domain|Creative Commons|CC0|CC BY/i.test(c)) || "Public Domain";
    const license = /Public Domain/i.test(rawLicense)
      ? "Public Domain"
      : /Attribution-ShareAlike/i.test(rawLicense)
        ? "CC BY-SA"
        : /Attribution/i.test(rawLicense)
          ? "CC BY"
          : rawLicense.slice(0, 36);

    const pageMatch = /href=["'](https?:\/\/www\.mutopiaproject\.org\/cgibin\/piece-info\.cgi\?id=\d+)["']/i.exec(blk);
    const sourceUrl = pageMatch
      ? pageMatch[1].replace(/^http:/i, "https:")
      : downloadUrl.replace(/\/[^/]+\.mid$/i, "/");

    const fileSlug = path.basename(downloadUrl, ".mid").toLowerCase().replace(/[^a-z0-9]+/g, "_");
    results.push({
      id: `mut_${fileSlug}`,
      name: fullTitle.slice(0, 88),
      composer: rawComp || "Mutopia Archive",
      source: "Mutopia",
      license,
      format: "mid",
      fileName: path.basename(downloadUrl),
      downloadUrl,
      sourceUrl,
      viaRouter: true
    });
  }
  return results;
}

function titleCaseSlug(slug) {
  return String(slug || "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b[a-z]/g, ch => ch.toUpperCase());
}

/**
 * Parse and strictly validate a freemidi.org song, getter, or artist URL.
 */
export function parseFreeMidiUrl(rawUrl) {
  let s = String(rawUrl || "").trim();
  if (!s) return null;
  if (/^(?:www\.)?freemidi\.org\//i.test(s)) s = `https://${s}`;
  if (/^http:\/\/(?:www\.)?freemidi\.org\//i.test(s)) s = s.replace(/^http:/i, "https:");
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || (host !== "freemidi.org" && host !== "www.freemidi.org")) return null;
  if (u.username || u.password || (u.port && u.port !== "443")) return null;

  const pathname = u.pathname.replace(/^\/+/, "");
  const dlMatch = /^download3?-(\d+)(?:-([a-z0-9._-]+))?$/i.exec(pathname);
  if (dlMatch) {
    const id = dlMatch[1];
    const slug = (dlMatch[2] || "").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "");
    const songPageUrl = `https://freemidi.org/download3-${id}${slug ? `-${slug}` : ""}`;
    return {
      type: "song",
      id,
      slug,
      songPageUrl,
      getterUrl: `https://freemidi.org/getter-${id}`
    };
  }

  const getMatch = /^getter-(\d+)$/i.exec(pathname);
  if (getMatch) {
    const id = getMatch[1];
    return {
      type: "song",
      id,
      slug: "",
      songPageUrl: `https://freemidi.org/download3-${id}`,
      getterUrl: `https://freemidi.org/getter-${id}`
    };
  }

  const artistMatch = /^artist-(\d+)(?:-([a-z0-9._-]+))?$/i.exec(pathname);
  if (artistMatch) {
    const id = artistMatch[1];
    const slug = (artistMatch[2] || "").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "");
    return {
      type: "artist",
      id,
      slug,
      artistPageUrl: `https://freemidi.org/artist-${id}${slug ? `-${slug}` : ""}`
    };
  }

  return null;
}

function makeFreeMidiItem({ id, slug = "", name, composer = "FreeMidi Archive" }) {
  const cleanSlug = String(slug || "").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "");
  const songPageUrl = `https://freemidi.org/download3-${id}${cleanSlug ? `-${cleanSlug}` : ""}`;
  const cleanName = stripHtmlTags(name) || titleCaseSlug(cleanSlug) || `FreeMidi #${id}`;
  const cleanComp = stripHtmlTags(composer) || "FreeMidi Archive";
  const fileSlug = (cleanSlug || `${cleanName}_${id}`).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 64);
  return {
    id: `fm_${id}`,
    name: cleanName.slice(0, 88),
    composer: /^artists?$/i.test(cleanComp) ? "FreeMidi Archive" : cleanComp.slice(0, 64),
    source: "FreeMidi",
    license: "FreeMidi Community",
    format: "mid",
    fileName: `${fileSlug || `freemidi_${id}`}.mid`,
    downloadUrl: songPageUrl,
    sourceUrl: songPageUrl,
    viaRouter: true
  };
}

/**
 * Parse freemidi.org/search?q=... HTML (tolerant of mod_pagespeed unquoted attributes).
 * Returns both matching song cards and matching artist pages for smart artist-catalog expansion.
 */
export function parseFreeMidiSearchHtml(html, limit = 18) {
  const src = String(html || "");
  const songs = [];
  const artists = [];
  const seenSongIds = new Set();
  const seenArtistUrls = new Set();

  // Extract cards across the page (mod_pagespeed may strip quotes around class=card-body / href=...)
  const cardBlocks = src.split(/<div\b[^>]*class=(?:"[^"]*card-body[^"]*"|'[^']*card-body[^']*'|card-body\b)[^>]*>/i).slice(1);
  for (const blk of cardBlocks) {
    const snippet = blk.slice(0, 2000);
    const dlLink = /<a\b[^>]*href=(?:"([^"]*download3?-\d+[^"]*)"|'([^']*download3?-\d+[^']*)'|([^\s>]*download3?-\d+[^\s>]*))[^>]*>([\s\S]*?)<\/a>/i.exec(snippet);
    if (dlLink) {
      if (songs.length >= limit) continue;
      const rawHref = dlLink[1] || dlLink[2] || dlLink[3] || "";
      const parsed = parseFreeMidiUrl(rawHref.startsWith("http") ? rawHref : `https://freemidi.org/${rawHref.replace(/^\/+/, "")}`);
      if (!parsed || parsed.type !== "song" || seenSongIds.has(parsed.id)) continue;
      seenSongIds.add(parsed.id);

      const titleAttr = /\btitle=(?:"([^"]+)"|'([^']+)')/i.exec(dlLink[0]);
      const titleText = stripHtmlTags(titleAttr?.[1] || titleAttr?.[2] || dlLink[4] || "");
      const artistMatch = /<a\b[^>]*href=(?:"\/?artist-\d+[^"]*"|'\/?artist-\d+[^']*'|\/?artist-\d+[^\s>]*)[^>]*>([\s\S]*?)<\/a>/i.exec(snippet);
      const artistText = artistMatch ? stripHtmlTags(artistMatch[1]) : "";
      songs.push(makeFreeMidiItem({
        id: parsed.id,
        slug: parsed.slug,
        name: titleText || titleCaseSlug(parsed.slug),
        composer: artistText || "FreeMidi Archive"
      }));
      continue;
    }

    // Check if this card is an Artist card (above <h2>Songs</h2>)
    const artLink = /<a\b[^>]*href=(?:"([^"]*artist-\d+[^"]*)"|'([^']*artist-\d+[^']*)'|([^\s>]*artist-\d+[^\s>]*))[^>]*>([\s\S]*?)<\/a>/i.exec(snippet);
    if (artLink) {
      const rawHref = artLink[1] || artLink[2] || artLink[3] || "";
      const parsed = parseFreeMidiUrl(rawHref.startsWith("http") ? rawHref : `https://freemidi.org/${rawHref.replace(/^\/+/, "")}`);
      if (parsed && parsed.type === "artist" && !seenArtistUrls.has(parsed.artistPageUrl)) {
        seenArtistUrls.add(parsed.artistPageUrl);
        artists.push({
          id: parsed.id,
          name: stripHtmlTags(artLink[4]) || titleCaseSlug(parsed.slug),
          url: parsed.artistPageUrl
        });
      }
    }
  }

  return { songs, artists };
}

/**
 * Parse freemidi.org/artist-<id>-<slug> HTML into song entries.
 */
export function parseFreeMidiArtistHtml(html, fallbackArtist = "", limit = 18) {
  const src = String(html || "");
  const h1Match = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(src);
  const rawArtist = stripHtmlTags(h1Match?.[1] || fallbackArtist || "")
    .replace(/\s+midi\s*files?\s*$/i, "")
    .replace(/\s+midis?\s*$/i, "")
    .trim() || fallbackArtist || "FreeMidi Archive";

  const results = [];
  const seen = new Set();
  const re = /<a\b[^>]*href=(?:"([^"]*download3?-\d+[^"]*)"|'([^']*download3?-\d+[^']*)'|([^\s>]*download3?-\d+[^\s>]*))[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(src)) !== null && results.length < limit) {
    const rawHref = m[1] || m[2] || m[3] || "";
    const label = stripHtmlTags(m[4]);
    if (!label || label.length > 140 || /pagespeed|function\s*\(/i.test(label)) continue;
    const parsed = parseFreeMidiUrl(rawHref.startsWith("http") ? rawHref : `https://freemidi.org/${rawHref.replace(/^\/+/, "")}`);
    if (!parsed || parsed.type !== "song" || seen.has(parsed.id)) continue;
    seen.add(parsed.id);
    results.push(makeFreeMidiItem({
      id: parsed.id,
      slug: parsed.slug,
      name: label,
      composer: rawArtist
    }));
  }
  return { artist: rawArtist, songs: results };
}

/**
 * Parse a freemidi.org/download3-<id>-<slug> song page to extract clean title, artist, and getter link.
 */
export function parseFreeMidiSongPageHtml(html, parsedUrl) {
  const src = String(html || "");
  const h1Match = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(src);
  const h1Clean = stripHtmlTags(h1Match?.[1] || "")
    .replace(/\s+free\s+midi\s+download\s*$/i, "")
    .replace(/\s+midis?\s*$/i, "")
    .trim();

  // Artist link near song metadata
  const artistMatch = /<a\b[^>]*href=(?:"\/?artist-\d+[^"]*"|'\/?artist-\d+[^']*'|\/?artist-\d+[^\s>]*)[^>]*>([\s\S]*?)<\/a>/i.exec(src);
  let artist = artistMatch ? stripHtmlTags(artistMatch[1]) : "";
  if (!artist || /^artists?$/i.test(artist)) {
    const titleMatch = /<title>([\s\S]*?)<\/title>/i.exec(src);
    const titleClean = stripHtmlTags(titleMatch?.[1] || "").replace(/\s+free\s+midi\s+download\s*$/i, "").trim();
    if (h1Clean && titleClean.toLowerCase().endsWith(h1Clean.toLowerCase())) {
      artist = titleClean.slice(0, titleClean.length - h1Clean.length).replace(/[-–—|:]+\s*$/, "").trim();
    }
  }

  const getterMatch = /\bgetter-(\d+)\b/i.exec(src);
  const id = getterMatch?.[1] || parsedUrl.id;
  return makeFreeMidiItem({
    id,
    slug: parsedUrl.slug,
    name: h1Clean || titleCaseSlug(parsedUrl.slug) || `FreeMidi #${id}`,
    composer: artist || "FreeMidi Archive"
  });
}

/**
 * Perform freemidi.org's 2-step PHPSESSID + Referer handshake to download raw MIDI bytes.
 */
async function fetchFreeMidiBytes(rawUrl) {
  const parsed = parseFreeMidiUrl(rawUrl);
  if (!parsed || parsed.type !== "song") {
    throw new Error("Invalid FreeMidi song URL (expected freemidi.org/download3-... or getter-...).");
  }
  const pageRes = await fetch(parsed.songPageUrl, {
    headers: { "User-Agent": BROWSER_UA, "Accept": "text/html,application/xhtml+xml" },
    signal: AbortSignal.timeout(15000)
  });
  if (!pageRes.ok) {
    throw new Error(`FreeMidi song page returned HTTP ${pageRes.status}`);
  }
  const setCookies = typeof pageRes.headers.getSetCookie === "function"
    ? pageRes.headers.getSetCookie()
    : [pageRes.headers.get("set-cookie")].filter(Boolean);
  const cookieHeader = setCookies.map(c => String(c).split(";")[0].trim()).filter(Boolean).join("; ");
  const pageHtml = await pageRes.text();
  const getterMatch = /\bgetter-(\d+)\b/i.exec(pageHtml);
  const getterUrl = `https://freemidi.org/getter-${getterMatch?.[1] || parsed.id}`;

  const midiRes = await fetch(getterUrl, {
    headers: {
      "User-Agent": BROWSER_UA,
      "Referer": parsed.songPageUrl,
      ...(cookieHeader ? { "Cookie": cookieHeader } : {})
    },
    signal: AbortSignal.timeout(18000)
  });
  if (!midiRes.ok) {
    throw new Error(`FreeMidi MIDI download returned HTTP ${midiRes.status}`);
  }
  const buf = Buffer.from(await midiRes.arrayBuffer());
  if (buf.length < 14 || buf.subarray(0, 4).toString("latin1") !== "MThd") {
    throw new Error("FreeMidi did not return a valid binary MIDI file (missing MThd header).");
  }
  const cd = midiRes.headers.get("content-disposition") || "";
  const fnMatch = /filename="?([^";\r\n]+)"?/i.exec(cd);
  return {
    buf,
    fileName: fnMatch?.[1]?.trim() || `${parsed.slug || `freemidi_${parsed.id}`}.mid`
  };
}

export function listInboxScores(inboxDir, maxItems = 40) {
  if (!inboxDir) return [];
  try {
    if (!fs.existsSync(inboxDir)) return [];
    const entries = fs.readdirSync(inboxDir, { withFileTypes: true });
    const items = [];
    for (const ent of entries) {
      if (!ent.isFile() || ent.name.startsWith(".")) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (!SCORE_EXTS.has(ext)) continue;
      const resolved = safeResolveInboxFile(inboxDir, ent.name);
      if (!resolved) continue;
      items.push({
        fileName: resolved.name,
        ext: resolved.ext,
        format: resolved.ext === ".mxl" ? "mxl" : (resolved.ext === ".mid" || resolved.ext === ".midi" ? "mid" : "musicxml"),
        sizeBytes: resolved.sizeBytes,
        mtimeMs: resolved.mtimeMs
      });
    }
    items.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return items.slice(0, maxItems);
  } catch {
    return [];
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function readBodyBuffer(req, maxBytes = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", ch => {
      total += ch.length;
      if (total > maxBytes) {
        reject(new Error("Request body exceeds maximum allowed size."));
        req.destroy();
        return;
      }
      chunks.push(ch);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function loadUserSongsFromDisk(userSongsDir) {
  if (!fs.existsSync(userSongsDir)) return [];
  const files = fs.readdirSync(userSongsDir).filter(f => f.endsWith(".json"));
  const list = [];
  for (const f of files) {
    try {
      const p = JSON.parse(fs.readFileSync(path.join(userSongsDir, f), "utf8"));
      if (p && p.id && p.name && Array.isArray(p.events) && p.events.length > 0) {
        list.push({ ...p, imported: true, diskPersisted: true });
      }
    } catch {
      // Skip malformed user JSON cleanly
    }
  }
  return list;
}

/**
 * Create the Dhwani Studio HTTP server (static app + local routing API).
 */
export function createDhwaniServer({
  rootDir = DEFAULT_ROOT,
  inboxDir = process.env.DHWANI_INBOX_DIR || path.join(os.homedir(), "Downloads"),
  userSongsDir = path.join(rootDir, "data", "scores", "user")
} = {}) {
  const absRoot = path.resolve(rootDir);

  return http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
      const pathname = decodeURIComponent(urlObj.pathname);

      // 1. Health & router capability probe
      if (req.method === "GET" && pathname === "/api/health") {
        const inboxItems = listInboxScores(inboxDir, 50);
        return sendJson(res, 200, {
          ok: true,
          server: "dhwani-studio-router",
          version: "1.1",
          capabilities: ["mutopia", "freemidi", "fetch_proxy", "inbox", "user_disk_store"],
          inboxDir,
          inboxCount: inboxItems.length
        });
      }

      // 2. Live online search via local router (Mutopia Project Piano & FreeMidi.org)
      if (req.method === "GET" && pathname === "/api/online/search") {
        const source = (urlObj.searchParams.get("source") || "mutopia").toLowerCase();
        const q = (urlObj.searchParams.get("q") || "").trim();
        const limit = Math.max(1, Math.min(30, parseInt(urlObj.searchParams.get("limit") || "18", 10) || 18));
        if (q.length < 2) return sendJson(res, 200, { ok: true, source, results: [] });

        if (source === "mutopia") {
          const target = `https://www.mutopiaproject.org/cgibin/make-table.cgi?searchingfor=${encodeURIComponent(q)}&Instrument=Piano`;
          const upstream = await fetch(target, {
            headers: { "User-Agent": "Dhwani-Studio-Router/1.0 (+https://github.com/raj4navneet/dhwani)" },
            signal: AbortSignal.timeout(12000)
          });
          if (!upstream.ok) {
            return sendJson(res, 502, { ok: false, error: `Mutopia returned HTTP ${upstream.status}` });
          }
          const html = await upstream.text();
          const results = parseMutopiaSearchHtml(html, limit);
          return sendJson(res, 200, { ok: true, source: "Mutopia", results });
        }

        if (source === "freemidi") {
          const target = `https://freemidi.org/search?q=${encodeURIComponent(q)}`;
          const upstream = await fetch(target, {
            headers: { "User-Agent": BROWSER_UA, "Accept": "text/html,application/xhtml+xml" },
            signal: AbortSignal.timeout(14000)
          });
          if (!upstream.ok) {
            return sendJson(res, 502, { ok: false, error: `FreeMidi returned HTTP ${upstream.status}` });
          }
          const html = await upstream.text();
          const { songs, artists } = parseFreeMidiSearchHtml(html, limit);
          const merged = [...songs];
          const seenIds = new Set(merged.map(s => s.id));

          // If user searched an artist name (e.g. "Taylor Swift", "Coldplay"), expand top matching artist page
          if (merged.length < Math.min(8, limit) && artists.length > 0) {
            try {
              const artRes = await fetch(artists[0].url, {
                headers: { "User-Agent": BROWSER_UA, "Accept": "text/html,application/xhtml+xml" },
                signal: AbortSignal.timeout(10000)
              });
              if (artRes.ok) {
                const artHtml = await artRes.text();
                const parsedArt = parseFreeMidiArtistHtml(artHtml, artists[0].name, limit);
                for (const s of parsedArt.songs) {
                  if (merged.length >= limit) break;
                  if (seenIds.has(s.id)) continue;
                  seenIds.add(s.id);
                  merged.push(s);
                }
              }
            } catch {
              // Keep direct search hits if artist expansion times out
            }
          }
          return sendJson(res, 200, { ok: true, source: "FreeMidi", results: merged.slice(0, limit) });
        }

        return sendJson(res, 400, { ok: false, error: `Unsupported router search source: ${source}` });
      }

      // 2b. Resolve a direct freemidi.org song or artist URL straight from the website
      if (req.method === "GET" && pathname === "/api/online/resolve") {
        const rawUrl = (urlObj.searchParams.get("url") || "").trim();
        const parsed = parseFreeMidiUrl(rawUrl);
        if (!parsed) {
          return sendJson(res, 400, {
            ok: false,
            error: "Please paste a valid freemidi.org song (download3-...) or artist (artist-...) URL."
          });
        }
        const pageUrl = parsed.type === "artist" ? parsed.artistPageUrl : parsed.songPageUrl;
        const upstream = await fetch(pageUrl, {
          headers: { "User-Agent": BROWSER_UA, "Accept": "text/html,application/xhtml+xml" },
          signal: AbortSignal.timeout(15000)
        });
        if (!upstream.ok) {
          return sendJson(res, 502, { ok: false, error: `FreeMidi page returned HTTP ${upstream.status}` });
        }
        const html = await upstream.text();
        if (parsed.type === "artist") {
          const { artist, songs } = parseFreeMidiArtistHtml(html, titleCaseSlug(parsed.slug), 30);
          return sendJson(res, 200, { ok: true, type: "artist", artist, items: songs });
        }
        const item = parseFreeMidiSongPageHtml(html, parsed);
        return sendJson(res, 200, { ok: true, type: "song", items: [item] });
      }

      // 3. Strictly allowlisted remote score fetch proxy (avoids CORS on Mutopia & handles FreeMidi session handshake)
      if (req.method === "GET" && pathname === "/api/online/fetch") {
        const rawUrl = urlObj.searchParams.get("url") || "";
        if (!isAllowedRemoteUrl(rawUrl)) {
          return sendJson(res, 403, { ok: false, error: "URL host is not in Dhwani's open-library allowlist." });
        }
        const host = new URL(rawUrl).hostname.toLowerCase();
        if (host === "freemidi.org" || host === "www.freemidi.org") {
          const { buf, fileName } = await fetchFreeMidiBytes(rawUrl);
          if (buf.length === 0 || buf.length > 12 * 1024 * 1024) {
            return sendJson(res, 413, { ok: false, error: "FreeMidi file is empty or exceeds 12 MB limit." });
          }
          res.writeHead(200, {
            "Content-Type": "audio/midi",
            "Cache-Control": "no-store",
            "X-Dhwani-Source-Host": host,
            "X-Dhwani-Filename": fileName
          });
          res.end(buf);
          return;
        }
        const upstream = await fetch(rawUrl, {
          headers: { "User-Agent": "Dhwani-Studio-Router/1.0 (+https://github.com/raj4navneet/dhwani)" },
          signal: AbortSignal.timeout(18000)
        });
        if (!upstream.ok) {
          return sendJson(res, 502, { ok: false, error: `Upstream score returned HTTP ${upstream.status}` });
        }
        const buf = Buffer.from(await upstream.arrayBuffer());
        if (buf.length === 0 || buf.length > 12 * 1024 * 1024) {
          return sendJson(res, 413, { ok: false, error: "Remote score file is empty or exceeds 12 MB limit." });
        }
        res.writeHead(200, {
          "Content-Type": "application/octet-stream",
          "Cache-Control": "no-store",
          "X-Dhwani-Source-Host": host
        });
        res.end(buf);
        return;
      }

      // 4. Downloads Inbox (Account-gated portal handoff: MuseScore, Musopen, Musicnotes, etc.)
      if (req.method === "GET" && pathname === "/api/inbox/list") {
        const items = listInboxScores(inboxDir, 40);
        return sendJson(res, 200, { ok: true, inboxDir, items });
      }

      if (req.method === "GET" && pathname === "/api/inbox/file") {
        const name = urlObj.searchParams.get("name") || "";
        const resolved = safeResolveInboxFile(inboxDir, name);
        if (!resolved) {
          return sendJson(res, 404, { ok: false, error: "Inbox score file not found or invalid filename." });
        }
        const data = fs.readFileSync(resolved.fullPath);
        res.writeHead(200, {
          "Content-Type": MIME_TYPES[resolved.ext] || "application/octet-stream",
          "Cache-Control": "no-store"
        });
        res.end(data);
        return;
      }

      // 5. Hybrid Local Disk Persistence for User-Imported Songs (data/scores/user/)
      if (pathname === "/api/user-songs") {
        if (req.method === "GET") {
          return sendJson(res, 200, { ok: true, pieces: loadUserSongsFromDisk(userSongsDir) });
        }
        if (req.method === "POST") {
          const raw = await readBodyBuffer(req, 8 * 1024 * 1024);
          const piece = JSON.parse(raw.toString("utf8"));
          const safeId = sanitizeUserSongId(piece?.id);
          if (!safeId || !piece?.name || !Array.isArray(piece?.events) || piece.events.length === 0) {
            return sendJson(res, 400, { ok: false, error: "Invalid song payload (requires id, name, and non-empty events)." });
          }
          fs.mkdirSync(userSongsDir, { recursive: true });
          const cleanPiece = { ...piece, id: safeId, imported: true, diskPersisted: true };
          fs.writeFileSync(path.join(userSongsDir, `${safeId}.json`), JSON.stringify(cleanPiece));
          return sendJson(res, 200, { ok: true, id: safeId });
        }
        if (req.method === "DELETE") {
          const safeId = sanitizeUserSongId(urlObj.searchParams.get("id") || "");
          if (!safeId) return sendJson(res, 400, { ok: false, error: "Missing valid song id." });
          const target = path.join(userSongsDir, `${safeId}.json`);
          if (fs.existsSync(target)) fs.unlinkSync(target);
          return sendJson(res, 200, { ok: true, id: safeId });
        }
      }

      // 6. Static Dhwani Web App Serving
      if (req.method !== "GET" && req.method !== "HEAD") {
        return sendJson(res, 405, { ok: false, error: "Method not allowed" });
      }
      const relPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      const filePath = path.resolve(absRoot, relPath);
      if (!filePath.startsWith(absRoot + path.sep) && filePath !== absRoot) {
        return sendJson(res, 403, { ok: false, error: "Forbidden path" });
      }
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("404 Not Found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
        "Cache-Control": "no-cache"
      });
      if (req.method === "HEAD") {
        res.end();
      } else {
        fs.createReadStream(filePath).pipe(res);
      }
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: err?.message || "Internal router error" });
      }
    }
  });
}

// Run as CLI server when invoked directly
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const port = parseInt(process.env.PORT || "8080", 10) || 8080;
  const host = process.env.HOST || "127.0.0.1";
  const inboxDir = process.env.DHWANI_INBOX_DIR || path.join(os.homedir(), "Downloads");
  const server = createDhwaniServer({ rootDir: DEFAULT_ROOT, inboxDir });
  server.listen(port, host, () => {
    console.log(`🎹 Dhwani Studio Server listening at http://${host}:${port}`);
    console.log(`   ├─ Open-library live routing: Mutopia Project + allowlisted CORS fetch`);
    console.log(`   ├─ Downloads Inbox watched:   ${inboxDir}`);
    console.log(`   └─ User disk songs folder:    ${path.join(DEFAULT_ROOT, "data", "scores", "user")}`);
  });
}
