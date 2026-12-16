import { CHUNK_SIZE, WORLD_MAX_PX, WORLD_MIN_PX } from "./config";

export class Camera {
  public x = 0; // Center X in world pixels
  public y = 0; // Center Y in world pixels
  public zoom = 6; // Screen pixels per world pixel

  public readonly minZoom = 0.05;
  public readonly maxZoom = 64;

  public clampPosition(): void {
    this.x = Math.max(WORLD_MIN_PX, Math.min(WORLD_MAX_PX + 1, this.x));
    this.y = Math.max(WORLD_MIN_PX, Math.min(WORLD_MAX_PX + 1, this.y));
  }

  public zoomAt(screenX: number, screenY: number, viewWidth: number, viewHeight: number, factor: number): void {
    const worldBefore = this.screenToWorldFloat(screenX, screenY, viewWidth, viewHeight);
    this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor));

    // Keep the point under the cursor stationary
    this.x = worldBefore.x - (screenX - viewWidth * 0.5) / this.zoom;
    this.y = worldBefore.y - (screenY - viewHeight * 0.5) / this.zoom;
    this.clampPosition();
  }

  public panByScreenDelta(dx: number, dy: number): void {
    this.x -= dx / this.zoom;
    this.y -= dy / this.zoom;
    this.clampPosition();
  }

  public screenToWorldFloat(
    screenX: number,
    screenY: number,
    viewWidth: number,
    viewHeight: number
  ): { x: number; y: number } {
    return {
      x: this.x + (screenX - viewWidth * 0.5) / this.zoom,
      y: this.y + (screenY - viewHeight * 0.5) / this.zoom
    };
  }

  public screenToPixel(
    screenX: number,
    screenY: number,
    viewWidth: number,
    viewHeight: number
  ): { px: number; py: number; cx: number; cy: number; lx: number; ly: number; inBounds: boolean } {
    const wf = this.screenToWorldFloat(screenX, screenY, viewWidth, viewHeight);
    const px = Math.floor(wf.x);
    const py = Math.floor(wf.y);

    const inBounds = px >= WORLD_MIN_PX && px <= WORLD_MAX_PX && py >= WORLD_MIN_PX && py <= WORLD_MAX_PX;
    const cx = Math.floor(px / CHUNK_SIZE);
    const cy = Math.floor(py / CHUNK_SIZE);
    const lx = ((px % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const ly = ((py % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;

    return { px, py, cx, cy, lx, ly, inBounds };
  }
}
