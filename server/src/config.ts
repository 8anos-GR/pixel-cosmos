export const CHUNK_SIZE = 256; // 256x256 pixels per chunk (65,536 bytes)
export const MIN_CHUNK = -128; // World X/Y spans -32,768 to +32,767 (65,536 x 65,536 total)
export const MAX_CHUNK = 127;

// PixelPlanet.fun 30-Color Palette (Index 0 = default unpainted background)
export const PPF_PALETTE: readonly string[] = [
  "#FFFFFF", // 0
  "#E4E4E4", // 1
  "#C4C4C4", // 2
  "#888888", // 3
  "#4E4E4E", // 4
  "#000000", // 5
  "#F4B3AE", // 6
  "#FFA7D1", // 7
  "#FF54B2", // 8
  "#FF6565", // 9
  "#E50000", // 10
  "#9A0000", // 11
  "#FEA460", // 12
  "#E59500", // 13
  "#A06A42", // 14
  "#604028", // 15
  "#F5DFB0", // 16
  "#FFF889", // 17
  "#E5D900", // 18
  "#94E044", // 19
  "#02BE01", // 20
  "#688338", // 21
  "#006513", // 22
  "#CAE3FF", // 23
  "#00D3DD", // 24
  "#0083C7", // 25
  "#0000EA", // 26
  "#191973", // 27
  "#CF6EE4", // 28
  "#820080"  // 29
] as const;

export const PALETTE_SIZE = PPF_PALETTE.length;

// Cooldown settings (PPF-style stacking cooldown in milliseconds)
export const COOLDOWN_VIRGIN_MS = 3500;    // Placing on unpainted pixel (index 0)
export const COOLDOWN_OVERWRITE_MS = 7000; // Overwriting an existing pixel
export const COOLDOWN_MAX_STACK_MS = 60000; // Max accumulated cooldown before lockout

export function isValidChunk(cx: number, cy: number): boolean {
  return (
    Number.isInteger(cx) &&
    Number.isInteger(cy) &&
    cx >= MIN_CHUNK &&
    cx <= MAX_CHUNK &&
    cy >= MIN_CHUNK &&
    cy <= MAX_CHUNK
  );
}
