import {
  state, NOTE_SHARP, ROLI_RAINBOW,
  getChordMeta, getActiveRelPcs, getKeyboardBounds, getPitchColor, computePressedKeyColor, scaleHexLuminosity, showToast
} from "./state.js";
import { findRoliFirmwareMatch, getChordVoicingNotes } from "./fingering.js";
import { setChannelBend, releaseVoiceIds } from "./audio.js";
import { isBridgeConnected, sendBridgeNote, sendBridgeCc, sendBridgePitchBend } from "./bridge.js";
import {
  ROLI_SERIAL_REQUEST,
  DEVICE_CMD,
  RENDERER_READY_MARKER,
  KEY_RENDERER_KIND,
  buildDeviceCommandPacket,
  buildSetConfigPacket,
  buildRequestConfigPacket,
  buildProgramEventPacket,
  buildKeyLedProgram,
  hexColorsToRgb565Bytes,
  buildSharedDataChangePackets,
  decodeRoliDeviceSysEx
} from "./roli-littlefoot.js";

const BLE_MIDI_SERVICE = "03b80e5a-ede8-4b33-a751-6ce34ec4c700";
const BLE_MIDI_CHAR    = "7772e5db-3868-4112-a1a9-f2669d106bf3";
const sleep = ms => new Promise(res => setTimeout(res, ms));
const SYSEX_STEP_MS = 45;
const LF_PING_INTERVAL_MS = 380;
const LF_CHALLENGE_TIMEOUT_MS = 550;

let callbacks = { onNoteOn: () => {}, onNoteOff: () => {}, onDawOutChanged: () => {}, onSustainRelease: () => {} };

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
let lastSentScaleArgb = null;
let lastSentRootArgb = null;
let lastBoundOutId = "";
let bleWriteChain = Promise.resolve();

const DAW_MIDI_STORAGE_KEY = "dhwani_daw_midi_v1";
let savedDawPortName = "";
const activeDawNotes = new Set();

const activeHwTargets = new Set();
const customOverlayNotes = new Set();
const hoverChordHwNotes = new Set();
const litOverlayNotes = new Set();

const lfSession = {
  active: false,
  initializing: null,
  devIdx: 0,
  keyCount: 49,
  progLen: 0,
  packetIdx: 1,
  pingTimer: null,
  lastAckMs: 0,
  lastBrightnessSent: null,
  lastFrameBytes: null,
  hwOctaveOffset: null,
  pendingNonce: 0,
  resolveChallenge: null,
  unsupportedPortKey: ""
};

/* ================= MULTI-TAB HARDWARE LED LEADER ARBITRATION ================= */
const HW_LEADER_CHANNEL = "dhwani_hw_leader_v1";
const HW_LEADER_LEASE_KEY = "dhwani_hw_leader_lease_v1";
const HW_LEADER_TTL_MS = 2600;
const HW_LEADER_HEARTBEAT_MS = 900;

export function createHardwareLeaderArbiter({
  tabId = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
  BroadcastChannelImpl = typeof BroadcastChannel !== "undefined" ? BroadcastChannel : null,
  storage = typeof localStorage !== "undefined" ? localStorage : null,
  nowFn = () => Date.now(),
  onStateChange = () => {}
} = {}) {
  let isLeader = true;
  let otherTabDetected = false;
  let channel = null;
  let heartbeatTimer = null;
  let lastOwnLeaseTs = 0;

  function writeLease() {
    if (!storage) return;
    try {
      const ts = nowFn();
      lastOwnLeaseTs = ts;
      storage.setItem(HW_LEADER_LEASE_KEY, JSON.stringify({ tabId, ts }));
    } catch {}
  }

  function readLease() {
    if (!storage) return null;
    try {
      const raw = storage.getItem(HW_LEADER_LEASE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function clearOwnLease() {
    if (!storage) return;
    try {
      const cur = readLease();
      if (cur && cur.tabId === tabId) storage.removeItem(HW_LEADER_LEASE_KEY);
    } catch {}
  }

  function setLeaderState(nextLeader, reason = "") {
    const changed = nextLeader !== isLeader;
    isLeader = nextLeader;
    if (isLeader) {
      writeLease();
      if (!heartbeatTimer && typeof setInterval !== "undefined") {
        heartbeatTimer = setInterval(() => {
          if (isLeader) writeLease();
        }, HW_LEADER_HEARTBEAT_MS);
      }
    } else if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (changed) onStateChange({ isLeader, otherTabDetected, reason });
  }

  function post(type) {
    if (!channel) return;
    try { channel.postMessage({ type, tabId, ts: nowFn() }); } catch {}
  }

  function handleIncoming(msg) {
    if (!msg || typeof msg !== "object" || msg.tabId === tabId) return;
    otherTabDetected = true;
    if (msg.type === "claim") {
      setLeaderState(false, "peer-claimed");
    } else if (msg.type === "release") {
      // Another tab closed; if this tab is visible, reclaim automatically
      const visible = typeof document === "undefined" || document.visibilityState !== "hidden";
      if (visible && !isLeader) {
        claim("peer-released");
      } else {
        onStateChange({ isLeader, otherTabDetected, reason: "peer-released" });
      }
    } else if (msg.type === "ping" && isLeader) {
      post("leader-alive");
    } else if (msg.type === "leader-alive") {
      // Peer is already active leader; stay standby unless we explicitly claim
      const lease = readLease();
      if (lease && lease.tabId !== tabId && (nowFn() - lease.ts) < HW_LEADER_TTL_MS) {
        setLeaderState(false, "peer-alive");
      }
    }
  }

  function claim(reason = "focus") {
    setLeaderState(true, reason);
    post("claim");
    return true;
  }

  function release() {
    const wasLeader = isLeader;
    if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
    isLeader = false;
    clearOwnLease();
    if (wasLeader) post("release");
  }

  function init() {
    if (BroadcastChannelImpl) {
      try {
        channel = new BroadcastChannelImpl(HW_LEADER_CHANNEL);
        channel.onmessage = ev => handleIncoming(ev?.data);
      } catch {
        channel = null;
      }
    }
    const existing = readLease();
    const peerFresh = existing && existing.tabId !== tabId && (nowFn() - existing.ts) < HW_LEADER_TTL_MS;
    if (peerFresh) {
      otherTabDetected = true;
    }
    // New foreground tab claims LED ownership cleanly so the user's active tab always wins
    const visible = typeof document === "undefined" || document.visibilityState !== "hidden";
    if (visible || !peerFresh) {
      claim("init");
    } else {
      setLeaderState(false, "init-hidden-standby");
      post("ping");
    }
  }

  function checkExternalLease() {
    const lease = readLease();
    if (lease && lease.tabId !== tabId && (nowFn() - lease.ts) < HW_LEADER_TTL_MS) {
      otherTabDetected = true;
      // Only yield if the external lease is strictly newer than our own lease (avoids ping-pong dual standby)
      if (isLeader && Number(lease.ts) > lastOwnLeaseTs) {
        setLeaderState(false, "storage-lease-taken");
      }
    }
  }

  function destroy() {
    release();
    if (channel) {
      try { channel.close(); } catch {}
      channel = null;
    }
  }

  return {
    tabId,
    init,
    claim,
    release,
    destroy,
    handleIncoming,
    checkExternalLease,
    isLeader: () => isLeader,
    hasOtherTab: () => otherTabDetected
  };
}

let hwLeader = null;
let hwLeaderInitialized = false;

export function isHardwareLeader() {
  return hwLeader ? hwLeader.isLeader() : true;
}

export function getHardwareLeaderState() {
  return {
    isLeader: isHardwareLeader(),
    otherTabDetected: hwLeader ? hwLeader.hasOtherTab() : false
  };
}

export function claimHardwareLeader(syncNow = true) {
  const wasLeader = isHardwareLeader();
  if (hwLeader) hwLeader.claim("manual-claim");
  updateHwBadge();
  updateFirmwareBanner();
  if (syncNow && wasLeader && (state.midiOut || state.bleChar || document.getElementById("selLightProto")?.value === "blocksd_ws")) {
    scheduleHardwareSync(false, 40);
  }
}

export function initHardwareLeaderArbiter() {
  if (hwLeaderInitialized) return;
  hwLeaderInitialized = true;
  hwLeader = createHardwareLeaderArbiter({
    onStateChange: ({ isLeader, reason }) => {
      if (!isLeader) {
        clearTimeout(state.syncDebounceTimer);
        // Yield gracefully WITHOUT sending END_API_MODE so the active tab keeps uninterrupted RGB
        teardownLittlefootSession(false);
        logHex("LED Standby", `Paused hardware LED writes (${reason}) — another Dhwani tab is active.`);
      } else if (reason === "peer-released" || reason === "focus" || reason === "visibility-visible" || reason === "manual-claim") {
        if (state.midiOut || state.bleChar || document.getElementById("selLightProto")?.value === "blocksd_ws") {
          scheduleHardwareSync(false, 80);
        }
      }
      updateHwBadge();
      updateFirmwareBanner();
    }
  });
  hwLeader.init();

  if (typeof window !== "undefined") {
    window.addEventListener("focus", () => {
      if (hwLeader && !hwLeader.isLeader()) {
        hwLeader.claim("focus");
      }
    });
    window.addEventListener("storage", e => {
      if (e.key === HW_LEADER_LEASE_KEY && hwLeader) {
        hwLeader.checkExternalLease();
      }
    });
  }
}

export function initMidiCallbacks(cbs) {
  callbacks = { ...callbacks, ...cbs };
}

export function logHex(prefix, bytesOrText) {
  const el = typeof document !== "undefined" ? document.getElementById("hexLog") : null;
  if (!el) return;
  const ts = new Date().toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
  let msg = bytesOrText;
  if (Array.isArray(bytesOrText) || bytesOrText instanceof Uint8Array) {
    msg = Array.from(bytesOrText).map(b => b.toString(16).padStart(2, "0").toUpperCase()).join(" ");
  }
  el.textContent = `[${ts}] ${prefix}: ${msg}\n` + el.textContent.slice(0, 2200);
}

function hexColorToARGB32(hex) {
  const clean = (hex || "#000000").replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return ((0xFF << 24) | (r << 16) | (g << 8) | b) >>> 0;
}

function nudgeArgbForRepaint(argb, prevArgb) {
  if (argb === 0xFF000000) return argb;
  return argb === prevArgb ? ((argb ^ 1) >>> 0) : argb;
}

function sendRawMidi(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let sent = false;
  if (state.midiOut) {
    try { state.midiOut.send(arr); sent = true; } catch (err) { logHex("USB/MIDI TX ERR", err.message); }
  }
  if (state.bleChar) {
    sent = true;
    bleWriteChain = bleWriteChain.then(async () => {
      if (!state.bleChar) return;
      try {
        if (arr[0] === 0xF0) {
          let offset = 0;
          while (offset < arr.length) {
            const isFirst = offset === 0;
            const chunkMax = isFirst ? 18 : 19;
            const slice = arr.slice(offset, offset + chunkMax);
            const isLast = (offset + chunkMax) >= arr.length;
            let pkt;
            if (isFirst) pkt = new Uint8Array([0x80, 0x80, ...slice]);
            else if (isLast && slice[slice.length - 1] === 0xF7) pkt = new Uint8Array([0x80, ...slice.slice(0, -1), 0x80, 0xF7]);
            else pkt = new Uint8Array([0x80, ...slice]);
            await state.bleChar.writeValueWithoutResponse(pkt);
            offset += chunkMax;
          }
        } else {
          await state.bleChar.writeValueWithoutResponse(new Uint8Array([0x80, 0x80, ...arr]));
        }
      } catch (err) { logHex("BLE TX ERR", err.message); }
    });
  }
  return sent;
}

function getCurrentPortKey() {
  if (state.midiOut) return `usb:${state.midiOut.id}:${state.midiIn ? state.midiIn.id : "noin"}`;
  if (state.bleDevice) return `ble:${state.bleDevice.id || state.bleDevice.name}`;
  return "";
}

function getLiveFlashChannel(proto) {
  if (proto === "midi_note") {
    const val = typeof document !== "undefined" ? document.getElementById("inpDeviceTarget")?.value : "1";
    return Math.max(0, Math.min(15, (parseInt(val, 10) || 1) - 1));
  }
  return 0;
}

function getDesiredOverlayNotes() {
  const desired = new Set();
  if (activeHwTargets.size > 0) {
    for (const m of activeHwTargets) desired.add(m);
  } else {
    for (const m of customOverlayNotes) desired.add(m);
  }
  for (const m of hoverChordHwNotes) desired.add(m);
  return desired;
}

function getRoliColorModeId() {
  if (state.keyTheme === "rainbow") return 0;
  if (state.keyTheme === "ebony") return 2;
  return 1; // "scale" -> Single Color Scale (uses ID 34 scale & ID 35 root)
}

function getHardwareBaseMidi(count, useHwOctave = true) {
  if (useHwOctave && lfSession.hwOctaveOffset !== null) {
    return 48 + lfSession.hwOctaveOffset * 12;
  }
  return count === 49 ? 36 : 48;
}

/**
 * Compute per-key hex colors across all physical keys (all octaves).
 * Priority:
 *  1. Currently pressed / sounding key         -> lighter, vividly saturated version of the key's color
 *  2. About-to-be-played Wait-Mode Target      -> state.playColor (crisp white #ffffff)
 *  3. Diatonic Chord Hover Preview             -> vivid violet (#8b5cf6)
 *  4. Active Scale / Chord / Arpeggio keys     -> active theme color (Scale palette / Rainbow / Ebony)
 *  5. Inactive keys                            -> #000000 (dark)
 */
export function computeHardwareKeyColors({ clearOnly = false, applyLuminosity = false, useHwOctave = true } = {}) {
  const { count } = getKeyboardBounds();
  const start = getHardwareBaseMidi(count, useHwOctave);
  const relPcs = getActiveRelPcs();
  const scaleSet = new Set(relPcs.map(p => (p + state.root) % 12));
  const hoverSet = hoverChordHwNotes.size > 0 ? hoverChordHwNotes : state.hoverChordMidis;
  const fmt = hex => (applyLuminosity ? scaleHexLuminosity(hex) : hex);

  const colors = new Array(count);
  for (let i = 0; i < count; i++) {
    if (clearOnly) {
      colors[i] = "#000000";
      continue;
    }
    const midi = start + i;
    const pc = ((midi % 12) + 12) % 12;
    if (state.playingMidiNotes.has(midi)) {
      colors[i] = fmt(computePressedKeyColor(getPitchColor(pc)));
    } else if (activeHwTargets.has(midi)) {
      colors[i] = fmt(state.playColor);
    } else if (hoverSet && hoverSet.has(midi)) {
      colors[i] = fmt("#8b5cf6");
    } else if (scaleSet.has(pc)) {
      colors[i] = fmt(getPitchColor(pc));
    } else {
      colors[i] = "#000000";
    }
  }
  return { start, count, colors };
}

/* ================= RAM-ONLY LITTLEFOOT PER-KEY RGB ENGINE ================= */

function byteArraysEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function teardownLittlefootSession(sendEndCmd = true) {
  if (lfSession.pingTimer) {
    clearInterval(lfSession.pingTimer);
    lfSession.pingTimer = null;
  }
  const wasActive = lfSession.active;
  const devIdx = lfSession.devIdx;
  lfSession.active = false;
  lfSession.lastFrameBytes = null;
  lfSession.lastBrightnessSent = null;
  lfSession.pendingNonce = 0;
  if (lfSession.resolveChallenge) {
    const res = lfSession.resolveChallenge;
    lfSession.resolveChallenge = null;
    res(false);
  }
  if (wasActive && sendEndCmd && (state.midiOut || state.bleChar)) {
    const endPkt = buildDeviceCommandPacket(devIdx, DEVICE_CMD.END_API_MODE);
    sendRawMidi(endPkt);
  }
  if (wasActive) updateFirmwareBanner();
}

function startLittlefootPingLoop() {
  if (lfSession.pingTimer) clearInterval(lfSession.pingTimer);
  lfSession.pingTimer = setInterval(() => {
    if (!lfSession.active || (!state.midiOut && !state.bleChar)) {
      teardownLittlefootSession(false);
      return;
    }
    sendRawMidi(buildDeviceCommandPacket(lfSession.devIdx, DEVICE_CMD.PING));
  }, LF_PING_INTERVAL_MS);
}

async function ensureLittlefootSession(devIdx, keyCount, forceReinit = false) {
  const portKey = getCurrentPortKey();
  if (!portKey || (!state.midiOut && !state.bleChar)) return false;

  // Verify live bidirectional SysEx support (requires MIDI Input or BLE notifications)
  if (!state.midiIn && !state.bleChar) return false;

  if (!forceReinit && lfSession.unsupportedPortKey === portKey) return false;

  if (!forceReinit && lfSession.active && lfSession.devIdx === devIdx && lfSession.keyCount === keyCount) {
    return true;
  }

  if (lfSession.initializing) return lfSession.initializing;

  lfSession.initializing = (async () => {
    try {
      if (lfSession.active) {
        if (lfSession.pingTimer) { clearInterval(lfSession.pingTimer); lfSession.pingTimer = null; }
        lfSession.active = false;
      }

      const lum = Math.max(10, Math.min(100, Math.round(state.luminosity ?? 100)));
      const prog = buildKeyLedProgram(keyCount);

      // Wake fresh USB MIDI SysEx responder, query octave (ID 4), sync brightness (ID 36), enter RAM API mode
      sendRawMidi(ROLI_SERIAL_REQUEST);
      await sleep(85);
      sendRawMidi(buildDeviceCommandPacket(devIdx, DEVICE_CMD.REQUEST_TOPOLOGY));
      await sleep(85);
      sendRawMidi(buildRequestConfigPacket(devIdx, 4)); // Octave offset
      sendRawMidi(buildSetConfigPacket(devIdx, 36, lum));
      lfSession.lastBrightnessSent = lum;
      await sleep(50);
      sendRawMidi(buildDeviceCommandPacket(devIdx, DEVICE_CMD.BEGIN_API_MODE));
      await sleep(85);

      // Upload 130-byte RAM-only LittleFoot program (packet counter starts at 1 after BEGIN_API_MODE)
      const upload = buildSharedDataChangePackets(devIdx, prog, 0, 1);
      for (const pkt of upload.packets) {
        sendRawMidi(pkt.data);
        await sleep(55);
      }
      lfSession.packetIdx = upload.nextPacketIndex;
      await sleep(80);

      // Send execution challenge to mathematically confirm VM is running our RAM program
      const nonce = ((Math.floor(Math.random() * 0x7FFFFFFE) + 1) >>> 0);
      const ready = await new Promise(resolve => {
        lfSession.pendingNonce = nonce;
        lfSession.resolveChallenge = resolve;
        sendRawMidi(buildProgramEventPacket(devIdx, RENDERER_READY_MARKER, KEY_RENDERER_KIND, nonce));
        setTimeout(() => {
          if (lfSession.pendingNonce === nonce) {
            lfSession.pendingNonce = 0;
            lfSession.resolveChallenge = null;
            resolve(false);
          }
        }, LF_CHALLENGE_TIMEOUT_MS);
      });

      if (!ready) {
        sendRawMidi(buildDeviceCommandPacket(devIdx, DEVICE_CMD.END_API_MODE));
        lfSession.unsupportedPortKey = portKey;
        logHex("ROLI LittleFoot", "No VM reply — using stock SysEx + Note-On fallback.");
        updateFirmwareBanner();
        return false;
      }

      lfSession.active = true;
      lfSession.devIdx = devIdx;
      lfSession.keyCount = keyCount;
      lfSession.progLen = prog.length;
      lfSession.lastAckMs = Date.now();
      lfSession.lastFrameBytes = null;
      lfSession.unsupportedPortKey = "";
      startLittlefootPingLoop();
      logHex("ROLI Per-Key RGB", `RAM-only ${keyCount}-key RGB565 active (${prog.length}B program, 0 flash writes).`);
      updateFirmwareBanner();
      return true;
    } catch (err) {
      logHex("ROLI LittleFoot ERR", err.message);
      return false;
    } finally {
      lfSession.initializing = null;
    }
  })();

  return lfSession.initializing;
}

function pushLittlefootFrame(clearOnly = false, force = false) {
  if (!isHardwareLeader()) return false;
  if (!lfSession.active || (!state.midiOut && !state.bleChar)) return false;

  const lum = Math.max(10, Math.min(100, Math.round(state.luminosity ?? 100)));
  if (force || lfSession.lastBrightnessSent !== lum) {
    sendRawMidi(buildSetConfigPacket(lfSession.devIdx, 36, lum));
    lfSession.lastBrightnessSent = lum;
  }

  const { colors } = computeHardwareKeyColors({ clearOnly, applyLuminosity: false, useHwOctave: true });
  const pixelBytes = hexColorsToRgb565Bytes(colors);
  if (!force && byteArraysEqual(pixelBytes, lfSession.lastFrameBytes)) {
    return true;
  }

  const transfer = buildSharedDataChangePackets(lfSession.devIdx, pixelBytes, lfSession.progLen, lfSession.packetIdx);
  for (const pkt of transfer.packets) {
    sendRawMidi(pkt.data);
  }
  lfSession.packetIdx = transfer.nextPacketIndex;
  lfSession.lastFrameBytes = pixelBytes;
  return true;
}

/* ================= STOCK FALLBACK & OVERLAY HELPERS ================= */

function syncMidiOverlayNotes(forceReassert = false) {
  if (!isHardwareLeader()) return;
  const proto = document.getElementById("selLightProto")?.value;
  if (proto === "blocksd_ws") {
    sendBlocksdFrame(false);
    return;
  }
  if (proto === "roli_sysex" && lfSession.active) {
    pushLittlefootFrame(false, forceReassert);
    return;
  }
  if (proto !== "midi_note" && proto !== "roli_sysex") return;

  const ch = getLiveFlashChannel(proto);
  const desired = getDesiredOverlayNotes();

  for (const m of [...litOverlayNotes]) {
    if (!desired.has(m)) {
      litOverlayNotes.delete(m);
      if (!state.playingMidiNotes.has(m)) {
        sendRawMidi([0x80 | ch, m, 0]);
      }
    }
  }
  for (const m of desired) {
    if (forceReassert || !litOverlayNotes.has(m)) {
      litOverlayNotes.add(m);
      sendRawMidi([0x90 | ch, m, 115]);
    }
  }
}

function getCustomOverlayMidis() {
  if (state.practiceMode === "chord") {
    const ch = getChordMeta(state.chordAId);
    const notes = [];
    const lhOct = state.lhBaseOct ?? 48;
    const rhOct = state.rhBaseOct ?? 60;
    if (state.hand === "lh") {
      notes.push(...getChordVoicingNotes(ch, state.root, state.inversion, lhOct));
    } else if (state.hand === "both") {
      notes.push(lhOct + state.root, ...getChordVoicingNotes(ch, state.root, state.inversion, rhOct));
    } else {
      notes.push(...getChordVoicingNotes(ch, state.root, state.inversion, rhOct));
    }
    return [...new Set(notes)].filter(m => m >= 0 && m <= 127);
  }
  const { start, count } = getKeyboardBounds();
  const scaleSet = new Set(getActiveRelPcs().map(p => (p + state.root) % 12));
  const midis = [];
  for (let i = 0; i < count; i++) {
    const m = start + i;
    if (scaleSet.has(m % 12)) midis.push(m);
  }
  return midis;
}

export function updateFirmwareBanner() {
  const el = typeof document !== "undefined" ? document.getElementById("fwMatchBanner") : null;
  if (!el) return;
  if (!isHardwareLeader()) {
    el.className = "fw-banner rotated";
    el.innerHTML = `<strong>⏸ LED Standby (Another Tab Active):</strong> Hardware LED sync is paused here so two open Dhwani instances never overwrite each other's key colors. Click <em>Sync</em> or focus this tab to take control.`;
    return;
  }
  const proto = document.getElementById("selLightProto")?.value || "roli_sysex";
  const pcs = getActiveRelPcs();
  const match = findRoliFirmwareMatch(pcs, state.root);

  if (proto !== "roli_sysex") {
    el.className = "fw-banner exact";
    el.innerHTML = `<strong>${proto === "blocksd_ws" ? "blocksd Per-Key RGB" : "MIDI Note-On Mirror"}:</strong> Supports dark inactive keys, per-key theme RGB across all octaves, and white active/target highlights.`;
    return;
  }

  if (lfSession.active) {
    el.className = "fw-banner exact";
    el.innerHTML = `<strong>✓ ROLI Per-Key RGB (RAM-Only):</strong> Direct ${lfSession.keyCount}-key RGB565 active (zero flashing) — full palette colors on every scale &amp; chord across all octaves, dark inactive keys, and crisp white pressed/target keys.`;
    return;
  }

  if (!state.midiOut && !state.bleChar) {
    el.className = "fw-banner custom";
    el.innerHTML = `<strong>✓ ROLI Per-Key RGB Ready:</strong> Connect USB MIDI to enable RAM-only per-key RGB on all scales, custom note sets, and chords (with automatic stock SysEx fallback).`;
    return;
  }

  if (match && match.mode === "exact" && state.practiceMode !== "chord") {
    el.className = "fw-banner exact";
    el.innerHTML = `<strong>✓ ROLI Native 1:1:</strong> Scale ID <code>${match.scaleId}</code> (${match.name}) + Key <code>${NOTE_SHARP[match.key]}</code> + Palette Colors.`;
  } else if (match && match.mode === "rotated" && state.practiceMode !== "chord") {
    el.className = "fw-banner rotated";
    el.innerHTML = `<strong>↻ ROLI Rotated Keys:</strong> Exact keys via <em>${match.name}</em> (ID <code>${match.scaleId}</code>) in Key <code>${NOTE_SHARP[match.key]}</code>. Root LED matched to Scale LED.`;
  } else {
    el.className = "fw-banner custom";
    el.innerHTML = `<strong>✓ Stock Note-On Fallback:</strong> Select both MIDI Input &amp; Output (and click Sync) for RAM-only Per-Key RGB on ${state.practiceMode === "chord" ? "chords" : "custom scales"}.`;
  }
}

export function scheduleHardwareSync(clearOnly = false, delayMs = 90) {
  clearTimeout(state.syncDebounceTimer);
  state.syncDebounceTimer = setTimeout(() => syncHardwareLights(clearOnly), delayMs);
}

function sendBlocksdFrame(clearOnly = false) {
  const targetVal = document.getElementById("inpDeviceTarget").value.trim();
  const wsUrl = targetVal.startsWith("ws") ? targetVal : "ws://127.0.0.1:8765";
  const { count, colors } = computeHardwareKeyColors({ clearOnly, applyLuminosity: true, useHwOctave: false });
  const frame = JSON.stringify({ type: "key_frame", key_count: count, colors });
  try {
    if (!state.blocksdWs || state.blocksdWs.readyState > 1) {
      state.blocksdWs = new WebSocket(wsUrl);
      state.blocksdWs.onopen = () => { state.blocksdWs.send(frame); logHex("blocksd WS TX", `Sent ${count}-key frame`); };
      state.blocksdWs.onerror = () => logHex("blocksd WS ERR", `Could not reach ${wsUrl}`);
    } else if (state.blocksdWs.readyState === 0) {
      state.blocksdWs.onopen = () => { state.blocksdWs.send(frame); logHex("blocksd WS TX", `Sent ${count}-key frame`); };
    } else {
      state.blocksdWs.send(frame);
      logHex("blocksd WS TX", `Sent ${count}-key frame`);
    }
  } catch (err) { logHex("blocksd WS ERR", err.message); }
}

export async function syncHardwareLights(clearOnly = false, manualTrigger = false, forceReinit = false) {
  if (!isHardwareLeader()) {
    if (manualTrigger) {
      if (hwLeader) hwLeader.claim("manual-sync");
      updateHwBadge();
      updateFirmwareBanner();
    } else {
      return;
    }
  }
  const mySeq = ++state.syncSeq;
  const proto = document.getElementById("selLightProto").value;
  const targetVal = document.getElementById("inpDeviceTarget").value.trim();
  const { start, count } = getKeyboardBounds();
  const relPcs = getActiveRelPcs();
  const scaleSet = new Set(relPcs.map(p => (p + state.root) % 12));

  if (proto !== "roli_sysex" && lfSession.active) {
    teardownLittlefootSession(true);
  }

  if (manualTrigger && proto !== "blocksd_ws" && !state.midiOut && !state.bleChar) {
    showToast("No MIDI Output connected — open Settings and click Connect MIDI.");
    logHex("SYNC WARN", "No USB or BLE MIDI Output selected.");
    return;
  }

  if (proto === "roli_sysex") {
    const devIdx = parseInt(targetVal, 10) || 0;
    const lum = Math.max(10, Math.min(100, Math.round(state.luminosity ?? 100)));

    if (clearOnly) {
      customOverlayNotes.clear();
      activeHwTargets.clear();
      hoverChordHwNotes.clear();
      if (lfSession.active) {
        pushLittlefootFrame(true, true);
        logHex("ROLI Per-Key Off", `Cleared ${lfSession.keyCount} keys to dark.`);
        return;
      }
      syncMidiOverlayNotes(false);

      const pktGlobal = buildSetConfigPacket(devIdx, 34, 0xFF000000);
      const pktRoot   = buildSetConfigPacket(devIdx, 35, 0xFF000000);
      lastSentScaleArgb = 0xFF000000;
      lastSentRootArgb = 0xFF000000;
      logHex("ROLI Off (IDs 34, 35)", pktGlobal);
      sendRawMidi(pktGlobal);
      await sleep(SYSEX_STEP_MS);
      if (mySeq !== state.syncSeq) return;
      sendRawMidi(pktRoot);
      return;
    }

    if (manualTrigger) {
      lfSession.unsupportedPortKey = "";
    }

    // Attempt RAM-only LittleFoot per-key RGB565 (zero flash, instant 1-packet frames)
    const lfReady = await ensureLittlefootSession(devIdx, count, forceReinit || (manualTrigger && !lfSession.active));
    if (mySeq !== state.syncSeq) return;
    if (lfReady) {
      customOverlayNotes.clear();
      litOverlayNotes.clear();
      pushLittlefootFrame(false, manualTrigger || forceReinit);
      if (manualTrigger) {
        showToast(`Synced ${count}-key RGB (${lum}% brightness)`);
      }
      return;
    }

    // Graceful fallback: stock ROLI setConfig (IDs 20, 22, 27, 34, 35, 36) + Note-On overlay
    const rawScaleArgb = hexColorToARGB32(scaleHexLuminosity(state.scaleColor, lum));
    const rawRootArgb  = hexColorToARGB32(scaleHexLuminosity(state.rootColor, lum));
    const match = state.practiceMode === "chord" ? null : findRoliFirmwareMatch(relPcs, state.root);
    const pktBright = buildSetConfigPacket(devIdx, 36, lum);

    if (match) {
      customOverlayNotes.clear();
      syncMidiOverlayNotes(false);

      const scaleArgb = nudgeArgbForRepaint(rawScaleArgb, lastSentScaleArgb);
      const targetRootArgb = match.mode === "exact" ? rawRootArgb : rawScaleArgb;
      const effectiveRootArgb = nudgeArgbForRepaint(targetRootArgb, lastSentRootArgb);

      const pktMode   = buildSetConfigPacket(devIdx, 20, getRoliColorModeId());
      const pktScale  = buildSetConfigPacket(devIdx, 22, match.scaleId);
      const pktKey    = buildSetConfigPacket(devIdx, 27, match.key);
      const pktGlobal = buildSetConfigPacket(devIdx, 34, scaleArgb);
      const pktRoot   = buildSetConfigPacket(devIdx, 35, effectiveRootArgb);

      logHex(`ROLI Stock Sync [${match.mode}: ID20=${getRoliColorModeId()}, ID22=${match.scaleId} ${match.name}, ID27=${NOTE_SHARP[match.key]}, ID36=${lum}%]`, pktScale);
      sendRawMidi(pktMode);
      await sleep(SYSEX_STEP_MS); if (mySeq !== state.syncSeq) return;
      sendRawMidi(pktScale);
      await sleep(SYSEX_STEP_MS); if (mySeq !== state.syncSeq) return;
      sendRawMidi(pktKey);
      await sleep(SYSEX_STEP_MS); if (mySeq !== state.syncSeq) return;
      sendRawMidi(pktGlobal);
      lastSentScaleArgb = scaleArgb;
      await sleep(SYSEX_STEP_MS); if (mySeq !== state.syncSeq) return;
      sendRawMidi(pktRoot);
      lastSentRootArgb = effectiveRootArgb;
      await sleep(SYSEX_STEP_MS); if (mySeq !== state.syncSeq) return;
      sendRawMidi(pktBright);

      if (activeHwTargets.size > 0 || hoverChordHwNotes.size > 0) {
        await sleep(SYSEX_STEP_MS); if (mySeq !== state.syncSeq) return;
        syncMidiOverlayNotes(true);
      }
    } else {
      const pktGlobal = buildSetConfigPacket(devIdx, 34, 0xFF000000);
      const pktRoot   = buildSetConfigPacket(devIdx, 35, 0xFF000000);
      sendRawMidi(pktGlobal);
      lastSentScaleArgb = 0xFF000000;
      await sleep(SYSEX_STEP_MS); if (mySeq !== state.syncSeq) return;
      sendRawMidi(pktRoot);
      lastSentRootArgb = 0xFF000000;
      await sleep(SYSEX_STEP_MS); if (mySeq !== state.syncSeq) return;
      sendRawMidi(pktBright);
      await sleep(SYSEX_STEP_MS); if (mySeq !== state.syncSeq) return;

      const midis = getCustomOverlayMidis();
      customOverlayNotes.clear();
      midis.forEach(m => customOverlayNotes.add(m));
      syncMidiOverlayNotes(true);
      logHex("ROLI Stock Chord/Custom", `Lit ${midis.length} keys at ${lum}% via Note-On fallback`);
    }
  } else if (proto === "blocksd_ws") {
    sendBlocksdFrame(clearOnly);
  } else if (proto === "midi_note") {
    const ch = getLiveFlashChannel(proto);
    for (let i = 0; i < count; i++) {
      const midi = start + i;
      const pc = midi % 12;
      if (!clearOnly && (pc === state.root || scaleSet.has(pc))) {
        sendRawMidi([0x90 | ch, midi, pc === state.root ? 127 : 72]);
      } else {
        sendRawMidi([0x80 | ch, midi, 0]);
      }
    }
    logHex("MIDI Mirror", `${clearOnly ? "Cleared" : "Lit"} ${count} keys on Ch ${ch + 1}`);
  }
}

export function sendLiveNoteFlash(midi, isOn) {
  if (!isHardwareLeader()) return;
  const proto = document.getElementById("selLightProto")?.value;
  if (proto === "blocksd_ws") {
    sendBlocksdFrame(false);
    return;
  }
  if (proto === "roli_sysex" && lfSession.active) {
    pushLittlefootFrame(false, false);
    return;
  }
  if (proto === "midi_note" || proto === "roli_sysex") {
    const ch = getLiveFlashChannel(proto);
    if (!isOn && getDesiredOverlayNotes().has(midi)) {
      sendRawMidi([0x90 | ch, midi, 115]);
      return;
    }
    sendRawMidi([isOn ? (0x90 | ch) : (0x80 | ch), midi, isOn ? 115 : 0]);
  }
}

export function setHardwareTargetNotes(targetMidis = []) {
  activeHwTargets.clear();
  for (const m of targetMidis) activeHwTargets.add(m);
  syncMidiOverlayNotes(false);
}

export function setHardwareHoverChordNotes(chordMidis = []) {
  hoverChordHwNotes.clear();
  for (const m of chordMidis) hoverChordHwNotes.add(m);
  syncMidiOverlayNotes(false);
}

function handleRoliSysExRx(data) {
  const decoded = decodeRoliDeviceSysEx(data);
  if (!decoded) return false;
  lfSession.lastAckMs = Date.now();
  let noisyOnly = true;

  for (const msg of decoded.messages) {
    if (msg.type === "ack" || msg.type === "touch") {
      continue;
    }
    if (msg.type === "program_event") {
      if (msg.d0 === RENDERER_READY_MARKER &&
          msg.d1 === KEY_RENDERER_KIND &&
          lfSession.pendingNonce &&
          msg.d2 === lfSession.pendingNonce &&
          lfSession.resolveChallenge) {
        const res = lfSession.resolveChallenge;
        lfSession.pendingNonce = 0;
        lfSession.resolveChallenge = null;
        res(true);
      }
      noisyOnly = false;
    } else if (msg.type === "config") {
      if (msg.item === 4 && Number.isInteger(msg.value) && msg.value >= -4 && msg.value <= 4) {
        const changed = lfSession.hwOctaveOffset !== msg.value;
        lfSession.hwOctaveOffset = msg.value;
        if (changed && lfSession.active) pushLittlefootFrame(false, true);
      }
      noisyOnly = false;
    } else if (msg.type === "topology") {
      noisyOnly = false;
    } else if (msg.type === "log") {
      logHex("ROLI VM LOG", msg.text);
      noisyOnly = false;
    }
  }
  return noisyOnly;
}

function handleMidiBytes(data) {
  if (!data || data.length === 0) return;
  const status = data[0];
  if (status === 0xF0) {
    const handledQuietly = handleRoliSysExRx(data);
    if (!handledQuietly && !(data[1] === 0x00 && data[2] === 0x21 && data[3] === 0x10 && (data[4] === 0x77 || data[4] === 0x78))) {
      logHex("RX SysEx", data);
    }
    return;
  }
  const cmd = status & 0xF0;
  const ch = status & 0x0F;
  const d1 = data[1] ?? 0;
  const d2 = data[2] ?? 0;
  const mpe = document.getElementById("chkMpe").checked;
  const voiceId = mpe ? `mpe_ch${ch}_${d1}` : `midi_${d1}`;
  const proto = document.getElementById("selLightProto")?.value;

  if (cmd === 0x90 && d2 > 0) {
    callbacks.onNoteOn(d1, d2 / 127, voiceId);
    if (canForwardHardwareToDaw()) sendDawNote(d1, true, d2 / 127);
    else if (state.dawMidiThru && isBridgeConnected()) sendBridgeNote(d1, true, d2 / 127, getDawChannelIndex());
    if (proto === "blocksd_ws") sendBlocksdFrame(false);
    else if (proto === "roli_sysex" && lfSession.active) pushLittlefootFrame(false, false);
    logHex(`RX NoteOn Ch${ch + 1}`, `${NOTE_SHARP[d1 % 12]}${Math.floor(d1 / 12) - 1} (vel ${d2})`);
  } else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) {
    callbacks.onNoteOff(d1, voiceId);
    if (canForwardHardwareToDaw()) sendDawNote(d1, false, 0);
    else if (state.dawMidiThru && isBridgeConnected()) sendBridgeNote(d1, false, 0, getDawChannelIndex());
    if (proto === "blocksd_ws") {
      sendBlocksdFrame(false);
    } else if (proto === "roli_sysex" && lfSession.active) {
      pushLittlefootFrame(false, false);
    } else if ((proto === "roli_sysex" || proto === "midi_note") && getDesiredOverlayNotes().has(d1)) {
      const flashCh = getLiveFlashChannel(proto);
      setTimeout(() => {
        if (!isHardwareLeader()) return;
        if (getDesiredOverlayNotes().has(d1) && !state.playingMidiNotes.has(d1)) {
          sendRawMidi([0x90 | flashCh, d1, 115]);
        }
      }, 30);
    }
  } else if (cmd === 0xE0) {
    const bend14 = ((d2 << 7) | d1) - 8192;
    const semis = (bend14 / 8192) * (mpe ? 48 : 2);
    setChannelBend(ch, semis, mpe);
    if (canForwardHardwareToDaw()) sendDawRaw([0xE0 | getDawChannelIndex(), d1, d2]);
    if (state.dawMidiThru && isBridgeConnected()) sendBridgePitchBend((d2 << 7) | d1, getDawChannelIndex());
  } else if (cmd === 0xB0 && d1 === 64) {
    state.sustainDown = d2 >= 64;
    if (canForwardHardwareToDaw()) sendDawRaw([0xB0 | getDawChannelIndex(), 64, d2]);
    if (state.dawMidiThru && isBridgeConnected()) sendBridgeCc(64, d2, getDawChannelIndex());
    if (!state.sustainDown) {
      releaseVoiceIds(state.sustainedNotes);
      state.sustainedNotes.clear();
      callbacks.onSustainRelease?.();
    }
  } else if (cmd === 0xB0 && d1 === 1) {
    if (canForwardHardwareToDaw()) sendDawRaw([0xB0 | getDawChannelIndex(), 1, d2]);
    if (state.dawMidiThru && isBridgeConnected()) sendBridgeCc(1, d2, getDawChannelIndex());
  }
}

/* ================= DAW / EXTERNAL SYNTH MIDI OUTPUT (REAPER) ================= */

function getDawChannelIndex() {
  return Math.max(0, Math.min(15, (parseInt(state.dawMidiChannel, 10) || 1) - 1));
}

function canForwardHardwareToDaw() {
  if (!state.dawMidiThru || !state.dawMidiOut) return false;
  // Prevent infinite loopback when Midi Through / virtual port is selected on both In and DAW Out
  if (state.midiIn && (state.midiIn.id === state.dawMidiOut.id || state.midiIn.name === state.dawMidiOut.name)) {
    return false;
  }
  return true;
}

export function sendDawRaw(bytes) {
  if (!state.dawMidiOut) return;
  try { state.dawMidiOut.send(bytes); } catch {}
}

export function sendDawNote(midi, isOn, velocityNorm = 0.8) {
  if (isBridgeConnected()) {
    sendBridgeNote(midi, isOn, velocityNorm, getDawChannelIndex());
  }
  if (!state.dawMidiOut) return;
  const note = Math.max(0, Math.min(127, Math.round(midi)));
  const ch = getDawChannelIndex();
  if (isOn) {
    const vel = Math.max(1, Math.min(127, Math.round((velocityNorm || 0.8) * 127)));
    activeDawNotes.add(note);
    sendDawRaw([0x90 | ch, note, vel]);
  } else {
    activeDawNotes.delete(note);
    sendDawRaw([0x80 | ch, note, 0]);
  }
}

export function sendDawPanic(port = state.dawMidiOut) {
  if (!port) return;
  const ch = getDawChannelIndex();
  try {
    activeDawNotes.forEach(note => port.send([0x80 | ch, note, 0]));
    port.send([0xB0 | ch, 64, 0]);
    port.send([0xB0 | ch, 123, 0]);
  } catch {}
  activeDawNotes.clear();
}

export function saveDawMidiPreference() {
  try {
    localStorage.setItem(DAW_MIDI_STORAGE_KEY, JSON.stringify({
      portName: savedDawPortName,
      channel: state.dawMidiChannel,
      thru: state.dawMidiThru,
      autoMute: state.dawAutoMute
    }));
  } catch {}
}

export function loadDawMidiPreference() {
  try {
    const raw = localStorage.getItem(DAW_MIDI_STORAGE_KEY);
    if (!raw) { updateDawMidiUI(); return; }
    const saved = JSON.parse(raw);
    savedDawPortName = typeof saved.portName === "string" ? saved.portName : "";
    if (typeof saved.channel === "number" && saved.channel >= 1 && saved.channel <= 16) {
      state.dawMidiChannel = Math.round(saved.channel);
    }
    if (typeof saved.thru === "boolean") state.dawMidiThru = saved.thru;
    if (typeof saved.autoMute === "boolean") state.dawAutoMute = saved.autoMute;
  } catch {}
  const selCh = typeof document !== "undefined" ? document.getElementById("selDawMidiCh") : null;
  const chkThru = typeof document !== "undefined" ? document.getElementById("chkDawMidiThru") : null;
  const chkMute = typeof document !== "undefined" ? document.getElementById("chkDawAutoMute") : null;
  if (selCh) selCh.value = String(state.dawMidiChannel);
  if (chkThru) chkThru.checked = state.dawMidiThru;
  if (chkMute) chkMute.checked = state.dawAutoMute;
  updateDawMidiUI();
}

export function updateDawMidiUI() {
  if (typeof document === "undefined") return;
  const statusEl = document.getElementById("dawMidiStatus");
  const topWrap = document.querySelector(".inst-select-wrap");
  if (state.dawMidiOut) {
    if (statusEl) {
      statusEl.textContent = `Active: Sending MIDI to "${state.dawMidiOut.name}" (Ch ${state.dawMidiChannel})${state.dawMidiThru ? " + Hardware Thru" : ""}.`;
      statusEl.style.color = "var(--emerald)";
    }
    if (topWrap) {
      topWrap.classList.add("daw-linked");
      topWrap.title = `DAW MIDI Out active: ${state.dawMidiOut.name} (Ch ${state.dawMidiChannel})`;
    }
  } else {
    if (statusEl) {
      statusEl.textContent = "Route Demo, Loop, Chords & Virtual Keys directly to REAPER VSTs via a virtual MIDI port (e.g. Midi Through).";
      statusEl.style.color = "";
    }
    if (topWrap) {
      const bridgeActive = isBridgeConnected();
      topWrap.classList.toggle("daw-linked", bridgeActive);
      topWrap.title = bridgeActive ? "REAPER Bridge active (browser synth auto-muted)" : "Switch instrument sound";
    }
  }
}

export function bindDawMidiPort(userInitiated = false) {
  const selDaw = typeof document !== "undefined" ? document.getElementById("selDawMidiOut") : null;
  const prevOut = state.dawMidiOut;
  const nextOut = (state.midiAccess && selDaw && selDaw.value)
    ? (state.midiAccess.outputs.get(selDaw.value) || null)
    : null;

  if (prevOut && prevOut !== nextOut) sendDawPanic(prevOut);
  state.dawMidiOut = nextOut;
  if (userInitiated) {
    savedDawPortName = nextOut ? nextOut.name : "";
    saveDawMidiPreference();
    if (nextOut) {
      logHex("DAW MIDI", `Bound DAW Synth Out -> ${nextOut.name} (Ch ${state.dawMidiChannel})`);
      showToast(`DAW Out: ${nextOut.name}`);
    } else {
      logHex("DAW MIDI", "Disconnected DAW Synth Out (using internal audio)");
    }
  }
  updateDawMidiUI();
  callbacks.onDawOutChanged(nextOut, userInitiated);
}

export function testDawMidiNote() {
  if (!state.dawMidiOut) {
    showToast("Select a DAW / Synth MIDI Port first (e.g. Midi Through Port-0).");
    return;
  }
  const notes = [60, 64, 67, 72];
  notes.forEach((n, idx) => {
    setTimeout(() => sendDawNote(n, true, 0.8), idx * 90);
    setTimeout(() => sendDawNote(n, false, 0), idx * 90 + 360);
  });
  showToast(`Sent test chord → ${state.dawMidiOut.name} (Ch ${state.dawMidiChannel})`);
}

function parseBleMidiPacket(dataView) {
  const bytes = new Uint8Array(dataView.buffer, dataView.byteOffset, dataView.byteLength);
  if (bytes.length < 3) return;
  let i = 1, runningStatus = 0;
  while (i < bytes.length) {
    if (bytes[i] & 0x80) i++;
    if (i >= bytes.length) break;
    if (bytes[i] & 0x80) runningStatus = bytes[i++];
    const cmd = runningStatus & 0xF0;
    if (runningStatus === 0xF0) {
      const sysex = [0xF0];
      while (i < bytes.length) {
        if (bytes[i] === 0xF7) { sysex.push(0xF7); i++; break; }
        if (bytes[i] & 0x80) { i++; continue; }
        sysex.push(bytes[i++]);
      }
      handleMidiBytes(sysex);
    } else if (cmd === 0xC0 || cmd === 0xD0) {
      handleMidiBytes([runningStatus, bytes[i++] ?? 0]);
    } else if (cmd >= 0x80 && cmd <= 0xE0) {
      const d1 = bytes[i++] ?? 0;
      const d2 = bytes[i++] ?? 0;
      handleMidiBytes([runningStatus, d1, d2]);
    } else i++;
  }
}

const HW_MIDI_STORAGE_KEY = "dhwani_hw_midi_v1";
let savedHwMidi = { inId: "", inName: "", outId: "", outName: "" };

const isRoliPianoPortName = (n = "") => /roli\s*piano|lumi\s*keys|\bpiano\s*m\b|\blumi\b/i.test(n);
const isRoliOtherPortName = (n = "") => /roli|seaboard|blocks|lightpad/i.test(n);
const isGenericPianoPortName = (n = "") => /piano|keyboard|keystation|keylab/i.test(n);
const isVirtualWrapperPort = (n = "") => /midiweb|network session|iac driver|midi through/i.test(n);

export function loadHwMidiPreference() {
  try {
    const raw = localStorage.getItem(HW_MIDI_STORAGE_KEY);
    if (!raw) return;
    const d = JSON.parse(raw);
    if (d && typeof d === "object") {
      savedHwMidi = {
        inId: typeof d.inId === "string" ? d.inId : "",
        inName: typeof d.inName === "string" ? d.inName : "",
        outId: typeof d.outId === "string" ? d.outId : "",
        outName: typeof d.outName === "string" ? d.outName : ""
      };
    }
  } catch {}
}

export function saveHwMidiPreference(inPort, outPort) {
  savedHwMidi = {
    inId: inPort?.id || "",
    inName: inPort?.name || "",
    outId: outPort?.id || "",
    outName: outPort?.name || ""
  };
  try {
    localStorage.setItem(HW_MIDI_STORAGE_KEY, JSON.stringify(savedHwMidi));
  } catch {}
}

/**
 * Pick the best MIDI port ID from `portList`:
 * 1) User's saved/remembered preferred port (matching ID or exact port name) always wins when present.
 * 2) Otherwise keep current non-virtual selection if still connected.
 * 3) Otherwise auto-prioritize ROLI Piano / LUMI Keys over Seaboard / Blocks, then generic keyboards, then first non-virtual port.
 */
export function pickBestPortId(portList, currentId = "", savedPref = null) {
  if (!Array.isArray(portList) || portList.length === 0) return "";
  const ids = portList.map(p => p.id);

  // 1. Honor remembered user selection across reloads and USB hot-plug reconnects
  if (savedPref && (savedPref.id || savedPref.name)) {
    if (savedPref.id && ids.includes(savedPref.id)) {
      const byId = portList.find(p => p.id === savedPref.id);
      if (byId && (!savedPref.name || byId.name === savedPref.name)) return byId.id;
    }
    if (savedPref.name) {
      const byExactName = portList.find(p => p.name === savedPref.name);
      if (byExactName) return byExactName.id;
      const norm = savedPref.name.trim().toLowerCase();
      const byLooseName = portList.find(p => (p.name || "").trim().toLowerCase() === norm);
      if (byLooseName) return byLooseName.id;
    }
  }

  // 2. Keep active non-virtual port if still connected
  const roliPiano = portList.find(p => isRoliPianoPortName(p.name) && !isVirtualWrapperPort(p.name));
  const roliOther = portList.find(p => isRoliOtherPortName(p.name) && !isVirtualWrapperPort(p.name));
  const genericPiano = portList.find(p => isGenericPianoPortName(p.name) && !isVirtualWrapperPort(p.name));
  const preferredAuto = roliPiano || roliOther || genericPiano;

  if (currentId && ids.includes(currentId)) {
    const cur = portList.find(p => p.id === currentId);
    if (cur && !isVirtualWrapperPort(cur.name)) return currentId;
    if (preferredAuto) return preferredAuto.id;
    return currentId;
  }

  // 3. Auto-pick highest-priority hardware (ROLI Piano / LUMI before Seaboard)
  if (preferredAuto) return preferredAuto.id;
  return (portList.find(p => !isVirtualWrapperPort(p.name)) || portList[0])?.id ?? "";
}

export async function connectUsbMidi(silent = false) {
  if (!navigator.requestMIDIAccess) {
    if (!silent) showToast("Web MIDI requires Chrome, Chromium, Brave, or Edge.");
    return;
  }
  try {
    let access, sysexOk = true;
    try { access = await navigator.requestMIDIAccess({ sysex: true }); }
    catch { sysexOk = false; access = await navigator.requestMIDIAccess({ sysex: false }); }
    state.midiAccess = access;
    refreshMidiPorts();
    access.onstatechange = refreshMidiPorts;
    document.getElementById("btnUsbMidi").classList.add("btn-emerald");
    logHex("MIDI", sysexOk ? "Connected with SysEx enabled." : "Connected WITHOUT SysEx.");
  } catch (err) { if (!silent) logHex("MIDI ERR", err.message); }
}

function refreshMidiPorts() {
  if (!state.midiAccess) return;
  const selIn = document.getElementById("selMidiIn");
  const selOut = document.getElementById("selMidiOut");
  const selDaw = document.getElementById("selDawMidiOut");
  const prevIn = selIn.value, prevOut = selOut.value, prevDaw = selDaw ? selDaw.value : "";
  const inputs = [...state.midiAccess.inputs.values()];
  const outputs = [...state.midiAccess.outputs.values()];
  selIn.innerHTML = '<option value="">— None —</option>';
  selOut.innerHTML = '<option value="">— None —</option>';
  if (selDaw) selDaw.innerHTML = '<option value="">— None (Internal Audio) —</option>';
  inputs.forEach(p => selIn.add(new Option(`${p.name}${p.manufacturer ? ` (${p.manufacturer})` : ""}`, p.id)));
  outputs.forEach(p => {
    const label = `${p.name}${p.manufacturer ? ` (${p.manufacturer})` : ""}`;
    selOut.add(new Option(label, p.id));
    if (selDaw) selDaw.add(new Option(label, p.id));
  });
  selIn.value = pickBestPortId(inputs, prevIn, { id: savedHwMidi.inId, name: savedHwMidi.inName });
  selOut.value = pickBestPortId(outputs, prevOut, { id: savedHwMidi.outId, name: savedHwMidi.outName });
  if (selDaw) {
    if (prevDaw && outputs.some(p => p.id === prevDaw)) {
      selDaw.value = prevDaw;
    } else if (savedDawPortName) {
      const restored = outputs.find(p => p.name === savedDawPortName);
      selDaw.value = restored ? restored.id : "";
    } else {
      selDaw.value = "";
    }
  }
  bindSelectedMidiPorts(false);
  bindDawMidiPort(false);
}

export function bindSelectedMidiPorts(persist = false) {
  if (!state.midiAccess) return;
  const nextOut = state.midiAccess.outputs.get(document.getElementById("selMidiOut").value) || null;
  const nextOutId = nextOut ? nextOut.id : "";
  if (lfSession.active && nextOutId !== lastBoundOutId) {
    teardownLittlefootSession(true);
  }
  if (state.midiIn) state.midiIn.onmidimessage = null;
  state.midiIn = state.midiAccess.inputs.get(document.getElementById("selMidiIn").value) || null;
  state.midiOut = nextOut;
  if (persist) {
    saveHwMidiPreference(state.midiIn, state.midiOut);
  }
  if (state.midiIn) state.midiIn.onmidimessage = e => handleMidiBytes(e.data);
  updateHwBadge();

  if (nextOutId && nextOutId !== lastBoundOutId) {
    lastSentScaleArgb = null;
    lastSentRootArgb = null;
    lfSession.unsupportedPortKey = "";
    lfSession.hwOctaveOffset = null;
    if (document.getElementById("chkAutoSync")?.checked) {
      scheduleHardwareSync(false, 250);
    }
  } else if (!nextOutId) {
    updateFirmwareBanner();
  }
  lastBoundOutId = nextOutId;
}

export async function connectBleMidi() {
  if (!navigator.bluetooth) {
    if (navigator.requestMIDIAccess) {
      logHex("BLE INFO", "Web Bluetooth unavailable here — using Web MIDI ports instead.");
      await connectUsbMidi(false);
    } else {
      showToast("Web Bluetooth requires Chrome, Chromium, Brave, or Edge over HTTPS / localhost.");
    }
    return;
  }
  try {
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [BLE_MIDI_SERVICE] }],
      optionalServices: [BLE_MIDI_SERVICE]
    });
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(BLE_MIDI_SERVICE);
    const char = await service.getCharacteristic(BLE_MIDI_CHAR);
    await char.startNotifications();
    char.addEventListener("characteristicvaluechanged", e => parseBleMidiPacket(e.target.value));
    device.addEventListener("gattserverdisconnected", () => {
      teardownLittlefootSession(false);
      state.bleDevice = null; state.bleChar = null;
      document.getElementById("btnBleMidi").classList.remove("btn-emerald");
      updateHwBadge();
      updateFirmwareBanner();
    });
    state.bleDevice = device; state.bleChar = char;
    lastSentScaleArgb = null;
    lastSentRootArgb = null;
    lfSession.unsupportedPortKey = "";
    lfSession.hwOctaveOffset = null;
    document.getElementById("btnBleMidi").classList.add("btn-emerald");
    updateHwBadge();
    logHex("BLE", `Connected to ${device.name}`);
    if (document.getElementById("chkAutoSync")?.checked) {
      scheduleHardwareSync(false, 250);
    }
  } catch (err) { logHex("BLE ERR", err.message); }
}

export function updateHwBadge() {
  const badge = typeof document !== "undefined" ? document.getElementById("hwStatus") : null;
  if (!badge) return;
  const names = [];
  if (state.midiIn) names.push(state.midiIn.name);
  else if (state.midiOut) names.push(state.midiOut.name);
  if (state.bleDevice) names.push(`BLE: ${state.bleDevice.name}`);
  if (names.length > 0) {
    if (!isHardwareLeader()) {
      badge.className = "pill warn clickable";
      badge.title = "Another Dhwani tab currently controls keyboard LEDs — click to take LED control";
      badge.innerHTML = `<span class="led"></span><span>LED Standby</span>`;
    } else {
      badge.className = "pill ok clickable";
      badge.title = "Open Hardware & Key-Light Settings";
      badge.innerHTML = `<span class="led"></span><span>${escapeHtml(names.join(" • "))}</span>`;
    }
  } else {
    badge.className = "pill clickable";
    badge.title = "Open Hardware & Key-Light Settings";
    badge.innerHTML = `<span class="led"></span><span>No Hardware</span>`;
  }
}

// Cleanly exit RAM-only API mode ONLY when the active LED leader leaves, and hand off smoothly on visibility change
let pageLeftHandled = false;
function handlePageLeave() {
  if (pageLeftHandled) return;
  pageLeftHandled = true;
  sendDawPanic();
  const wasLeader = isHardwareLeader();
  if (hwLeader) hwLeader.release();
  if (wasLeader) teardownLittlefootSession(true);
}
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", handlePageLeave);
  window.addEventListener("beforeunload", handlePageLeave);
}
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      pageLeftHandled = false;
      if (hwLeader && !hwLeader.isLeader()) {
        hwLeader.claim("visibility-visible");
        return;
      }
      if (lfSession.active) {
        const stale = (Date.now() - lfSession.lastAckMs) > 3800;
        if (stale && document.getElementById("selLightProto")?.value === "roli_sysex") {
          scheduleHardwareSync(false, 80);
        }
      }
    }
  });
}
