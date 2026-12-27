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

  // 3. Practice Pieces & Songs Catalog integrity
  const pieces = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "pieces.json"), "utf8"));
  assert.ok(Array.isArray(pieces) && pieces.length >= 15, `Expected >=15 pieces, got ${pieces?.length}`);
  let piecesWithHolds = 0;
  let piecesWithBothHands = 0;
  const seenPieceIds = new Set();
  for (const p of pieces) {
    assert.ok(p.id && !seenPieceIds.has(p.id), `Duplicate or missing piece id: ${p.id}`);
    seenPieceIds.add(p.id);
    assert.ok(p.name && p.composer && p.group && p.level, `Missing metadata on piece ${p.id}`);
    assert.ok(Array.isArray(p.events) && p.events.length >= 8, `Too few events on piece ${p.id}`);
    let hasHold = false, hasLh = false, hasRh = false;
    for (const ev of p.events) {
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

testSyntaxAndStaticIntegrity();
await testBridgeClientBehavior();
await testV2Modules();
