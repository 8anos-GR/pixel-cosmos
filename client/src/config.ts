export const CHUNK_SIZE = 256;
export const MIN_CHUNK = -128;
export const MAX_CHUNK = 127;

export const WORLD_MIN_PX = MIN_CHUNK * CHUNK_SIZE; // -32,768
export const WORLD_MAX_PX = (MAX_CHUNK + 1) * CHUNK_SIZE - 1; // +32,767

export const DEFAULT_WS_URL = "ws://localhost:8080";

// Exact 30-Color Palette (Indices 0–29)
export const PALETTE: readonly string[] = [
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

export function hexToRgbNormalized(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b];
}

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
