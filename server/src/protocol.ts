export enum ClientOpcode {
  SUB_CHUNKS = 0x01,   // [0x01, count(u16), cx(i16), cy(i16), ...]
  UNSUB_CHUNKS = 0x02, // [0x02, count(u16), cx(i16), cy(i16), ...]
  PLACE_PIXEL = 0x03   // [0x03, cx(i16), cy(i16), lx(u8), ly(u8), color(u8)] -> 8 bytes total
}

export enum ServerOpcode {
  CHUNK_DATA = 0x10,   // [0x10, cx(i16), cy(i16), ...65536 bytes of pixel indices]
  PIXEL_UPDATE = 0x11, // [0x11, cx(i16), cy(i16), lx(u8), ly(u8), color(u8)] -> 8 bytes
  COOLDOWN = 0x12,     // [0x12, waitMs(u32), cooldownEndTimestamp(f64)] -> 13 bytes
  ONLINE_COUNT = 0x13  // [0x13, count(u32)] -> 5 bytes
}

export function encodePixelUpdate(
  cx: number,
  cy: number,
  lx: number,
  ly: number,
  color: number
): Uint8Array {
  const buf = new ArrayBuffer(8);
  const view = new DataView(buf);
  view.setUint8(0, ServerOpcode.PIXEL_UPDATE);
  view.setInt16(1, cx, false);
  view.setInt16(3, cy, false);
  view.setUint8(5, lx);
  view.setUint8(6, ly);
  view.setUint8(7, color);
  return new Uint8Array(buf);
}

export function encodeChunkData(cx: number, cy: number, chunkBytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(5 + chunkBytes.length);
  const view = new DataView(out.buffer);
  view.setUint8(0, ServerOpcode.CHUNK_DATA);
  view.setInt16(1, cx, false);
  view.setInt16(3, cy, false);
  out.set(chunkBytes, 5);
  return out;
}

export function encodeCooldown(waitMs: number, cooldownUntil: number): Uint8Array {
  const buf = new ArrayBuffer(13);
  const view = new DataView(buf);
  view.setUint8(0, ServerOpcode.COOLDOWN);
  view.setUint32(1, Math.max(0, Math.round(waitMs)), false);
  view.setFloat64(5, cooldownUntil, false);
  return new Uint8Array(buf);
}

export function encodeOnlineCount(count: number): Uint8Array {
  const buf = new ArrayBuffer(5);
  const view = new DataView(buf);
  view.setUint8(0, ServerOpcode.ONLINE_COUNT);
  view.setUint32(1, count, false);
  return new Uint8Array(buf);
}
