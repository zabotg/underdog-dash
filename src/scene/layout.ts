import * as THREE from 'three';
import type { TrackDef, TrackNode } from '../game';

/** World units per board unit, and the size of the square tiles. */
export const BOARD_SCALE = 1;
export const TILE_SIZE = 1.14;
/** Height of a tile's top above the board. */
export const TILE_TOP = 0.07;
/** Radius of the highlight ring around a tile. */
export const TILE_RADIUS = 0.6;

/** World position of the centre of a space's top face. */
export function tileTop(_track: TrackDef, node: TrackNode): THREE.Vector3 {
  return new THREE.Vector3(node.pos.x * BOARD_SCALE, node.pos.y * BOARD_SCALE + TILE_TOP, node.pos.z * BOARD_SCALE);
}

/** Deterministic pseudo-random numbers in [0, 1) seeded from a string. */
export function seeded(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

/** Yaw that points a mesh's +X axis from `a` to `b`. */
export function yawTowards(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.atan2(-(b.z - a.z), b.x - a.x);
}

export function makeTextSprite(
  text: string,
  opts: { color?: string; background?: string; size?: number; border?: string } = {},
) {
  const { color = '#1d2440', background = 'rgba(255,250,240,0.94)', size = 0.45, border } = opts;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = '650 64px "Bricolage Grotesque Variable", system-ui, sans-serif';
  ctx.font = font;
  const width = Math.max(104, Math.ceil(ctx.measureText(text).width) + 64);
  const height = 104;
  canvas.width = width;
  canvas.height = height;
  ctx.font = font;
  ctx.shadowColor = 'rgba(20, 24, 50, 0.35)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = background;
  ctx.beginPath();
  ctx.roundRect(8, 6, width - 16, height - 18, (height - 18) / 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  if (border) {
    ctx.lineWidth = 5;
    ctx.strokeStyle = border;
    ctx.stroke();
  }
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, width / 2, height / 2 - 3);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true, fog: false, toneMapped: false }),
  );
  sprite.renderOrder = 20;
  sprite.scale.set((size * width) / height, size, 1);
  return sprite;
}
