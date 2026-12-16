import { CHUNK_SIZE } from "./config";

const ClientOpcode = {
  SUB_CHUNKS: 0x01,
  UNSUB_CHUNKS: 0x02,
  PLACE_PIXEL: 0x03
} as const;

const ServerOpcode = {
  CHUNK_DATA: 0x10,
  PIXEL_UPDATE: 0x11,
  COOLDOWN: 0x12,
  ONLINE_COUNT: 0x13
} as const;

export interface NetworkCallbacks {
  onStatusChange: (connected: boolean) => void;
  onChunkData: (cx: number, cy: number, data: Uint8Array) => void;
  onPixelUpdate: (cx: number, cy: number, lx: number, ly: number, color: number) => void;
  onCooldown: (waitMs: number, cooldownUntil: number) => void;
  onOnlineCount: (count: number) => void;
}

export class PixelNetwork {
  private ws: WebSocket | null = null;
  private url: string;
  private callbacks: NetworkCallbacks;
  private reconnectTimer: number | null = null;
  private manualClose = false;

  constructor(url: string, callbacks: NetworkCallbacks) {
    this.url = url;
    this.callbacks = callbacks;
  }

  public connect(): void {
    this.manualClose = false;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const socket = new WebSocket(this.url);
    socket.binaryType = "arraybuffer";
    this.ws = socket;

    socket.onopen = () => {
      this.callbacks.onStatusChange(true);
    };

    socket.onclose = () => {
      this.callbacks.onStatusChange(false);
      this.ws = null;
      if (!this.manualClose) {
        this.reconnectTimer = window.setTimeout(() => this.connect(), 2000);
      }
    };

    socket.onerror = () => {
      socket.close();
    };

    socket.onmessage = (event: MessageEvent) => {
      if (!(event.data instanceof ArrayBuffer)) return;
      this.handleBinaryMessage(event.data);
    };
  }

  public disconnect(): void {
    this.manualClose = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }

  private handleBinaryMessage(buffer: ArrayBuffer): void {
    if (buffer.byteLength < 1) return;
    const view = new DataView(buffer);
    const opcode = view.getUint8(0);

    if (opcode === ServerOpcode.CHUNK_DATA) {
      const expectedLen = 5 + CHUNK_SIZE * CHUNK_SIZE;
      if (buffer.byteLength < expectedLen) return;
      const cx = view.getInt16(1, false);
      const cy = view.getInt16(3, false);
      const pixels = new Uint8Array(buffer, 5, CHUNK_SIZE * CHUNK_SIZE);
      this.callbacks.onChunkData(cx, cy, pixels);
    } else if (opcode === ServerOpcode.PIXEL_UPDATE && buffer.byteLength === 8) {
      const cx = view.getInt16(1, false);
      const cy = view.getInt16(3, false);
      const lx = view.getUint8(5);
      const ly = view.getUint8(6);
      const color = view.getUint8(7);
      this.callbacks.onPixelUpdate(cx, cy, lx, ly, color);
    } else if (opcode === ServerOpcode.COOLDOWN && buffer.byteLength === 13) {
      const waitMs = view.getUint32(1, false);
      const cooldownUntil = view.getFloat64(5, false);
      this.callbacks.onCooldown(waitMs, cooldownUntil);
    } else if (opcode === ServerOpcode.ONLINE_COUNT && buffer.byteLength === 5) {
      const count = view.getUint32(1, false);
      this.callbacks.onOnlineCount(count);
    }
  }

  public subscribeChunks(chunks: Array<{ cx: number; cy: number }>): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || chunks.length === 0) return;

    // Send in batches of at most 64 chunks to match server cap
    for (let start = 0; start < chunks.length; start += 64) {
      const batch = chunks.slice(start, start + 64);
      const buf = new ArrayBuffer(3 + batch.length * 4);
      const view = new DataView(buf);
      view.setUint8(0, ClientOpcode.SUB_CHUNKS);
      view.setUint16(1, batch.length, false);

      batch.forEach((c, idx) => {
        const off = 3 + idx * 4;
        view.setInt16(off, c.cx, false);
        view.setInt16(off + 2, c.cy, false);
      });

      this.ws.send(buf);
    }
  }

  public unsubscribeChunks(chunks: Array<{ cx: number; cy: number }>): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || chunks.length === 0) return;

    for (let start = 0; start < chunks.length; start += 128) {
      const batch = chunks.slice(start, start + 128);
      const buf = new ArrayBuffer(3 + batch.length * 4);
      const view = new DataView(buf);
      view.setUint8(0, ClientOpcode.UNSUB_CHUNKS);
      view.setUint16(1, batch.length, false);

      batch.forEach((c, idx) => {
        const off = 3 + idx * 4;
        view.setInt16(off, c.cx, false);
        view.setInt16(off + 2, c.cy, false);
      });

      this.ws.send(buf);
    }
  }

  public placePixel(cx: number, cy: number, lx: number, ly: number, color: number): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const buf = new ArrayBuffer(8);
    const view = new DataView(buf);
    view.setUint8(0, ClientOpcode.PLACE_PIXEL);
    view.setInt16(1, cx, false);
    view.setInt16(3, cy, false);
    view.setUint8(5, lx);
    view.setUint8(6, ly);
    view.setUint8(7, color);
    this.ws.send(buf);
  }
}
