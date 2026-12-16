import { PALETTE } from "./config";

export const CHUNK_VERTEX_SHADER = `#version 300 es
precision highp float;

layout(location = 0) in vec2 a_pos; // [0..1] quad corners

uniform vec2 u_resolution;  // Canvas pixel size (width, height)
uniform vec2 u_cameraPos;   // Camera center in world pixel coordinates
uniform float u_zoom;       // Screen pixels per world pixel
uniform vec2 u_chunkOrigin; // Top-left world pixel coordinate of this chunk (cx * 256, cy * 256)
uniform float u_chunkSize;  // 256.0

out vec2 v_uv;
out vec2 v_worldPixel;

void main() {
  v_uv = a_pos;
  v_worldPixel = u_chunkOrigin + a_pos * u_chunkSize;

  vec2 screenPos = (v_worldPixel - u_cameraPos) * u_zoom + (u_resolution * 0.5);
  vec2 clipPos = (screenPos / u_resolution) * 2.0 - 1.0;
  clipPos.y = -clipPos.y;

  gl_Position = vec4(clipPos, 0.0, 1.0);
}
`;

export function buildChunkFragmentShader(): string {
  const count = PALETTE.length;
  return `#version 300 es
precision highp float;

in vec2 v_uv;
in vec2 v_worldPixel;

uniform highp sampler2D u_chunkTex;
uniform vec3 u_palette[${count}];
uniform float u_zoom;
uniform ivec2 u_hoverPixel;
uniform bool u_hasHover;

out vec4 outColor;

void main() {
  // Sample 0..1 normalized red channel -> palette index
  float raw = texture(u_chunkTex, v_uv).r;
  int idx = int(clamp(floor(raw * 255.0 + 0.5), 0.0, ${count - 1}.0));
  vec3 col = u_palette[idx];

  // Subtle pixel grid when zoomed in >= 8x
  if (u_zoom >= 8.0) {
    vec2 cellFrac = fract(v_worldPixel);
    float edgeDist = min(min(cellFrac.x, 1.0 - cellFrac.x), min(cellFrac.y, 1.0 - cellFrac.y));
    float lineWidthWorld = 1.0 / u_zoom;
    if (edgeDist < lineWidthWorld) {
      col = mix(col, vec3(0.0), 0.14);
    }
  }

  // Highlight hovered pixel
  if (u_hasHover) {
    ivec2 px = ivec2(floor(v_worldPixel));
    if (px == u_hoverPixel) {
      col = mix(col, vec3(1.0), 0.25);
    }
  }

  outColor = vec4(col, 1.0);
}
`;
}
