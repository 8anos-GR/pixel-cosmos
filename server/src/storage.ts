import fs from "node:fs/promises";
import path from "node:path";
import Redis from "ioredis";
import { CHUNK_SIZE } from "./config.js";

interface RedisPipeline {
  set(key: string, value: Buffer): unknown;
  exec(): Promise<unknown>;
}

interface RedisClient {
  getBuffer(key: string): Promise<Buffer | null>;
  pipeline(): RedisPipeline;
  quit(): Promise<unknown>;
}

type RedisConstructor = new (
  url: string,
  options?: {
    maxRetriesPerRequest?: number;
    tls?: Record<string, unknown>;
  }
) => RedisClient;

export interface SetPixelResult {
  changed: boolean;
  previousColor: number;
}

const CHUNK_BYTE_LEN = CHUNK_SIZE * CHUNK_SIZE;
const LOCAL_DATA_DIR = path.resolve(process.cwd(), "data", "chunks");
const FLUSH_INTERVAL_MS = 5000;

export class ChunkStorage {
  private cache = new Map<string, Uint8Array>();
  private dirty = new Set<string>();
  private redis: RedisClient | null = null;
  private flushTimer: NodeJS.Timeout | null = null;
  private flushing = false;

  public async init(): Promise<void> {
    const redisUrl = process.env.REDIS_URL;
    if (redisUrl) {
      const RedisCtor = Redis as unknown as RedisConstructor;
      this.redis = new RedisCtor(redisUrl, {
        maxRetriesPerRequest: 3,
        tls: redisUrl.startsWith("rediss://") ? {} : undefined
      });
      console.log("[Storage] Connected to Redis persistence.");
    } else {
      await fs.mkdir(LOCAL_DATA_DIR, { recursive: true });
      console.log(`[Storage] No REDIS_URL set. Using local disk persistence at ${LOCAL_DATA_DIR}`);
    }

    if (!this.flushTimer) {
      this.flushTimer = setInterval(() => {
        void this.flushDirtyChunks();
      }, FLUSH_INTERVAL_MS);
      this.flushTimer.unref?.();
    }
  }

  public chunkKey(cx: number, cy: number): string {
    return `${cx}_${cy}`;
  }

  private redisKey(key: string): string {
    return `pixel-cosmos:chunk:${key}`;
  }

  private diskFilePath(key: string): string {
    return path.join(LOCAL_DATA_DIR, `${key}.bin`);
  }

  public async getChunk(cx: number, cy: number): Promise<Uint8Array> {
    const key = this.chunkKey(cx, cy);
    const cached = this.cache.get(key);
    if (cached) {
      return cached;
    }

    if (this.redis) {
      try {
        const buf = await this.redis.getBuffer(this.redisKey(key));
        if (buf && buf.byteLength === CHUNK_BYTE_LEN) {
          const data = new Uint8Array(buf.buffer, buf.byteOffset, CHUNK_BYTE_LEN).slice();
          this.cache.set(key, data);
          return data;
        }
      } catch (err) {
        console.error(`[Storage] Redis read failed for chunk ${key}:`, err);
      }
    } else {
      try {
        const buf = await fs.readFile(this.diskFilePath(key));
        if (buf.byteLength === CHUNK_BYTE_LEN) {
          const data = new Uint8Array(buf.buffer, buf.byteOffset, CHUNK_BYTE_LEN).slice();
          this.cache.set(key, data);
          return data;
        }
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        if (code !== "ENOENT") {
          console.error(`[Storage] Disk read failed for chunk ${key}:`, err);
        }
      }
    }

    const empty = new Uint8Array(CHUNK_BYTE_LEN);
    this.cache.set(key, empty);
    return empty;
  }

  public async setPixel(
    cx: number,
    cy: number,
    lx: number,
    ly: number,
    color: number
  ): Promise<SetPixelResult> {
    const chunk = await this.getChunk(cx, cy);
    const index = ly * CHUNK_SIZE + lx;
    const previousColor = chunk[index] ?? 0;

    if (previousColor === color) {
      return { changed: false, previousColor };
    }

    chunk[index] = color;
    this.dirty.add(this.chunkKey(cx, cy));
    return { changed: true, previousColor };
  }

  public async flushDirtyChunks(): Promise<void> {
    if (this.flushing || this.dirty.size === 0) {
      return;
    }

    this.flushing = true;
    const keysToFlush = Array.from(this.dirty);
    this.dirty.clear();

    try {
      const entries: Array<{ key: string; data: Uint8Array }> = [];
      for (const key of keysToFlush) {
        const data = this.cache.get(key);
        if (data) {
          entries.push({ key, data });
        }
      }

      if (entries.length === 0) {
        return;
      }

      if (this.redis) {
        const pipe = this.redis.pipeline();
        for (const { key, data } of entries) {
          pipe.set(this.redisKey(key), Buffer.from(data.buffer, data.byteOffset, data.byteLength));
        }
        await pipe.exec();
      } else {
        await fs.mkdir(LOCAL_DATA_DIR, { recursive: true });
        await Promise.all(
          entries.map(({ key, data }) =>
            fs.writeFile(this.diskFilePath(key), Buffer.from(data.buffer, data.byteOffset, data.byteLength))
          )
        );
      }
    } catch (err) {
      console.error("[Storage] Failed to flush dirty chunks:", err);
      for (const key of keysToFlush) {
        if (this.cache.has(key)) {
          this.dirty.add(key);
        }
      }
    } finally {
      this.flushing = false;
    }
  }

  public async shutdown(): Promise<void> {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }

    await this.flushDirtyChunks();

    if (this.redis) {
      try {
        await this.redis.quit();
      } catch (err) {
        console.error("[Storage] Error closing Redis connection:", err);
      }
      this.redis = null;
    }
  }
}
