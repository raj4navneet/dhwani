#!/usr/bin/env node
/**
 * Dhwani Local Studio Routing Server (zero external dependencies, Node v22+)
 *
 * Serves Dhwani over localhost (127.0.0.1) AND unlocks optional local routing:
 *  - GET  /api/health                        -> router status & capabilities
 *  - GET  /api/online/search?source=mutopia&q=... -> live Mutopia Project piano search (CORS-free)
 *  - GET  /api/online/fetch?url=...          -> strictly allowlisted open-library score proxy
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

const ALLOWED_REMOTE_HOSTS = new Set([
  "www.mutopiaproject.org",
  "mutopiaproject.org",
  "raw.githubusercontent.com",
  "bitmidi.com"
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
          version: "1.0",
          capabilities: ["mutopia", "fetch_proxy", "inbox", "user_disk_store"],
          inboxDir,
          inboxCount: inboxItems.length
        });
      }

      // 2. Live online search via local router (Mutopia Project Piano)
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

        return sendJson(res, 400, { ok: false, error: `Unsupported router search source: ${source}` });
      }

      // 3. Strictly allowlisted remote score fetch proxy (avoids CORS on Mutopia etc.)
      if (req.method === "GET" && pathname === "/api/online/fetch") {
        const rawUrl = urlObj.searchParams.get("url") || "";
        if (!isAllowedRemoteUrl(rawUrl)) {
          return sendJson(res, 403, { ok: false, error: "URL host is not in Dhwani's open-library allowlist." });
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
          "X-Dhwani-Source-Host": new URL(rawUrl).hostname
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
