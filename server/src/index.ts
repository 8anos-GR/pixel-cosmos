import http from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { CHUNK_SIZE, isValidChunk, PALETTE_SIZE } from "./config.js";
import { CooldownManager } from "./cooldown.js";
import {
  ClientOpcode,
  encodeChunkData,
  encodeCooldown,
  encodeOnlineCount,
  encodePixelUpdate
} from "./protocol.js";
import { ChunkStorage } from "./storage.js";

const PORT = Number(process.env.PORT) || 8080;

interface ClientSession {
  ws: WebSocket;
  ip: string;
  subscribedChunks: Set<string>;
}

const storage = new ChunkStorage();
const cooldowns = new CooldownManager();
const sessions = new Set<ClientSession>();
const chunkSubscribers = new Map<string, Set<ClientSession>>();

function getClientIp(req: http.IncomingMessage): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length > 0) {
    return forwarded.split(",")[0].trim();
  }
  return req.socket.remoteAddress ?? "unknown";
}

function subscribeClientToChunk(session: ClientSession, cx: number, cy: number): void {
  const key = `${cx}_${cy}`;
  if (session.subscribedChunks.has(key)) return;
  session.subscribedChunks.add(key);

  let subs = chunkSubscribers.get(key);
  if (!subs) {
    subs = new Set();
    chunkSubscribers.set(key, subs);
  }
  subs.add(session);
}

function unsubscribeClientFromChunk(session: ClientSession, cx: number, cy: number): void {
  const key = `${cx}_${cy}`;
  session.subscribedChunks.delete(key);
  const subs = chunkSubscribers.get(key);
  if (subs) {
    subs.delete(session);
    if (subs.size === 0) chunkSubscribers.delete(key);
  }
}

function broadcastOnlineCount(): void {
  const packet = encodeOnlineCount(sessions.size);
  for (const s of sessions) {
    if (s.ws.readyState === WebSocket.OPEN) {
      s.ws.send(packet);
    }
  }
}

async function start(): Promise<void> {
  await storage.init();

  const server = http.createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok", online: sessions.size }));
      return;
    }
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("Pixel World WebSocket Server");
  });

  const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });

  wss.on("connection", (ws, req) => {
    const ip = getClientIp(req);
    const session: ClientSession = {
      ws,
      ip,
      subscribedChunks: new Set()
    };
    sessions.add(session);
    broadcastOnlineCount();

    // Send initial cooldown state
    const initialCd = cooldowns.canPlace(ip);
    ws.send(encodeCooldown(initialCd.waitMs, initialCd.cooldownUntil));

    ws.on("message", async (rawData, isBinary) => {
      if (!isBinary || !(rawData instanceof Buffer)) return;
      if (rawData.byteLength < 1) return;

      const view = new DataView(rawData.buffer, rawData.byteOffset, rawData.byteLength);
      const opcode = view.getUint8(0);

      try {
        if (opcode === ClientOpcode.SUB_CHUNKS && rawData.byteLength >= 3) {
          const count = Math.min(view.getUint16(1, false), 64); // Cap max chunks per batch
          for (let i = 0; i < count; i++) {
            const offset = 3 + i * 4;
            if (offset + 4 > rawData.byteLength) break;
            const cx = view.getInt16(offset, false);
            const cy = view.getInt16(offset + 2, false);
            if (!isValidChunk(cx, cy)) continue;

            subscribeClientToChunk(session, cx, cy);
            const chunkBytes = await storage.getChunk(cx, cy);
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(encodeChunkData(cx, cy, chunkBytes));
            }
          }
        } else if (opcode === ClientOpcode.UNSUB_CHUNKS && rawData.byteLength >= 3) {
          const count = Math.min(view.getUint16(1, false), 128);
          for (let i = 0; i < count; i++) {
            const offset = 3 + i * 4;
            if (offset + 4 > rawData.byteLength) break;
            const cx = view.getInt16(offset, false);
            const cy = view.getInt16(offset + 2, false);
            unsubscribeClientFromChunk(session, cx, cy);
          }
        } else if (opcode === ClientOpcode.PLACE_PIXEL && rawData.byteLength === 8) {
          const cx = view.getInt16(1, false);
          const cy = view.getInt16(3, false);
          const lx = view.getUint8(5);
          const ly = view.getUint8(6);
          const color = view.getUint8(7);

          if (!isValidChunk(cx, cy)) return;
          if (lx >= CHUNK_SIZE || ly >= CHUNK_SIZE) return;
          if (color >= PALETTE_SIZE) return;

          const check = cooldowns.canPlace(session.ip);
          if (!check.allowed) {
            ws.send(encodeCooldown(check.waitMs, check.cooldownUntil));
            return;
          }

          const { changed, previousColor } = await storage.setPixel(cx, cy, lx, ly, color);
          if (!changed) return;

          const updatedCd = cooldowns.recordPlacement(session.ip, previousColor === 0);
          ws.send(encodeCooldown(updatedCd.waitMs, updatedCd.cooldownUntil));

          // Broadcast pixel update to everyone viewing this chunk
          const updatePacket = encodePixelUpdate(cx, cy, lx, ly, color);
          const subs = chunkSubscribers.get(`${cx}_${cy}`);
          if (subs) {
            for (const sub of subs) {
              if (sub.ws.readyState === WebSocket.OPEN) {
                sub.ws.send(updatePacket);
              }
            }
          }
        }
      } catch (err) {
        console.error("[WS] Packet handling error:", err);
      }
    });

    ws.on("close", () => {
      for (const key of session.subscribedChunks) {
        const subs = chunkSubscribers.get(key);
        if (subs) {
          subs.delete(session);
          if (subs.size === 0) chunkSubscribers.delete(key);
        }
      }
      sessions.delete(session);
      broadcastOnlineCount();
    });
  });

  setInterval(() => cooldowns.cleanup(), 60_000);

  server.listen(PORT, () => {
    console.log(`[Server] Pixel World running on http://localhost:${PORT}`);
  });

  const gracefulShutdown = async () => {
    console.log("\n[Server] Saving chunks and shutting down...");
    await storage.shutdown();
    process.exit(0);
  };

  process.on("SIGINT", gracefulShutdown);
  process.on("SIGTERM", gracefulShutdown);
}

start();
