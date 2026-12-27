import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");

function testSyntaxAndStaticIntegrity() {
  // 1. node --check across all js/*.js
  const jsDir = path.join(ROOT, "js");
  const jsFiles = fs.readdirSync(jsDir).filter(f => f.endsWith(".js")).sort();
  assert.ok(jsFiles.length >= 10, `Expected >=10 JS files, got ${jsFiles.length}`);
  for (const file of jsFiles) {
    execFileSync(process.execPath, ["--check", path.join(jsDir, file)], { stdio: "pipe" });
  }

  // 2. Balanced CSS braces in css/styles.css
  const css = fs.readFileSync(path.join(ROOT, "css", "styles.css"), "utf8");
  let depth = 0;
  let inComment = false;
  let inStr = null;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    const next = css[i + 1];
    if (inComment) {
      if (ch === "*" && next === "/") { inComment = false; i++; }
      continue;
    }
    if (inStr) {
      if (ch === "\\") { i++; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === "/" && next === "*") { inComment = true; i++; continue; }
    if (ch === '"' || ch === "'") { inStr = ch; continue; }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      assert.ok(depth >= 0, `Negative CSS brace depth at index ${i}`);
    }
  }
  assert.equal(depth, 0, `Unbalanced CSS braces: depth=${depth}`);

  // 3. Static getElementById(...) IDs exist in index.html
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  const missing = [];
  for (const file of jsFiles) {
    const src = fs.readFileSync(path.join(jsDir, file), "utf8");
    for (const m of src.matchAll(/document\.getElementById\("([^"]+)"\)/g)) {
      if (!htmlIds.has(m[1])) {
        missing.push(`${file}: #${m[1]}`);
      }
    }
  }
  assert.deepEqual(missing, [], `Missing HTML IDs referenced by JS: ${missing.join(", ")}`);
  console.log(`✓ Static checks passed (${jsFiles.length} JS modules, balanced CSS, all HTML IDs match)`);
}

async function testBridgeClientBehavior() {
  // Minimal mock browser globals before importing ES modules
  const storageMap = new Map([["dhwani_instrument_v1", "grand_piano"]]);
  const elements = new Map();
  const makeEl = (id) => {
    const el = {
      id,
      value: id === "inpBridgePort" ? "21549" : "",
      checked: true,
      textContent: "",
      innerHTML: "",
      title: "",
      style: {},
      classList: {
        _set: new Set(),
        toggle(cls, force) {
          if (force === undefined) this._set.has(cls) ? this._set.delete(cls) : this._set.add(cls);
          else if (force) this._set.add(cls);
          else this._set.delete(cls);
        },
        add(cls) { this._set.add(cls); },
        remove(cls) { this._set.delete(cls); },
        contains(cls) { return this._set.has(cls); }
      }
    };
    elements.set(id, el);
    return el;
  };
  [
    "bridgeStatus", "drawerBridgeStatus", "btnBridgeConnect", "inpBridgePort",
    "chkBridgeAutoConnect", "chkBridgeAutoMute", "chkBridgeBpmSync", "toast"
  ].forEach(makeEl);

  globalThis.localStorage = {
    getItem: k => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v))
  };
  globalThis.document = {
    getElementById: id => elements.get(id) || null,
    querySelector: () => null,
    addEventListener: () => {}
  };
  globalThis.window = {
    location: { search: "" },
    addEventListener: () => {}
  };

  // Spy console.error & console.warn to verify zero error spam
  const consoleErrors = [];
  const consoleWarns = [];
  const origErr = console.error;
  const origWarn = console.warn;
  console.error = (...args) => consoleErrors.push(args.join(" "));
  console.warn = (...args) => consoleWarns.push(args.join(" "));

  try {
    const { state } = await import("../js/state.js");
    const bridge = await import("../js/bridge.js");
    const midiRoli = await import("../js/midi-roli.js");
    const audioMod = await import("../js/audio.js");
    // Ensure setChannelBend runs cleanly on empty activeVoices in both MPE and non-MPE modes
    audioMod.setChannelBend(0, 1.5, true);
    audioMod.setChannelBend(0, 0.0, false);

    // (d) Standalone / iPad / Android: mobile platform detection + offline WebSocket failure produces 0 console errors
    assert.equal(
      bridge.isMobilePlatform({ userAgent: "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)", maxTouchPoints: 5 }),
      true
    );
    assert.equal(
      bridge.isMobilePlatform({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8)", maxTouchPoints: 5 }),
      true
    );
    assert.equal(
      bridge.isMobilePlatform({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 5 }),
      true
    );
    assert.equal(
      bridge.isMobilePlatform({ userAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0.0.0", maxTouchPoints: 0 }),
      false
    );

    class FailingMockWebSocket {
      constructor(url) {
        this.url = url;
        this.readyState = 0;
        setTimeout(() => {
          this.readyState = 3;
          this.onerror?.(new Error("ECONNREFUSED"));
          this.onclose?.({ code: 1006 });
        }, 5);
      }
      close() { this.readyState = 3; }
      send() {}
    }

    bridge.connectBridge({ port: 21549, manual: false, WebSocketImpl: FailingMockWebSocket });
    await new Promise(r => setTimeout(r, 25));
    assert.equal(bridge.isBridgeConnected(), false);
    assert.equal(consoleErrors.length, 0, "Expected zero console.error when no bridge is running");
    assert.equal(consoleWarns.length, 0, "Expected zero console.warn when no bridge is running");

    // Verify ?bridgePort=21550 URL query param overrides port for multi-instance launch without mutating saved prefs
    globalThis.window.location.search = "?bridgePort=21550";
    bridge.loadBridgePreferences();
    assert.equal(bridge.getBridgePort(), 21550);
    globalThis.window.location.search = "";
    bridge.setBridgePort(21549);

    // (a), (b), (c) Mock connected WebSocket bridge
    const sentMessages = [];
    let activeMockWs = null;
    class LiveMockWebSocket {
      constructor(url) {
        this.url = url;
        this.readyState = 0;
        activeMockWs = this;
        setTimeout(() => {
          this.readyState = 1;
          this.onopen?.();
        }, 5);
      }
      send(txt) {
        sentMessages.push(JSON.parse(txt));
      }
      close() {
        this.readyState = 3;
        this.onclose?.({ code: 1000 });
      }
    }

    // Track simulated Dhwani state callbacks
    let currentInstrument = storageMap.get("dhwani_instrument_v1");
    let syncedBpm = 84;
    const receivedEvents = [];

    // Deterministic arbiter test including fast re-strike after suppressed echo and delayed echo
    let nowMs = 1000;
    const testArbiter = bridge.createMidiSourceArbiter({ nowFn: () => nowMs, dedupWindowMs: 55 });
    // Hardware press then REAPER echo 8ms later -> only 1 trigger
    assert.equal(testArbiter.noteOn("hw", 60), true);
    nowMs += 8;
    assert.equal(testArbiter.noteOn("bridge", 60), false);
    // Fast release and re-strike within 55ms of suppressed echo -> MUST NOT be swallowed!
    nowMs += 17;
    assert.equal(testArbiter.noteOff("hw", 60), true);
    nowMs += 15;
    assert.equal(testArbiter.noteOn("hw", 60), true, "Fast hw re-strike after suppressed echo must succeed");
    nowMs += 120;
    assert.equal(testArbiter.noteOff("hw", 60), true);
    // Delayed echo arriving after quick staccato hw release -> suppressed without poisoning subsequent hw strike
    nowMs += 100;
    assert.equal(testArbiter.noteOn("hw", 62), true);
    nowMs += 15;
    assert.equal(testArbiter.noteOff("hw", 62), true);
    nowMs += 10;
    assert.equal(testArbiter.noteOn("bridge", 62), false, "Delayed bridge echo must be suppressed");
    nowMs += 10;
    assert.equal(testArbiter.noteOn("hw", 62), true, "Subsequent hw strike after delayed echo must succeed");
    assert.equal(testArbiter.noteOff("hw", 62), true);
    // Recorded clip from REAPER (no hw press) -> triggers cleanly!
    nowMs += 100;
    assert.equal(testArbiter.noteOn("bridge", 64), true);
    nowMs += 120;
    assert.equal(testArbiter.noteOff("bridge", 64), true);

    // Multi-channel same-pitch sequential release in arbiter
    assert.equal(testArbiter.noteOn("bridge", 72), true);
    assert.equal(testArbiter.noteOn("bridge", 72), true);
    assert.equal(testArbiter.isNoteHeld(72), true);
    assert.equal(testArbiter.noteOff("bridge", 72), true, "First channel release must stop its voice");
    assert.equal(testArbiter.isNoteHeld(72), true, "Second channel must keep note held visually");
    assert.equal(testArbiter.noteOff("bridge", 72), true, "Second channel release must stop its voice");
    assert.equal(testArbiter.isNoteHeld(72), false, "Note must no longer be held after all channels release");
    assert.equal(testArbiter.noteOff("bridge", 72), false, "Extra note_off after release must return false");

    const heldSnapshots = [];
    bridge.initBridgeCallbacks({
      onNoteOn: (midi, vel, voiceId) => {
        if (!bridge.midiArbiter.noteOn("bridge", midi)) return;
        receivedEvents.push({ type: "note_on", midi, vel, voiceId });
      },
      onNoteOff: (midi, voiceId, forceCleanup) => {
        if (!forceCleanup && !bridge.midiArbiter.noteOff("bridge", midi)) return;
        const stillHeld = !forceCleanup && bridge.midiArbiter.isNoteHeld(midi);
        heldSnapshots.push({ midi, voiceId, stillHeld });
        receivedEvents.push({ type: "note_off", midi, voiceId, forceCleanup: Boolean(forceCleanup), stillHeld });
      },
      onSustain: down => {
        state.sustainDown = down;
        receivedEvents.push({ type: "sustain", down });
      },
      onPitchBend: (ch, val) => receivedEvents.push({ type: "pitch_bend", ch, val }),
      onBpm: bpm => { syncedBpm = Math.round(bpm); },
      onConnectionChange: connected => {
        if (connected && state.bridgeAutoMute) {
          // Auto-mute without overwriting saved localStorage preference
          currentInstrument = "mute";
          state.timbre = "mute";
        } else if (!connected) {
          currentInstrument = storageMap.get("dhwani_instrument_v1");
          state.timbre = currentInstrument;
        }
      }
    });

    bridge.connectBridge({ port: 21549, manual: false, WebSocketImpl: LiveMockWebSocket });
    await new Promise(r => setTimeout(r, 25));

    assert.equal(bridge.isBridgeConnected(), true);
    assert.equal(currentInstrument, "mute", "Synth must auto-mute when bridge connects");
    assert.equal(storageMap.get("dhwani_instrument_v1"), "grand_piano", "Saved standalone instrument preference must NOT be overwritten");
    assert.equal(elements.get("bridgeStatus").style.display, "inline-flex");

    // (b) Route Demo / virtual-key notes via real midi-roli.js sendDawNote -> bridge
    midiRoli.sendDawNote(60, true, 0.8);
    midiRoli.sendDawNote(60, false, 0);
    assert.equal(sentMessages[0].type, "note_on");
    assert.equal(sentMessages[0].note, 60);
    assert.equal(sentMessages[1].type, "note_off");
    assert.equal(sentMessages[1].note, 60);

    // (c) Incoming REAPER MIDI + BPM + toggle refreshBridgeBpmSync + deduplication when hw MIDI is active
    activeMockWs.onmessage({ data: JSON.stringify({ type: "hello", bpm: 128.0, bpmSync: true, midiPassthrough: true }) });
    assert.equal(syncedBpm, 128);
    state.bridgeBpmSync = false;
    activeMockWs.onmessage({ data: JSON.stringify({ type: "bpm", bpm: 142.0, sync: true }) });
    assert.equal(syncedBpm, 128, "BPM should not update while bridgeBpmSync is false");
    state.bridgeBpmSync = true;
    bridge.refreshBridgeBpmSync();
    assert.equal(syncedBpm, 142, "refreshBridgeBpmSync must apply cached host BPM when re-enabled");

    // Simulate hw note 67 held -> bridge note 67 must NOT double-trigger
    assert.equal(bridge.midiArbiter.noteOn("hw", 67), true);
    activeMockWs.onmessage({ data: JSON.stringify({ type: "midi", event: "note_on", channel: 0, note: 67, vel: 100 }) });
    // Sequential multi-channel note_on & note_off on note 74 -> both voices must stop, visual stays held after first
    activeMockWs.onmessage({ data: JSON.stringify({ type: "midi", event: "note_on", channel: 2, note: 74, vel: 95 }) });
    activeMockWs.onmessage({ data: JSON.stringify({ type: "midi", event: "note_on", channel: 3, note: 74, vel: 90 }) });
    activeMockWs.onmessage({ data: JSON.stringify({ type: "midi", event: "note_off", channel: 2, note: 74, vel: 0 }) });
    activeMockWs.onmessage({ data: JSON.stringify({ type: "midi", event: "note_off", channel: 3, note: 74, vel: 0 }) });
    assert.deepEqual(
      heldSnapshots.filter(s => s.midi === 74),
      [
        { midi: 74, voiceId: "bridge_ch2_74", stillHeld: true },
        { midi: 74, voiceId: "bridge_ch3_74", stillHeld: false }
      ],
      "Sequential multi-channel note_off must stop each voice and keep visual held until last channel releases"
    );

    // Recorded clip note 72 on ch 2 and ch 3 (not on hw) -> both voiceIds must clean up on disconnect!
    activeMockWs.onmessage({ data: JSON.stringify({ type: "midi", event: "note_on", channel: 2, note: 72, vel: 95 }) });
    activeMockWs.onmessage({ data: JSON.stringify({ type: "midi", event: "note_on", channel: 3, note: 72, vel: 90 }) });
    activeMockWs.onmessage({ data: JSON.stringify({ type: "midi", event: "cc", channel: 0, cc: 64, value: 127 }) });
    activeMockWs.onmessage({ data: JSON.stringify({ type: "midi", event: "pitch_bend", channel: 0, value: 12000 }) });
    // Malformed JSON and missing numeric MIDI fields should not trigger note 0 or reset pitch bend or throw
    activeMockWs.onmessage({ data: "{bad_json" });
    activeMockWs.onmessage({ data: JSON.stringify({ type: "midi", event: "note_on", channel: 0 }) });
    activeMockWs.onmessage({ data: JSON.stringify({ type: "midi", event: "cc", channel: 0, cc: 64 }) });
    activeMockWs.onmessage({ data: JSON.stringify({ type: "midi", event: "pitch_bend", channel: 0 }) });

    assert.equal(receivedEvents.filter(e => e.type === "note_on" && e.midi === 67).length, 0, "Duplicate hw+bridge note must be suppressed");
    assert.equal(receivedEvents.filter(e => e.type === "note_on" && e.midi === 0).length, 0, "Missing note field must NOT trigger MIDI note 0");
    assert.equal(receivedEvents.filter(e => e.type === "note_on" && e.midi === 72).length, 2, "Multi-channel REAPER notes must trigger visualization");
    assert.equal(state.sustainDown, true);
    assert.equal(receivedEvents.filter(e => e.type === "pitch_bend").length, 1, "Missing pitch_bend value must be ignored");
    assert.ok(receivedEvents.some(e => e.type === "pitch_bend" && e.val === 12000));

    // Disconnect restores saved standalone instrument, clears bridge sustain, releases BOTH voiceIds (bridge_ch2_72 & bridge_ch3_72), and leaves hw note 67 untouched
    bridge.disconnectBridge(true);
    assert.equal(bridge.isBridgeConnected(), false);
    assert.equal(currentInstrument, "grand_piano", "Saved instrument should restore on disconnect");
    assert.equal(elements.get("bridgeStatus").style.display, "none");
    assert.equal(state.sustainDown, false, "Bridge sustain must clear on disconnect");
    assert.ok(
      receivedEvents.some(e => e.type === "note_off" && e.midi === 72 && e.voiceId === "bridge_ch2_72" && e.forceCleanup),
      "Stuck bridge note must release with exact voiceId bridge_ch2_72"
    );
    assert.ok(
      receivedEvents.some(e => e.type === "note_off" && e.midi === 72 && e.voiceId === "bridge_ch3_72" && e.forceCleanup),
      "Second channel voiceId bridge_ch3_72 on same MIDI note must also release on disconnect"
    );
    assert.ok(
      !receivedEvents.some(e => e.type === "note_off" && e.midi === 67),
      "Hardware-owned note 67 must NOT be released by bridge disconnect"
    );

    // Reconnecting before hello must NOT show stale 142 BPM from prior session
    bridge.connectBridge({ port: 21549, manual: false, WebSocketImpl: LiveMockWebSocket });
    await new Promise(r => setTimeout(r, 25));
    assert.ok(
      !elements.get("bridgeStatus").innerHTML.includes("142"),
      "Stale BPM from previous session must be cleared on disconnect/reconnect"
    );
    bridge.disconnectBridge(true);

    assert.equal(consoleErrors.length, 0);
    assert.equal(consoleWarns.length, 0);
    console.log("✓ Bridge client + midi-roli unit/mock tests passed (auto-mute, routing, dedup, fast re-strike, multi-channel sequential/disconnect cleanup, malformed MIDI guard, BPM sync, stale BPM reset, zero console errors)");
  } finally {
    console.error = origErr;
    console.warn = origWarn;
  }
}

testSyntaxAndStaticIntegrity();
await testBridgeClientBehavior();
