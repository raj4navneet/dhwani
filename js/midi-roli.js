import { state, NOTE_SHARP, getActiveRelPcs, getKeyboardBounds, showToast } from "./state.js";
import { findRoliFirmwareMatch } from "./fingering.js";
import { setChannelBend, releaseVoiceIds } from "./audio.js";

const BLE_MIDI_SERVICE = "03b80e5a-ede8-4b33-a751-6ce34ec4c700";
const BLE_MIDI_CHAR    = "7772e5db-3868-4112-a1a9-f2669d106bf3";
const sleep = ms => new Promise(res => setTimeout(res, ms));

let callbacks = { onNoteOn: () => {}, onNoteOff: () => {} };

export function initMidiCallbacks(cbs) {
  callbacks = { ...callbacks, ...cbs };
}

export function logHex(prefix, bytesOrText) {
  const el = document.getElementById("hexLog");
  if (!el) return;
  const ts = new Date().toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
  let msg = bytesOrText;
  if (Array.isArray(bytesOrText) || bytesOrText instanceof Uint8Array) {
    msg = Array.from(bytesOrText).map(b => b.toString(16).padStart(2, "0").toUpperCase()).join(" ");
  }
  el.textContent = `[${ts}] ${prefix}: ${msg}\n` + el.textContent.slice(0, 2200);
}

class RoliBitPacker {
  constructor() { this.bytes = []; this.bitOffset = 0; }
  writeBits(value, numBits) {
    for (let i = 0; i < numBits; i++) {
      const bit = (value >>> i) & 1;
      const byteIdx = Math.floor(this.bitOffset / 7);
      const bitInByte = this.bitOffset % 7;
      if (this.bytes.length <= byteIdx) this.bytes.push(0);
      if (bit) this.bytes[byteIdx] |= (1 << bitInByte);
      this.bitOffset++;
    }
  }
}

function calcRoliChecksum(payloadBytes) {
  let c = payloadBytes.length & 0xFF;
  for (const b of payloadBytes) c = ((c * 3) + (b & 0x7F)) & 0xFF;
  return c & 0x7F;
}

function hexColorToARGB32(hex) {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return ((0xFF << 24) | (r << 16) | (g << 8) | b) >>> 0;
}

function buildRoliSetConfigPacket(deviceIndex, itemId, value32) {
  const packer = new RoliBitPacker();
  packer.writeBits(0x10, 7);
  packer.writeBits(0x00, 4);
  packer.writeBits(itemId & 0xFF, 8);
  packer.writeBits(value32 >>> 0, 32);
  const devByte = deviceIndex & 0x7F;
  const checksum = calcRoliChecksum(packer.bytes);
  return new Uint8Array([0xF0, 0x00, 0x21, 0x10, 0x77, devByte, ...packer.bytes, checksum, 0xF7]);
}

async function sendRawMidi(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let sent = false;
  if (state.midiOut) {
    try { state.midiOut.send(arr); sent = true; } catch (err) { logHex("USB/MIDI TX ERR", err.message); }
  }
  if (state.bleChar) {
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
      sent = true;
    } catch (err) { logHex("BLE TX ERR", err.message); }
  }
  return sent;
}

export function updateFirmwareBanner() {
  const el = document.getElementById("fwMatchBanner");
  if (!el) return;
  const proto = document.getElementById("selLightProto").value;
  const pcs = getActiveRelPcs();
  const match = findRoliFirmwareMatch(pcs, state.root);

  if (proto !== "roli_sysex") {
    el.className = "fw-banner exact";
    el.innerHTML = `<strong>${proto === "blocksd_ws" ? "blocksd Per-Key RGB" : "MIDI Note-On Mirror"}:</strong> Supports arbitrary scales, chords, and exact root LEDs.`;
    return;
  }
  if (match && match.mode === "exact") {
    el.className = "fw-banner exact";
    el.innerHTML = `<strong>✓ ROLI Native 1:1:</strong> Scale ID <code>${match.scaleId}</code> (${match.name}) + Key <code>${NOTE_SHARP[match.key]}</code> + Colors.`;
  } else if (match && match.mode === "rotated") {
    el.className = "fw-banner rotated";
    el.innerHTML = `<strong>↻ ROLI Rotated Keys:</strong> Exact keys via <em>${match.name}</em> (ID <code>${match.scaleId}</code>) in Key <code>${NOTE_SHARP[match.key]}</code>. Root LED matched to Scale LED.`;
  } else {
    el.className = "fw-banner custom";
    el.innerHTML = `<strong>⚠ Custom Note Set:</strong> Not in ROLI's 19 built-in scales—updates colors only via <code>setConfig</code>.`;
  }
}

export function scheduleHardwareSync(clearOnly = false, delayMs = 90) {
  clearTimeout(state.syncDebounceTimer);
  state.syncDebounceTimer = setTimeout(() => syncHardwareLights(clearOnly), delayMs);
}

const activeHwTargets = new Set();

function sendBlocksdFrame(clearOnly = false) {
  const targetVal = document.getElementById("inpDeviceTarget").value.trim();
  const wsUrl = targetVal.startsWith("ws") ? targetVal : "ws://127.0.0.1:8765";
  const { start, count } = getKeyboardBounds();
  const relPcs = getActiveRelPcs();
  const scaleSet = new Set(relPcs.map(p => (p + state.root) % 12));
  const colors = [];
  for (let i = 0; i < count; i++) {
    const midi = start + i;
    const pc = midi % 12;
    if (clearOnly) colors.push("#000000");
    else if (state.playingMidiNotes.has(midi) || activeHwTargets.has(midi)) colors.push(state.playColor);
    else if (pc === state.root) colors.push(state.rootColor);
    else if (scaleSet.has(pc)) colors.push(state.scaleColor);
    else colors.push("#000000");
  }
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

export async function syncHardwareLights(clearOnly = false) {
  const mySeq = ++state.syncSeq;
  const proto = document.getElementById("selLightProto").value;
  const targetVal = document.getElementById("inpDeviceTarget").value.trim();
  const { start, count } = getKeyboardBounds();
  const relPcs = getActiveRelPcs();
  const scaleSet = new Set(relPcs.map(p => (p + state.root) % 12));

  if (proto === "roli_sysex") {
    const devIdx = parseInt(targetVal, 10) || 0;
    const scaleArgb = clearOnly ? 0xFF000000 : hexColorToARGB32(state.scaleColor);
    const rootArgb  = clearOnly ? 0xFF000000 : hexColorToARGB32(state.rootColor);
    const match = findRoliFirmwareMatch(relPcs, state.root);

    if (clearOnly) {
      const pktGlobal = buildRoliSetConfigPacket(devIdx, 34, scaleArgb);
      const pktRoot   = buildRoliSetConfigPacket(devIdx, 35, rootArgb);
      logHex("ROLI Off (IDs 34, 35)", pktGlobal);
      await sendRawMidi(pktGlobal);
      await sleep(25);
      if (mySeq !== state.syncSeq) return;
      await sendRawMidi(pktRoot);
      return;
    }
    if (match) {
      const pktScale = buildRoliSetConfigPacket(devIdx, 22, match.scaleId);
      const pktKey   = buildRoliSetConfigPacket(devIdx, 27, match.key);
      const effectiveRootArgb = match.mode === "exact" ? rootArgb : scaleArgb;
      const pktGlobal = buildRoliSetConfigPacket(devIdx, 34, scaleArgb);
      const pktRoot   = buildRoliSetConfigPacket(devIdx, 35, effectiveRootArgb);

      logHex(`ROLI Sync [${match.mode}: ID22=${match.scaleId} ${match.name}, ID27=${NOTE_SHARP[match.key]}]`, pktScale);
      await sendRawMidi(pktScale);
      await sleep(28); if (mySeq !== state.syncSeq) return;
      await sendRawMidi(pktKey);
      await sleep(28); if (mySeq !== state.syncSeq) return;
      await sendRawMidi(pktGlobal);
      await sleep(28); if (mySeq !== state.syncSeq) return;
      await sendRawMidi(pktRoot);
    } else {
      logHex("ROLI INFO", "Custom set — pushing colors (IDs 34/35) only.");
      await sendRawMidi(buildRoliSetConfigPacket(devIdx, 34, scaleArgb));
      await sleep(28); if (mySeq !== state.syncSeq) return;
      await sendRawMidi(buildRoliSetConfigPacket(devIdx, 35, rootArgb));
    }
  } else if (proto === "blocksd_ws") {
    sendBlocksdFrame(clearOnly);
  } else if (proto === "midi_note") {
    const ch = Math.max(0, Math.min(15, (parseInt(targetVal, 10) || 1) - 1));
    for (let i = 0; i < count; i++) {
      const midi = start + i;
      const pc = midi % 12;
      if (!clearOnly && (pc === state.root || scaleSet.has(pc))) {
        await sendRawMidi([0x90 | ch, midi, pc === state.root ? 127 : 72]);
      } else {
        await sendRawMidi([0x80 | ch, midi, 0]);
      }
    }
    logHex("MIDI Mirror", `${clearOnly ? "Cleared" : "Lit"} ${count} keys on Ch ${ch + 1}`);
  }
}

export function sendLiveNoteFlash(midi, isOn) {
  const proto = document.getElementById("selLightProto").value;
  if (proto === "blocksd_ws") {
    sendBlocksdFrame(false);
    return;
  }
  if (proto === "midi_note" || proto === "roli_sysex") {
    const ch = proto === "midi_note"
      ? Math.max(0, Math.min(15, (parseInt(document.getElementById("inpDeviceTarget").value, 10) || 1) - 1))
      : 0;
    sendRawMidi([isOn ? (0x90 | ch) : (0x80 | ch), midi, isOn ? 115 : 0]);
  }
}

export function setHardwareTargetNotes(targetMidis = []) {
  const next = new Set(targetMidis);
  for (const m of [...activeHwTargets]) {
    if (!next.has(m)) {
      activeHwTargets.delete(m);
      sendLiveNoteFlash(m, false);
    }
  }
  for (const m of next) {
    if (!activeHwTargets.has(m)) {
      activeHwTargets.add(m);
      sendLiveNoteFlash(m, true);
    }
  }
}

function handleMidiBytes(data) {
  if (!data || data.length === 0) return;
  const status = data[0];
  if (status === 0xF0) { logHex("RX SysEx", data); return; }
  const cmd = status & 0xF0;
  const ch = status & 0x0F;
  const d1 = data[1] ?? 0;
  const d2 = data[2] ?? 0;
  const mpe = document.getElementById("chkMpe").checked;
  const voiceId = mpe ? `mpe_ch${ch}_${d1}` : `midi_${d1}`;

  if (cmd === 0x90 && d2 > 0) {
    callbacks.onNoteOn(d1, d2 / 127, voiceId);
    logHex(`RX NoteOn Ch${ch + 1}`, `${NOTE_SHARP[d1 % 12]}${Math.floor(d1 / 12) - 1} (vel ${d2})`);
  } else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) {
    callbacks.onNoteOff(d1, voiceId);
  } else if (cmd === 0xE0) {
    const bend14 = ((d2 << 7) | d1) - 8192;
    const semis = (bend14 / 8192) * (mpe ? 48 : 2);
    setChannelBend(ch, semis, mpe);
  } else if (cmd === 0xB0 && d1 === 64) {
    state.sustainDown = d2 >= 64;
    if (!state.sustainDown) {
      releaseVoiceIds(state.sustainedNotes);
      state.sustainedNotes.clear();
    }
  }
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

const isRoliPortName = (n = "") => /roli|piano|lumi|seaboard|blocks/i.test(n);
const isVirtualWrapperPort = (n = "") => /midiweb|network session|iac driver/i.test(n);

function pickBestPortId(portList, currentId) {
  const ids = portList.map(p => p.id);
  const roli = portList.find(p => isRoliPortName(p.name));
  if (currentId && ids.includes(currentId)) {
    const cur = portList.find(p => p.id === currentId);
    if (cur && !isVirtualWrapperPort(cur.name)) return currentId;
    if (roli) return roli.id;
    return currentId;
  }
  if (roli) return roli.id;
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
  const prevIn = selIn.value, prevOut = selOut.value;
  const inputs = [...state.midiAccess.inputs.values()];
  const outputs = [...state.midiAccess.outputs.values()];
  selIn.innerHTML = '<option value="">— None —</option>';
  selOut.innerHTML = '<option value="">— None —</option>';
  inputs.forEach(p => selIn.add(new Option(`${p.name}${p.manufacturer ? ` (${p.manufacturer})` : ""}`, p.id)));
  outputs.forEach(p => selOut.add(new Option(`${p.name}${p.manufacturer ? ` (${p.manufacturer})` : ""}`, p.id)));
  selIn.value = pickBestPortId(inputs, prevIn);
  selOut.value = pickBestPortId(outputs, prevOut);
  bindSelectedMidiPorts();
}

export function bindSelectedMidiPorts() {
  if (!state.midiAccess) return;
  if (state.midiIn) state.midiIn.onmidimessage = null;
  state.midiIn = state.midiAccess.inputs.get(document.getElementById("selMidiIn").value) || null;
  state.midiOut = state.midiAccess.outputs.get(document.getElementById("selMidiOut").value) || null;
  if (state.midiIn) state.midiIn.onmidimessage = e => handleMidiBytes(e.data);
  updateHwBadge();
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
      state.bleDevice = null; state.bleChar = null;
      document.getElementById("btnBleMidi").classList.remove("btn-emerald");
      updateHwBadge();
    });
    state.bleDevice = device; state.bleChar = char;
    document.getElementById("btnBleMidi").classList.add("btn-emerald");
    updateHwBadge();
    logHex("BLE", `Connected to ${device.name}`);
  } catch (err) { logHex("BLE ERR", err.message); }
}

export function updateHwBadge() {
  const badge = document.getElementById("hwStatus");
  if (!badge) return;
  const names = [];
  if (state.midiIn) names.push(state.midiIn.name);
  else if (state.midiOut) names.push(state.midiOut.name);
  if (state.bleDevice) names.push(`BLE: ${state.bleDevice.name}`);
  if (names.length > 0) {
    badge.className = "pill ok clickable";
    badge.innerHTML = `<span class="led"></span><span>${names.join(" • ")}</span>`;
  } else {
    badge.className = "pill clickable";
    badge.innerHTML = `<span class="led"></span><span>No Hardware</span>`;
  }
}
