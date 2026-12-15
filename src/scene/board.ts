import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { SpecialKind, TrackDef, TrackNode } from '../game';
import { TILE_SIZE, TILE_TOP, tileTop } from './layout';
import { checkerTexture, plastic } from './materials';

/**
 * A printed game board on a table: a dark board with the title in the middle, and one glossy square
 * tile per space in a repeating run of bright colours. Kept deliberately plain so the pieces and their
 * powers are what draws the eye.
 */

export const SPACE_COLORS = ['#F06BAE', '#FFC23D', '#34B86A', '#4596F0', '#EE4B3F'];
const BOARD_COLOR = '#1D1F33';
const FONT = '"Bricolage Grotesque Variable", system-ui, sans-serif';

export interface BoardPieces {
  root: THREE.Group;
  /** Tile meshes by space id (for picking). */
  tiles: Map<string, THREE.Mesh>;
  /** Top material of each tile (for highlighting). */
  tileTops: Map<string, THREE.MeshStandardMaterial>;
  /** Free spot in the middle of the board for the die. */
  dieSpot: THREE.Vector3;
}

/** `scale` shrinks the real canvas while the drawing keeps its own coordinates. */
function canvas(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, scale = 1) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  const ctx = c.getContext('2d')!;
  ctx.scale(scale, scale);
  draw(ctx);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Same spot on the board: the spaces of a second lap share the tiles of the first. */
export function spotKey(node: TrackNode) {
  return `${node.pos.x.toFixed(2)},${node.pos.z.toFixed(2)}`;
}

const SPECIAL_LOOK: Record<SpecialKind, { color: string; big: string; small: string }> = {
  boost: { color: '#1FBF75', big: '+2', small: 'Embalo' },
  banana: { color: '#FFD23F', big: '−2', small: 'Banana' },
  again: { color: '#8E5CF7', big: '↻', small: 'De novo' },
};

/** A special space: a white ring, a big sign and its name underneath. */
function specialLabel(kind: SpecialKind) {
  const look = SPECIAL_LOOK[kind];
  return canvas(256, 256, (ctx) => {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 10;
    ctx.setLineDash([22, 14]);
    ctx.beginPath();
    ctx.roundRect(18, 18, 220, 220, 30);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const [text, size, y] of [[look.big, 120, 112], [look.small, 40, 196]] as const) {
      ctx.font = `800 ${size}px ${FONT}`;
      ctx.lineWidth = size * 0.16;
      ctx.strokeStyle = 'rgba(20,22,40,0.85)';
      ctx.strokeText(text, 128, y);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, 128, y);
    }
  });
}

/** Text printed on a tile: a number or a word, white with a dark outline. */
function tileLabel(text: string, size: number) {
  return canvas(256, 256, (ctx) => {
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = size * 0.16;
    ctx.strokeStyle = 'rgba(20,22,40,0.85)';
    ctx.strokeText(text, 128, 136);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, 128, 136);
  });
}

export function buildBoard(track: TrackDef): BoardPieces {
  const root = new THREE.Group();
  const tiles = new Map<string, THREE.Mesh>();
  const tileTops = new Map<string, THREE.MeshStandardMaterial>();

  const xs = track.nodes.map((n) => n.pos.x);
  const zs = track.nodes.map((n) => n.pos.z);
  const pad = TILE_SIZE / 2 + 0.45;
  const minX = Math.min(...xs) - pad;
  const maxX = Math.max(...xs) + pad;
  const minZ = Math.min(...zs) - pad;
  const maxZ = Math.max(...zs) + pad;
  const w = maxX - minX;
  const d = maxZ - minZ;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;

  // ---- the board itself: a thick rounded slab with a printed top
  const slab = new THREE.Mesh(new RoundedBoxGeometry(w, 0.24, d, 4, 0.2), plastic(BOARD_COLOR, { roughness: 0.6 }));
  slab.position.set(cx, -0.12, cz);
  slab.receiveShadow = true;
  slab.castShadow = true;
  root.add(slab);

  // Inner panel: the open middle, between the second and second-to-last columns of the inner rows.
  const inner = track.nodes.filter((n) => n.pos.z > Math.min(...zs) + 0.1 && n.pos.z < Math.max(...zs) - 0.1);
  const panelMinX = Math.min(...xs) + TILE_SIZE / 2 + 0.35;
  const panelMaxX = Math.max(...inner.map((n) => n.pos.x)) - TILE_SIZE / 2 - 0.35;
  const panelMinZ = Math.min(...zs) + TILE_SIZE / 2 + 0.3;
  const panelMaxZ = Math.max(...zs) - TILE_SIZE / 2 - 0.3;
  const dieSpot = new THREE.Vector3(panelMaxX - 1.3, 0, (panelMinZ + panelMaxZ) / 2);

  // The printed top is the biggest image in the game; phones get half of it (still sharp on a small screen).
  // Drawn in 4096-wide coordinates either way.
  const printScale = matchMedia('(pointer: coarse)').matches ? 0.5 : 1;
  const W = 4096;
  const H = Math.round((W * d) / w);
  const u = (x: number) => ((x - minX) / w) * W;
  const v = (z: number) => ((z - minZ) / d) * H;
  const print = canvas(W, H, (ctx) => {
    ctx.fillStyle = BOARD_COLOR;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#F4F1EA';
    ctx.lineWidth = 10;
    const ring = 0.22;
    ctx.beginPath();
    ctx.roundRect(u(minX + ring), v(minZ + ring), u(maxX - ring) - u(minX + ring), v(maxZ - ring) - v(minZ + ring), 90);
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(u(panelMinX), v(panelMinZ), u(panelMaxX) - u(panelMinX), v(panelMaxZ) - v(panelMinZ), 40);
    ctx.stroke();

    // Title: chunky white letters with a two-colour offset shadow.
    const titleCx = u((panelMinX + dieSpot.x - 1.0) / 2);
    const titleCy = v((panelMinZ + panelMaxZ) / 2);
    const maxWidth = u(dieSpot.x - 1.1) - u(panelMinX + 0.3);
    let size = 360;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    do {
      ctx.font = `800 ${size}px ${FONT}`;
      size -= 10;
    } while (ctx.measureText('Desgovernados').width > maxWidth && size > 60);
    ctx.lineJoin = 'round';
    for (const [dx, dy, color] of [[22, 22, SPACE_COLORS[3]], [11, 11, SPACE_COLORS[0]]] as const) {
      ctx.fillStyle = color;
      ctx.fillText('Desgovernados', titleCx + dx, titleCy + dy);
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('Desgovernados', titleCx, titleCy);

    // A few confetti marks around the title.
    const marks: [number, number, number][] = [
      [0.04, 0.2, 0], [0.12, 0.85, 1], [0.3, 0.12, 2], [0.55, 0.9, 3], [0.68, 0.15, 4], [0.86, 0.8, 0], [0.95, 0.25, 2],
    ];
    for (const [fx, fy, c] of marks) {
      const x = u(panelMinX) + fx * (u(panelMaxX) - u(panelMinX));
      const y = v(panelMinZ) + fy * (v(panelMaxZ) - v(panelMinZ));
      ctx.fillStyle = SPACE_COLORS[c];
      ctx.beginPath();
      if (c % 2 === 0) ctx.arc(x, y, 16, 0, Math.PI * 2);
      else ctx.roundRect(x - 14, y - 14, 28, 28, 6);
      ctx.fill();
    }
  }, printScale);
  const top = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: print, roughness: 0.55 }),
  );
  top.position.set(cx, 0.001, cz);
  top.receiveShadow = true;
  root.add(top);

  // ---- tiles
  const tileGeo = new RoundedBoxGeometry(TILE_SIZE, TILE_TOP, TILE_SIZE, 3, 0.05);
  const decalGeo = new THREE.PlaneGeometry(TILE_SIZE * 0.92, TILE_SIZE * 0.92).rotateX(-Math.PI / 2);
  // One tile per spot: on two-lap boards both laps share it, and the most telling space wins.
  const spots = new Map<string, { k: number; nodes: TrackNode[] }>();
  track.nodes.forEach((node, k) => {
    const key = spotKey(node);
    const spot = spots.get(key);
    if (spot) spot.nodes.push(node);
    else spots.set(key, { k, nodes: [node] });
  });
  const rank = (n: TrackNode) => (n.kind === 'finish' ? 3 : n.kind === 'start' ? 2 : n.special ? 1 : 0);
  for (const { k, nodes } of spots.values()) {
    const node = nodes.reduce((a, b) => (rank(b) > rank(a) ? b : a));
    let color = SPACE_COLORS[(k - 1 + SPACE_COLORS.length) % SPACE_COLORS.length];
    let decal: THREE.Texture | null = null;
    if (node.special) {
      color = SPECIAL_LOOK[node.special].color;
      decal = specialLabel(node.special);
    } else if (node.kind === 'start') {
      color = '#4596F0';
      decal = tileLabel('Largada', 62);
    } else if (node.kind === 'finish') {
      color = '#ffffff';
      const tex = checkerTexture().clone();
      tex.repeat.set(1, 1);
      tex.needsUpdate = true;
      decal = tex;
    } else if (k % 5 === 0) {
      decal = tileLabel(String(k), 150);
    }
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.38 });
    const tile = new THREE.Mesh(tileGeo, mat);
    const p = tileTop(track, node);
    tile.position.set(p.x, TILE_TOP / 2, p.z);
    tile.castShadow = true;
    tile.receiveShadow = true;
    tile.userData.nodeId = node.id;
    root.add(tile);
    for (const n of nodes) {
      tiles.set(n.id, tile);
      tileTops.set(n.id, mat);
    }
    if (decal) {
      const label = new THREE.Mesh(
        decalGeo,
        new THREE.MeshStandardMaterial({ map: decal, transparent: node.kind !== 'finish', roughness: 0.4 }),
      );
      label.position.set(p.x, TILE_TOP + 0.002, p.z);
      label.receiveShadow = true;
      root.add(label);
    }
  }

  // ---- a trophy on the empty corner next to the finish
  const finish = track.nodes.find((n) => n.kind === 'finish')!;
  const nearFinish = new THREE.Vector3(finish.pos.x, 0, finish.pos.z - 1.3);
  if (!track.nodes.some((n) => Math.hypot(n.pos.x - nearFinish.x, n.pos.z - nearFinish.z) < 0.5)) root.add(trophy(nearFinish));

  return { root, tiles, tileTops, dieSpot };
}

function trophy(at: THREE.Vector3) {
  const g = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: '#F2C14E', metalness: 1, roughness: 0.22 });
  const cup = new THREE.Mesh(
    new THREE.LatheGeometry(
      [[0, 0.32], [0.08, 0.32], [0.06, 0.42], [0.2, 0.52], [0.26, 0.78], [0.24, 0.8], [0.19, 0.56], [0, 0.5]].map(
        ([x, y]) => new THREE.Vector2(x, y),
      ),
      40,
    ),
    gold,
  );
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.07, 0.2, 20), gold);
  stem.position.y = 0.24;
  const base = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.14, 0.36, 3, 0.03), plastic('#2B2F45'));
  base.position.y = 0.07;
  for (const s of [-1, 1]) {
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.022, 10, 24, Math.PI * 1.2), gold);
    handle.position.set(s * 0.25, 0.66, 0);
    handle.rotation.z = s > 0 ? -Math.PI * 0.6 : Math.PI * 1.6;
    g.add(handle);
  }
  g.add(cup, stem, base);
  g.traverse((c) => ((c as THREE.Mesh).castShadow = true));
  g.position.copy(at);
  g.scale.setScalar(1.3);
  return g;
}
