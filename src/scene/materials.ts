import * as THREE from 'three';
import { createNoise3, fbm } from './noise';
import { seeded } from './layout';

/** Procedural canvas textures and shared materials. Everything is generated at start-up; no asset files. */

const cache = new Map<string, THREE.Texture>();

function canvasTexture(key: string, size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void, srgb = true) {
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d')!, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

/** Greyscale value noise image, tileable enough for small repeats. */
function noiseImage(ctx: CanvasRenderingContext2D, size: number, seed: string, scale: number, contrast: number) {
  const noise = createNoise3(seeded(seed));
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      // Sample on a torus so the texture tiles.
      const a = u * Math.PI * 2;
      const b = v * Math.PI * 2;
      const n = fbm(noise, Math.cos(a) * scale, Math.sin(a) * scale + Math.cos(b) * scale, Math.sin(b) * scale, 5);
      const g = Math.max(0, Math.min(255, 128 + n * 128 * contrast));
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = g;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** Speckled stone albedo, multiplied by each tile's colour. */
export function stoneTexture() {
  return canvasTexture('stone', 256, (ctx, size) => {
    noiseImage(ctx, size, 'stone', 1.6, 0.35);
    // Lift the mid-grey noise to a light stone (~0.88 average) so it barely darkens the tile colour.
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = 'rgb(190,190,190)';
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'overlay';
    const rand = seeded('stone-flecks');
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.12)';
      ctx.beginPath();
      ctx.arc(rand() * size, rand() * size, 0.6 + rand() * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/** Bump map for stone tiles (linear data). */
export function stoneBump() {
  return canvasTexture('stone-bump', 256, (ctx, size) => noiseImage(ctx, size, 'stone-bump', 3.2, 0.9), false);
}

export function woodTexture() {
  return canvasTexture('wood', 256, (ctx, size) => {
    const rand = seeded('wood');
    ctx.fillStyle = '#9A6A42';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 90; i++) {
      const y = rand() * size;
      ctx.strokeStyle = rand() > 0.5 ? 'rgba(70,40,20,0.35)' : 'rgba(210,160,110,0.25)';
      ctx.lineWidth = 0.5 + rand() * 2.2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= size; x += 16) ctx.lineTo(x, y + Math.sin(x * 0.03 + i) * 2.5);
      ctx.stroke();
    }
  });
}

let woodCanvases: { color: HTMLCanvasElement; rough: HTMLCanvasElement; bump: HTMLCanvasElement } | null = null;

/**
 * Tabletop planks: colour, roughness and bump maps. The pixels are generated once (it is slow on
 * phones, so they get half the size) and each call returns new textures over the same images, so
 * the table and the floor can repeat them differently.
 */
export function tableTextures() {
  woodCanvases ??= paintWood(matchMedia('(pointer: coarse)').matches ? 512 : 1024);
  const wrap = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 16;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: wrap(woodCanvases.color, true), roughnessMap: wrap(woodCanvases.rough, false), bumpMap: wrap(woodCanvases.bump, false) };
}

/**
 * Draws the plank maps from one seeded layout so grain, knots and seams line up across all three.
 * One tile holds six planks running along x, each with its own tone and staggered end joints; the
 * maps tile seamlessly.
 */
function paintWood(size: number) {
  // Lengths below were tuned for 1024 pixels; `u` scales them to other sizes.
  const u = size / 1024;
  const planks = 6;
  const ph = size / planks;
  const noise = createNoise3(seeded('table'));
  const rand = seeded('table-layout');
  const tones = Array.from({ length: planks }, () => 0.82 + rand() * 0.26);
  const joints = Array.from({ length: planks }, () => rand() * size);
  const knots = Array.from({ length: 3 }, () => ({ x: rand() * size, y: rand() * size, r: (4 + rand() * 6) * u }));

  const color = document.createElement('canvas');
  const rough = document.createElement('canvas');
  const bump = document.createElement('canvas');
  for (const c of [color, rough, bump]) c.width = c.height = size;
  const cc = color.getContext('2d')!;
  const rc = rough.getContext('2d')!;
  const bc = bump.getContext('2d')!;
  const ci = cc.createImageData(size, size);
  const ri = rc.createImageData(size, size);
  const bi = bc.createImageData(size, size);
  const light = [226, 190, 146];
  const dark = [146, 98, 60];

  for (let y = 0; y < size; y++) {
    const plank = Math.floor(y / ph);
    const edge = Math.min(y % ph, ph - (y % ph));
    for (let x = 0; x < size; x++) {
      // Grain runs along x: slow, wavy bends along the plank and many thin lines across it. Sampling
      // x on a circle makes the texture tile.
      const a = (x / size) * Math.PI * 2;
      const bend = noise(Math.cos(a) * 0.7, Math.sin(a) * 0.7, plank * 7.3 + (y / u) * 0.004);
      const lines = Math.pow(0.5 + 0.5 * Math.sin(((y / u) * 0.19 + bend * 1.8) * Math.PI), 3);
      const streak = noise(Math.cos(a) * 2, Math.sin(a) * 2, (y / u) * 0.45 + plank * 3) * 0.5 + 0.5;
      let k = 0;
      for (const kn of knots) {
        const dx = Math.min(Math.abs(x - kn.x), size - Math.abs(x - kn.x)) / 2.5;
        const dist = Math.hypot(dx, y - kn.y);
        if (dist < kn.r * 3) k = Math.max(k, Math.pow(1 - dist / (kn.r * 3), 1.5) * (0.7 + 0.3 * Math.cos(dist * 0.9)) * 0.7);
      }
      const tone = tones[plank] * (1 - lines * 0.13 - streak * 0.08 - k * 0.4);
      // Seams: a dark gap between planks and at each plank's end joint.
      const jd = Math.min(Math.abs(x - joints[plank]), size - Math.abs(x - joints[plank]));
      const seam = Math.min(1, Math.min(edge, jd) / (1.6 * u));
      const mix = THREE.MathUtils.clamp((tone - 0.55) / 0.5, 0, 1);
      const i = (y * size + x) * 4;
      for (let c = 0; c < 3; c++) ci.data[i + c] = (dark[c] + (light[c] - dark[c]) * mix) * (0.4 + 0.6 * seam);
      ci.data[i + 3] = 255;
      const r = 120 + lines * 40 + streak * 30 + k * 30 + (1 - seam) * 80;
      ri.data[i] = ri.data[i + 1] = ri.data[i + 2] = Math.min(255, r);
      ri.data[i + 3] = 255;
      const h = 170 - lines * 30 - streak * 20 - k * 40 - (1 - seam) * 160;
      bi.data[i] = bi.data[i + 1] = bi.data[i + 2] = Math.max(0, h);
      bi.data[i + 3] = 255;
    }
  }
  cc.putImageData(ci, 0, 0);
  rc.putImageData(ri, 0, 0);
  bc.putImageData(bi, 0, 0);
  return { color, rough, bump };
}

export function checkerTexture() {
  return canvasTexture('checker', 256, (ctx, size) => {
    const n = 6;
    const c = size / n;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#22273F' : '#F7F2E8';
        ctx.fillRect(x * c, y * c, c, c);
      }
    }
  });
}

/** Soft round sprite used by particles and clouds. */
export function softDotTexture() {
  return canvasTexture('soft-dot', 128, (ctx, size) => {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  });
}

/** A billowy cloud puff built from overlapping soft circles. */
export function cloudTexture(variant: number) {
  return canvasTexture(`cloud-${variant}`, 256, (ctx, size) => {
    const rand = seeded(`cloud-${variant}`);
    for (let i = 0; i < 22; i++) {
      const r = size * (0.12 + rand() * 0.16);
      const x = size * (0.2 + rand() * 0.6);
      const y = size * (0.35 + rand() * 0.35) - (r * 0.3);
      const g = ctx.createRadialGradient(x, y - r * 0.2, r * 0.1, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.6, 'rgba(250,246,255,0.55)');
      g.addColorStop(1, 'rgba(240,236,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

export function stoneMaterial(color: THREE.ColorRepresentation, extra: THREE.MeshStandardMaterialParameters = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    map: stoneTexture(),
    bumpMap: stoneBump(),
    bumpScale: 0.6,
    roughness: 0.72,
    ...extra,
  });
}

export function woodMaterial(tint: THREE.ColorRepresentation = '#ffffff') {
  return new THREE.MeshStandardMaterial({ color: tint, map: woodTexture(), roughness: 0.72 });
}

export const brass = () =>
  new THREE.MeshStandardMaterial({ color: '#D9A845', metalness: 0.9, roughness: 0.28 });

/** Glossy painted-figurine material. */
export function paint(color: THREE.ColorRepresentation, extra: THREE.MeshPhysicalMaterialParameters = {}) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.42,
    clearcoat: 0.7,
    clearcoatRoughness: 0.25,
    ...extra,
  });
}

/** Glossy injection-moulded toy plastic. */
export function plastic(color: THREE.ColorRepresentation, extra: THREE.MeshStandardMaterialParameters = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.34, metalness: 0, ...extra });
}

export function glow(color: THREE.ColorRepresentation, intensity = 5) {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.4 });
}
