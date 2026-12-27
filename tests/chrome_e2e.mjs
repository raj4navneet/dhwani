import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = decodeURIComponent((req.url || "/").split("?")[0]);
      const rel = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
      const fullPath = path.resolve(ROOT, rel);
      if (!fullPath.startsWith(ROOT + path.sep) && fullPath !== path.join(ROOT, "index.html")) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      fs.readFile(fullPath, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        const ext = path.extname(fullPath);
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
        res.end(data);
      });
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", ev => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  async call(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalExpr(expression) {
    const res = await this.call("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (res.exceptionDetails) {
      throw new Error(`Page eval exception: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  close() {
    try { this.ws.close(); } catch {}
  }
}

async function waitFor(fn, timeoutMs = 6000, label = "condition") {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await fn();
    if (val) return val;
    await new Promise(r => setTimeout(r, 40));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function waitForLine(stream, expected, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    let buf = "";
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for stdin line "${expected}"`)), timeoutMs);
    const onData = chunk => {
      buf += String(chunk);
      const lines = buf.split(/\r?\n/);
      if (lines.includes(expected)) {
        clearTimeout(timer);
        stream.off("data", onData);
        resolve();
      }
    };
    stream.on("data", onData);
  });
}

async function main() {
  const watchdog = setTimeout(() => {
    console.error("chrome_e2e.mjs watchdog timeout");
    process.exit(2);
  }, 15000);
  watchdog.unref();

  const chromeBin = process.env.CHROME_BIN || "google-chrome";
  const bridgePort = parseInt(process.env.BRIDGE_PORT || "21549", 10);
  const { server, port: httpPort } = await startStaticServer();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "dhwani-chrome-e2e-"));
  let chromeProc = null;
  let cdp = null;

  try {
    const targetUrl = `http://127.0.0.1:${httpPort}/index.html${bridgePort !== 21549 ? `?bridgePort=${bridgePort}` : ""}`;
    chromeProc = spawn(chromeBin, [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--remote-debugging-port=0",
      `--user-data-dir=${userDataDir}`,
      "about:blank"
    ], { stdio: ["ignore", "ignore", "pipe"], detached: true });

    const devToolsPort = await new Promise((resolve, reject) => {
      let stderrBuf = "";
      const timer = setTimeout(() => reject(new Error(`Chrome failed to start DevTools: ${stderrBuf}`)), 8000);
      chromeProc.stderr.on("data", chunk => {
        stderrBuf += String(chunk);
        const m = stderrBuf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
        if (m) {
          clearTimeout(timer);
          resolve(parseInt(m[1], 10));
        }
      });
      chromeProc.on("exit", code => {
        clearTimeout(timer);
        reject(new Error(`Chrome exited prematurely (${code}): ${stderrBuf}`));
      });
    });

    const targets = await fetch(`http://127.0.0.1:${devToolsPort}/json/list`).then(r => r.json());
    const pageTarget = targets.find(t => t.type === "page") || targets[0];
    assert.ok(pageTarget?.webSocketDebuggerUrl, "Expected CDP page target");

    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.call("Runtime.enable");
    await cdp.call("Page.enable");
    await cdp.call("Page.addScriptToEvaluateOnNewDocument", {
      source: `localStorage.setItem("dhwani_instrument_v1", "grand_piano");`
    });

    await cdp.call("Page.navigate", { url: targetUrl });

    // 1. Wait for Dhwani boot + auto-connect to live DhwaniBridge.clap
    const connectedState = await waitFor(async () => {
      return await cdp.evalExpr(`(() => {
        const b = document.getElementById("bridgeStatus");
        const topSel = document.getElementById("selTopTimbre");
        if (!b || b.style.display === "none") return null;
        return {
          badgeText: b.textContent.trim(),
          topTimbre: topSel?.value,
          savedTimbre: localStorage.getItem("dhwani_instrument_v1"),
          bpm: document.getElementById("inpBpm")?.value
        };
      })()`);
    }, 8000, "Dhwani auto-connect to live DhwaniBridge.clap");

    assert.match(connectedState.badgeText, /REAPER Bridge/);
    assert.equal(connectedState.topTimbre, "mute", "Browser synth must auto-mute in live Chrome");
    assert.equal(connectedState.savedTimbre, "grand_piano", "Saved standalone preference must stay grand_piano");

    // 2. Press virtual piano key (MIDI 60) in real Chrome -> send NoteOn to DhwaniBridge.clap
    await cdp.evalExpr(`(() => {
      const k = document.querySelector('#pianoKeys [data-midi="60"]');
      if (!k) throw new Error("Missing virtual key 60");
      k.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
    })()`);
    process.stdout.write("KEY_PRESSED\n");

    // Wait for Rust host to verify injected NoteOn 60 and inject REAPER NoteOn 64 + Tempo 136
    await waitForLine(process.stdin, "MIDI_SENT", 8000);

    // 3. Verify real Chrome visualized REAPER's NoteOn 64 + synced BPM 136
    const rxState = await waitFor(async () => {
      return await cdp.evalExpr(`(() => {
        const k64 = document.querySelector('#pianoKeys [data-midi="64"]');
        const bpm = document.getElementById("inpBpm")?.value;
        const readout = document.getElementById("activeNotesReadout")?.textContent || "";
        const badge = document.getElementById("bridgeStatus")?.textContent || "";
        if (!k64 || !k64.classList.contains("active-play") || bpm !== "136") return null;
        return { bpm, readout, badge };
      })()`);
    }, 6000, "Chrome visualization of REAPER NoteOn 64 & BPM 136");

    assert.equal(rxState.bpm, "136");
    assert.match(rxState.readout, /E4/);
    assert.match(rxState.badge, /136 BPM/);

    // Verify hovering across an active REAPER key (pointerleave without pointerdown) does NOT extinguish it
    const afterHover = await cdp.evalExpr(`(() => {
      const k64 = document.querySelector('#pianoKeys [data-midi="64"]');
      k64.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false, cancelable: true }));
      return k64.classList.contains("active-play");
    })()`);
    assert.equal(afterHover, true, "Hover pointerleave without pointerdown must NOT clear active REAPER note");

    // Check zero uncaught exceptions in Chrome
    const exceptions = cdp.events.filter(e => e.method === "Runtime.exceptionThrown");
    assert.equal(exceptions.length, 0, `Unexpected page exceptions: ${JSON.stringify(exceptions)}`);

    // Close page cleanly so pagehide/beforeunload panic fires and Rust verifies cleanup
    cdp.close();
    process.stdout.write("CHROME_E2E_OK\n");
  } finally {
    if (cdp) cdp.close();
    if (chromeProc && chromeProc.pid) {
      const exited = new Promise(resolve => chromeProc.once("exit", resolve));
      try { process.kill(-chromeProc.pid, "SIGTERM"); } catch {}
      await Promise.race([exited, new Promise(r => setTimeout(r, 1000))]);
      try { process.kill(-chromeProc.pid, "SIGKILL"); } catch {}
      await Promise.race([exited, new Promise(r => setTimeout(r, 300))]);
    }
    server.closeAllConnections?.();
    server.close();
    process.stdin.destroy();
    for (let i = 0; i < 6; i++) {
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
        break;
      } catch {
        await new Promise(r => setTimeout(r, 60));
      }
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch(err => {
    console.error(err);
    process.exit(1);
  });
