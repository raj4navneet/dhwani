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

async function testV2Modules() {
  // 1. Humanize engine tests
  const { humanizeNote, humanizeSingleTouch, HUMANIZE_PRESETS } = await import("../js/humanize.js");
  for (const presetId of Object.keys(HUMANIZE_PRESETS)) {
    for (let i = 0; i < 120; i++) {
      const h = humanizeNote({
        midi: 60 + (i % 16),
        stepIndex: i,
        totalSteps: 16,
        beatInBar: i % 4,
        beatsPerBar: 4,
        presetId
      });
      assert.ok(h.velocity >= 0.3 && h.velocity <= 0.92, `Velocity out of natural bounds (${h.velocity}) for ${presetId}`);
      assert.ok(h.velocity < 0.98, `Velocity must never clip to robotic 100% (${h.velocity})`);
      assert.ok(h.delayMs >= 0 && h.delayMs <= 80, `Delay out of bounds (${h.delayMs})`);
      assert.ok(h.durationScale >= 0.75 && h.durationScale <= 1.25, `Duration scale out of bounds`);
    }
  }
  // LH accompaniment must average softer than RH melody
  let lhSum = 0, rhSum = 0;
  for (let i = 0; i < 80; i++) {
    lhSum += humanizeNote({ midi: 48, hand: "lh", presetId: "natural", rng: () => 0.5 }).velocity;
    rhSum += humanizeNote({ midi: 72, hand: "rh", presetId: "natural", rng: () => 0.5 }).velocity;
  }
  assert.ok(lhSum < rhSum, `Expected LH velocity (${lhSum}) < RH velocity (${rhSum})`);
  // Chord voices must roll in increasing delay order
  const c0 = humanizeNote({ midi: 60, chordIndex: 0, chordSize: 3, presetId: "natural", rng: () => 0.5 });
  const c2 = humanizeNote({ midi: 67, chordIndex: 2, chordSize: 3, presetId: "natural", rng: () => 0.5 });
  assert.ok(c2.delayMs > c0.delayMs, "Upper chord voice should roll slightly after bass voice");
  const strictRes = humanizeNote({ midi: 60, chordIndex: 2, chordSize: 3, presetId: "strict", rng: () => 0 });
  assert.equal(strictRes.delayMs, 0, "Strict mode must have zero chord-roll delay");
  const touch = humanizeSingleTouch(64, "natural");
  assert.ok(typeof touch.velocity === "number" && touch.velocity >= 0.4 && touch.velocity <= 0.9, `Single touch velocity out of bounds: ${touch.velocity}`);

  // 2. Spotless Auto-Hand Detector tests
  const { createAutoHandDetector, classifyMidiZone, HAND_SPLIT_MIDI } = await import("../js/hand-detector.js");
  assert.equal(HAND_SPLIT_MIDI, 60);
  assert.equal(classifyMidiZone(36), "lh");
  assert.equal(classifyMidiZone(59), "lh");
  assert.equal(classifyMidiZone(60), "rh");
  assert.equal(classifyMidiZone(84), "rh");

  let tNow = 10000;
  const det = createAutoHandDetector({ nowFn: () => tNow });
  // Idle instant-select LH
  let res = det.noteOn(48, { isRunInProgress: false });
  assert.equal(res.hand, "lh");
  assert.equal(res.changed, true);
  det.noteOff(48);

  // Idle instant-select RH after quiet pause
  tNow += 3000;
  res = det.noteOn(67, { isRunInProgress: false });
  assert.equal(res.hand, "rh");
  assert.equal(res.changed, true);
  det.noteOff(67);

  // Simultaneous LH + RH -> instant "both"
  tNow += 3000;
  det.noteOn(48, { isRunInProgress: false });
  tNow += 60;
  res = det.noteOn(64, { isRunInProgress: false });
  assert.equal(res.hand, "both");
  assert.equal(res.changed, true);
  det.noteOff(48);
  det.noteOff(64);

  // Step 0 two-hand song protection (e.g. Fur Elise opening RH E5=76): must NOT drop LH!
  tNow += 3000;
  det.reset();
  det.setDetectedHand("both");
  res = det.noteOn(76, { isRunInProgress: false, activeTargetMidis: [76] });
  assert.equal(res.hand, "both", "Step 0 opening pickup note of a two-hand song must preserve Both Hands");
  assert.equal(res.changed, false);
  det.noteOff(76);

  // Mid-run active target match protection + long reading pause (>3.5s) must NOT wipe hand
  tNow += 4000;
  res = det.noteOn(50, { isRunInProgress: true, activeTargetMidis: [50, 62] });
  assert.equal(res.hand, "both");
  assert.equal(res.changed, false);
  det.noteOff(50);

  // Mid-run boundary bump guard: single accidental C4 (60) bump during LH run must NOT flip to RH
  tNow += 4000;
  det.reset();
  det.setDetectedHand("lh");
  det.noteOn(53, { isRunInProgress: true, activeTargetMidis: [53] });
  det.noteOff(53);
  tNow += 150;
  res = det.noteOn(60, { isRunInProgress: true, activeTargetMidis: [55] });
  assert.equal(res.hand, "lh", "Single split-boundary bump must not flip hand mid-run");
  assert.equal(res.changed, false);
  det.noteOff(60);

  // Deliberate 2+ note RH streak cleanly switches to RH mid-run (after LH quiet window)
  tNow += 900;
  det.noteOn(64, { isRunInProgress: true, activeTargetMidis: [55] });
  det.noteOff(64);
  tNow += 180;
  res = det.noteOn(67, { isRunInProgress: true, activeTargetMidis: [55] });
  assert.equal(res.hand, "rh", "Deliberate RH streak should switch hand mid-run");
  assert.equal(res.changed, true);
  det.noteOff(67);

  // 3. Practice Pieces & Songs Catalog integrity (inline + lazy-loaded data/scores/*.json)
  const pieces = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "pieces.json"), "utf8"));
  assert.ok(Array.isArray(pieces) && pieces.length >= 100, `Expected >=100 pieces, got ${pieces?.length}`);
  let piecesWithHolds = 0;
  let piecesWithBothHands = 0;
  const seenPieceIds = new Set();
  for (const p of pieces) {
    assert.ok(p.id && !seenPieceIds.has(p.id), `Duplicate or missing piece id: ${p.id}`);
    seenPieceIds.add(p.id);
    assert.ok(p.name && p.composer && p.group && p.level, `Missing metadata on piece ${p.id}`);
    let evList = p.events;
    if (!Array.isArray(evList) && p.scoreUrl) {
      const scorePath = path.join(ROOT, p.scoreUrl.replace(/^\.\//, ""));
      assert.ok(fs.existsSync(scorePath), `Missing lazy score file: ${p.scoreUrl}`);
      const payload = JSON.parse(fs.readFileSync(scorePath, "utf8"));
      evList = Array.isArray(payload) ? payload : payload?.events;
    }
    assert.ok(Array.isArray(evList) && evList.length >= 8, `Too few events on piece ${p.id}`);
    let hasHold = false, hasLh = false, hasRh = false;
    for (const ev of evList) {
      assert.ok(typeof ev.beat === "number" && ev.beat >= 0, `Invalid beat in ${p.id}`);
      assert.ok(typeof ev.dur === "number" && ev.dur > 0, `Invalid dur in ${p.id}`);
      assert.ok(Number.isInteger(ev.midi) && ev.midi >= 21 && ev.midi <= 108, `Invalid MIDI ${ev.midi} in ${p.id}`);
      assert.ok(ev.hand === "lh" || ev.hand === "rh", `Invalid hand ${ev.hand} in ${p.id}`);
      if (ev.dur >= 1.5) hasHold = true;
      if (ev.hand === "lh") hasLh = true;
      if (ev.hand === "rh") hasRh = true;
    }
    if (hasHold) piecesWithHolds++;
    if (hasLh && hasRh) piecesWithBothHands++;
  }
  const clair = pieces.find(p => p.id === "clair_de_lune");
  assert.ok(clair && !clair.events.some(ev => ev.midi === 69), "Clair de Lune (Db Major) must not contain out-of-key A-natural (69)");
  assert.ok(piecesWithHolds >= 10, `Expected >=10 pieces with hold bars, got ${piecesWithHolds}`);
  assert.ok(piecesWithBothHands >= 12, `Expected >=12 two-hand pieces, got ${piecesWithBothHands}`);

  // 3b. Interactive Rainbow Progress Bar Scrubber ratio mapping
  const { computeStepIndexFromRatio } = await import("../js/tutor.js");
  assert.equal(computeStepIndexFromRatio(0, 30), 0);
  assert.equal(computeStepIndexFromRatio(1, 30), 29);
  assert.equal(computeStepIndexFromRatio(0.5, 15), 7);
  assert.equal(computeStepIndexFromRatio(-0.4, 15), 0);
  assert.equal(computeStepIndexFromRatio(1.8, 15), 14);
  assert.equal(computeStepIndexFromRatio(0.5, 1), 0);
  assert.equal(computeStepIndexFromRatio(0.5, 0), 0);

  // 4. Theme Engine (Dark + Light + VS Code-style Custom JSON round-trip)
  const themeStorage = new Map();
  const prevStorage = globalThis.localStorage;
  const styleProps = new Map();
  globalThis.localStorage = {
    getItem: k => (themeStorage.has(k) ? themeStorage.get(k) : null),
    setItem: (k, v) => themeStorage.set(k, String(v)),
    removeItem: k => themeStorage.delete(k)
  };
  globalThis.document = {
    ...globalThis.document,
    documentElement: {
      dataset: {},
      style: { setProperty: (k, v) => styleProps.set(k, v) }
    }
  };
  try {
    const themes = await import("../js/themes.js");
    const all = themes.getAllThemes();
    assert.ok(all.some(t => t.type === "dark"), "Must have dark themes");
    assert.ok(all.some(t => t.type === "light"), "Must have light themes");

    const light = themes.applyThemeToDocument("ivory-light", { persist: true });
    assert.equal(light.type, "light");
    assert.equal(globalThis.document.documentElement.dataset.colorMode, "light");
    assert.equal(styleProps.get("--bg"), light.colors.bg);

    const exported = themes.exportThemeJson({ ...light, name: "My Daylight Studio" });
    const parsed = themes.parseThemeJson(exported);
    assert.equal(parsed.ok, true);
    const saved = themes.saveCustomTheme(parsed.theme);
    assert.ok(saved && !saved.builtin);
    assert.ok(themes.getAllThemes().some(t => t.id === saved.id));
    themes.deleteCustomTheme(saved.id);
    assert.ok(!themes.getAllThemes().some(t => t.id === saved.id));
  } finally {
    globalThis.localStorage = prevStorage;
  }

  // 5. Multi-Tab Hardware LED Leader Arbitration tests
  const { createHardwareLeaderArbiter } = await import("../js/midi-roli.js");
  const channels = new Set();
  class MockBroadcastChannel {
    constructor(name) {
      this.name = name;
      this.onmessage = null;
      channels.add(this);
    }
    postMessage(data) {
      for (const peer of channels) {
        if (peer !== this && peer.name === this.name && peer.onmessage) {
          peer.onmessage({ data });
        }
      }
    }
    close() { channels.delete(this); }
  }
  const sharedStoreMap = new Map();
  const sharedStore = {
    getItem: k => (sharedStoreMap.has(k) ? sharedStoreMap.get(k) : null),
    setItem: (k, v) => sharedStoreMap.set(k, String(v)),
    removeItem: k => sharedStoreMap.delete(k)
  };
  let clk = 5000;
  const tabA = createHardwareLeaderArbiter({ tabId: "tabA", BroadcastChannelImpl: MockBroadcastChannel, storage: sharedStore, nowFn: () => clk });
  const tabB = createHardwareLeaderArbiter({ tabId: "tabB", BroadcastChannelImpl: MockBroadcastChannel, storage: sharedStore, nowFn: () => clk });
  tabA.init();
  assert.equal(tabA.isLeader(), true, "First tab should be LED leader");
  clk += 100;
  tabB.init();
  assert.equal(tabB.isLeader(), true, "New foreground tab should claim LED leadership");
  assert.equal(tabA.isLeader(), false, "Previous tab must immediately yield to prevent overlapping ROLI LEDs");
  assert.equal(tabA.hasOtherTab(), true);

  // Focusing tabA reclaims cleanly
  clk += 100;
  tabA.claim("focus");
  assert.equal(tabA.isLeader(), true);
  assert.equal(tabB.isLeader(), false);

  // Closing tabA hands leadership back to visible tabB automatically
  globalThis.document.visibilityState = "visible";
  tabA.destroy();
  assert.equal(tabB.isLeader(), true, "Remaining visible tab must reclaim LED leadership when leader closes");
  tabB.destroy();

  console.log(`✓ Dhwani v2 module tests passed (humanize, auto-hand detector, ${pieces.length} practice pieces, dark/light/custom themes, multi-tab LED leader arbitration)`);
}

async function testV3Modules() {
  // 1. Music Theory Drills Catalog integrity
  const theoryDrills = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "theory.json"), "utf8"));
  assert.ok(Array.isArray(theoryDrills) && theoryDrills.length >= 8, `Expected >=8 theory drills, got ${theoryDrills?.length}`);
  const seenDrillIds = new Set();
  for (const d of theoryDrills) {
    assert.ok(d.id && !seenDrillIds.has(d.id), `Duplicate/missing theory drill id: ${d.id}`);
    seenDrillIds.add(d.id);
    assert.ok(d.name && d.group && d.level && d.clef, `Missing metadata on theory drill ${d.id}`);
    assert.ok(Array.isArray(d.steps) && d.steps.length >= 4, `Too few steps in theory drill ${d.id}`);
    for (const st of d.steps) {
      assert.ok(Array.isArray(st.notes) && st.notes.length >= 1, `Invalid notes in ${d.id}`);
      for (const m of st.notes) {
        assert.ok(Number.isInteger(m) && m >= 21 && m <= 108, `Invalid MIDI ${m} in ${d.id}`);
      }
    }
  }

  // 2. Grand Staff Notation & Micro-Theory Engine
  const { getKeySignatureInfo, midiToStaffPosition, describeNoteTheory } = await import("../js/notation.js");
  assert.equal(getKeySignatureInfo(0, "ionian").count, 0);
  assert.equal(getKeySignatureInfo(7, "ionian").symbol, "♯");
  assert.equal(getKeySignatureInfo(7, "ionian").count, 1);
  assert.equal(getKeySignatureInfo(5, "ionian").symbol, "♭");
  assert.equal(getKeySignatureInfo(5, "ionian").count, 1);
  assert.equal(getKeySignatureInfo(9, "aeolian").count, 0); // A natural minor = relative of C major

  const midC = midiToStaffPosition(60, false);
  assert.equal(midC.clef, "treble");
  assert.equal(midC.diatonicStep, 28); // Middle C ledger line below Treble staff
  const trebleF4 = midiToStaffPosition(65, false);
  assert.equal(trebleF4.diatonicStep, 31); // Space 1 (F-A-C-E)
  const bassC3 = midiToStaffPosition(48, false);
  assert.equal(bassC3.clef, "bass");
  assert.equal(bassC3.diatonicStep, 21); // Bass Space 2 (All Cows Eat Grass)

  const desc = describeNoteTheory(67, 0, false); // G4 in C
  assert.equal(desc.noteName, "G4");
  assert.equal(desc.solfege, "Sol");
  assert.ok(desc.staffLabel.includes("Treble Line 2"));

  const { buildTheorySteps } = await import("../js/tutor.js");
  const builtSteps = buildTheorySteps(theoryDrills[0]);
  assert.equal(builtSteps.length, theoryDrills[0].steps.length);
  assert.ok(builtSteps[0].theoryPrompt && builtSteps[0].notes.length >= 1);

  // 3. Pokémon-Style Collectible Geometric Badges (Conservatory Pedagogy Thresholds)
  const { BADGE_TIERS, evaluateBadgeTier, renderBadgeSvg, buildBadgeCaseCatalog } = await import("../js/badges.js");
  assert.deepEqual(BADGE_TIERS.map(t => t.minReps), [5, 10, 21, 50]);
  assert.equal(evaluateBadgeTier(4, 100).tierId, "locked");
  assert.equal(evaluateBadgeTier(5, 80).tierId, "locked", "Accuracy below 85% must not unlock Bronze");
  assert.equal(evaluateBadgeTier(5, 85).tierId, "bronze");
  assert.equal(evaluateBadgeTier(10, 90).tierId, "silver");
  assert.equal(evaluateBadgeTier(21, 92).tierId, "gold");
  assert.equal(evaluateBadgeTier(50, 95).tierId, "prism");

  const svgScale = renderBadgeSvg("scale", { pcs: [0, 2, 4, 5, 7, 9, 11] }, BADGE_TIERS[2], 64);
  const svgChord = renderBadgeSvg("chord", { intervals: [0, 4, 7] }, BADGE_TIERS[1], 64);
  const svgArp = renderBadgeSvg("arpeggio", { degrees: [0, 2, 4, 7, 4, 2] }, BADGE_TIERS[0], 64);
  const svgSong = renderBadgeSvg("song", { events: [{ midi: 64, hand: "rh" }, { midi: 67, hand: "rh" }] }, BADGE_TIERS[3], 64);
  const svgTheory = renderBadgeSvg("theory", { clef: "treble" }, BADGE_TIERS[0], 64);
  assert.ok(svgScale.includes("<polygon") && svgScale.includes("tier-gold"));
  assert.ok(svgChord.includes("40,4 70,22") && svgChord.includes("tier-silver"));
  assert.ok(svgArp.includes("M 40 5 L 68 15") && svgArp.includes("tier-bronze"));
  assert.ok(svgSong.includes("<circle") && svgSong.includes("tier-prism"));
  assert.ok(svgTheory.includes("𝄞") && svgTheory.includes("tier-bronze"));

  const mockCatalog = buildBadgeCaseCatalog(
    {
      scales: [{ id: "ionian", name: "Major", pcs: [0, 2, 4, 5, 7, 9, 11] }],
      chords: [{ id: "maj", name: "Major Triad", intervals: [0, 4, 7] }],
      arpeggios: [{ id: "triad_1oct", name: "1-Octave Triad", degrees: [0, 2, 4, 7] }],
      pieces: [{ id: "ode_to_joy", name: "Ode to Joy", events: [{ midi: 64, hand: "rh" }] }],
      theoryDrills: [theoryDrills[0]]
    },
    {
      records: {
        "scale:ionian:0": { key: "scale:ionian:0", count: 6, lastAcc: 94, bestAcc: 94 },
        "chord:maj:0": { key: "chord:maj:0", count: 12, lastAcc: 96, bestAcc: 96 }
      }
    }
  );
  assert.equal(mockCatalog.totalCount, 5);
  assert.equal(mockCatalog.unlockedCount, 2);

  // 4. 1:1 Key-Aligned ROLI Cascade Geometry (Single Source of Truth)
  const { getKeyboardKeyGeometry } = await import("../js/state.js");
  const g49 = getKeyboardKeyGeometry(49);
  assert.equal(g49.start, 36);
  assert.equal(g49.count, 49);
  assert.equal(g49.whiteCount, 29);
  assert.equal(g49.byMidi.size, 49);
  const c4 = g49.byMidi.get(60);
  const cs4 = g49.byMidi.get(61);
  assert.equal(c4.isBlack, false);
  assert.equal(cs4.isBlack, true);
  assert.ok(Math.abs(cs4.centerPct - (c4.leftPct + c4.widthPct)) < 0.001, "C#4 must center exactly on the C4/D4 seam");
  const g24 = getKeyboardKeyGeometry(24);
  assert.equal(g24.whiteCount, 14);
  assert.equal(g24.byMidi.size, 24);

  // 5. Both-Hands L1/L2 x R1/R2 Dynamic Octave Switching (no need to drop to single-hand first!)
  const { state, library } = await import("../js/state.js");
  const { buildTutorSteps, maybeSwitchDynamicOctave } = await import("../js/tutor.js");
  const scalesJson = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "scales.json"), "utf8"));
  library.scales = scalesJson.scales;
  state.progress = { records: {}, history: [], totalReps: 0, streakDays: 0 };
  const dummyEl = () => ({
    textContent: "", innerHTML: "", value: "", style: {}, checked: true,
    setAttribute: () => {},
    classList: { toggle: () => {}, add: () => {}, remove: () => {}, contains: () => false }
  });
  const prevGetEl = globalThis.document.getElementById;
  const skipStageIds = new Set(["cascadeStage", "stepRibbon", "staffStage", "staffSvg", "theoryHud"]);
  globalThis.document.getElementById = id => (skipStageIds.has(id) ? null : (prevGetEl(id) || dummyEl()));
  globalThis.document.querySelectorAll = () => [];
  state.keyCount = 49;
  state.practiceMode = "scale";
  state.scaleAId = "ionian";
  state.scaleAPcs = [0, 2, 4, 5, 7, 9, 11];
  state.root = 0;
  state.handMode = "both";
  state.hand = "both";
  state.lhBaseOct = 48; // L2 (C3)
  state.rhBaseOct = 60; // R1 (C4)
  buildTutorSteps();

  // Simultaneous L1 (C2=36) + R2 (C5=72) while already in Both mode -> switches BOTH immediately!
  state.playingMidiNotes.clear();
  state.playingMidiNotes.add(36);
  state.playingMidiNotes.add(72);
  assert.equal(maybeSwitchDynamicOctave(72), true);
  assert.equal(state.lhBaseOct, 36, "LH should switch to L1 (C2=36) while in Both mode");
  assert.equal(state.rhBaseOct, 72, "RH should switch to R2 (C5=72) while in Both mode");

  // Switching RH back from R2 (72) to R1 (60) when LH is L2 (48) — even though LH's top note IS C4 (60)!
  state.lhBaseOct = 48;
  state.rhBaseOct = 72;
  buildTutorSteps();
  state.playingMidiNotes.clear();
  state.playingMidiNotes.add(60);
  assert.equal(maybeSwitchDynamicOctave(60), true, "RH C4 must switch R2->R1 cleanly without LH's C4 peak blocking it");
  assert.equal(state.rhBaseOct, 60);

  // Sequential independent pending switches (L1=36 + R1=60 -> press C3=48 then C5=72 then D3=50 + D5=74)
  state.lhBaseOct = 36;
  state.rhBaseOct = 60;
  buildTutorSteps();
  state.playingMidiNotes.clear();
  state.playingMidiNotes.add(48);
  maybeSwitchDynamicOctave(48); // arms LH pending L2
  state.playingMidiNotes.delete(48);
  state.playingMidiNotes.add(72);
  maybeSwitchDynamicOctave(72); // arms RH pending R2 without cancelling LH!
  state.playingMidiNotes.delete(72);
  state.playingMidiNotes.add(50);
  assert.equal(maybeSwitchDynamicOctave(50), true, "Playing D3 must confirm LH->L2");
  assert.equal(state.lhBaseOct, 48);
  // Reset tutorIdx to 0 to confirm RH's preserved pending switch wasn't wiped
  state.tutorIdx = 0;
  state.playingMidiNotes.add(74);
  assert.equal(maybeSwitchDynamicOctave(74), true, "Playing D5 must confirm preserved RH->R2");
  assert.equal(state.rhBaseOct, 72);

  // Mid-scale protection: at tutorIdx > 0, pressing C4 or C5 must NEVER switch octaves
  state.tutorIdx = 3;
  assert.equal(maybeSwitchDynamicOctave(60), false, "Mid-scale note must never switch octaves");
  assert.equal(state.rhBaseOct, 72);
  state.playingMidiNotes.clear();

  // 6. Auto Lesson Switch — Live Chord Detection (detectChordMatch)
  const { detectChordMatch } = await import("../js/tutor.js");
  const chordsJson = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "chords.json"), "utf8"));
  library.chords = chordsJson;

  // Cmaj7 root position (C4-E4-G4-B4)
  const cmaj7 = detectChordMatch(new Set([60, 64, 67, 71]), chordsJson);
  assert.ok(cmaj7, "Must detect Cmaj7");
  assert.equal(cmaj7.root, 0);
  assert.equal(cmaj7.chord.id, "maj7");
  assert.equal(cmaj7.inversion, 0);
  assert.equal(cmaj7.isRootPosition, true);
  assert.equal(cmaj7.displayName, "Cmaj7");

  // Cmaj7 1st inversion (E4-G4-B4-C5)
  const cmaj7Inv1 = detectChordMatch(new Set([64, 67, 71, 72]), chordsJson);
  assert.ok(cmaj7Inv1, "Must detect Cmaj7 1st inversion");
  assert.equal(cmaj7Inv1.root, 0);
  assert.equal(cmaj7Inv1.chord.id, "maj7");
  assert.equal(cmaj7Inv1.inversion, 1);
  assert.equal(cmaj7Inv1.isRootPosition, false);

  // Bass disambiguation: C-E-G-A => C6, whereas A-C-E-G => Am7
  const c6 = detectChordMatch(new Set([60, 64, 67, 69]), chordsJson);
  assert.ok(c6, "Must detect C6");
  assert.equal(c6.root, 0);
  assert.equal(c6.chord.id, "maj6");
  const am7 = detectChordMatch(new Set([57, 60, 64, 67]), chordsJson);
  assert.ok(am7, "Must detect Am7");
  assert.equal(am7.root, 9);
  assert.equal(am7.chord.id, "min7");

  // G7 root position (G3-B3-D4-F4)
  const g7 = detectChordMatch(new Set([55, 59, 62, 65]), chordsJson);
  assert.ok(g7, "Must detect G7");
  assert.equal(g7.root, 7);
  assert.equal(g7.chord.id, "dom7");
  assert.equal(g7.inversion, 0);

  // Two-note intervals and octaves must return null (no false lesson switching)
  assert.equal(detectChordMatch(new Set([60, 67]), chordsJson), null, "2-note interval must not trigger chord match");
  assert.equal(detectChordMatch(new Set([48, 60, 72]), chordsJson), null, "Single pitch-class octaves must not trigger chord match");

  // 7. Session State Persistence (Remember last active lesson & workspace across reloads)
  const { saveSessionState, loadSessionState, sanitizeSessionState } = await import("../js/storage.js");
  const arpsJson = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "arpeggios.json"), "utf8"));
  const piecesJson = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "pieces.json"), "utf8"));
  library.arpeggios = arpsJson;
  library.pieces = piecesJson;
  library.theoryDrills = theoryDrills;

  const mockSessionState = {
    practiceMode: "chord",
    root: 9,
    scaleAId: "dorian",
    scaleAPcs: [0, 2, 3, 5, 7, 9, 10],
    chordAId: "min7",
    inversion: 2,
    arpId: "alberti",
    pieceId: "fur_elise",
    theoryDrillId: "bass_landmarks",
    theoryHints: false,
    notationView: "staff",
    handMode: "both",
    hand: "both",
    lhBaseOct: 36,
    rhBaseOct: 72,
    bpm: 108,
    keyTheme: "scale",
    keyCount: 61,
    circleCollapsed: true,
    spiderMode: true,
    compareOpen: true,
    scaleBId: "mixolydian",
    labelMode: "degrees",
    lessonLocked: true
  };
  saveSessionState(mockSessionState, { showFingers: false, autoBpm: true, bpmStep: 8, bpmMax: 150 });
  const restored = loadSessionState(library);
  assert.ok(restored, "Session state must round-trip from localStorage");
  assert.equal(restored.practiceMode, "chord");
  assert.equal(restored.root, 9);
  assert.equal(restored.chordAId, "min7");
  assert.equal(restored.inversion, 2);
  assert.equal(restored.pieceId, "fur_elise");
  assert.equal(restored.notationView, "staff");
  assert.equal(restored.handMode, "both");
  assert.equal(restored.lhBaseOct, 36);
  assert.equal(restored.rhBaseOct, 72);
  assert.equal(restored.bpm, 108);
  assert.equal(restored.keyTheme, "scale");
  assert.equal(restored.keyCount, 61);
  assert.equal(restored.circleCollapsed, true);
  assert.equal(restored.lessonLocked, true);
  assert.equal(restored.showFingers, false);
  assert.equal(restored.autoBpm, true);
  assert.equal(restored.bpmStep, 8);
  assert.equal(restored.bpmMax, 150);

  // Sanitization rejects bogus modes, out-of-range roots, and unknown IDs cleanly
  const sanitized = sanitizeSessionState({
    practiceMode: "invalid_mode",
    root: 99,
    scaleAId: "nonexistent_scale",
    chordAId: "maj7",
    bpm: 999,
    keyCount: 12
  }, library);
  assert.equal(sanitized.practiceMode, undefined);
  assert.equal(sanitized.root, undefined);
  assert.equal(sanitized.scaleAId, undefined);
  assert.equal(sanitized.chordAId, "maj7");
  assert.equal(sanitized.bpm, 300);
  assert.equal(sanitized.keyCount, undefined);

  // 8. Keylight-Style Cascade Engine pure geometry & color tests
  const {
    hexToRgbTuple, resolveCascadeNoteColor,
    mapMidiToCascadeGeometry, computeCascadeBarRect, computeSongPlaybackBarRect,
    computeSequenceLineIntensity
  } = await import("../js/cascade.js");
  assert.equal(hexToRgbTuple("#68a8ff"), "104,168,255");
  assert.equal(hexToRgbTuple("#fff"), "255,255,255");
  assert.equal(resolveCascadeNoteColor({ midi: 60, keyTheme: "rainbow" }), "#ff3b5c");
  assert.equal(resolveCascadeNoteColor({ midi: 48, keyTheme: "ebony" }), "#c8dcff");
  assert.equal(resolveCascadeNoteColor({ midi: 60, keyTheme: "ebony" }), "#faf3e3");
  const klSanitized = sanitizeSessionState({ keyTheme: "keylight" }, library);
  assert.equal(klSanitized, null, "Removed keylight keyTheme must be sanitized out cleanly");

  // Sequence-graduated glow line intensity: immediate next notes brightest white, distant notes dimmer
  const i0 = computeSequenceLineIntensity(0);
  const i1 = computeSequenceLineIntensity(1);
  const i2 = computeSequenceLineIntensity(2);
  const i4 = computeSequenceLineIntensity(4);
  const iFar = computeSequenceLineIntensity(12);
  assert.equal(i0, 1, "Immediate note (seqDist=0) must have peak intensity 1.0");
  assert.ok(i0 > i1 && i1 > i2 && i2 > i4 && i4 >= iFar && iFar >= 0.10, "Sequence line glow intensity must decay monotonically with distance");

  const c4Geom = mapMidiToCascadeGeometry(60, g49);
  const bar0 = computeCascadeBarRect({ keyGeom: c4Geom, stageW: 900, stageH: 300, offsetSteps: 0, stepSpacingPx: 42, durBeats: 1, isSong: false });
  const barHold = computeCascadeBarRect({ keyGeom: c4Geom, stageW: 900, stageH: 300, offsetSteps: 0, stepSpacingPx: 42, durBeats: 3, isSong: true });
  assert.ok(bar0.w >= 8 && bar0.h >= 26, "Cascade bar must have legible dimensions");
  assert.ok(barHold.isHold && barHold.h > bar0.h, "Hold bars in Song mode must be taller than regular notes");
  assert.ok(Math.abs(bar0.centerX - (c4Geom.centerPct / 100) * 900) < 0.01, "Cascade bar must align 1:1 with exact piano key center");

  // Continuous real-beat Song playback scrolling: note approaches hitline then melts smoothly while sounding
  const songAhead = computeSongPlaybackBarRect({ keyGeom: c4Geom, stageW: 900, stageH: 300, beatDelta: 2.0, durBeats: 2.0, pxPerBeat: 56 });
  const songSounding = computeSongPlaybackBarRect({ keyGeom: c4Geom, stageW: 900, stageH: 300, beatDelta: -0.5, durBeats: 2.0, pxPerBeat: 56 });
  assert.equal(songAhead.isSounding, false);
  assert.equal(songSounding.isSounding, true);
  assert.ok(songSounding.bottomY > songAhead.bottomY, "Sounding bar must descend to the hitline");
  assert.ok(songSounding.h < songAhead.h, "Sounding bar must melt smoothly into the key as beatDelta becomes negative");

  // 9. Interactive 90°-Rotated Vertical 3D Cylindrical Tonnetz + Persistent Latched Trail + Isosceles & Compass tests
  const {
    buildTonnetzLattice, findMatchingTonnetzTriangles,
    recordTonnetzPlayedNotes, getTonnetzLatchedState, clearTonnetzLatched,
    getTonnetzViewMetrics, TONNETZ_VISIBLE_HALF_DEG
  } = await import("../js/tonnetz.js");
  const tonnetzC = buildTonnetzLattice(0, { spinAngle: 0 });
  assert.ok(tonnetzC.nodes.length >= 13, `Expected >=13 visible front-cylinder nodes, got ${tonnetzC.nodes.length}`);
  assert.ok(tonnetzC.triangles.length >= 16, `Expected >=16 cylinder triangles, got ${tonnetzC.triangles.length}`);
  const centerNode = tonnetzC.nodes.find(n => n.isCenter);
  assert.ok(centerNode && centerNode.pc === 0, "Center node must match active root");
  // Verify 90-degree vertical rotation: Perfect 5th (G=7, p=+1, m=0) sits directly ABOVE C (y < center.y, x === center.x)
  const gAboveC = tonnetzC.nodes.find(n => n.p === 1 && n.m === 0);
  assert.ok(gAboveC && gAboveC.pc === 7 && gAboveC.y < centerNode.y && Math.abs(gAboveC.x - centerNode.x) < 0.01, "P5 axis must run vertically up the cylinder");

  // Verify EVERY triangle on the cylinder is strictly isosceles (equal M3 & m3 legs) with balanced front proportions
  for (const tri of tonnetzC.triangles) {
    const [v0, v1, v2] = tri.verts;
    const legA = Math.hypot(v2.x - v0.x, v2.y - v0.y);
    const legB = Math.hypot(v2.x - v1.x, v2.y - v1.y);
    assert.ok(Math.abs(legA - legB) < 0.01, `Triangle ${tri.id} must have equal isosceles legs (${legA.toFixed(2)} vs ${legB.toFixed(2)})`);
  }
  const frontMajTri = tonnetzC.triangles.find(t => t.id === "maj_0,0");
  assert.ok(frontMajTri, "Front center Major triad triangle must exist");
  const frontBase = Math.hypot(frontMajTri.verts[1].x - frontMajTri.verts[0].x, frontMajTri.verts[1].y - frontMajTri.verts[0].y);
  const frontLeg = Math.hypot(frontMajTri.verts[2].x - frontMajTri.verts[0].x, frontMajTri.verts[2].y - frontMajTri.verts[0].y);
  assert.ok(frontLeg / frontBase > 0.92 && frontLeg / frontBase < 1.15, `Front isosceles triangle must have balanced proportions (ratio=${(frontLeg / frontBase).toFixed(2)})`);

  // Verify viewing compass metrics: exact heading, visible angular span, and visualized degree range
  const vm0 = getTonnetzViewMetrics(0);
  assert.equal(vm0.centerRounded, 0);
  assert.equal(vm0.spanDeg, TONNETZ_VISIBLE_HALF_DEG * 2);
  assert.equal(vm0.startRounded, (360 - TONNETZ_VISIBLE_HALF_DEG) % 360);
  assert.equal(vm0.endRounded, TONNETZ_VISIBLE_HALF_DEG);
  const vm90 = getTonnetzViewMetrics(-Math.PI / 2);
  assert.equal(vm90.centerRounded, 90);
  assert.equal(vm90.startRounded, 90 - TONNETZ_VISIBLE_HALF_DEG);
  assert.equal(vm90.endRounded, 90 + TONNETZ_VISIBLE_HALF_DEG);
  const vm180 = getTonnetzViewMetrics(Math.PI);
  assert.equal(vm180.centerRounded, 180);
  assert.equal(vm180.startRounded, 180 - TONNETZ_VISIBLE_HALF_DEG);
  assert.equal(vm180.endRounded, 180 + TONNETZ_VISIBLE_HALF_DEG);

  // Verify cylinder spin rotates x coordinates smoothly
  const spun = buildTonnetzLattice(0, { spinAngle: 0.68 });
  const spunC = spun.nodes.find(n => n.p === 0 && n.m === 0);
  assert.ok(spunC && spunC.x > 10, "Spinning cylinder positively must shift center column to the right");

  const cMajMatch = findMatchingTonnetzTriangles(tonnetzC, new Set([0, 4, 7]));
  assert.ok(cMajMatch.some(t => t.quality === "major" && t.rootPc === 0), "C Major (0,4,7) right-pointing triangle must exist");
  const cMinMatch = findMatchingTonnetzTriangles(tonnetzC, new Set([0, 3, 7]));
  assert.ok(cMinMatch.some(t => t.quality === "minor" && t.rootPc === 0), "C Minor (0,3,7) Parallel left-pointing triangle must exist");
  const aMinMatch = findMatchingTonnetzTriangles(tonnetzC, new Set([9, 0, 4]));
  assert.ok(aMinMatch.some(t => t.quality === "minor" && t.rootPc === 9), "A Minor (9,0,4) Relative triangle must exist");
  const cmaj7Matches = findMatchingTonnetzTriangles(tonnetzC, new Set([0, 4, 7, 11]));
  assert.ok(
    cmaj7Matches.some(t => t.quality === "major" && t.rootPc === 0) &&
    cmaj7Matches.some(t => t.quality === "minor" && t.rootPc === 4),
    "Cmaj7 (C-E-G-B) must illuminate both C Major ▷ and E Minor ◁ sharing the E-G edge"
  );

  // Persistent latched trail stays lit until manually cleared
  const {
    computeTonnetzAutoTargetSpin, setTonnetzAutoMoveLocked,
    getTonnetzSpinAngle, resetTonnetzSpin
  } = await import("../js/tonnetz.js");
  resetTonnetzSpin();
  setTonnetzAutoMoveLocked(false, { persist: false });

  // Auto-Move target calculation: E4 (pc=4) centers m=+1 (-30° spin); E Major triad centers m=+1.5 (-45° spin)
  const targetE = computeTonnetzAutoTargetSpin(0, new Set([64]), 64, 0);
  assert.ok(Math.abs(targetE - (-Math.PI / 6)) < 0.001, `Playing E in C should target -30° spin, got ${targetE}`);
  const targetEMaj = computeTonnetzAutoTargetSpin(0, new Set([64, 68, 71]), 71, 0);
  assert.ok(Math.abs(targetEMaj - (-Math.PI / 4)) < 0.001, `Playing E Major in C should target -45° spin, got ${targetEMaj}`);

  clearTonnetzLatched();
  recordTonnetzPlayedNotes(new Set([60, 64, 67]), 67); // Play C Major chord (auto-moves smoothly to center C Major)
  const spinAfterUnlocked = getTonnetzSpinAngle();
  assert.ok(Math.abs(spinAfterUnlocked) > 0.01, "Unlocked Tonnetz Auto-Move must rotate toward played C Major triad");
  recordTonnetzPlayedNotes(new Set([57, 60, 64]), 57); // Then play A Minor chord
  const latched = getTonnetzLatchedState();
  assert.ok(latched.pcs.has(0) && latched.pcs.has(4) && latched.pcs.has(7) && latched.pcs.has(9), "All played notes must remain latched");
  assert.ok(latched.triads.has("major:0") && latched.triads.has("minor:9"), "Both C Major and A Minor triads must stay latched");

  // Locking Tonnetz Auto-Move must keep cylinder fixed even when playing distant chords
  setTonnetzAutoMoveLocked(true, { persist: false });
  const lockedSpin = getTonnetzSpinAngle();
  recordTonnetzPlayedNotes(new Set([64, 68, 71]), 71);
  assert.equal(getTonnetzSpinAngle(), lockedSpin, "Locked Tonnetz Auto-Move must not spin cylinder on played notes");
  setTonnetzAutoMoveLocked(false, { persist: false });
  resetTonnetzSpin();

  clearTonnetzLatched();
  const cleared = getTonnetzLatchedState();
  assert.equal(cleared.pcs.size, 0, "Manual Clear must reset latched notes");
  assert.equal(cleared.triads.size, 0, "Manual Clear must reset latched triads");

  // 10. 12-Tone Pitch Class Circle rigid-body polygon rotation math
  const { computeModeRotation } = await import("../js/circle.js");
  const majorPcs = [0, 2, 4, 5, 7, 9, 11];
  const rotCCW = computeModeRotation(majorPcs, -1); // ⟲ Left / CCW -> Dorian (-60°)
  assert.deepEqual(rotCCW.nextPcs, [0, 2, 3, 5, 7, 9, 10], "CCW rotation of Major must yield Dorian");
  assert.equal(rotCCW.visualDeltaDeg, -60, "CCW rotation of Major (2 semitones) must rotate -60°");
  const rotCW = computeModeRotation(majorPcs, 1);   // ⟳ Right / CW -> Locrian (+30°)
  assert.deepEqual(rotCW.nextPcs, [0, 1, 3, 5, 6, 8, 10], "CW rotation of Major must yield Locrian");
  assert.equal(rotCW.visualDeltaDeg, 30, "CW rotation of Major (1 semitone) must rotate +30°");
  // Round-trip: CCW then CW returns exact original Major polygon and opposite angle
  const rotBack = computeModeRotation(rotCCW.nextPcs, 1);
  assert.deepEqual(rotBack.nextPcs, majorPcs, "CW rotation after CCW must restore exact Major scale");
  assert.equal(rotBack.visualDeltaDeg, 60, "Inverse CW rotation must be +60°");
  // Full 7-mode CCW revolution sums to exact -360° and returns to Major
  let curPcs = [...majorPcs];
  let totalDeg = 0;
  for (let k = 0; k < 7; k++) {
    const step = computeModeRotation(curPcs, -1);
    curPcs = step.nextPcs;
    totalDeg += step.visualDeltaDeg;
  }
  assert.equal(totalDeg, -360, "7 CCW mode rotations must sum to exact -360°");
  assert.deepEqual(curPcs, majorPcs, "7 CCW mode rotations must return to exact starting polygon");
  // Pentatonic 3-semitone gap CW rotation = +90°
  const pentCW = computeModeRotation([0, 2, 4, 7, 9], 1);
  assert.equal(pentCW.visualDeltaDeg, 90, "CW rotation of Major Pentatonic (3-semitone wrap) must be +90°");

  // 11. Auto Lesson Switch — Live Scale Detection (detectScaleMatch)
  const { detectScaleMatch } = await import("../js/tutor.js");
  const scalesFile = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "scales.json"), "utf8"));
  const scalesList = scalesFile.scales;

  // Ascending D Major (D4..D5)
  const dMaj = detectScaleMatch([62, 64, 66, 67, 69, 71, 73, 74], scalesList);
  assert.ok(dMaj, "Must detect ascending D Major");
  assert.equal(dMaj.root, 2);
  assert.equal(dMaj.scale.id, "ionian");
  assert.equal(dMaj.isOctaveClosed, true);

  // Mode root disambiguation: same white keys starting on D -> D Dorian (not C Major!)
  const dDorian = detectScaleMatch([62, 64, 65, 67, 69, 71, 72, 74], scalesList);
  assert.ok(dDorian, "Must detect D Dorian");
  assert.equal(dDorian.root, 2);
  assert.equal(dDorian.scale.id, "dorian");

  // Ascending A Natural Minor (A3..A4)
  const aMin = detectScaleMatch([57, 59, 60, 62, 64, 65, 67, 69], scalesList);
  assert.ok(aMin, "Must detect A Natural Minor");
  assert.equal(aMin.root, 9);
  assert.equal(aMin.scale.id, "aeolian");

  // Descending G Major (G4..G3)
  const gMajDesc = detectScaleMatch([67, 66, 64, 62, 60, 59, 57, 55], scalesList);
  assert.ok(gMajDesc, "Must detect descending G Major");
  assert.equal(gMajDesc.root, 7);
  assert.equal(gMajDesc.scale.id, "ionian");
  assert.equal(gMajDesc.direction, "desc");

  // Single-turnaround scale practice (A Minor up then back down)
  const aMinTurn = detectScaleMatch([57, 59, 60, 62, 64, 65, 67, 69, 67, 65, 64], scalesList);
  assert.ok(aMinTurn, "Must detect up-and-down scale turnaround");
  assert.equal(aMinTurn.root, 9);
  assert.equal(aMinTurn.scale.id, "aeolian");

  // Octave-closed A Minor Pentatonic & C Blues Minor
  const aMinPent = detectScaleMatch([57, 60, 62, 64, 67, 69], scalesList);
  assert.ok(aMinPent, "Must detect A Minor Pentatonic");
  assert.equal(aMinPent.root, 9);
  assert.equal(aMinPent.scale.id, "minor_pent");
  const cBlues = detectScaleMatch([60, 63, 65, 66, 67, 70, 72], scalesList);
  assert.ok(cBlues, "Must detect C Blues Minor");
  assert.equal(cBlues.root, 0);
  assert.equal(cBlues.scale.id, "blues_minor");

  // Stray prefix notes before a clean E Major run must still cleanly detect E Major
  const strayThenEMaj = detectScaleMatch([60, 67, 64, 66, 68, 69, 71, 73, 75, 76], scalesList);
  assert.ok(strayThenEMaj, "Must ignore stray prefix notes and detect E Major suffix");
  assert.equal(strayThenEMaj.root, 4);
  assert.equal(strayThenEMaj.scale.id, "ionian");

  // Reject wide arpeggios, short fragments, and meandering non-scale doodles
  assert.equal(detectScaleMatch([60, 64, 67, 71, 74, 78], scalesList), null, "Wide arpeggio (avg step > 3.1) must not trigger scale detection");
  assert.equal(detectScaleMatch([60, 62, 64, 65], scalesList), null, "4-note fragment must not trigger scale detection");
  assert.equal(detectScaleMatch([60, 62, 60, 64, 62, 65, 64, 67], scalesList), null, "Meandering zig-zag melody must not trigger scale detection");

  // 12. Hydrangea Palettes (Green Root & Pink Root / No Green) + MIDI Port Persistence (ROLI Piano vs Seaboard)
  const palettesJson = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "palettes.json"), "utf8"));
  const palHydrangea = palettesJson.find(p => p.id === "hydrangea");
  const palHydrangeaBlush = palettesJson.find(p => p.id === "hydrangea_blush");
  assert.ok(palHydrangea && palHydrangea.name === "Hydrangea", "Hydrangea palette must exist");
  assert.ok(palHydrangeaBlush && palHydrangeaBlush.name === "Hydrangea Blush", "Hydrangea Blush palette must exist");
  // Verify Hydrangea has green-dominant root and Hydrangea Blush has pink root (no green-dominant channels)
  const parseHexRgb = hex => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
  const [hr, hg, hb] = parseHexRgb(palHydrangea.root);
  assert.ok(hg > hr && hg > hb, "Hydrangea root must be botanical green");
  const [br, bg, bb] = parseHexRgb(palHydrangeaBlush.root);
  assert.ok(br > bg && bb > bg, "Hydrangea Blush root must be pink with no green dominance");
  for (const hex of [palHydrangeaBlush.root, palHydrangeaBlush.scale, palHydrangeaBlush.scaleAlt]) {
    const [r, g, b] = parseHexRgb(hex);
    assert.ok(!(g > r && g > b), `Hydrangea Blush color ${hex} must not be green`);
  }

  const { pickBestPortId } = await import("../js/midi-roli.js");
  const dualPorts = [
    { id: "midi-seaboard", name: "Seaboard RISE 2" },
    { id: "midi-piano", name: "ROLI Piano" }
  ];
  assert.equal(pickBestPortId(dualPorts, "", null), "midi-piano", "ROLI Piano must take auto-pick precedence over Seaboard when no saved preference exists");
  assert.equal(pickBestPortId(dualPorts, "", { id: "old-id", name: "Seaboard RISE 2" }), "midi-seaboard", "Saved user selection (Seaboard) must be remembered even when ROLI Piano is also connected");
  assert.equal(pickBestPortId(dualPorts, "midi-seaboard", { id: "old-piano-id", name: "ROLI Piano" }), "midi-piano", "Remembered ROLI Piano must reclaim selection on hot-plug reconnect after temporary Seaboard fallback");

  // 13. Interactive Hover Help Inspector (resolveHelpEntry)
  const { resolveHelpEntry, HELP_BY_ID } = await import("../js/help.js");
  assert.ok(Object.keys(HELP_BY_ID).length >= 40, "Help registry must cover >=40 core UI controls");
  const mockParentBtn = { nodeType: 1, id: "btnTonnetzAutoLock", tagName: "BUTTON", parentElement: null, getAttribute: () => null, matches: () => false };
  const mockChildSvg = { nodeType: 1, id: "", tagName: "SVG", parentElement: mockParentBtn, getAttribute: () => null, matches: () => false };
  const resolvedLock = resolveHelpEntry(mockChildSvg);
  assert.ok(resolvedLock && resolvedLock.title.includes("Tonnetz Auto-Move Lock") && resolvedLock.target === mockParentBtn, "Child SVG inside button must resolve parent ID help entry");
  const mockFallbackBtn = { nodeType: 1, id: "", tagName: "BUTTON", textContent: "Custom Action", parentElement: null, getAttribute: k => (k === "title" ? "Performs a custom studio action" : null), matches: () => false };
  const resolvedFallback = resolveHelpEntry(mockFallbackBtn);
  assert.ok(resolvedFallback && resolvedFallback.body === "Performs a custom studio action", "Fallback must resolve native title attribute for any control");

  // 14. Non-Sliding Sheet-Paper Grand Staff (Scale Reuse & Multi-Line Stacked Systems) + Step Cards Demo/Loop Sync
  const { computeStaffLayout } = await import("../js/notation.js");
  // Palindromic D Major scale (15 steps: D4..D5..D4) -> must reuse 8 static notes on 1 line with zero sliding
  const dMajMidis = [62, 64, 66, 67, 69, 71, 73, 74, 73, 71, 69, 67, 66, 64, 62];
  const dMajSteps = dMajMidis.map((m, idx) => ({ notes: [m], label: `N${idx}`, fingers: [{ midi: m, f: 1, hand: "rh" }] }));
  const staffAsc = computeStaffLayout(dMajSteps, 2, "scale");
  assert.equal(staffAsc.mode, "reuse", "Palindromic scale must use static bounce-back note reuse (zero sliding)");
  assert.equal(staffAsc.systems.length, 1, "Palindromic scale must fit on 1 static staff line");
  assert.equal(staffAsc.systems[0].length, 8, "8 unique ascending scale steps displayed statically");
  assert.equal(staffAsc.activeColIdx, 2);
  assert.equal(staffAsc.isDescending, false);
  const staffDesc = computeStaffLayout(dMajSteps, 9, "scale"); // 9 -> B4 (col 5 descending)
  assert.equal(staffDesc.mode, "reuse");
  assert.equal(staffDesc.systems[0].length, 8, "Descending pass must keep exact same 8 printed notes (never slides)");
  assert.equal(staffDesc.activeColIdx, 5, "Step 9 of 15-step scale must highlight col 5 going back left");
  assert.equal(staffDesc.isDescending, true);

  // 20-step Song -> must stack into 3 vertical sheet-paper Grand Staff lines (8 + 8 + 4), never slide horizontally
  const song20Steps = Array.from({ length: 20 }, (_, i) => ({ notes: [60 + (i % 8)], label: `S${i}` }));
  const songLine1 = computeStaffLayout(song20Steps, 3, "song");
  assert.equal(songLine1.mode, "sheet", "Songs must use stacked vertical sheet-paper systems");
  assert.equal(songLine1.systems.length, 3, "20 steps at 8/line must produce 3 vertical Grand Staff lines");
  assert.deepEqual(songLine1.systems.map(s => s.length), [8, 8, 4]);
  assert.equal(songLine1.activeSystemIdx, 0);
  assert.equal(songLine1.activeColIdx, 3);
  const songLine2 = computeStaffLayout(song20Steps, 10, "song");
  assert.equal(songLine2.activeSystemIdx, 1, "Step 10 must move highlight down to vertical Line 2 without sliding Line 1");
  assert.equal(songLine2.activeColIdx, 2);

  // Step Cards Demo/Loop playing-note highlight sync
  const { syncStepRibbonPlayingState } = await import("../js/tutor.js");
  const { state: appState } = await import("../js/state.js");
  const prevView = appState.notationView;
  const prevLoop = appState.loopRunning;
  const prevPlaying = new Set(appState.playingMidiNotes);
  const makeMockTile = (midis, pcs) => {
    const cls = new Set(["step-tile"]);
    return {
      dataset: { midis: midis.join(","), pcs: pcs.join(",") },
      classList: {
        toggle: (name, on) => (on ? cls.add(name) : cls.delete(name)),
        contains: name => cls.has(name)
      }
    };
  };
  const tileD4 = makeMockTile([62], [2]);
  const tileE4 = makeMockTile([64], [4]);
  const mockRibbon = { querySelectorAll: () => [tileD4, tileE4] };
  appState.notationView = "steps";
  appState.loopRunning = true;
  appState.playingMidiNotes.clear();
  appState.playingMidiNotes.add(64); // Exact E4
  syncStepRibbonPlayingState(mockRibbon);
  assert.equal(tileD4.classList.contains("is-sounding"), false);
  assert.equal(tileE4.classList.contains("is-sounding"), true, "Exact MIDI match during Demo/Loop must highlight Step Card");
  appState.playingMidiNotes.clear();
  appState.playingMidiNotes.add(50); // Lower-octave D3 during Melody Loop -> falls back to pitch class D
  syncStepRibbonPlayingState(mockRibbon);
  assert.equal(tileD4.classList.contains("is-sounding"), true, "Pitch-class fallback during Melody Loop must highlight matching Step Card");
  assert.equal(tileE4.classList.contains("is-sounding"), false);
  appState.playingMidiNotes.clear();
  prevPlaying.forEach(m => appState.playingMidiNotes.add(m));
  appState.notationView = prevView;
  appState.loopRunning = prevLoop;

  // 15. Pressed Key Color (lighter saturated tint distinct from white), Unified Hover Help Merge, & Emerald Ember Default
  const { computePressedKeyColor } = await import("../js/state.js");
  const pressedEmerald = computePressedKeyColor("#2ed573");
  const pressedEmber = computePressedKeyColor("#ff6b2b");
  assert.notEqual(pressedEmerald.toLowerCase(), "#ffffff", "Pressed key color must remain saturated & distinct from pure white target");
  assert.notEqual(pressedEmber.toLowerCase(), "#ffffff", "Pressed ember root must remain saturated & distinct from pure white target");
  const [peR, peG, peB] = parseHexRgb(pressedEmerald);
  assert.ok(peG > peR && peG > peB && peG >= 200, `Pressed emerald (${pressedEmerald}) must stay vivid lighter green`);
  const [poR, poG, poB] = parseHexRgb(pressedEmber);
  assert.ok(poR > poG && poG > poB && poR >= 220, `Pressed ember (${pressedEmber}) must stay vivid lighter orange`);

  // Unified Hover Help card merges stashed native title with curated selector entry
  const mockBadgeCard = {
    nodeType: 1,
    id: "",
    tagName: "DIV",
    dataset: { helpNativeTitle: "Japanese — Silver Studio Badge (16× reps, 100% best acc)." },
    parentElement: null,
    getAttribute: () => null,
    matches: sel => sel === ".badge-card"
  };
  const mergedBadgeHelp = resolveHelpEntry(mockBadgeCard);
  assert.ok(mergedBadgeHelp && mergedBadgeHelp.title === "Geometric Mastery Badge", "Must match curated .badge-card entry");
  assert.equal(mergedBadgeHelp.detail, "Japanese — Silver Studio Badge (16× reps, 100% best acc).", "Must combine item-specific native title detail into the same single Help Card");

  // 16. Indian Sargam alongside Solfège & Per-Key Collectible Mastery Badges (#148)
  const { SARGAM, SOLFEGE } = await import("../js/state.js");
  assert.equal(SARGAM.length, 12, "SARGAM must define all 12 chromatic svaras");
  assert.deepEqual(SARGAM, ["Sa", "re", "Re", "ga", "Ga", "Ma", "Ma♯", "Pa", "dha", "Dha", "ni", "Ni"]);
  assert.equal(SOLFEGE.length, 12);
  const { describeNoteTheory: describeTheory148 } = await import("../js/notation.js");
  const eInC = describeTheory148(64, 0);
  assert.equal(eInC.solfege, "Mi");
  assert.equal(eInC.sargam, "Ga");
  const dInD = describeTheory148(62, 2);
  assert.equal(dInD.solfege, "Do");
  assert.equal(dInD.sargam, "Sa");
  const gsInD = describeTheory148(68, 2); // 6 semitones above D -> Tivra Ma (Ma♯)
  assert.equal(gsInD.sargam, "Ma♯");

  const { getProgressStatsForItem, formatBadgeKeyName, isKeyedBadgeType } = await import("../js/badges.js");
  assert.equal(isKeyedBadgeType("scale"), true);
  assert.equal(isKeyedBadgeType("chord"), true);
  assert.equal(isKeyedBadgeType("arpeggio"), true);
  assert.equal(isKeyedBadgeType("song"), false);
  assert.equal(isKeyedBadgeType("theory"), false);
  assert.equal(formatBadgeKeyName(2), "D");
  assert.equal(formatBadgeKeyName(9), "A");

  const multiKeyProgress = {
    records: {
      "scale:harmonic_minor:2": { key: "scale:harmonic_minor:2", root: 2, count: 86, lastAcc: 98, bestAcc: 99, bestBpm: 92 },
      "scale:harmonic_minor:9": { key: "scale:harmonic_minor:9", root: 9, count: 12, lastAcc: 94, bestAcc: 95, bestBpm: 80 }
    }
  };
  const dHarmStats = getProgressStatsForItem(multiKeyProgress, "scale", "harmonic_minor", 2);
  const aHarmStats = getProgressStatsForItem(multiKeyProgress, "scale", "harmonic_minor", 9);
  const cHarmStats = getProgressStatsForItem(multiKeyProgress, "scale", "harmonic_minor", 0);
  assert.equal(dHarmStats.reps, 86, "D Harmonic Minor must isolate strictly to root=2");
  assert.equal(aHarmStats.reps, 12, "A Harmonic Minor must isolate strictly to root=9");
  assert.equal(cHarmStats.reps, 0, "Unpracticed C Harmonic Minor (root=0) must remain 0 reps");

  const mockKeyedLib = {
    scales: [{ id: "harmonic_minor", name: "Harmonic Minor", pcs: [0, 2, 3, 5, 7, 8, 11] }],
    chords: [{ id: "maj", name: "Major Triad", intervals: [0, 4, 7] }],
    arpeggios: [{ id: "triad_1oct", name: "1-Octave Triad", degrees: [0, 2, 4, 7] }],
    pieces: [{ id: "ode_to_joy", name: "Ode to Joy", events: [{ midi: 64, hand: "rh" }] }],
    theoryDrills: [theoryDrills[0]]
  };
  const allKeysCat = buildBadgeCaseCatalog(mockKeyedLib, multiKeyProgress, { keyFilter: "all", defaultRoot: 0 });
  const dBadge = allKeysCat.entries.find(e => e.id === "harmonic_minor" && e.root === 2);
  const aBadge = allKeysCat.entries.find(e => e.id === "harmonic_minor" && e.root === 9);
  assert.ok(dBadge && dBadge.name === "D Harmonic Minor" && dBadge.tierId === "prism", "All-keys badge case must show D Harmonic Minor (Prism Holo)");
  assert.ok(aBadge && aBadge.name === "A Harmonic Minor" && aBadge.tierId === "silver", "All-keys badge case must separately show A Harmonic Minor (Silver)");
  assert.equal(allKeysCat.unlockedCount, 2);
  assert.equal(allKeysCat.totalPossibleCount, 38, "3 keyed items * 12 keys + 2 unkeyed = 38 total possible badges");

  const dOnlyCat = buildBadgeCaseCatalog(mockKeyedLib, multiKeyProgress, { keyFilter: 2, defaultRoot: 0 });
  assert.equal(dOnlyCat.totalCount, 5, "Filtering to Key of D shows 1 entry per exercise in Key of D");
  assert.equal(dOnlyCat.unlockedCount, 1, "Only D Harmonic Minor is unlocked in Key of D");
  assert.equal(dOnlyCat.entries[0].name, "D Harmonic Minor");
  assert.equal(dOnlyCat.entries[0].keyLabel, "D");

  // 17. Expanded Multi-Library Song Catalog (Mutopia, OpenScore CC0, MuseScore PD, ROLI Classics) & Zero-Dependency MIDI/MusicXML Importer (#149)
  const { parseMidiToPiece, parseMusicXmlToPiece, computePieceMetrics } = await import("../js/score-importer.js");
  const allPieces = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "pieces.json"), "utf8"));
  assert.ok(allPieces.length >= 100, `Expected >=100 pieces, got ${allPieces.length}`);
  const srcCounts = {};
  const seenIds = new Set();
  const seenSourceUrls = new Set();
  for (const p of allPieces) {
    assert.ok(!seenIds.has(p.id), `Duplicate piece id: ${p.id}`);
    seenIds.add(p.id);
    assert.ok(p.source && p.license, `Piece ${p.id} must declare source and license`);
    srcCounts[p.source] = (srcCounts[p.source] || 0) + 1;
    if (p.scoreUrl) {
      assert.ok(p.sourceUrl && /^https:\/\//.test(p.sourceUrl), `Open-library piece ${p.id} must have valid https sourceUrl`);
      assert.ok(!seenSourceUrls.has(p.sourceUrl), `Duplicate sourceUrl: ${p.sourceUrl} (${p.id})`);
      seenSourceUrls.add(p.sourceUrl);
      assert.equal(p.events, undefined, `Lazy piece ${p.id} must keep raw events out of data/pieces.json`);
      const sp = path.join(ROOT, p.scoreUrl.replace(/^\.\//, ""));
      assert.ok(fs.existsSync(sp), `Score JSON missing: ${sp}`);
      const sc = JSON.parse(fs.readFileSync(sp, "utf8"));
      assert.ok(Array.isArray(sc.events) && sc.events.length >= 16, `Lazy piece ${p.id} must contain >=16 events`);
      for (let i = 0; i < sc.events.length; i++) {
        const ev = sc.events[i];
        assert.ok(Number.isInteger(ev.f) && ev.f >= 1 && ev.f <= 5, `Invalid fingering ${ev.f} in ${p.id}`);
        if (i > 0) assert.ok(ev.beat >= sc.events[i - 1].beat - 0.001, `Unsorted events in ${p.id}`);
      }
      const m = computePieceMetrics(sc.events, p.timeSig);
      assert.equal(p.minMidi, m.minMidi, `minMidi mismatch on ${p.id}`);
      assert.equal(p.maxMidi, m.maxMidi, `maxMidi mismatch on ${p.id}`);
      assert.equal(p.fits49Key, m.fits49Key, `fits49Key mismatch on ${p.id}`);
    }
  }
  assert.ok((srcCounts["ROLI Classics"] || 0) >= 22, "Must preserve all 22 original ROLI Classics inline pieces");
  assert.ok((srcCounts["Mutopia"] || 0) >= 20, "Must include >=20 Mutopia Project pieces");
  assert.ok((srcCounts["OpenScore"] || 0) >= 10, "Must include >=10 OpenScore CC0 pieces");
  assert.ok((srcCounts["MuseScore PD"] || 0) >= 20, "Must include >=20 ASAP/MuseScore PD pieces");

  // Confirm zero unreferenced orphan JSON files inside data/scores/
  const refScoreFiles = new Set(allPieces.filter(p => p.scoreUrl).map(p => path.basename(p.scoreUrl)));
  const diskScoreFiles = fs.readdirSync(path.join(ROOT, "data", "scores")).filter(f => f.endsWith(".json"));
  const orphans = diskScoreFiles.filter(f => !refScoreFiles.has(f));
  assert.equal(orphans.length, 0, `Unexpected orphan score files: ${orphans.join(", ")}`);

  // Synthetic Format 1 multi-track Standard MIDI File (Tempo=120, 3/4, D Major, Track1=RH, Track2=LH)
  const chunk = (id, data) => {
    const b = new Uint8Array(8 + data.length);
    for (let i = 0; i < 4; i++) b[i] = id.charCodeAt(i);
    const len = data.length;
    b[4] = (len >>> 24) & 255; b[5] = (len >>> 16) & 255; b[6] = (len >>> 8) & 255; b[7] = len & 255;
    b.set(data, 8);
    return b;
  };
  const mthd = chunk("MThd", [0, 1, 0, 3, 0x01, 0xe0]); // Format 1, 3 tracks, 480 TPQ
  const tMeta = chunk("MTrk", [
    0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20, // 500000 us/q = 120 BPM
    0x00, 0xff, 0x58, 0x04, 0x03, 0x02, 0x18, 0x08, // 3/4
    0x00, 0xff, 0x59, 0x02, 0x02, 0x00, // 2 sharps major = D Major
    0x00, 0xff, 0x2f, 0x00
  ]);
  const tRH = chunk("MTrk", [
    0x00, 0xff, 0x03, 0x02, 0x52, 0x48, // "RH"
    0x00, 0x90, 62, 90, 0x83, 0x60, 0x80, 62, 0, // D4 quarter (480 ticks)
    0x00, 0x90, 66, 90, 0x83, 0x60, 0x80, 66, 0, // F#4 quarter
    0x00, 0x90, 69, 90, 0x83, 0x60, 0x80, 69, 0, // A4 quarter
    0x00, 0xff, 0x2f, 0x00
  ]);
  const tLH = chunk("MTrk", [
    0x00, 0xff, 0x03, 0x02, 0x4c, 0x48, // "LH"
    0x00, 0x91, 50, 80, 0x8b, 0x20, 0x81, 50, 0, // D3 dotted half (1440 ticks)
    0x00, 0xff, 0x2f, 0x00
  ]);
  const totalLen = mthd.length + tMeta.length + tRH.length + tLH.length;
  const smf = new Uint8Array(totalLen);
  let off = 0;
  for (const part of [mthd, tMeta, tRH, tLH]) { smf.set(part, off); off += part.length; }
  const midiPiece = parseMidiToPiece(smf, { fileName: "synthetic_waltz.mid" });
  assert.equal(midiPiece.bpm, 120);
  assert.equal(midiPiece.timeSig, "3/4");
  assert.equal(midiPiece.key, "D Major");
  assert.equal(midiPiece.root, 2);
  assert.equal(midiPiece.events.filter(e => e.hand === "rh").length, 3);
  assert.equal(midiPiece.events.filter(e => e.hand === "lh").length, 1);
  assert.equal(midiPiece.fits49Key, true);

  // Synthetic 2-staff Grand Staff MusicXML (with Vocal decoy part to verify Piano selection + tie merge + fingering preservation)
  const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>Test Lieder Piece</work-title></work>
  <identification><creator type="composer">Test Composer</creator></identification>
  <part-list>
    <score-part id="P1"><part-name>Voice</part-name></score-part>
    <score-part id="P2"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>1</divisions></attributes><note><pitch><step>A</step><octave>5</octave></pitch><duration>4</duration></note></measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>1</fifths><mode>major</mode></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
      </attributes>
      <direction><sound tempo="104"/></direction>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><tie type="start"/><staff>1</staff><notations><technical><fingering>3</fingering></technical></notations></note>
      <note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><staff>1</staff></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><tie type="stop"/><staff>1</staff></note>
      <backup><duration>8</duration></backup>
      <note><pitch><step>G</step><octave>3</octave></pitch><duration>8</duration><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
  const xmlPiece = await parseMusicXmlToPiece(sampleXml, { fileName: "test_lieder.musicxml" });
  assert.equal(xmlPiece.name, "Test Lieder Piece");
  assert.equal(xmlPiece.composer, "Test Composer");
  assert.equal(xmlPiece.key, "G Major");
  assert.equal(xmlPiece.bpm, 104);
  assert.equal(xmlPiece.events.filter(e => e.hand === "rh").length, 2, "Tied G4 must merge into 1 sustained event alongside B4");
  const g4Ev = xmlPiece.events.find(e => e.midi === 67 && e.hand === "rh");
  assert.ok(g4Ev && g4Ev.dur === 4 && g4Ev.f === 3, "Tied G4 must sum duration to 4 beats and keep explicit fingering 3");
  assert.equal(xmlPiece.events.filter(e => e.hand === "lh").length, 1);

  // Synthetic SINGLE-PART Grand Staff MusicXML (regression guard against <part\b matching <part-list> or <note\b matching <notehead>)
  const singlePartXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>Solo Piano Study</work-title></work>
  <part-list>
    <score-part id="P1"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths><mode>major</mode></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <measure-style><slash type="start"/></measure-style>
      </attributes>
      <direction><direction-type><words>Moderato</words></direction-type><sound tempo="112"/></direction>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><staff>1</staff><notehead>normal</notehead></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><staff>1</staff></note>
      <backup><duration>4</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
  const soloXmlPiece = await parseMusicXmlToPiece(singlePartXml, { fileName: "solo_piano.musicxml" });
  assert.equal(soloXmlPiece.name, "Solo Piano Study");
  assert.equal(soloXmlPiece.bpm, 112);
  assert.equal(soloXmlPiece.events.filter(e => e.hand === "rh").length, 2, "Single-part MusicXML must preserve both RH notes");
  assert.equal(soloXmlPiece.events.filter(e => e.hand === "lh").length, 1, "Single-part MusicXML must preserve LH note");

  // Confirm new Browse Song controls have Hover Help entries
  const mockImportBtn = { nodeType: 1, id: "", tagName: "BUTTON", parentElement: null, getAttribute: () => null, matches: s => s === "#btnImportScore" };
  assert.ok(resolveHelpEntry(mockImportBtn)?.title.includes("Import MIDI"), "#btnImportScore must have a Hover Help entry");
  const mockFits49Btn = { nodeType: 1, id: "", tagName: "BUTTON", parentElement: null, getAttribute: () => null, matches: s => s === "#btnLibFits49" };
  assert.ok(resolveHelpEntry(mockFits49Btn)?.title.includes("49-Key"), "#btnLibFits49 must have a Hover Help entry");

  // 18. Live Open-Library Search (online-search.js) & Local Studio Routing Server (scripts/dhwani_server.mjs) (#150)
  const {
    parseOpenScoreCorpusEntries, parseAsapCsvEntries, parseBitMidiResults,
    matchOnlineCatalog, findExistingLibraryPiece, buildPortalSearchLinks
  } = await import("../js/online-search.js");

  const osParsed = parseOpenScoreCorpusEntries([
    { in: "../scores/Schubert,_Franz/Winterreise,_D.911/01_Gute_Nacht/lc1.mscx", out: "../scores/Schubert,_Franz/Winterreise,_D.911/01_Gute_Nacht/lc1.mxl" },
    { in: "../scores/Abbott,_Jane_Bingham/_/Just_for_Today/lc2.mscx", out: "../scores/Abbott,_Jane_Bingham/_/Just_for_Today/lc2.mxl" }
  ]);
  assert.equal(osParsed.length, 2);
  assert.equal(osParsed[0].composer, "Franz Schubert");
  assert.ok(osParsed[0].name.includes("Gute Nacht") && osParsed[0].name.includes("Winterreise"));
  assert.equal(osParsed[0].license, "CC0-1.0");
  assert.ok(osParsed[0].downloadUrl.startsWith("https://raw.githubusercontent.com/OpenScore/Lieder/main/scores/"));

  const asapParsed = parseAsapCsvEntries([
    "composer,title,folder,xml_score,midi_score",
    "Chopin,Ballade_1,Chopin/Ballades/1,Chopin/Ballades/1/xml_score.musicxml,Chopin/Ballades/1/midi_score.mid",
    "Prokofiev,Toccata,Prokofiev/Toccata,Prokofiev/Toccata/xml_score.musicxml,Prokofiev/Toccata/midi_score.mid"
  ].join("\n"));
  assert.equal(asapParsed.length, 1, "Prokofiev must remain excluded from ASAP open-library search");
  assert.equal(asapParsed[0].composer, "Frédéric Chopin");
  assert.equal(asapParsed[0].format, "musicxml");
  assert.ok(asapParsed[0].fallbackDownloadUrl.endsWith("midi_score.mid"));

  const bitParsed = parseBitMidiResults({
    result: { results: [{ id: 42, name: "Blank_Space_Piano.mid", slug: "blank-space-piano-mid", plays: 1234, url: "/blank-space-piano-mid", downloadUrl: "/uploads/42.mid" }] }
  });
  assert.equal(bitParsed.length, 1);
  assert.equal(bitParsed[0].name, "Blank Space Piano");
  assert.equal(bitParsed[0].downloadUrl, "https://bitmidi.com/uploads/42.mid");

  const matchedOs = matchOnlineCatalog(osParsed, "schubert nacht");
  assert.equal(matchedOs.length, 1);
  assert.equal(matchedOs[0].composer, "Franz Schubert");

  const dupHit = findExistingLibraryPiece({ id: "x", name: "Other", sourceUrl: allPieces.find(p => p.source === "OpenScore").sourceUrl }, allPieces);
  assert.ok(dupHit, "Already-bundled OpenScore pieces must be detected as In Library by sourceUrl");

  const portalLinks = buildPortalSearchLinks("Taylor Swift Blank Space");
  assert.ok(portalLinks.some(l => l.url.includes("musescore.com") && l.url.includes("Taylor%20Swift%20Blank%20Space")));
  assert.ok(portalLinks.some(l => l.url.includes("musopen.org") && l.url.includes("Taylor%20Swift%20Blank%20Space")));

  // Local Studio Routing Server security guards & live ephemeral HTTP routes
  const osMod = await import("node:os");
  const {
    isAllowedRemoteUrl, safeResolveInboxFile, parseMutopiaSearchHtml, createDhwaniServer
  } = await import("../scripts/dhwani_server.mjs");

  assert.equal(isAllowedRemoteUrl("https://www.mutopiaproject.org/ftp/ChopinFF/O28/Chop-28-4/Chop-28-4.mid"), true);
  assert.equal(isAllowedRemoteUrl("https://raw.githubusercontent.com/OpenScore/Lieder/main/scores/a.mxl"), true);
  assert.equal(isAllowedRemoteUrl("https://bitmidi.com/uploads/101867.mid"), true);
  assert.equal(isAllowedRemoteUrl("http://www.mutopiaproject.org/ftp/a.mid"), false, "Plain HTTP must be rejected");
  assert.equal(isAllowedRemoteUrl("https://127.0.0.1/secret"), false, "Localhost must be rejected");
  assert.equal(isAllowedRemoteUrl("https://169.254.169.254/latest/meta-data/"), false, "Cloud metadata IP must be rejected");
  assert.equal(isAllowedRemoteUrl("https://evil.example.com/score.mid"), false, "Non-allowlisted host must be rejected");

  const mutSampleHtml = `<table class="table-bordered result-table"><tr><td>Nocturne in E-flat</td><td>by F. Chopin (1810-1849)</td><td>Op. 9 No. 2</td><td>Public Domain</td><td><a href="https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=123">Info</a> <a href="https://www.mutopiaproject.org/ftp/ChopinFF/O9/noct9-2/noct9-2.mid">MID</a></td></tr></table>`;
  const mutRows = parseMutopiaSearchHtml(mutSampleHtml, 10);
  assert.equal(mutRows.length, 1);
  assert.equal(mutRows[0].composer, "F. Chopin");
  assert.equal(mutRows[0].name, "Nocturne in E-flat (Op. 9 No. 2)");
  assert.equal(mutRows[0].viaRouter, true);

  const tmpBase = fs.mkdtempSync(path.join(osMod.tmpdir(), "dhwani-router-test-"));
  const tmpInbox = path.join(tmpBase, "inbox");
  const tmpUserSongs = path.join(tmpBase, "user-songs");
  fs.mkdirSync(tmpInbox, { recursive: true });
  fs.writeFileSync(path.join(tmpInbox, "Blank_Space_Test.mid"), smf);
  fs.writeFileSync(path.join(tmpInbox, "notes.txt"), "not a score");

  assert.ok(safeResolveInboxFile(tmpInbox, "Blank_Space_Test.mid"), "Valid .mid in inbox must resolve");
  assert.equal(safeResolveInboxFile(tmpInbox, "../etc/passwd"), null, "Path traversal must be blocked");
  assert.equal(safeResolveInboxFile(tmpInbox, "notes.txt"), null, "Non-score extension must be blocked");

  const testSrv = createDhwaniServer({ rootDir: ROOT, inboxDir: tmpInbox, userSongsDir: tmpUserSongs });
  await new Promise(resolve => testSrv.listen(0, "127.0.0.1", resolve));
  try {
    const port = testSrv.address().port;
    const base = `http://127.0.0.1:${port}`;
    const healthRes = await fetch(`${base}/api/health`).then(r => r.json());
    assert.equal(healthRes.ok, true);
    assert.equal(healthRes.server, "dhwani-studio-router");
    assert.equal(healthRes.inboxCount, 1);

    const inboxRes = await fetch(`${base}/api/inbox/list`).then(r => r.json());
    assert.equal(inboxRes.items.length, 1);
    assert.equal(inboxRes.items[0].fileName, "Blank_Space_Test.mid");

    const traversalStatus = (await fetch(`${base}/api/inbox/file?name=..%2Fnotes.txt`)).status;
    assert.equal(traversalStatus, 404, "Inbox path traversal over HTTP must return 404");

    const ssrfStatus = (await fetch(`${base}/api/online/fetch?url=${encodeURIComponent("https://169.254.169.254/latest")}`)).status;
    assert.equal(ssrfStatus, 403, "Disallowed remote fetch host must return 403");

    const saveRes = await fetch(`${base}/api/user-songs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(midiPiece)
    });
    assert.equal(saveRes.status, 200);
    const listUser = await fetch(`${base}/api/user-songs`).then(r => r.json());
    assert.equal(listUser.pieces.length, 1);
    assert.equal(listUser.pieces[0].id, midiPiece.id);
    const delRes = await fetch(`${base}/api/user-songs?id=${encodeURIComponent(midiPiece.id)}`, { method: "DELETE" });
    assert.equal(delRes.status, 200);
    const listAfterDel = await fetch(`${base}/api/user-songs`).then(r => r.json());
    assert.equal(listAfterDel.pieces.length, 0);
  } finally {
    await new Promise(resolve => testSrv.close(resolve));
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }

  const mockOnlineToggle = { nodeType: 1, id: "", tagName: "BUTTON", parentElement: null, getAttribute: () => null, matches: s => s === "#btnLibOnlineToggle" };
  assert.ok(resolveHelpEntry(mockOnlineToggle)?.title.includes("Open-Library Search"), "#btnLibOnlineToggle must have Hover Help");
  const mockAddBtn = { nodeType: 1, id: "", tagName: "BUTTON", parentElement: null, getAttribute: () => null, matches: s => s === ".btn-add-library" };
  assert.ok(resolveHelpEntry(mockAddBtn)?.title.includes("Add to Library"), ".btn-add-library must have Hover Help");

  // 19. Hardware-Clock Song Demo Scheduler & Exact 1/24-Beat Triplet/Tempo Fidelity (#151)
  const { computeSongNoteSchedule } = await import("../js/tutor.js");
  // Fast 16th-note repeated-pitch step (0.25 beat at 120 BPM = 125ms gap)
  const fastSched = computeSongNoteSchedule({
    step: { beat: 2.0, dur: 0.25, notes: [64, 67, 72], fingers: [{ midi: 64, hand: "rh", dur: 0.25 }, { midi: 67, hand: "rh", dur: 0.25 }, { midi: 72, hand: "rh", dur: 0.25 }] },
    nextStep: { beat: 2.25, dur: 0.25, notes: [64] },
    nextSamePitchByMidi: new Map([[64, 2.25]]),
    baseBeat: 0,
    startAudioTime: 10.0,
    secPerBeat: 0.5, // 120 BPM
    beatsPerBar: 4,
    stepIdx: 4,
    totalSteps: 16,
    humanizePreset: "expressive",
    rng: () => 0.9
  });
  assert.equal(fastSched.stepAudioTime, 11.0, "Beat 2.0 at 120 BPM from startAudioTime=10.0 must anchor at exactly 11.0s");
  for (const n of fastSched.notes) {
    assert.ok(n.startTime >= 11.0 && n.startTime <= 11.018, `Fast 16th humanize delay must stay clamped <=18ms, got ${((n.startTime - 11.0) * 1000).toFixed(1)}ms`);
    assert.ok(n.durationSec < 0.135, `Fast 16th duration (${(n.durationSec * 1000).toFixed(0)}ms) must not bloat to 160ms`);
  }
  const repeatedE4 = fastSched.notes.find(n => n.midi === 64);
  assert.ok(repeatedE4.durationSec <= 0.11, `Repeated pitch must lift damper cleanly before next strike (${(repeatedE4.durationSec * 1000).toFixed(0)}ms)`);

  // Verify 1/24-beat triplet precision & document-level Part 1 tempo fallback in parseMusicXmlToPiece
  const tripletXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list>
    <score-part id="P1"><part-name>Voice</part-name></score-part>
    <score-part id="P2"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1"><direction><sound tempo="70"/></direction><attributes><divisions>6</divisions></attributes><note><rest/><duration>6</duration></note></measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes><divisions>6</divisions><key><fifths>0</fifths><mode>major</mode></key><time><beats>3</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><staff>1</staff></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><staff>1</staff></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><staff>1</staff></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><staff>1</staff></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><staff>1</staff></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><staff>1</staff></note>
      <backup><duration>12</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>6</duration><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
  const tripPiece = await parseMusicXmlToPiece(tripletXml, { fileName: "triplet_test.musicxml" });
  assert.equal(tripPiece.bpm, 70, "Must recover Part 1 document-level tempo=70 when Piano part omits <sound tempo>");
  const rhTrip = tripPiece.events.filter(e => e.hand === "rh");
  assert.equal(rhTrip.length, 6, "All 6 16th-triplet notes must remain distinct");
  for (let i = 1; i < rhTrip.length; i++) {
    const gap = rhTrip[i].beat - rhTrip[i - 1].beat;
    assert.ok(Math.abs(gap - 1 / 6) < 0.002, `16th-triplet gap must be exact 1/6 beat (~0.1667), got ${gap}`);
  }
  const lhTrip = tripPiece.events.find(e => e.hand === "lh");
  assert.equal(lhTrip.beat, 0, "Excessive <backup> must clamp cleanly to measureStartBeat (0)");

  // Confirm refreshed OpenScore Der Lindenbaum has authentic 70 BPM and exact 1/6-beat triplets
  const linden = allPieces.find(p => p.id === "os_schubert_der_lindenbaum_winterreise");
  assert.equal(linden?.bpm, 70, "Schubert Der Lindenbaum must retain authentic 70 BPM");
  const lindenEvs = JSON.parse(fs.readFileSync(path.join(ROOT, linden.scoreUrl.replace(/^\.\//, "")), "utf8")).events;
  const lindenBeats = [...new Set(lindenEvs.map(e => e.beat))].sort((a, b) => a - b);
  assert.ok(Math.abs((lindenBeats[1] - lindenBeats[0]) - 1 / 6) < 0.002, "Der Lindenbaum opening 16th-note triplets must be exact 1/6 beat");

  // 20. Music Play Bar, Collapsible Left/Right Sidebars + Info Sub-Sections, & Staff Note Highlight Fix (#152)
  const infoCollapsedSaved = sanitizeSessionState({ circleCollapsed: true, infoCollapsed: true }, library);
  assert.equal(infoCollapsedSaved.circleCollapsed, true);
  assert.equal(infoCollapsedSaved.infoCollapsed, true);

  const { renderGrandStaff, syncStaffPlayingNotes } = await import("../js/notation.js");
  const makeMockSvg = () => {
    let html = "";
    return {
      dataset: {},
      setAttribute() {},
      closest() { return null; },
      querySelectorAll() { return []; },
      get innerHTML() { return html; },
      set innerHTML(v) { html = v; }
    };
  };
  const songSteps152 = [
    { notes: [46, 70], fingers: [{ midi: 46, f: 1, hand: "lh", dur: 1 }, { midi: 70, f: 5, hand: "rh", dur: 1 }], dur: 1, label: "B♭2 + B♭4" },
    { notes: [63, 67], fingers: [{ midi: 63, f: 1, hand: "rh", dur: 1 }, { midi: 67, f: 3, hand: "rh", dur: 1 }], dur: 1, label: "E♭4 + G4" }
  ];
  // Automated Demo playback with lingering previous-beat notes (63, 67) while on step 0 (46, 70) -> ZERO ghost notes and ZERO outer halo ring!
  const mockStaffDemo = makeMockSvg();
  renderGrandStaff(mockStaffDemo, {
    steps: songSteps152,
    currentIdx: 0,
    practiceMode: "song",
    playingMidis: new Set([70, 63, 67]),
    isAutomatedPlayback: true,
    root: 3, // Eb Major
    scaleId: "ionian",
    useFlats: true,
    keyTheme: "scale"
  });
  assert.ok(!mockStaffDemo.innerHTML.includes('rx="10.5"'), "Outer oval halo ring must be removed from Staff Notes");
  assert.ok(!mockStaffDemo.innerHTML.includes("staff-ghost-note"), "Lingering Demo/Loop notes must NOT render as ghost noteheads inside the active column");
  assert.ok(mockStaffDemo.innerHTML.includes("B♭4"), "Flat-key song must spell B♭4 instead of A♯4");
  assert.ok(mockStaffDemo.innerHTML.includes('data-midi="70"'), "Active target notehead must expose data-midi for 0.05ms in-place sync");
  assert.ok(mockStaffDemo.innerHTML.includes('is-current-note is-pressed" data-midi="70"'), "Currently pressed target MIDI 70 must render in pressed state");
  assert.ok(mockStaffDemo.innerHTML.includes('is-current-note" data-midi="46"'), "Unpressed target MIDI 46 must remain crisp white target");

  // Manual play with a wrong note (65) -> ghost note renders for wrong note, but NOT duplicated for matching target 70
  const mockStaffLive = makeMockSvg();
  renderGrandStaff(mockStaffLive, {
    steps: songSteps152,
    currentIdx: 0,
    practiceMode: "song",
    playingMidis: new Set([70, 65]),
    isAutomatedPlayback: false,
    root: 3,
    scaleId: "ionian",
    useFlats: true,
    keyTheme: "scale"
  });
  const ghostCount = (mockStaffLive.innerHTML.match(/staff-ghost-note/g) || []).length;
  assert.equal(ghostCount, 1, "Manual play should show exactly 1 ghost notehead for non-target MIDI 65 and zero duplicate for matching target 70");

  // Verify in-place syncStaffPlayingNotes toggles fill/stroke without SVG rebuild
  const mockNoteAttrs = { fill: "#ffffff", stroke: "#2ed573", "stroke-width": "1.8" };
  const mockCls = new Set(["staff-notehead", "is-current-note"]);
  const mockNoteEl = {
    dataset: { midi: "70", targetFill: "#ffffff", targetStroke: "#2ed573", targetSw: "1.8", pressedFill: "#9af2be", pressedStroke: "#f4f3ef", pressedSw: "1.6" },
    classList: { toggle: (k, on) => (on ? mockCls.add(k) : mockCls.delete(k)), contains: k => mockCls.has(k) },
    setAttribute: (k, v) => { mockNoteAttrs[k] = v; }
  };
  syncStaffPlayingNotes({ querySelectorAll: () => [mockNoteEl] }, new Set([70]));
  assert.equal(mockNoteEl.classList.contains("is-pressed"), true);
  assert.equal(mockNoteAttrs.fill, "#9af2be");
  syncStaffPlayingNotes({ querySelectorAll: () => [mockNoteEl] }, new Set());
  assert.equal(mockNoteEl.classList.contains("is-pressed"), false);
  assert.equal(mockNoteAttrs.fill, "#ffffff");

  // Hover Help entries for Music Play Bar & Collapsible Sidebars
  const mockPlayBar = { nodeType: 1, id: "musicPlayBar", tagName: "DIV", parentElement: null, getAttribute: () => null, matches: () => false };
  assert.ok(resolveHelpEntry(mockPlayBar)?.title.includes("Transport Bar"), "#musicPlayBar must have Hover Help");
  const mockRightCol = { nodeType: 1, id: "btnCollapseRightSidebar", tagName: "BUTTON", parentElement: null, getAttribute: () => null, matches: () => false };
  assert.ok(resolveHelpEntry(mockRightCol)?.title.includes("Right Lesson Info"), "#btnCollapseRightSidebar must have Hover Help");

  // 21. FreeMidi.org Live Search, Direct URL Import & Router Session Proxy (#153)
  const {
    parseFreeMidiUrl, parseFreeMidiSearchHtml, parseFreeMidiArtistHtml, parseFreeMidiSongPageHtml,
    isAllowedRemoteUrl: isAllowedUrl153, createDhwaniServer: createServer153
  } = await import("../scripts/dhwani_server.mjs");
  const { isFreeMidiUrl, buildPortalSearchLinks: buildPortals153 } = await import("../js/online-search.js");

  // URL validator & SSRF security
  assert.equal(isAllowedUrl153("https://freemidi.org/download3-25205-blank-space-taylor-swift"), true);
  assert.equal(isAllowedUrl153("https://www.freemidi.org/getter-25205"), true);
  assert.equal(isAllowedUrl153("http://freemidi.org/download3-25205-blank-space-taylor-swift"), false);
  assert.equal(isAllowedUrl153("https://evil.com/freemidi.org/download3-25205"), false);

  const parsedSong = parseFreeMidiUrl("https://freemidi.org/download3-25205-blank-space-taylor-swift");
  assert.equal(parsedSong?.type, "song");
  assert.equal(parsedSong?.id, "25205");
  assert.equal(parsedSong?.getterUrl, "https://freemidi.org/getter-25205");
  assert.equal(parseFreeMidiUrl("freemidi.org/getter-25205")?.type, "song");
  assert.equal(parseFreeMidiUrl("https://freemidi.org/artist-1599-taylor-swift")?.type, "artist");
  assert.equal(parseFreeMidiUrl("https://evil.org/download3-25205-x"), null);
  assert.equal(isFreeMidiUrl("https://freemidi.org/download3-25205-blank-space-taylor-swift"), true);
  assert.equal(isFreeMidiUrl("https://freemidi.org/artist-1599-taylor-swift"), true);
  assert.equal(isFreeMidiUrl("blank space"), false);

  // FreeMidi HTML parsers (handles mod_pagespeed unquoted attributes)
  const sampleFmSearchHtml = `
    <div class=card-body><h5 class=card-title><a href="/artist-1599-taylor-swift">Taylor Swift</a></h5></div>
    <h2>Songs</h2>
    <div class=card-body>
      <h5 class=card-title><a href=download3-25205-blank-space-taylor-swift title="Blank Space">Blank Space</a></h5>
      <div class=card-text><a href="/artist-1599-taylor-swift">Taylor Swift</a></div>
    </div>`;
  const parsedFmSearch = parseFreeMidiSearchHtml(sampleFmSearchHtml, 10);
  assert.equal(parsedFmSearch.songs.length, 1);
  assert.equal(parsedFmSearch.songs[0].id, "fm_25205");
  assert.equal(parsedFmSearch.songs[0].name, "Blank Space");
  assert.equal(parsedFmSearch.songs[0].composer, "Taylor Swift");
  assert.equal(parsedFmSearch.songs[0].source, "FreeMidi");
  assert.equal(parsedFmSearch.songs[0].viaRouter, true);
  assert.equal(parsedFmSearch.artists.length, 1);
  assert.equal(parsedFmSearch.artists[0].name, "Taylor Swift");

  const sampleFmArtistHtml = `
    <h1>Taylor Swift Midi Files</h1>
    <div class="artist-song-cell"><span itemprop=name><a href=download3-13362-22-taylor-swift itemprop=url> 22 </a></span></div>
    <div class="artist-song-cell"><span itemprop=name><a href=download3-28814-bad-blood-taylor-swift itemprop=url> Bad Blood </a></span></div>`;
  const parsedFmArtist = parseFreeMidiArtistHtml(sampleFmArtistHtml, "", 10);
  assert.equal(parsedFmArtist.artist, "Taylor Swift");
  assert.equal(parsedFmArtist.songs.length, 2);
  assert.equal(parsedFmArtist.songs[1].name, "Bad Blood");
  assert.equal(parsedFmArtist.songs[1].composer, "Taylor Swift");

  const sampleFmPageHtml = `
    <title>Taylor Swift Blank Space Free midi download</title>
    <h1>Blank Space Midi</h1>
    <a href="/artist-1599-taylor-swift">Taylor Swift</a>
    <a href="getter-25205">Download MIDI</a>`;
  const parsedFmPage = parseFreeMidiSongPageHtml(sampleFmPageHtml, parsedSong);
  assert.equal(parsedFmPage.id, "fm_25205");
  assert.equal(parsedFmPage.name, "Blank Space");
  assert.equal(parsedFmPage.composer, "Taylor Swift");

  // Portal quick links include FreeMidi.org
  const portals153 = buildPortals153("blank space");
  assert.ok(portals153.some(p => p.url.includes("freemidi.org/search?q=blank%20space")), "Portal links must include FreeMidi.org search");

  // Router /api/health capability & /api/online/resolve SSRF guard
  const { tmpdir } = await import("node:os");
  const srv153 = createServer153({ rootDir: ROOT, inboxDir: tmpdir(), userSongsDir: path.join(tmpdir(), "dhwani-153-u") });
  await new Promise(resolve => srv153.listen(0, "127.0.0.1", resolve));
  const p153 = srv153.address().port;
  try {
    const h153 = await (await fetch(`http://127.0.0.1:${p153}/api/health`)).json();
    assert.ok(h153.capabilities.includes("freemidi"), "/api/health must advertise freemidi capability");
    const badResolve = await fetch(`http://127.0.0.1:${p153}/api/online/resolve?url=${encodeURIComponent("https://example.com/song.mid")}`);
    assert.equal(badResolve.status, 400, "/api/online/resolve must reject non-freemidi URLs with 400");
  } finally {
    await new Promise(resolve => srv153.close(resolve));
  }

  // Hover Help entries for FreeMidi direct import bar & bookmarklet
  const mockFmInp = { nodeType: 1, id: "inpFreeMidiUrl", tagName: "INPUT", parentElement: null, getAttribute: () => null, matches: sel => sel === "#inpFreeMidiUrl" };
  assert.ok(resolveHelpEntry(mockFmInp)?.title.includes("FreeMidi.org"), "#inpFreeMidiUrl must have Hover Help");
  const mockFmBm = { nodeType: 1, id: "btnFreeMidiBookmarklet", tagName: "A", parentElement: null, getAttribute: () => null, matches: sel => sel === "#btnFreeMidiBookmarklet" };
  assert.ok(resolveHelpEntry(mockFmBm)?.title.includes("Bookmarklet"), "#btnFreeMidiBookmarklet must have Hover Help");

  // 22. The Secret Pattern of Music — Six-Pointed Chromatic Star View (#154)
  const {
    buildStarCells, starRingOfCube, mirrorCellCube, mirrorPitchClass,
    getMotherRayCells, getFifthsMajorTriad, getFourthsMinorTriad,
    getHarmonyZoneShape, getChainedMajorScales, renderSecretStar
  } = await import("../js/secret-star.js");

  // Paper Section 2: Ring m has exactly 12m cells satisfying min(max(q,r,s), -min(q,r,s)) = m
  const star13 = buildStarCells(13, 0);
  for (let m = 1; m <= 13; m++) {
    const ringCells = star13.cells.filter(c => c.m === m);
    assert.equal(ringCells.length, 12 * m, `Ring ${m} must have exactly 12m=${12 * m} cells`);
  }
  for (const c of star13.cells) {
    assert.equal(c.q + c.r + c.s, 0);
    assert.equal(starRingOfCube(c.q, c.r, c.s), c.m);
    const [mq, mr, ms] = mirrorCellCube(c.q, c.r, c.s);
    const mirrorCell = star13.byKey.get(`${mq},${mr},${ms}`);
    assert.ok(mirrorCell, `Mirror cell must exist for ${c.key}`);
    assert.equal(mirrorCell.pc, mirrorPitchClass(c.pc, 0), "Vertical reflection must equal 2*s0 - p mod 12");
  }

  // Paper Section 3 & 4: 12 Mother Sequence rays & Ring 5 (Fourths) / Ring 7 (Fifths) cycles
  for (let ray = 0; ray < 12; ray++) {
    const rCells = getMotherRayCells(star13, ray);
    assert.equal(rCells.length, 13);
    for (let k = 1; k < rCells.length; k++) {
      assert.equal((rCells[k].pc - rCells[k - 1].pc + 12) % 12, ray, `Ray ${ray} must rise by +${ray} semitones per ring`);
    }
  }
  const ring5Cycle = Array.from({ length: 12 }, (_, r) => star13.byRingAndIndex.get(`5:${5 * r}`).pc);
  assert.deepEqual(ring5Cycle, [0, 5, 10, 3, 8, 1, 6, 11, 4, 9, 2, 7], "Ring 5 tips & joints must spell the Cycle of Fourths");
  const ring7Cycle = Array.from({ length: 12 }, (_, r) => star13.byRingAndIndex.get(`7:${7 * r}`).pc);
  assert.deepEqual(ring7Cycle, [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5], "Ring 7 tips & joints must spell the Cycle of Fifths");

  // Paper Section 4 (Fig. 3): 12 Major triads across Ray 7 (order of sharps) & 12 Minor triads across Ray 5 (order of flats)
  const expectedSharps = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];
  const expectedFlatsMinor = [5, 10, 3, 8, 1, 6, 11, 4, 9, 2, 7, 0];
  for (let m = 1; m <= 12; m++) {
    const maj = getFifthsMajorTriad(star13, m);
    assert.ok(maj, `Major triad across Ray 7 must exist at ring ${m}`);
    assert.equal(maj.rootPc, expectedSharps[m - 1], `Major triad root at ring ${m} must follow order of sharps`);
    assert.deepEqual(maj.cells.map(c => (c.pc - maj.rootPc + 12) % 12), [0, 4, 7]);

    const min = getFourthsMinorTriad(star13, m);
    assert.ok(min, `Minor triad across Ray 5 must exist at ring ${m}`);
    assert.equal(min.rootPc, expectedFlatsMinor[m - 1], `Minor triad root at ring ${m} must follow order of flats`);
    assert.deepEqual(min.cells.map(c => (c.pc - min.rootPc + 12) % 12), [0, 3, 7]);
  }

  // Paper Section 5 (Fig. 4): Fixed chord shapes inside Harmony Zone (axis G#/D = s0=8)
  const starAb = buildStarCells(15, 8);
  const hzMaj = getHarmonyZoneShape(starAb, "major", 4, 2);
  assert.deepEqual(hzMaj.cells.map(c => (c.pc - hzMaj.rootPc + 12) % 12), [0, 4, 7], "Harmony Zone Major Elbow must be [0,4,7]");
  const hzMin = getHarmonyZoneShape(starAb, "minor", 4, 2);
  assert.deepEqual(hzMin.cells.map(c => (c.pc - hzMin.rootPc + 12) % 12), [0, 3, 7], "Harmony Zone Minor Reversed Elbow must be [0,3,7]");
  const hzDim7 = getHarmonyZoneShape(starAb, "dim7", 5, 4);
  assert.deepEqual(hzDim7.cells.map(c => (c.pc - hzDim7.rootPc + 12) % 12), [0, 3, 6, 9], "Harmony Zone Dim7 Line must be [0,3,6,9]");
  const hzAug = getHarmonyZoneShape(starAb, "aug", 4, 2);
  assert.deepEqual(hzAug.cells.map(c => (c.pc - hzAug.rootPc + 12) % 12), [0, 4, 8], "Harmony Zone Aug Line must be [0,4,8]");

  // Paper Section 6 (Fig. 5): 8-cell Major Scale & Chained Scales sharing exact 4-cell tetrachords (C -> G -> D -> A)
  const chained = getChainedMajorScales(starAb, 0, 4, "sharps");
  assert.equal(chained.length, 4, "Must chain 4 Major scales (C, G, D, A) cleanly inside Harmony Zone");
  assert.deepEqual(chained.map(s => s.rootPc), [0, 7, 2, 9], "Chained roots must follow Circle of Fifths (C, G, D, A)");
  for (let k = 0; k < chained.length; k++) {
    const rels = chained[k].cells.map(c => (c.pc - chained[k].rootPc + 12) % 12);
    assert.deepEqual(rels, [0, 2, 4, 5, 7, 9, 11, 0], "Each 8-cell figure must produce an exact Major scale");
    if (k > 0) {
      const prevKeys = new Set(chained[k - 1].cells.map(c => c.key));
      const shared = chained[k].cells.filter(c => prevKeys.has(c.key));
      assert.equal(shared.length, 4, "Consecutive chained Major scales must share exactly 4 cells (a tetrachord)");
    }
  }

  // SVG render & session persistence + Hover Help checks
  const mockStarSvg = makeMockSvg();
  renderSecretStar(mockStarSvg, { rings: 13, s0: 8, mode: "chained", root: 0, chainDir: "sharps" });
  assert.ok(mockStarSvg.innerHTML.includes("star-tetrachord-split"), "Chained Scales SVG must render half-colored shared tetrachord cells");
  const starSession = sanitizeSessionState({ notationView: "star", starMode: "chained", starRings: 8, starAxisMode: "Ab", starMirror: true }, library);
  assert.deepEqual(starSession, { notationView: "star", starMode: "chained", starRings: 8, starAxisMode: "Ab", starMirror: true });
  const mockStarEl = { nodeType: 1, id: "starSvg", tagName: "SVG", parentElement: null, getAttribute: () => null, matches: () => false };
  assert.ok(resolveHelpEntry(mockStarEl)?.title.includes("Secret Pattern"), "#starSvg must have Hover Help");

  console.log(`✓ Dhwani v3 module tests passed (${theoryDrills.length} theory drills, ${allPieces.length} multi-library songs [Mutopia=${srcCounts["Mutopia"]}, OpenScore=${srcCounts["OpenScore"]}, MuseScore PD=${srcCounts["MuseScore PD"]}, ROLI=${srcCounts["ROLI Classics"]}], zero-dep MIDI/MusicXML parsers, Live Online Open-Library Search & Local Studio Router [FreeMidi.org/OpenScore/ASAP/BitMidi/Mutopia/Inbox/Disk Store], Hardware-Clock Web Audio Song Demo Lookahead & 1/24-Beat Triplet Fidelity, Music Play Bar + Collapsible Left/Right Rails & Info Sub-Sections + Clean Staff Highlight, Secret Pattern of Music Six-Pointed Chromatic Star [12m Rings / 12 Mother Rays / 4ths-5ths Triads / Harmony Zone / Chained Tetrachords], Grand Staff sheet-paper notation, 5 geometric badge types & per-key mastery tiers, 1:1 Cascade-Key geometry, Both-Hands L1/L2 x R1/R2 octave switching, Live Chord & Scale Auto-Switch detection, Session State Persistence, Keylight Optical Cascade, 3D Cylindrical Tonnetz + Isosceles/Compass, 12-Tone Pitch Class Circle Rotation Animation, Sargam + Solfège, Hydrangea Palettes & MIDI Port Persistence, Unified Hover Help Inspector, Step Cards Demo/Loop Live Sync, Pressed vs Target Key Colors)`);
}

testSyntaxAndStaticIntegrity();
await testBridgeClientBehavior();
await testV2Modules();
await testV3Modules();
