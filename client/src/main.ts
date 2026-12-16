import { Camera } from "./camera";
import { DEFAULT_WS_URL, PALETTE } from "./config";
import { PixelNetwork } from "./network";
import { CanvasRenderer } from "./renderer";

const canvas = document.getElementById("canvas") as HTMLCanvasElement;
const statusDot = document.getElementById("status-dot") as HTMLSpanElement;
const statusText = document.getElementById("status-text") as HTMLSpanElement;
const coordsText = document.getElementById("coords-text") as HTMLSpanElement;
const zoomText = document.getElementById("zoom-text") as HTMLSpanElement;
const onlineText = document.getElementById("online-text") as HTMLSpanElement;
const cooldownPill = document.getElementById("cooldown-pill") as HTMLDivElement;
const paletteBar = document.getElementById("palette-bar") as HTMLDivElement;
const homeBtn = document.getElementById("home-btn") as HTMLButtonElement;

const wsUrl = (import.meta.env.VITE_WS_URL as string | undefined)?.trim() || DEFAULT_WS_URL;

const camera = new Camera();
let selectedColor = 10; // Red by default
let cooldownUntil = 0;

let isDragging = false;
let pointerDownPos = { x: 0, y: 0 };
let lastPointerPos = { x: 0, y: 0 };
let movedDuringDrag = false;
let hoverState = { px: 0, py: 0, active: false };
const pressedKeys = new Set<string>();

const network = new PixelNetwork(wsUrl, {
  onStatusChange: (connected) => {
    statusDot.classList.toggle("connected", connected);
    statusText.textContent = connected ? "Live" : "Reconnecting...";
    if (connected) {
      const rect = canvas.getBoundingClientRect();
      const visible = renderer.syncVisibleChunks(camera, rect.width, rect.height);
      network.subscribeChunks(visible);
    }
  },
  onChunkData: (cx, cy, data) => {
    renderer.setChunkData(cx, cy, data);
  },
  onPixelUpdate: (cx, cy, lx, ly, color) => {
    renderer.updatePixel(cx, cy, lx, ly, color);
  },
  onCooldown: (_waitMs, until) => {
    cooldownUntil = until;
  },
  onOnlineCount: (count) => {
    onlineText.textContent = `Online: ${count}`;
  }
});

const renderer = new CanvasRenderer(canvas, (subbed, unsubbed) => {
  if (subbed.length > 0) network.subscribeChunks(subbed);
  if (unsubbed.length > 0) network.unsubscribeChunks(unsubbed);
});

function buildPaletteUi(): void {
  paletteBar.innerHTML = "";
  PALETTE.forEach((hex, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "swatch" + (idx === selectedColor ? " selected" : "");
    btn.style.backgroundColor = hex;
    btn.title = `Color ${idx} (${hex})`;
    btn.addEventListener("click", () => {
      selectedColor = idx;
      buildPaletteUi();
    });
    paletteBar.appendChild(btn);
  });
}

homeBtn.addEventListener("click", () => {
  camera.x = 0;
  camera.y = 0;
  camera.zoom = 6;
  camera.clampPosition();
});

canvas.addEventListener("pointerdown", (e: PointerEvent) => {
  isDragging = true;
  movedDuringDrag = false;
  pointerDownPos = { x: e.clientX, y: e.clientY };
  lastPointerPos = { x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener("pointermove", (e: PointerEvent) => {
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;

  const info = camera.screenToPixel(sx, sy, rect.width, rect.height);
  hoverState = { px: info.px, py: info.py, active: info.inBounds };
  coordsText.textContent = `X: ${info.px}, Y: ${info.py}`;

  if (!isDragging) return;

  const dx = e.clientX - lastPointerPos.x;
  const dy = e.clientY - lastPointerPos.y;
  lastPointerPos = { x: e.clientX, y: e.clientY };

  if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 4) {
    movedDuringDrag = true;
  }

  if (movedDuringDrag) {
    camera.panByScreenDelta(dx, dy);
  }
});

canvas.addEventListener("pointerup", (e: PointerEvent) => {
  if (!isDragging) return;
  isDragging = false;
  canvas.releasePointerCapture(e.pointerId);

  if (!movedDuringDrag && e.button === 0) {
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const info = camera.screenToPixel(sx, sy, rect.width, rect.height);

    if (info.inBounds) {
      network.placePixel(info.cx, info.cy, info.lx, info.ly, selectedColor);
    }
  }
});

canvas.addEventListener("pointerleave", () => {
  hoverState.active = false;
});

canvas.addEventListener(
  "wheel",
  (e: WheelEvent) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
    camera.zoomAt(sx, sy, rect.width, rect.height, factor);
    zoomText.textContent = `${camera.zoom.toFixed(1)}x`;
  },
  { passive: false }
);

window.addEventListener("keydown", (e: KeyboardEvent) => {
  pressedKeys.add(e.key.toLowerCase());
});

window.addEventListener("keyup", (e: KeyboardEvent) => {
  pressedKeys.delete(e.key.toLowerCase());
});

function handleKeyboardControls(): void {
  const panSpeedScreen = 10;
  let dx = 0;
  let dy = 0;
  if (pressedKeys.has("w") || pressedKeys.has("arrowup")) dy += panSpeedScreen;
  if (pressedKeys.has("s") || pressedKeys.has("arrowdown")) dy -= panSpeedScreen;
  if (pressedKeys.has("a") || pressedKeys.has("arrowleft")) dx += panSpeedScreen;
  if (pressedKeys.has("d") || pressedKeys.has("arrowright")) dx -= panSpeedScreen;
  if (dx !== 0 || dy !== 0) {
    camera.panByScreenDelta(dx, dy);
  }

  const rect = canvas.getBoundingClientRect();
  const cx = rect.width * 0.5;
  const cy = rect.height * 0.5;
  if (pressedKeys.has("q")) camera.zoomAt(cx, cy, rect.width, rect.height, 1 / 1.04);
  if (pressedKeys.has("e")) camera.zoomAt(cx, cy, rect.width, rect.height, 1.04);
}

function updateCooldownUi(): void {
  const remainingMs = Math.max(0, cooldownUntil - Date.now());
  if (remainingMs <= 0) {
    cooldownPill.textContent = "Ready to place";
  } else {
    cooldownPill.textContent = `Cooldown: ${(remainingMs / 1000).toFixed(1)}s`;
  }
}

function loop(): void {
  handleKeyboardControls();
  renderer.render(canvas, camera, hoverState);
  zoomText.textContent = `${camera.zoom.toFixed(1)}x`;
  updateCooldownUi();
  requestAnimationFrame(loop);
}

buildPaletteUi();
network.connect();
requestAnimationFrame(loop);
