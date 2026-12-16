import { Camera } from "./camera";
import {
  CHUNK_SIZE,
  hexToRgbNormalized,
  isValidChunk,
  PALETTE,
  WORLD_MAX_PX,
  WORLD_MIN_PX
} from "./config";
import { buildChunkFragmentShader, CHUNK_VERTEX_SHADER } from "./shaders";

interface ChunkGpu {
  cx: number;
  cy: number;
  data: Uint8Array;
  texture: WebGLTexture;
}

export class CanvasRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private chunks = new Map<string, ChunkGpu>();
  private activeSubscriptions = new Set<string>();

  private uResolution: WebGLUniformLocation;
  private uCameraPos: WebGLUniformLocation;
  private uZoom: WebGLUniformLocation;
  private uChunkOrigin: WebGLUniformLocation;
  private uChunkSize: WebGLUniformLocation;
  private uChunkTex: WebGLUniformLocation;
  private uHoverPixel: WebGLUniformLocation;
  private uHasHover: WebGLUniformLocation;

  private onSubscriptionChange: (
    subbed: Array<{ cx: number; cy: number }>,
    unsubbed: Array<{ cx: number; cy: number }>
  ) => void;

  constructor(
    canvas: HTMLCanvasElement,
    onSubscriptionChange: (
      subbed: Array<{ cx: number; cy: number }>,
      unsubbed: Array<{ cx: number; cy: number }>
    ) => void
  ) {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      powerPreference: "high-performance"
    });
    if (!gl) {
      throw new Error("WebGL2 is not supported in this browser.");
    }
    this.gl = gl;
    this.onSubscriptionChange = onSubscriptionChange;

    this.program = this.createProgram(CHUNK_VERTEX_SHADER, buildChunkFragmentShader());

    this.uResolution = this.getUniform("u_resolution");
    this.uCameraPos = this.getUniform("u_cameraPos");
    this.uZoom = this.getUniform("u_zoom");
    this.uChunkOrigin = this.getUniform("u_chunkOrigin");
    this.uChunkSize = this.getUniform("u_chunkSize");
    this.uChunkTex = this.getUniform("u_chunkTex");
    this.uHoverPixel = this.getUniform("u_hoverPixel");
    this.uHasHover = this.getUniform("u_hasHover");

    // Upload palette uniform array once
    gl.useProgram(this.program);
    const flatPalette: number[] = [];
    for (const hex of PALETTE) {
      flatPalette.push(...hexToRgbNormalized(hex));
    }
    const uPalette = gl.getUniformLocation(this.program, "u_palette[0]");
    gl.uniform3fv(uPalette, new Float32Array(flatPalette));

    // Create unit quad [0..1]
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);

    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    const quad = new Float32Array([
      0, 0,
      1, 0,
      0, 1,
      0, 1,
      1, 0,
      1, 1
    ]);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    gl.clearColor(0.08, 0.09, 0.12, 1.0);
  }

  private getUniform(name: string): WebGLUniformLocation {
    const loc = this.gl.getUniformLocation(this.program, name);
    if (!loc) throw new Error(`Missing uniform: ${name}`);
    return loc;
  }

  private compileShader(type: number, source: string): WebGLShader {
    const shader = this.gl.createShader(type)!;
    this.gl.shaderSource(shader, source);
    this.gl.compileShader(shader);
    if (!this.gl.getShaderParameter(shader, this.gl.COMPILE_STATUS)) {
      const info = this.gl.getShaderInfoLog(shader);
      this.gl.deleteShader(shader);
      throw new Error(`Shader compile error: ${info}`);
    }
    return shader;
  }

  private createProgram(vsSource: string, fsSource: string): WebGLProgram {
    const vs = this.compileShader(this.gl.VERTEX_SHADER, vsSource);
    const fs = this.compileShader(this.gl.FRAGMENT_SHADER, fsSource);
    const prog = this.gl.createProgram()!;
    this.gl.attachShader(prog, vs);
    this.gl.attachShader(prog, fs);
    this.gl.linkProgram(prog);
    if (!this.gl.getProgramParameter(prog, this.gl.LINK_STATUS)) {
      const info = this.gl.getProgramInfoLog(prog);
      throw new Error(`Program link error: ${info}`);
    }
    return prog;
  }

  private key(cx: number, cy: number): string {
    return `${cx}_${cy}`;
  }

  public setChunkData(cx: number, cy: number, data: Uint8Array): void {
    const gl = this.gl;
    const k = this.key(cx, cy);
    let chunk = this.chunks.get(k);

    if (!chunk) {
      const texture = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

      chunk = {
        cx,
        cy,
        data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE),
        texture
      };
      this.chunks.set(k, chunk);
    }

    chunk.data.set(data);
    gl.bindTexture(gl.TEXTURE_2D, chunk.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      CHUNK_SIZE,
      CHUNK_SIZE,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      chunk.data
    );
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  public updatePixel(cx: number, cy: number, lx: number, ly: number, color: number): void {
    const chunk = this.chunks.get(this.key(cx, cy));
    if (!chunk) return;

    const idx = ly * CHUNK_SIZE + lx;
    chunk.data[idx] = color;

    const gl = this.gl;
    const singlePixel = new Uint8Array([color]);
    gl.bindTexture(gl.TEXTURE_2D, chunk.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, lx, ly, 1, 1, gl.RED, gl.UNSIGNED_BYTE, singlePixel);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  public syncVisibleChunks(camera: Camera, viewWidth: number, viewHeight: number): Array<{ cx: number; cy: number }> {
    const halfW = (viewWidth * 0.5) / camera.zoom;
    const halfH = (viewHeight * 0.5) / camera.zoom;

    const minWorldX = Math.max(WORLD_MIN_PX, Math.floor(camera.x - halfW));
    const maxWorldX = Math.min(WORLD_MAX_PX, Math.ceil(camera.x + halfW));
    const minWorldY = Math.max(WORLD_MIN_PX, Math.floor(camera.y - halfH));
    const maxWorldY = Math.min(WORLD_MAX_PX, Math.ceil(camera.y + halfH));

    const minCx = Math.floor(minWorldX / CHUNK_SIZE);
    const maxCx = Math.floor(maxWorldX / CHUNK_SIZE);
    const minCy = Math.floor(minWorldY / CHUNK_SIZE);
    const maxCy = Math.floor(maxWorldY / CHUNK_SIZE);

    const visibleKeys = new Set<string>();
    const visibleCoords: Array<{ cx: number; cy: number }> = [];
    const newlySubbed: Array<{ cx: number; cy: number }> = [];

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        if (!isValidChunk(cx, cy)) continue;
        const k = this.key(cx, cy);
        visibleKeys.add(k);
        visibleCoords.push({ cx, cy });

        if (!this.activeSubscriptions.has(k)) {
          this.activeSubscriptions.add(k);
          newlySubbed.push({ cx, cy });
        }
      }
    }

    const newlyUnsubbed: Array<{ cx: number; cy: number }> = [];
    for (const existingKey of this.activeSubscriptions) {
      if (!visibleKeys.has(existingKey)) {
        this.activeSubscriptions.delete(existingKey);
        const [sx, sy] = existingKey.split("_").map(Number);
        newlyUnsubbed.push({ cx: sx, cy: sy });
      }
    }

    if (newlySubbed.length > 0 || newlyUnsubbed.length > 0) {
      this.onSubscriptionChange(newlySubbed, newlyUnsubbed);
    }

    return visibleCoords;
  }

  public render(
    canvas: HTMLCanvasElement,
    camera: Camera,
    hover: { px: number; py: number; active: boolean }
  ): void {
    const dpr = window.devicePixelRatio || 1;
    const cssWidth = canvas.clientWidth || window.innerWidth;
    const cssHeight = canvas.clientHeight || window.innerHeight;
    const targetW = Math.max(1, Math.floor(cssWidth * dpr));
    const targetH = Math.max(1, Math.floor(cssHeight * dpr));

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const gl = this.gl;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const visibleChunks = this.syncVisibleChunks(camera, cssWidth, cssHeight);

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.uniform2f(this.uResolution, cssWidth, cssHeight);
    gl.uniform2f(this.uCameraPos, camera.x, camera.y);
    gl.uniform1f(this.uZoom, camera.zoom);
    gl.uniform1f(this.uChunkSize, CHUNK_SIZE);
    gl.uniform2i(this.uHoverPixel, hover.px, hover.py);
    gl.uniform1i(this.uHasHover, hover.active ? 1 : 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.uChunkTex, 0);

    for (const { cx, cy } of visibleChunks) {
      const chunk = this.chunks.get(this.key(cx, cy));
      if (!chunk) continue;

      gl.uniform2f(this.uChunkOrigin, cx * CHUNK_SIZE, cy * CHUNK_SIZE);
      gl.bindTexture(gl.TEXTURE_2D, chunk.texture);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
  }
}
