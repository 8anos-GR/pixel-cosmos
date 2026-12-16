import fs from "node:fs/promises";
import path from "node:path";
import Redis from "ioredis";
import { CHUNK_SIZE } from "./config.js";

const CHUNK_BYTE_LEN = CHUNK_SIZE * CHUNK_SIZE; // 65,536 bytes
const LOCAL_DATA_DIR = path.resolve(process.cwd(), "data", "chunks");

export class ChunkStorage {
  private cache = new Map<string, Uint8Array>();
  private dirty = new Set<string>();
  private redis: Redis | null = null;
  private flushTimer: NodeJS.Timeout | null = null;

  constructor() {
    const redisUrl = process.env.REDIS_URL;
    if (redisUrl) {
      this.redis = new Redis(redisUrl, {
        maxRetriesPerRequest: 3,
        tls: redisUrl.startsWith("rediss://") ? {} : undefined
      });
      console.log("[Storage] Connected to Redis persistence.");
    } else {
      console.log(`[Storage] No REDIS_URL set. Using local disk persistence at ${LOCAL_DATA_DIR}`);
    }
  }

  async init(): Promise<void> {
    if (!this.redis) {
      await fs.mkdir(LOCAL_DATA_DIR, { recursive: true });
    }
    this.flushTimer = setInterval(() => {
      this.flushDirtyChunks().catch((err) => console.error("[Storage] Flush error:", err));
    }, 5000);
  }

  private key(cx: number, cy: number): string {
    return `${cx}_${cy}`;
  }

  async getChunk(cx: number, cy: number): Promise<Uint8Array> {
    const k = this.key(cx, cy);
    const cached = this.cache.get(k);
    if (cached) return cached;

    let data: Uint8Array | null = null;

    if (this.redis) {
      const buf = await this.redis.getBuffer(`chunk:${k}`);
      if (buf && buf.length === CHUNK_BYTE_LEN) {
        data = new Uint8Array(buf);
      }
    } else {
      try {
        const filePath = path.join(LOCAL_DATA_DIR, `${k}.bin`);
        const buf = await fs.readFile(filePath);
        if (buf.length === CHUNK_BYTE_LEN) {
          data = new Uint8Array(buf);
        }
      } catch {
        // Chunk hasn't been created yet
      }
    }

    if (!data) {
      data = new Uint8Array(CHUNK_BYTE_LEN); // All 0s (default ocean/background color)
    }

    this.cache.set(k, data);
    return data;
  }

  async setPixel(
    cx: number,
    cy: number,
    lx: number,
    ly: number,
    color: number
  ): Promise<{ changed: boolean; previousColor: number }> {
    const chunk = await this.getChunk(cx, cy);
    const offset = ly * CHUNK_SIZE + lx;
    const previousColor = chunk[offset];

    if (previousColor === color) {
      return { changed: false, previousColor };
    }

    chunk[offset] = color;
    this.dirty.add(this.key(cx, cy));
    return { changed: true, previousColor };
  }

  async flushDirtyChunks(): Promise<void> {
    if (this.dirty.size === 0) return;

    const keysToFlush = Array.from(this.dirty);
    this.dirty.clear();

    if (this.redis) {
      const pipeline = this.redis.pipeline();
      for (const k of keysToFlush) {
        const data = this.cache.get(k);
        if (data) {
          pipeline.set(`chunk:${k}`, Buffer.from(data));
        }
      }
      await pipeline.exec();
    } else {
      await Promise.all(
        keysToFlush.map(async (k) => {
          const data = this.cache.get(k);
          if (data) {
            await fs.writeFile(path.join(LOCAL_DATA_DIR, `${k}.bin`), data);
          }
        })
      );
    }
  }

  async shutdown(): Promise<void> {
    if (this.flushTimer) clearInterval(this.flushTimer);
    await this.flushDirtyChunks();
    if (this.redis) await this.redis.quit();
  }
}
