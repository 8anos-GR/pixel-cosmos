import {
  COOLDOWN_MAX_STACK_MS,
  COOLDOWN_OVERWRITE_MS,
  COOLDOWN_VIRGIN_MS
} from "./config.js";

export class CooldownManager {
  // Maps client IP -> timestamp (ms) when their accumulated cooldown expires
  private cooldownUntilMap = new Map<string, number>();

  canPlace(ip: string): { allowed: boolean; waitMs: number; cooldownUntil: number } {
    const now = Date.now();
    const until = this.cooldownUntilMap.get(ip) ?? now;
    const remaining = Math.max(0, until - now);

    // If remaining cooldown exceeds max stack threshold, block placement until it drains
    if (remaining >= COOLDOWN_MAX_STACK_MS) {
      return { allowed: false, waitMs: remaining, cooldownUntil: until };
    }

    return { allowed: true, waitMs: remaining, cooldownUntil: until };
  }

  recordPlacement(ip: string, wasVirginPixel: boolean): { waitMs: number; cooldownUntil: number } {
    const now = Date.now();
    const currentUntil = Math.max(now, this.cooldownUntilMap.get(ip) ?? now);
    const penalty = wasVirginPixel ? COOLDOWN_VIRGIN_MS : COOLDOWN_OVERWRITE_MS;
    const nextUntil = currentUntil + penalty;

    this.cooldownUntilMap.set(ip, nextUntil);
    return {
      waitMs: nextUntil - now,
      cooldownUntil: nextUntil
    };
  }

  cleanup(): void {
    const now = Date.now();
    for (const [ip, until] of this.cooldownUntilMap.entries()) {
      if (until <= now) {
        this.cooldownUntilMap.delete(ip);
      }
    }
  }
}
