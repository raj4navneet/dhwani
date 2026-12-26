/**
 * RAM-only ROLI BLOCKS 0x77 LittleFoot Per-Key RGB565 protocol engine.
 *
 * Verified live on 49-key ROLI Piano (0x0F00) and compatible with 24-key LUMI Keys (fw 1.3.0+).
 * Strictly non-persistent: NEVER constructs or sends saveProgramAsDefault, factoryReset,
 * blockReset, or firmwareUpdatePacket. Stock firmware restores automatically on END_API_MODE
 * or after ROLI's 5-second API ping watchdog timeout.
 */

export const ROLI_SYSEX_HEADER = [0xF0, 0x00, 0x21, 0x10, 0x77];
export const ROLI_SERIAL_REQUEST = new Uint8Array([0xF0, 0x00, 0x21, 0x10, 0x78, 0x3F, 0xF7]);

export const DEVICE_CMD = Object.freeze({
  BEGIN_API_MODE: 0x00,
  REQUEST_TOPOLOGY: 0x01,
  END_API_MODE: 0x02,
  PING: 0x03
});

export const MSG_FROM_HOST = Object.freeze({
  DEVICE_COMMAND: 0x01,
  SHARED_DATA_CHANGE: 0x02,
  PROGRAM_EVENT: 0x03,
  CONFIG_MESSAGE: 0x10
});

export const MSG_FROM_DEVICE = Object.freeze({
  DEVICE_TOPOLOGY: 0x01,
  PACKET_ACK: 0x02,
  TOUCH_START: 0x10,
  TOUCH_MOVE: 0x11,
  TOUCH_END: 0x12,
  TOUCH_START_VEL: 0x13,
  TOUCH_MOVE_VEL: 0x14,
  TOUCH_END_VEL: 0x15,
  CONFIG_MESSAGE: 0x18,
  PROGRAM_EVENT_MESSAGE: 0x28,
  LOG_MESSAGE: 0x30
});

export const CONFIG_CMD = Object.freeze({
  SET_CONFIG: 0x00,
  REQUEST_CONFIG: 0x01,
  UPDATE_CONFIG: 0x04
});

export const RENDERER_READY_MARKER = 0x424C4544; // "BLED"
export const KEY_RENDERER_KIND = 2;

const MAX_PACKED_PAYLOAD_BYTES = 194; // 6B header + <=194B payload/csum/F7 <= 200B budget

export function calcRoliChecksum(payloadBytes) {
  let c = payloadBytes.length & 0xFF;
  for (let i = 0; i < payloadBytes.length; i++) {
    c = ((c * 3) + (payloadBytes[i] & 0x7F)) & 0xFF;
  }
  return c & 0x7F;
}

export class Packed7BitWriter {
  constructor(capacity = 256) {
    this._data = new Uint8Array(capacity);
    this._bytesWritten = 0;
    this._bitsInCurrent = 0;
  }

  writeBits(value, numBits) {
    let v = value >>> 0;
    let rem = numBits;
    while (rem > 0) {
      const avail = 7 - this._bitsInCurrent;
      const take = Math.min(avail, rem);
      const mask = (1 << take) - 1;
      this._data[this._bytesWritten] |= (v & mask) << this._bitsInCurrent;
      v >>>= take;
      rem -= take;
      this._bitsInCurrent += take;
      if (this._bitsInCurrent >= 7) {
        this._bitsInCurrent = 0;
        this._bytesWritten++;
      }
    }
  }

  hasCapacity(bitsNeeded) {
    const totalBits = (this._bytesWritten + 2) * 7 + this._bitsInCurrent + bitsNeeded;
    return totalBits <= this._data.length * 7;
  }

  getData() {
    const len = this._bytesWritten + (this._bitsInCurrent > 0 ? 1 : 0);
    return this._data.slice(0, len);
  }
}

export class Packed7BitReader {
  constructor(data) {
    this._data = data;
    this._pos = 0;
    this._bit = 0;
  }

  get remainingBits() {
    return (this._data.length - this._pos) * 7 - this._bit;
  }

  readBits(numBits) {
    let val = 0;
    let shift = 0;
    let rem = numBits;
    while (rem > 0 && this._pos < this._data.length) {
      const avail = 7 - this._bit;
      const take = Math.min(avail, rem);
      const mask = (1 << take) - 1;
      const chunk = (this._data[this._pos] >>> this._bit) & mask;
      val = (val + chunk * (2 ** shift)) >>> 0;
      shift += take;
      rem -= take;
      this._bit += take;
      if (this._bit >= 7) {
        this._bit = 0;
        this._pos++;
      }
    }
    return val >>> 0;
  }

  readInt32() {
    return this.readBits(32) | 0;
  }
}

export function wrapRoliSysEx(deviceIndex, payload) {
  const out = new Uint8Array(ROLI_SYSEX_HEADER.length + 1 + payload.length + 2);
  out.set(ROLI_SYSEX_HEADER, 0);
  out[5] = deviceIndex & 0x3F;
  out.set(payload, 6);
  out[6 + payload.length] = calcRoliChecksum(payload);
  out[7 + payload.length] = 0xF7;
  return out;
}

export function buildDeviceCommandPacket(deviceIndex, command) {
  if (command !== DEVICE_CMD.BEGIN_API_MODE &&
      command !== DEVICE_CMD.REQUEST_TOPOLOGY &&
      command !== DEVICE_CMD.END_API_MODE &&
      command !== DEVICE_CMD.PING) {
    throw new Error(`Unsupported or non-RAM-only ROLI device command: ${command}`);
  }
  const w = new Packed7BitWriter(16);
  w.writeBits(MSG_FROM_HOST.DEVICE_COMMAND, 7);
  w.writeBits(command, 9);
  return wrapRoliSysEx(deviceIndex, w.getData());
}

export function buildSetConfigPacket(deviceIndex, itemId, value32) {
  const w = new Packed7BitWriter(24);
  w.writeBits(MSG_FROM_HOST.CONFIG_MESSAGE, 7);
  w.writeBits(CONFIG_CMD.SET_CONFIG, 4);
  w.writeBits(itemId & 0xFF, 8);
  w.writeBits(value32 >>> 0, 32);
  return wrapRoliSysEx(deviceIndex, w.getData());
}

export function buildRequestConfigPacket(deviceIndex, itemId) {
  const w = new Packed7BitWriter(24);
  w.writeBits(MSG_FROM_HOST.CONFIG_MESSAGE, 7);
  w.writeBits(CONFIG_CMD.REQUEST_CONFIG, 4);
  w.writeBits(0, 32); // reserved address
  w.writeBits(itemId & 0xFF, 8);
  return wrapRoliSysEx(deviceIndex, w.getData());
}

export function buildProgramEventPacket(deviceIndex, d0, d1, d2) {
  const w = new Packed7BitWriter(32);
  w.writeBits(MSG_FROM_HOST.PROGRAM_EVENT, 7);
  w.writeBits(d0 >>> 0, 32);
  w.writeBits(d1 >>> 0, 32);
  w.writeBits(d2 >>> 0, 32);
  return wrapRoliSysEx(deviceIndex, w.getData());
}

/* ================= LITTLEFOOT BYTECODE ASSEMBLER ================= */

export function computeLittlefootFunctionId(signature) {
  const slash = signature.indexOf("/");
  let h = 0;
  for (let i = 0; i < signature.length; i++) {
    if (i !== slash + 1) {
      h = (Math.imul(h, 31) + signature.charCodeAt(i)) >>> 0;
    }
  }
  const res = (h + signature.length) & 0xFFFF;
  return res >= 0x8000 ? res - 0x10000 : res;
}

export function computeLittlefootProgramChecksum(buf) {
  let n = buf.length & 0xFFFF;
  for (let i = 2; i < buf.length; i++) {
    n = (n + n * 2 + buf[i]) & 0xFFFF;
  }
  return n;
}

class LittlefootAssembler {
  constructor(heapSize) {
    this.code = [];
    this.funcs = [];
    this.labels = new Map();
    this.fixups = [];
    this.heapSize = heapSize;
  }

  beginFn(sig) {
    this.funcs.push({ id: computeLittlefootFunctionId(sig), offset: this.code.length });
  }

  label(name) {
    this.labels.set(name, this.code.length);
  }

  _b(v) { this.code.push(v & 0xFF); }
  _i16(v) { const u = v & 0xFFFF; this.code.push(u & 0xFF, (u >>> 8) & 0xFF); }
  _i32(v) {
    const u = v >>> 0;
    this.code.push(u & 0xFF, (u >>> 8) & 0xFF, (u >>> 16) & 0xFF, (u >>> 24) & 0xFF);
  }
  _jmp(op, lbl) {
    this._b(op);
    this.fixups.push({ offset: this.code.length, label: lbl });
    this.code.push(0, 0);
  }

  jump(lbl) { this._jmp(0x01, lbl); }
  jumpIfTrue(lbl) { this._jmp(0x02, lbl); }
  jumpIfFalse(lbl) { this._jmp(0x03, lbl); }
  retVoid(argc = 0) { this._b(0x05); this._b(argc); }
  callNative(sig) { this._b(0x07); this._i16(computeLittlefootFunctionId(sig)); }
  drop() { this._b(0x08); }
  push0() { this._b(0x0B); }
  push1() { this._b(0x0C); }
  push8(v) { this._b(0x0D); this._b(v); }
  push16(v) { this._b(0x0E); this._i16(v); }
  push32(v) { this._b(0x0F); this._i32(v); }
  dup() { this._b(0x10); }
  dupOffset(off) { this._b(0x18); this._b(off); }
  add() { this._b(0x20); }
  mul() { this._b(0x22); }
  sub() { this._b(0x24); }
  shl() { this._b(0x2D); }
  testLt() { this._b(0x36); }
  getHeapBits() { this._b(0x40); }

  build() {
    const ftSize = this.funcs.length * 4;
    const base = 10 + ftSize;
    for (const fx of this.fixups) {
      const target = base + this.labels.get(fx.label);
      this.code[fx.offset] = target & 0xFF;
      this.code[fx.offset + 1] = (target >>> 8) & 0xFF;
    }
    const total = base + this.code.length;
    const prog = new Uint8Array(total);
    const dv = new DataView(prog.buffer);
    dv.setUint16(2, total, true);
    dv.setUint16(4, this.funcs.length, true);
    dv.setUint16(6, 0, true); // globals
    dv.setUint16(8, this.heapSize, true);
    for (let i = 0; i < this.funcs.length; i++) {
      dv.setInt16(10 + i * 4, this.funcs[i].id, true);
      dv.setUint16(12 + i * 4, base + this.funcs[i].offset, true);
    }
    prog.set(this.code, base);
    dv.setUint16(0, computeLittlefootProgramChecksum(prog), true);
    return prog;
  }
}

const programCache = new Map();

/**
 * Build a 130-byte RAM-only RGB565 key-lighting LittleFoot program.
 * Preserves stock MIDI/MPE touch handling (touch=true, lighting=false) and
 * leaves hardware brightness ID 36 under host setConfig control.
 */
export function buildKeyLedProgram(keyCount = 49) {
  const n = Math.max(1, Math.min(88, keyCount | 0));
  if (programCache.has(n)) return programCache.get(n);

  const asm = new LittlefootAssembler(n * 2);

  asm.beginFn("initialise/v");
  asm.push0();
  asm.callNative("setStatusOverlayActive/vb");
  asm.push0(); // lighting = false (host RGB565 heap controls LEDs)
  asm.push1(); // touch = true (preserve stock MIDI/MPE key sensing)
  asm.callNative("setUseDefaultKeyHandler/vbb");
  asm.retVoid(0);

  asm.beginFn("repaint/v");
  asm.push0();
  asm.label("key");
  asm.dup();
  asm.push8(n);
  asm.sub();
  asm.testLt();
  asm.jumpIfFalse("done");

  asm.dup();
  asm.push8(16);
  asm.mul();
  asm.push0();       // y = 0
  asm.dupOffset(2);  // x = key

  // Native args for makeARGB(alpha, red, green, blue) are pushed right-to-left: B, G, R, A.
  const channels = [
    [0,  5, 3, 3], // B (bits 0..4   -> <<3)
    [5,  6, 2, 4], // G (bits 5..10  -> <<2)
    [11, 5, 3, 5]  // R (bits 11..15 -> <<3)
  ];
  for (const [bitOff, bitCnt, shift, stackOff] of channels) {
    asm.push8(bitCnt);
    asm.dupOffset(stackOff);
    if (bitOff) {
      asm.push8(bitOff);
      asm.add();
    }
    asm.getHeapBits();
    asm.push8(shift);
    asm.shl();
  }

  asm.push16(255);
  asm.callNative("makeARGB/iiiii");
  asm.callNative("fillPixel/viii");
  asm.drop(); // drop bit offset
  asm.push1();
  asm.add();
  asm.jump("key");

  asm.label("done");
  asm.drop();
  asm.retVoid(0);

  // Readiness challenge responder so host verifies VM execution without guessing
  asm.beginFn("handleMessage/viii");
  asm.dupOffset(1);
  asm.push32(RENDERER_READY_MARKER);
  asm.sub();
  asm.jumpIfTrue("ignore");
  asm.dupOffset(2);
  asm.push8(KEY_RENDERER_KIND);
  asm.sub();
  asm.jumpIfTrue("ignore");
  asm.dupOffset(3);
  asm.push8(KEY_RENDERER_KIND);
  asm.push32(RENDERER_READY_MARKER);
  asm.callNative("sendMessageToHost/viii");
  asm.label("ignore");
  asm.retVoid(3);

  const built = asm.build();
  programCache.set(n, built);
  return built;
}

/* ================= RGB565 PIXEL BUFFER & SHARED DATA CHANGE ================= */

export function hexColorsToRgb565Bytes(hexColors) {
  const out = new Uint8Array(hexColors.length * 2);
  for (let i = 0; i < hexColors.length; i++) {
    const clean = (hexColors[i] || "#000000").replace("#", "");
    const r = parseInt(clean.slice(0, 2), 16) || 0;
    const g = parseInt(clean.slice(2, 4), 16) || 0;
    const b = parseInt(clean.slice(4, 6), 16) || 0;
    const rgb565 = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
    out[i * 2] = rgb565 & 0xFF;
    out[i * 2 + 1] = (rgb565 >>> 8) & 0xFF;
  }
  return out;
}

/**
 * Split a byte write at `startOffset` into <=200-byte SharedDataChange SysEx packets.
 * Returns { packets: [{ packetIndex, data }], nextPacketIndex }.
 */
export function buildSharedDataChangePackets(deviceIndex, bytes, startOffset, startPacketIndex) {
  const packets = [];
  let pos = 0;
  let pktIdx = startPacketIndex & 0x3FF;
  const total = bytes.length;

  while (pos < total) {
    const w = new Packed7BitWriter(MAX_PACKED_PAYLOAD_BYTES);
    w.writeBits(MSG_FROM_HOST.SHARED_DATA_CHANGE, 7);
    w.writeBits(pktIdx, 16);

    let skip = startOffset + pos;
    while (skip > 0) {
      if (skip > 15) {
        const chunk = Math.min(skip, 255);
        w.writeBits(3, 3); // SKIP_BYTES_MANY
        w.writeBits(chunk, 8);
        skip -= chunk;
      } else {
        w.writeBits(2, 3); // SKIP_BYTES_FEW
        w.writeBits(skip, 4);
        skip = 0;
      }
    }

    let maxN = 0;
    while (pos + maxN < total && w.hasCapacity(3 + (maxN + 1) * 9 + 3)) {
      maxN++;
    }
    if (maxN === 0) throw new Error("SharedDataChange packet capacity exceeded");

    w.writeBits(4, 3); // SET_SEQUENCE_OF_BYTES
    for (let i = 0; i < maxN; i++) {
      w.writeBits(bytes[pos + i], 8);
      w.writeBits(i < maxN - 1 ? 1 : 0, 1);
    }

    pos += maxN;
    const isLast = pos >= total;
    w.writeBits(isLast ? 1 : 0, 3); // END_OF_CHANGES vs END_OF_PACKET
    packets.push({ packetIndex: pktIdx, data: wrapRoliSysEx(deviceIndex, w.getData()) });
    pktIdx = (pktIdx + 1) & 0x3FF;
  }

  return { packets, nextPacketIndex: pktIdx };
}

/* ================= DEVICE -> HOST SYSEX DECODER ================= */

export function decodeRoliDeviceSysEx(rawBytes) {
  if (!rawBytes || rawBytes.length < 8) return null;
  for (let i = 0; i < ROLI_SYSEX_HEADER.length; i++) {
    if (rawBytes[i] !== ROLI_SYSEX_HEADER[i]) return null;
  }
  if (rawBytes[rawBytes.length - 1] !== 0xF7) return null;

  const deviceIndex = rawBytes[5] & 0x3F;
  const payload = rawBytes.slice(6, -2);
  const rxChecksum = rawBytes[rawBytes.length - 2];
  if (calcRoliChecksum(payload) !== rxChecksum) return null;

  const reader = new Packed7BitReader(payload);
  if (reader.remainingBits < 32) return null;
  const timestamp = reader.readBits(32);

  const messages = [];
  while (reader.remainingBits >= 7) {
    const type = reader.readBits(7);
    if (type === 0) break;

    if (type === MSG_FROM_DEVICE.PACKET_ACK) {
      if (reader.remainingBits < 10) break;
      messages.push({ type: "ack", counter: reader.readBits(10) });
    } else if (type === MSG_FROM_DEVICE.PROGRAM_EVENT_MESSAGE) {
      if (reader.remainingBits < 96) break;
      messages.push({
        type: "program_event",
        d0: reader.readBits(32),
        d1: reader.readBits(32),
        d2: reader.readBits(32)
      });
    } else if (type === MSG_FROM_DEVICE.CONFIG_MESSAGE) {
      if (reader.remainingBits < 4) break;
      const cmd = reader.readBits(4);
      if (cmd === CONFIG_CMD.UPDATE_CONFIG && reader.remainingBits >= 104) {
        const item = reader.readBits(8);
        const value = reader.readInt32();
        const min = reader.readInt32();
        const max = reader.readInt32();
        messages.push({ type: "config", cmd, item, value, min, max });
      } else if (cmd === CONFIG_CMD.SET_CONFIG && reader.remainingBits >= 40) {
        const item = reader.readBits(8);
        const value = reader.readInt32();
        messages.push({ type: "config", cmd, item, value });
      } else {
        messages.push({ type: "config_other", cmd });
        break;
      }
    } else if (type >= MSG_FROM_DEVICE.TOUCH_START && type <= MSG_FROM_DEVICE.TOUCH_END_VEL) {
      messages.push({ type: "touch", msgType: type });
      break;
    } else if (type === MSG_FROM_DEVICE.DEVICE_TOPOLOGY) {
      messages.push({ type: "topology" });
      break;
    } else if (type === MSG_FROM_DEVICE.LOG_MESSAGE) {
      let text = "";
      while (reader.remainingBits >= 7) text += String.fromCharCode(reader.readBits(7));
      messages.push({ type: "log", text });
    } else {
      messages.push({ type: "other", msgType: type });
      break;
    }
  }

  return { deviceIndex, timestamp, messages };
}
