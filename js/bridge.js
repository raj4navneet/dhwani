import { state, showToast } from "./state.js";

export const DEFAULT_BRIDGE_PORT = 21549;
const BRIDGE_PREFS_KEY = "dhwani_bridge_prefs_v1";

let bridgeWs = null;
let bridgeConnected = false;
let bridgePort = DEFAULT_BRIDGE_PORT;
let bridgeHostBpm = null;
let bridgeHostBpmSync = true;
let bridgeMidiPassthrough = true;
let activeBridgeNotes = new Set();
const incomingBridgeVoices = new Map();
let bridgeSustainDown = false;
let lastProbeTs = 0;
let reconnectTimer = null;
let reconnectAttempts = 0;
let manualDisconnect = false;

let callbacks = {
  onNoteOn: () => {},
  onNoteOff: () => {},
  onSustain: () => {},
  onPitchBend: () => {},
  onBpm: () => {},
  onConnectionChange: () => {}
};

export function initBridgeCallbacks(cbs) {
  callbacks = { ...callbacks, ...cbs };
}

export function createMidiSourceArbiter({ nowFn = () => Date.now(), dedupWindowMs = 55 } = {}) {
  const heldCounts = { hw: new Map(), bridge: new Map() };
  const lastOnTs = { hw: new Map(), bridge: new Map() };
  const ownerOfNote = new Map();

  return {
    noteOn(source, midi) {
      const other = source === "hw" ? "bridge" : "hw";
      const now = nowFn();

      const otherOwner = ownerOfNote.get(midi) === other;
      const otherHeld = (heldCounts[other].get(midi) || 0) > 0;
      const recentOther = (now - (lastOnTs[other].get(midi) ?? -1e9)) <= dedupWindowMs;

      if (otherOwner || otherHeld || recentOther) {
        return false;
      }
      heldCounts[source].set(midi, (heldCounts[source].get(midi) || 0) + 1);
      lastOnTs[source].set(midi, now);
      ownerOfNote.set(midi, source);
      return true;
    },
    noteOff(source, midi) {
      const other = source === "hw" ? "bridge" : "hw";
      const curCount = heldCounts[source].get(midi) || 0;
      if (curCount > 1) {
        heldCounts[source].set(midi, curCount - 1);
      } else {
        heldCounts[source].delete(midi);
      }
      const owner = ownerOfNote.get(midi);
      if (owner === source) {
        if (curCount <= 1) {
          ownerOfNote.delete(midi);
          heldCounts[other].delete(midi);
        }
        return true;
      }
      if (!heldCounts.hw.has(midi) && !heldCounts.bridge.has(midi)) {
        ownerOfNote.delete(midi);
      }
      return false;
    },
    isNoteHeld(midi) {
      return (heldCounts.hw.get(midi) || 0) > 0 || (heldCounts.bridge.get(midi) || 0) > 0;
    },
    clearSource(source) {
      const other = source === "hw" ? "bridge" : "hw";
      const released = [];
      for (const midi of [...heldCounts[source].keys()]) {
        heldCounts[source].delete(midi);
        if (ownerOfNote.get(midi) === source) {
          ownerOfNote.delete(midi);
          heldCounts[other].delete(midi);
          released.push(midi);
        }
      }
      return released;
    },
    reset() {
      heldCounts.hw.clear();
      heldCounts.bridge.clear();
      lastOnTs.hw.clear();
      lastOnTs.bridge.clear();
      ownerOfNote.clear();
    }
  };
}

export const midiArbiter = createMidiSourceArbiter();

export function isMobilePlatform(nav = typeof navigator !== "undefined" ? navigator : null) {
  if (!nav) return false;
  const ua = nav.userAgent || "";
  if (/iPad|iPhone|iPod|Android|Mobile/i.test(ua)) return true;
  if (/Macintosh/i.test(ua) && (nav.maxTouchPoints || 0) > 1) return true;
  return false;
}

export function isBridgeConnected() {
  return bridgeConnected && bridgeWs && bridgeWs.readyState === 1;
}

export function getBridgePort() {
  return bridgePort;
}

export function refreshBridgeBpmSync() {
  if (bridgeHostBpm && bridgeHostBpmSync && (state.bridgeBpmSync ?? true)) {
    callbacks.onBpm(bridgeHostBpm);
  }
  updateBridgeUI();
}

export function loadBridgePreferences() {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(BRIDGE_PREFS_KEY) : null;
    if (raw) {
      const saved = JSON.parse(raw);
      if (typeof saved.port === "number" && saved.port >= 1024 && saved.port <= 65535) {
        bridgePort = Math.round(saved.port);
      }
      if (typeof saved.autoConnect === "boolean") state.bridgeAutoConnect = saved.autoConnect;
      if (typeof saved.autoMute === "boolean") state.bridgeAutoMute = saved.autoMute;
      if (typeof saved.bpmSync === "boolean") state.bridgeBpmSync = saved.bpmSync;
    }
  } catch {}

  try {
    if (typeof window !== "undefined" && window.location && typeof window.location.search === "string") {
      const params = new URLSearchParams(window.location.search);
      const qp = parseInt(params.get("bridgePort") || "", 10);
      if (Number.isFinite(qp) && qp >= 1024 && qp <= 65535) {
        bridgePort = qp;
      }
    }
  } catch {}

  if (typeof document !== "undefined") {
    const inpPort = document.getElementById("inpBridgePort");
    const chkAuto = document.getElementById("chkBridgeAutoConnect");
    const chkMute = document.getElementById("chkBridgeAutoMute");
    const chkBpm = document.getElementById("chkBridgeBpmSync");
    if (inpPort) inpPort.value = String(bridgePort);
    if (chkAuto) chkAuto.checked = state.bridgeAutoConnect ?? true;
    if (chkMute) chkMute.checked = state.bridgeAutoMute ?? true;
    if (chkBpm) chkBpm.checked = state.bridgeBpmSync ?? true;
  }
  updateBridgeUI();
}

export function saveBridgePreferences() {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(BRIDGE_PREFS_KEY, JSON.stringify({
      port: bridgePort,
      autoConnect: state.bridgeAutoConnect ?? true,
      autoMute: state.bridgeAutoMute ?? true,
      bpmSync: state.bridgeBpmSync ?? true
    }));
  } catch {}
}

export function setBridgePort(port) {
  const parsed = parseInt(port, 10);
  if (Number.isFinite(parsed) && parsed >= 1024 && parsed <= 65535) {
    bridgePort = parsed;
    saveBridgePreferences();
  }
  return bridgePort;
}

function sendJson(obj) {
  if (!isBridgeConnected()) return false;
  try {
    bridgeWs.send(JSON.stringify(obj));
    return true;
  } catch {
    return false;
  }
}

export function sendBridgeNote(midi, isOn, velocityNorm = 0.8, channel = ((state.dawMidiChannel || 1) - 1)) {
  if (!isBridgeConnected()) return false;
  const note = Math.max(0, Math.min(127, Math.round(midi)));
  const ch = Math.max(0, Math.min(15, Math.round(channel)));
  if (isOn) {
    const vel = Math.max(1, Math.min(127, Math.round((velocityNorm || 0.8) * 127)));
    activeBridgeNotes.add(`${ch}:${note}`);
    return sendJson({ type: "note_on", channel: ch, note, vel });
  }
  activeBridgeNotes.delete(`${ch}:${note}`);
  return sendJson({ type: "note_off", channel: ch, note, vel: 0 });
}

export function sendBridgeCc(cc, value, channel = ((state.dawMidiChannel || 1) - 1)) {
  if (!isBridgeConnected()) return false;
  return sendJson({
    type: "cc",
    channel: Math.max(0, Math.min(15, Math.round(channel))),
    cc: Math.max(0, Math.min(127, Math.round(cc))),
    value: Math.max(0, Math.min(127, Math.round(value)))
  });
}

export function sendBridgePitchBend(value14, channel = ((state.dawMidiChannel || 1) - 1)) {
  if (!isBridgeConnected()) return false;
  return sendJson({
    type: "pitch_bend",
    channel: Math.max(0, Math.min(15, Math.round(channel))),
    value: Math.max(0, Math.min(16383, Math.round(value14)))
  });
}

export function sendBridgePanic() {
  if (!isBridgeConnected()) {
    activeBridgeNotes.clear();
    return false;
  }
  activeBridgeNotes.clear();
  return sendJson({ type: "panic" });
}

export function testBridgeNote() {
  if (!isBridgeConnected()) {
    showToast("REAPER Bridge not connected — load Dhwani Bridge in REAPER Slot 1.");
    return;
  }
  const notes = [60, 64, 67, 72];
  notes.forEach((n, idx) => {
    setTimeout(() => sendBridgeNote(n, true, 0.8), idx * 90);
    setTimeout(() => sendBridgeNote(n, false, 0), idx * 90 + 360);
  });
  showToast(`Sent test chord → REAPER Bridge (:${bridgePort})`);
}

function handleBridgeMessage(rawData) {
  let msg;
  try {
    msg = JSON.parse(rawData);
  } catch {
    return;
  }
  if (!msg || typeof msg !== "object") return;

  if (msg.type === "hello") {
    if (typeof msg.bpm === "number" && Number.isFinite(msg.bpm)) {
      bridgeHostBpm = msg.bpm;
    }
    if (typeof msg.bpmSync === "boolean") bridgeHostBpmSync = msg.bpmSync;
    if (typeof msg.midiPassthrough === "boolean") bridgeMidiPassthrough = msg.midiPassthrough;
    if (bridgeHostBpm && bridgeHostBpmSync && (state.bridgeBpmSync ?? true)) {
      callbacks.onBpm(bridgeHostBpm);
    }
    updateBridgeUI();
    return;
  }

  if (msg.type === "bpm") {
    if (typeof msg.sync === "boolean") bridgeHostBpmSync = msg.sync;
    if (typeof msg.bpm === "number" && Number.isFinite(msg.bpm)) {
      bridgeHostBpm = msg.bpm;
      if (bridgeHostBpmSync && (state.bridgeBpmSync ?? true)) {
        callbacks.onBpm(msg.bpm);
      }
    }
    updateBridgeUI();
    return;
  }

  if (msg.type === "status") {
    if (typeof msg.bpm === "number" && Number.isFinite(msg.bpm)) bridgeHostBpm = msg.bpm;
    if (typeof msg.bpmSync === "boolean") bridgeHostBpmSync = msg.bpmSync;
    if (typeof msg.midiPassthrough === "boolean") bridgeMidiPassthrough = msg.midiPassthrough;
    updateBridgeUI();
    return;
  }

  if (msg.type === "midi") {
    const ch = typeof msg.channel === "number" && Number.isFinite(msg.channel)
      ? Math.max(0, Math.min(15, Math.trunc(msg.channel)))
      : 0;
    if (msg.event === "note_on") {
      if (typeof msg.note !== "number" || !Number.isFinite(msg.note)) return;
      const note = Math.max(0, Math.min(127, Math.trunc(msg.note)));
      const vel = typeof msg.vel === "number" && Number.isFinite(msg.vel)
        ? Math.max(0, Math.min(127, Math.trunc(msg.vel)))
        : 100;
      const voiceId = `bridge_ch${ch}_${note}`;
      if (vel === 0) {
        incomingBridgeVoices.delete(voiceId);
        callbacks.onNoteOff(note, voiceId);
      } else {
        incomingBridgeVoices.set(voiceId, note);
        callbacks.onNoteOn(note, vel / 127, voiceId);
      }
    } else if (msg.event === "note_off") {
      if (typeof msg.note !== "number" || !Number.isFinite(msg.note)) return;
      const note = Math.max(0, Math.min(127, Math.trunc(msg.note)));
      const voiceId = `bridge_ch${ch}_${note}`;
      incomingBridgeVoices.delete(voiceId);
      callbacks.onNoteOff(note, voiceId);
    } else if (msg.event === "cc") {
      if (typeof msg.cc !== "number" || !Number.isFinite(msg.cc)) return;
      if (typeof msg.value !== "number" || !Number.isFinite(msg.value)) return;
      const cc = Math.max(0, Math.min(127, Math.trunc(msg.cc)));
      const val = Math.max(0, Math.min(127, Math.trunc(msg.value)));
      if (cc === 64) {
        bridgeSustainDown = val >= 64;
        callbacks.onSustain(bridgeSustainDown);
      }
    } else if (msg.event === "pitch_bend") {
      if (typeof msg.value !== "number" || !Number.isFinite(msg.value)) return;
      const val = Math.max(0, Math.min(16383, Math.trunc(msg.value)));
      callbacks.onPitchBend(ch, val);
    }
  }
}

function cleanupIncomingBridgeState() {
  bridgeHostBpm = null;
  bridgeHostBpmSync = true;
  bridgeMidiPassthrough = true;
  if (bridgeSustainDown) {
    bridgeSustainDown = false;
    callbacks.onSustain(false);
  }
  const ownedByBridge = new Set(midiArbiter.clearSource("bridge"));
  const releasedNotes = new Set();
  for (const [voiceId, note] of [...incomingBridgeVoices.entries()]) {
    incomingBridgeVoices.delete(voiceId);
    if (ownedByBridge.has(note)) {
      releasedNotes.add(note);
      callbacks.onNoteOff(note, voiceId, true);
    }
  }
  for (const note of ownedByBridge) {
    if (!releasedNotes.has(note)) {
      callbacks.onNoteOff(note, `bridge_ch0_${note}`, true);
    }
  }
}

export function connectBridge({ port = bridgePort, manual = false, WebSocketImpl = null } = {}) {
  const WS = WebSocketImpl || (typeof WebSocket !== "undefined" ? WebSocket : null);
  if (!WS) return false;

  if (manual) {
    manualDisconnect = false;
    reconnectAttempts = 0;
  }
  clearTimeout(reconnectTimer);
  reconnectTimer = null;

  const parsedPort = parseInt(port, 10);
  const targetPort = (Number.isFinite(parsedPort) && parsedPort >= 1024 && parsedPort <= 65535)
    ? parsedPort
    : bridgePort;
  bridgePort = targetPort;
  if (bridgeWs && (bridgeWs.readyState === 0 || bridgeWs.readyState === 1)) {
    if (bridgeWs._dhwaniPort === targetPort) return true;
    try { bridgeWs.close(); } catch {}
  }

  lastProbeTs = Date.now();
  let ws;
  try {
    ws = new WS(`ws://127.0.0.1:${targetPort}`);
  } catch {
    return false;
  }
  ws._dhwaniPort = targetPort;
  bridgeWs = ws;

  ws.onopen = () => {
    if (bridgeWs !== ws) return;
    const wasConnected = bridgeConnected;
    bridgeConnected = true;
    state.bridgeConnected = true;
    reconnectAttempts = 0;
    updateBridgeUI();
    if (!wasConnected) {
      callbacks.onConnectionChange(true, { manual, port: targetPort });
    }
    if (manual) {
      showToast(`REAPER Bridge connected (:${targetPort})`);
    }
  };

  ws.onmessage = ev => {
    if (bridgeWs !== ws) return;
    if (typeof ev?.data === "string") {
      handleBridgeMessage(ev.data);
    }
  };

  ws.onerror = () => {
    // Stay completely silent on connection refusal (standalone / iPad / Android / REAPER closed)
  };

  ws.onclose = () => {
    if (bridgeWs !== ws) return;
    const wasConnected = bridgeConnected;
    bridgeWs = null;
    bridgeConnected = false;
    state.bridgeConnected = false;
    activeBridgeNotes.clear();
    cleanupIncomingBridgeState();
    updateBridgeUI();
    if (wasConnected) {
      callbacks.onConnectionChange(false, { manual, port: targetPort });
      // Auto-reconnect gently only if we were previously connected in this session
      if (!manualDisconnect && (state.bridgeAutoConnect ?? true) && reconnectAttempts < 5) {
        const delay = Math.min(15000, 1500 * Math.pow(2, reconnectAttempts));
        reconnectAttempts++;
        reconnectTimer = setTimeout(() => {
          if (!manualDisconnect && !isBridgeConnected()) {
            connectBridge({ port: bridgePort, manual: false, WebSocketImpl: WS });
          }
        }, delay);
      }
    } else if (manual) {
      showToast(`REAPER Bridge not reachable on 127.0.0.1:${targetPort}`);
    }
  };

  return true;
}

export function disconnectBridge(manual = true) {
  manualDisconnect = manual;
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  if (bridgeWs) {
    sendBridgePanic();
    try { bridgeWs.close(); } catch {}
    bridgeWs = null;
  }
  const wasConnected = bridgeConnected;
  bridgeConnected = false;
  state.bridgeConnected = false;
  activeBridgeNotes.clear();
  cleanupIncomingBridgeState();
  updateBridgeUI();
  if (wasConnected) {
    callbacks.onConnectionChange(false, { manual, port: bridgePort });
  }
}

export function updateBridgeUI() {
  if (typeof document === "undefined") return;
  const topBadge = document.getElementById("bridgeStatus");
  const drawerBadge = document.getElementById("drawerBridgeStatus");
  const connectBtn = document.getElementById("btnBridgeConnect");
  const connected = isBridgeConnected();

  if (topBadge) {
    if (connected) {
      topBadge.style.display = "inline-flex";
      topBadge.className = "pill ok clickable";
      const bpmTag = (bridgeHostBpm && bridgeHostBpmSync && (state.bridgeBpmSync ?? true))
        ? ` • ${Math.round(bridgeHostBpm)} BPM`
        : "";
      topBadge.innerHTML = `<span class="led"></span><span>REAPER Bridge${bpmTag}</span>`;
      topBadge.title = `Connected to Dhwani Bridge in REAPER (ws://127.0.0.1:${bridgePort}) — click to configure`;
    } else {
      topBadge.style.display = "none";
      topBadge.className = "pill clickable";
    }
  }

  if (drawerBadge) {
    if (connected) {
      const bpmInfo = bridgeHostBpm ? ` • Host ${bridgeHostBpm.toFixed(1)} BPM` : "";
      const ptInfo = bridgeMidiPassthrough ? "" : " • Thru Paused";
      drawerBadge.textContent = `Connected on ws://127.0.0.1:${bridgePort}${bpmInfo}${ptInfo}`;
      drawerBadge.style.color = "var(--emerald)";
    } else {
      drawerBadge.textContent = `Standalone mode (REAPER Bridge not detected on 127.0.0.1:${bridgePort}).`;
      drawerBadge.style.color = "";
    }
  }

  if (connectBtn) {
    connectBtn.textContent = connected ? "Disconnect Bridge" : "🔌 Connect Bridge";
    connectBtn.classList.toggle("btn-emerald", connected);
  }
}

export function startBridgeAutoConnect() {
  if (isMobilePlatform()) return false;
  if (!(state.bridgeAutoConnect ?? true)) return false;

  // Single quiet probe on desktop boot
  connectBridge({ port: bridgePort, manual: false });

  // Quietly re-probe when user switches back from REAPER to Chrome (throttled to >=10s)
  if (typeof window !== "undefined") {
    window.addEventListener("focus", () => {
      if (manualDisconnect || !(state.bridgeAutoConnect ?? true) || isBridgeConnected()) return;
      if (Date.now() - lastProbeTs >= 10000) {
        connectBridge({ port: bridgePort, manual: false });
      }
    });
    window.addEventListener("pagehide", () => sendBridgePanic());
    window.addEventListener("beforeunload", () => sendBridgePanic());
  }
  return true;
}
