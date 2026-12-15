import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Shared pieces for the toy figures: geometry helpers, googly eyes and a small library of cached,
 * procedurally textured finishes (vinyl, rubber, brushed steel, fur, feathers, straw…). Every texture
 * is drawn once on a canvas and every material is cached by its parameters, so six pieces on the
 * board share a handful of GPU resources. Materials are never mutated after creation.
 */

export function lathe(points: [number, number][], segments = 48) {
  return new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), segments);
}

export function shadowed<T extends THREE.Object3D>(o: T): T {
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
  return o;
}

/** Bakes positioned copies of small repeated parts (screws, keys, toes) into one geometry. */
export function merged(parts: { geo: THREE.BufferGeometry; pos?: [number, number, number]; rot?: [number, number, number]; scale?: [number, number, number] }[]) {
  const geos = parts.map(({ geo, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1] }) => {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...pos),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
      new THREE.Vector3(...scale),
    );
    return geo.clone().applyMatrix4(m);
  });
  return mergeGeometries(geos, false)!;
}

// ---------------------------------------------------------------------------------------------
// Tileable noise
// ---------------------------------------------------------------------------------------------

function hash(x: number, y: number, seed: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Periodic value noise: `cells` lattice cells across the unit square, so it tiles seamlessly. */
function periodic(cells: number, seed: number) {
  const s = (t: number) => t * t * (3 - 2 * t);
  return (u: number, v: number) => {
    const x = (((u % 1) + 1) % 1) * cells;
    const y = (((v % 1) + 1) % 1) * cells;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = (x0 + 1) % cells;
    const y1 = (y0 + 1) % cells;
    const fx = s(x - x0);
    const fy = s(y - y0);
    const a = hash(x0, y0, seed);
    const b = hash(x1, y0, seed);
    const c = hash(x0, y1, seed);
    const d = hash(x1, y1, seed);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

/** Fractal sum of periodic noise in [0, 1]. */
function fbm(cells: number, octaves: number, seed: number) {
  const layers = Array.from({ length: octaves }, (_, i) => periodic(cells * 2 ** i, seed + i * 17));
  let norm = 0;
  for (let i = 0; i < octaves; i++) norm += 0.5 ** i;
  return (u: number, v: number) => {
    let sum = 0;
    for (let i = 0; i < octaves; i++) sum += layers[i](u, v) * 0.5 ** i;
    return sum / norm;
  };
}

// ---------------------------------------------------------------------------------------------
// Canvas textures
// ---------------------------------------------------------------------------------------------

const textures = new Map<string, THREE.Texture>();

function canvasTex(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, srgb: boolean) {
  const hit = textures.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  textures.set(key, tex);
  return tex;
}

/** Fills the canvas pixel by pixel from a function returning [r, g, b] in 0–255. */
function pixels(ctx: CanvasRenderingContext2D, w: number, h: number, f: (u: number, v: number, x: number, y: number) => [number, number, number]) {
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = f(x / w, y / h, x, y);
      const i = (y * w + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

const grey = (v: number): [number, number, number] => {
  const g = Math.max(0, Math.min(255, v));
  return [g, g, g];
};

/** A cached copy of a texture with its own repeat; copies share the image, so the GPU uploads it once. */
function repeated(tex: THREE.Texture, rx: number, ry: number) {
  if (rx === 1 && ry === 1) return tex;
  const key = `${tex.uuid}@${rx}x${ry}`;
  const hit = textures.get(key);
  if (hit) return hit;
  const t = tex.clone();
  t.repeat.set(rx, ry);
  textures.set(key, t);
  return t;
}

/** Low-frequency blotches around 0.93, multiplied into the colour so no surface is perfectly flat. */
const mottle = () =>
  canvasTex('fig-mottle', 256, 256, (ctx, w, h) => {
    const n = fbm(4, 4, 11);
    const fine = periodic(64, 12);
    pixels(ctx, w, h, (u, v) => grey(218 + n(u, v) * 40 + fine(u, v) * 8));
  }, true);

/** Fine surface grain for bump maps. */
const grain = () =>
  canvasTex('fig-grain', 256, 256, (ctx, w, h) => {
    const n = fbm(32, 3, 21);
    pixels(ctx, w, h, (u, v) => grey(128 + (n(u, v) - 0.5) * 150));
  }, false);

/** Roughness variation (multiplies the material roughness, so it stays close to 1). */
const roughVar = () =>
  canvasTex('fig-rough', 256, 256, (ctx, w, h) => {
    const n = fbm(8, 4, 31);
    pixels(ctx, w, h, (u, v) => grey(196 + n(u, v) * 70));
  }, false);

/** Rubber: soft grain with tiny pores. */
const pores = () =>
  canvasTex('fig-pores', 256, 256, (ctx, w, h) => {
    const n = fbm(16, 3, 41);
    pixels(ctx, w, h, (u, v) => grey(150 + (n(u, v) - 0.5) * 90));
    let s = 7;
    const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 1013904223) >>> 0) / 4294967295;
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = `rgba(0,0,0,${0.25 + rnd() * 0.35})`;
      ctx.beginPath();
      ctx.arc(rnd() * w, rnd() * h, 0.5 + rnd() * 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }, false);

/** Brushed metal: streaks running along U (around a lathe or cylinder, like spun steel). */
const brushed = () =>
  canvasTex('fig-brushed', 256, 256, (ctx, w, h) => {
    const rows = Array.from({ length: h }, (_, y) => hash(y, 3, 51));
    const drift = fbm(4, 3, 52);
    pixels(ctx, w, h, (u, v, x, y) => {
      const r = (rows[y] + rows[(y + 1) % h] * 0.6 + rows[(y + h - 1) % h] * 0.6) / 2.2;
      return grey(150 + r * 90 + (drift(u, v) - 0.5) * 50 + hash(x, y, 53) * 12);
    });
  }, false);

/** Retroreflective sheeting: a fine grid of prisms. */
const prisms = () =>
  canvasTex('fig-prisms', 128, 128, (ctx, w, h) => {
    pixels(ctx, w, h, (_u, _v, x, y) => {
      const cx = (x % 8) - 3.5;
      const cy = (y % 8) - 3.5;
      return grey(255 - (Math.abs(cx) + Math.abs(cy)) * 26);
    });
  }, false);

/** Short hair strokes, mostly along V, for fur and moustaches. */
const furBump = () =>
  canvasTex('fig-fur', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    let s = 99;
    const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 1013904223) >>> 0) / 4294967295;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3200; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const len = 5 + rnd() * 9;
      const a = Math.PI / 2 + (rnd() - 0.5) * 0.7;
      ctx.strokeStyle = rnd() > 0.5 ? `rgba(255,255,255,${0.25 + rnd() * 0.3})` : `rgba(0,0,0,${0.25 + rnd() * 0.3})`;
      ctx.lineWidth = 0.8 + rnd() * 1.2;
      for (const ox of [-w, 0, w]) {
        for (const oy of [-h, 0, h]) {
          ctx.beginPath();
          ctx.moveTo(x + ox, y + oy);
          ctx.lineTo(x + ox + Math.cos(a) * len, y + oy + Math.sin(a) * len);
          ctx.stroke();
        }
      }
    }
  }, false);

/** Overlapping rounded feathers in offset rows, with a central shaft. */
const featherBump = () =>
  canvasTex('fig-feather', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#404040';
    ctx.fillRect(0, 0, w, h);
    const cols = 8;
    const rows = 8;
    const fw = w / cols;
    const fh = h / rows;
    for (let r = rows; r >= -1; r--) {
      for (let c = -1; c <= cols; c++) {
        const x = c * fw + (r % 2 ? fw / 2 : 0) + fw / 2;
        const y = r * fh;
        const grad = ctx.createLinearGradient(0, y - fh * 0.2, 0, y + fh * 1.1);
        grad.addColorStop(0, '#5a5a5a');
        grad.addColorStop(1, '#e0e0e0');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(x, y + fh * 0.3, fw * 0.55, fh * 0.85, 0, 0, Math.PI);
        ctx.lineTo(x - fw * 0.55, y - fh * 0.2);
        ctx.lineTo(x + fw * 0.55, y - fh * 0.2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x, y - fh * 0.1);
        ctx.lineTo(x, y + fh * 1.05);
        ctx.stroke();
      }
    }
  }, false);

/** Basket weave for straw hats: colour (srgb) and bump (linear) share the drawing. */
function drawWeave(ctx: CanvasRenderingContext2D, w: number, h: number, colour: boolean) {
  const n = 16;
  const cell = w / n;
  const shade = fbm(8, 2, 61);
  pixels(ctx, w, h, (u, v, x, y) => {
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    const horizontal = (cx + cy) % 2 === 0;
    const t = horizontal ? (y % cell) / cell : (x % cell) / cell;
    const along = horizontal ? (x % cell) / cell : (y % cell) / cell;
    const strand = Math.sin(t * Math.PI * 3) ** 2;
    const edge = Math.sin(along * Math.PI) ** 0.4;
    const value = 0.35 + 0.65 * strand * edge;
    if (!colour) return grey(value * 255);
    const tone = 0.82 + shade(u, v) * 0.25 + hash(cx, cy, 62) * 0.08;
    return grey(255 * Math.min(1, (0.62 + value * 0.38) * tone));
  });
}
const weaveMap = () => canvasTex('fig-weave', 256, 256, (ctx, w, h) => drawWeave(ctx, w, h, true), true);
const weaveBump = () => canvasTex('fig-weave-b', 256, 256, (ctx, w, h) => drawWeave(ctx, w, h, false), false);

/** Canvas texture with a ribbed or pleated relief: stripes along U. */
const ribs = (count: number) =>
  canvasTex(`fig-ribs-${count}`, 256, 32, (ctx, w, h) => {
    pixels(ctx, w, h, (u) => grey(128 + Math.cos(u * Math.PI * 2 * count) * 110));
  }, false);

const mix = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, Math.max(0, Math.min(1, t)));
const rgb = (c: THREE.Color): [number, number, number] => {
  const s = c.clone().convertLinearToSRGB();
  return [s.r * 255, s.g * 255, s.b * 255];
};

/** Domain-warped marble swirl between two colours (bowling-ball resin, pearloid celluloid). */
export function marble(a: string, b: string, pearl = false) {
  return canvasTex(`fig-marble-${a}-${b}-${pearl}`, 256, 256, (ctx, w, h) => {
    const ca = new THREE.Color(a);
    const cb = new THREE.Color(b);
    const warp1 = fbm(3, 4, 71);
    const warp2 = fbm(3, 4, 72);
    const base = fbm(2, 5, 73);
    const fleck = fbm(32, 2, 74);
    pixels(ctx, w, h, (u, v) => {
      const wu = u + (warp1(u, v) - 0.5) * 0.9;
      const wv = v + (warp2(u, v) - 0.5) * 0.9;
      const s = base(wu, wv);
      const band = Math.abs(Math.sin(s * Math.PI * (pearl ? 9 : 5)));
      let t = pearl ? band ** 3 * 0.55 : Math.pow(1 - band, 6) * 0.9;
      t += (fleck(u, v) - 0.5) * (pearl ? 0.25 : 0.08);
      return rgb(mix(ca, cb, t));
    });
  }, true);
}

/** Printed label for the ice-cream tub (wraps once around the cup). */
export function tubLabel(main: string) {
  return canvasTex(`fig-tub-${main}`, 1024, 128, (ctx, w, h) => {
    ctx.fillStyle = main;
    ctx.fillRect(0, 0, w, h);
    const shade = ctx.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, 'rgba(255,255,255,0.18)');
    shade.addColorStop(1, 'rgba(0,0,0,0.12)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#FFF6E6';
    ctx.fillRect(0, 8, w, 6);
    ctx.fillRect(0, h - 14, w, 6);
    for (const cx of [w * 0.25, w * 0.75]) {
      ctx.save();
      ctx.translate(cx, h * 0.56);
      ctx.fillStyle = '#FFF6E6';
      ctx.beginPath();
      ctx.ellipse(0, 0, 150, 40, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#7B3B1E';
      ctx.stroke();
      ctx.fillStyle = '#7B3B1E';
      ctx.font = 'italic 900 44px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Sorvete', 0, -2);
      ctx.font = '700 15px Arial, sans-serif';
      ctx.fillText('SABOR CREME  ·  2 L', 0, 27);
      ctx.restore();
    }
  }, true);
}

/** Cassette label: ruled paper, side letter, a hand-written title and the tape window. */
export function cassetteLabel(stripe: string, paper: string) {
  return canvasTex(`fig-k7-${stripe}-${paper}`, 512, 216, (ctx, w, h) => {
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = stripe;
    ctx.fillRect(0, h * 0.62, w, h * 0.1);
    ctx.strokeStyle = 'rgba(70,90,140,0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(60, 40 + i * 28);
      ctx.lineTo(w - 24, 40 + i * 28);
      ctx.stroke();
    }
    ctx.fillStyle = '#2B2733';
    ctx.font = '900 54px Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('A', 14, 54);
    ctx.fillStyle = '#C0392B';
    ctx.font = 'italic 700 30px "Comic Sans MS", "Marker Felt", cursive';
    ctx.fillText('Mixtape 87', 120, 50);
    // Window with the brown tape spools.
    const wx = w * 0.22;
    const wy = h * 0.76;
    const ww = w * 0.56;
    const wh = h * 0.2;
    ctx.fillStyle = '#25202A';
    ctx.beginPath();
    ctx.roundRect(wx, wy, ww, wh, 10);
    ctx.fill();
    ctx.fillStyle = '#5A3420';
    for (const cx of [wx + ww * 0.12, wx + ww * 0.88]) {
      ctx.beginPath();
      ctx.arc(cx, wy + wh / 2, wh * 0.75, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(wx + 8, wy + 4, ww - 16, 4);
  }, true);
}

/** Stripes or dots printed on a clown hat. */
export function polka(bg: string, dot: string) {
  return canvasTex(`fig-polka-${bg}-${dot}`, 128, 128, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = dot;
    for (const [x, y] of [[0.25, 0.25], [0.75, 0.75], [0.75, 0.25], [0.25, 0.75]]) {
      if ((x === 0.75) === (y === 0.75)) {
        ctx.beginPath();
        ctx.arc(x * w, y * h, w * 0.11, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, true);
}

/** Growth bands for the snail shell, along U (the spiral). */
export function shellBands(a: string, b: string) {
  return canvasTex(`fig-shell-${a}-${b}`, 512, 64, (ctx, w, h) => {
    const ca = new THREE.Color(a);
    const cb = new THREE.Color(b);
    const n = fbm(8, 3, 81);
    pixels(ctx, w, h, (u, v) => {
      const band = Math.sin(u * Math.PI * 2 * 7 + n(u, v) * 2) * 0.5 + 0.5;
      const growth = Math.sin(u * Math.PI * 2 * 60) * 0.5 + 0.5;
      return rgb(mix(ca, cb, band ** 4 * 0.85).multiplyScalar(0.92 + growth * 0.08));
    });
  }, true);
}

/** Wire basket: a grid of round wires with transparent holes (alpha map). */
export function wireGrid() {
  return canvasTex('fig-wire', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    const step = w / 8;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 7;
    for (let i = 0; i <= 8; i++) {
      ctx.beginPath();
      ctx.moveTo(i * step, 0);
      ctx.lineTo(i * step, h);
      ctx.moveTo(0, i * step);
      ctx.lineTo(w, i * step);
      ctx.stroke();
    }
  }, false);
}

/** Dirt and scuffs that gather near the bottom of a lathe (V = 0 at the base). */
const grime = () =>
  canvasTex('fig-grime', 256, 256, (ctx, w, h) => {
    const n = fbm(6, 4, 91);
    const scratch = fbm(48, 2, 92);
    pixels(ctx, w, h, (u, v) => {
      const fromBottom = 1 - v;
      const dirt = Math.max(0, 1 - fromBottom * 4) * 0.35 + (n(u, v) - 0.5) * 0.16;
      return grey(255 * (1 - dirt) - (scratch(u, v) > 0.72 ? 18 : 0));
    });
  }, true);

/** Wood grain along V, for little spoons and sticks. */
const woodGrain = () =>
  canvasTex('fig-wood', 128, 256, (ctx, w, h) => {
    const n = fbm(4, 4, 101);
    pixels(ctx, w, h, (u, v) => {
      const ring = Math.sin((u * 14 + n(u, v) * 3) * Math.PI) * 0.5 + 0.5;
      return rgb(new THREE.Color('#E6C89A').lerp(new THREE.Color('#B98B57'), ring ** 3 * 0.7));
    });
  }, true);

// ---------------------------------------------------------------------------------------------
// Finishes
// ---------------------------------------------------------------------------------------------

export type Finish =
  | 'vinyl' // moulded toy plastic, satin with a clear coat
  | 'gloss' // lacquer / resin, very glossy
  | 'rubber' // soft matte rubber
  | 'paper' // printed cardboard, matte
  | 'steel' // brushed stainless steel
  | 'chrome' // polished metal
  | 'enamel' // painted metal, glossy with orange peel
  | 'fur'
  | 'feather'
  | 'straw'
  | 'fabric'
  | 'wax' // soap
  | 'reflective' // traffic-cone bands
  | 'slime' // wet snail skin
  | 'wood';

export interface FinishOptions {
  /** Texture repeat across the UVs (default 1). */
  repeat?: number;
  roughness?: number;
  map?: THREE.Texture;
  /** Adds a dirt gradient (lathe UVs). */
  grime?: boolean;
  /** Adds ribs along U. */
  ribs?: number;
  transparent?: boolean;
  alphaMap?: THREE.Texture;
  side?: THREE.Side;
  emissive?: string;
  emissiveIntensity?: number;
}

const materials = new Map<string, THREE.Material>();

/**
 * A cached material for a toy part. Colour variation, roughness variation and a fitting bump come
 * from shared procedural textures.
 */
export function finish(kind: Finish, color: string, opts: FinishOptions = {}): THREE.MeshPhysicalMaterial {
  const key = `${kind}|${color}|${opts.repeat ?? 1}|${opts.roughness ?? ''}|${opts.map?.uuid ?? ''}|${opts.grime ?? ''}|${opts.ribs ?? ''}|${opts.transparent ?? ''}|${opts.alphaMap?.uuid ?? ''}|${opts.side ?? ''}|${opts.emissive ?? ''}`;
  const hit = materials.get(key);
  if (hit) return hit as THREE.MeshPhysicalMaterial;
  const r = opts.repeat ?? 1;
  const tile = (t: THREE.Texture, k = 1) => repeated(t, r * k, r * k);
  const m = new THREE.MeshPhysicalMaterial({ color });
  m.map = opts.map ?? tile(mottle());
  if (opts.grime) m.map = tile(grime());
  m.roughnessMap = tile(roughVar());
  m.bumpMap = tile(grain(), 2);
  m.bumpScale = 0.3;
  switch (kind) {
    case 'vinyl':
      Object.assign(m, { roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.28, sheen: 0.15, sheenRoughness: 0.5 });
      break;
    case 'gloss':
      Object.assign(m, { roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.04 });
      m.bumpScale = 0.08;
      break;
    case 'rubber':
      Object.assign(m, { roughness: 0.72, clearcoat: 0.08, clearcoatRoughness: 0.6, sheen: 0.35, sheenRoughness: 0.7 });
      m.bumpMap = tile(pores(), 2);
      m.bumpScale = 0.6;
      break;
    case 'paper':
      Object.assign(m, { roughness: 0.78, clearcoat: 0.15, clearcoatRoughness: 0.5 });
      break;
    case 'steel':
      Object.assign(m, { metalness: 1, roughness: 0.26, anisotropy: 0.45, clearcoat: 0 });
      m.roughnessMap = tile(brushed());
      m.bumpMap = tile(brushed());
      m.bumpScale = 0.08;
      m.map = tile(mottle());
      break;
    case 'chrome':
      Object.assign(m, { metalness: 1, roughness: 0.14 });
      m.bumpScale = 0.05;
      break;
    case 'enamel':
      Object.assign(m, { metalness: 0.15, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 });
      m.clearcoatNormalScale = new THREE.Vector2(0.3, 0.3);
      m.bumpScale = 0.18;
      break;
    case 'fur':
      Object.assign(m, { roughness: 0.82, sheen: 0.8, sheenRoughness: 0.45, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.45) });
      m.bumpMap = tile(furBump(), 2);
      m.bumpScale = 1.1;
      break;
    case 'feather':
      Object.assign(m, { roughness: 0.58, sheen: 0.5, sheenRoughness: 0.35, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.5), clearcoat: 0.1 });
      m.bumpMap = tile(featherBump(), 2);
      m.bumpScale = 0.55;
      break;
    case 'straw':
      Object.assign(m, { roughness: 0.85, sheen: 0.4, sheenRoughness: 0.6, sheenColor: new THREE.Color('#fff4cc') });
      m.map = tile(weaveMap(), 2);
      m.bumpMap = tile(weaveBump(), 2);
      m.bumpScale = 1.6;
      break;
    case 'fabric':
      Object.assign(m, { roughness: 0.9, sheen: 0.7, sheenRoughness: 0.5, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.4) });
      m.bumpMap = tile(weaveBump(), 4);
      m.bumpScale = 0.7;
      break;
    case 'wax':
      Object.assign(m, { roughness: 0.38, clearcoat: 0.35, clearcoatRoughness: 0.35, sheen: 0.9, sheenRoughness: 0.35, sheenColor: new THREE.Color('#ffffff') });
      m.bumpScale = 0.12;
      break;
    case 'reflective':
      Object.assign(m, { roughness: 0.22, metalness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.1 });
      m.bumpMap = tile(prisms(), 6);
      m.bumpScale = 0.35;
      break;
    case 'slime':
      Object.assign(m, { roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.03, sheen: 0.4, sheenRoughness: 0.3, sheenColor: new THREE.Color('#ffffff') });
      m.bumpMap = tile(pores(), 1.5);
      m.bumpScale = 0.9;
      break;
    case 'wood':
      Object.assign(m, { roughness: 0.62, clearcoat: 0.2, clearcoatRoughness: 0.4 });
      m.map = tile(woodGrain());
      break;
  }
  if (opts.roughness !== undefined) m.roughness = opts.roughness;
  if (opts.ribs) {
    m.bumpMap = repeated(ribs(opts.ribs), 1, 1);
    m.bumpScale = 1.2;
  }
  if (opts.transparent) m.transparent = true;
  if (opts.alphaMap) {
    m.alphaMap = repeated(opts.alphaMap, r, r);
    m.alphaTest = 0.5;
  }
  if (opts.side !== undefined) m.side = opts.side;
  if (opts.emissive) {
    m.emissive = new THREE.Color(opts.emissive);
    m.emissiveIntensity = opts.emissiveIntensity ?? 1;
  }
  materials.set(key, m);
  return m;
}

// ---------------------------------------------------------------------------------------------
// Googly eyes
// ---------------------------------------------------------------------------------------------

const eyeGeo = new THREE.SphereGeometry(1, 32, 20);
const pupilGeo = new THREE.SphereGeometry(1, 24, 14);

/** Googly eyes: a glossy off-white dome with a glossy black pupil, looking along +Z. */
export function eyes(y: number, z: number, size = 0.05, gap = 0.075) {
  const g = new THREE.Group();
  const white = finish('gloss', '#FBFAF6');
  const black = finish('gloss', '#121018');
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, white);
    eye.scale.set(size, size, size * 0.55);
    eye.position.set(s * gap, y, z);
    const pupil = new THREE.Mesh(pupilGeo, black);
    pupil.scale.set(size * 0.5, size * 0.5, size * 0.25);
    pupil.position.set(s * gap + s * size * 0.12, y - size * 0.15, z + size * 0.42);
    g.add(eye, pupil);
  }
  return g;
}
