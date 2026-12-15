import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { tableTextures } from './materials';
import { seeded } from './layout';

/** Tabletop size (x along the board, z across it) and thickness. */
const TABLE_W = 36;
const TABLE_D = 20;
const TABLE_T = 1.1;
/** The floor sits this far below the board's top surface. */
export const FLOOR_Y = -26;
/** Room walls: inner faces only, so a wall between the camera and the table simply disappears. */
const ROOM = { minX: -58, maxX: 58, minZ: -40, maxZ: 62, height: 70 };

/** Bakes a flat colour into a geometry so several props can share one vertex-coloured material. */
function tint(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(data, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(data, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}

function canvas(size: number, w = size) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = size;
  return { c, ctx: c.getContext('2d')! };
}

function tex(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Woven rug: warm border bands around a field of small diamonds. */
function rugTexture() {
  const { c, ctx } = canvas(512, 1024);
  const rand = seeded('rug');
  ctx.fillStyle = '#8E3B2E';
  ctx.fillRect(0, 0, 1024, 512);
  const bands: [number, string][] = [
    [0, '#5A2620'],
    [26, '#D9A55A'],
    [38, '#5A2620'],
    [60, '#2F4A5E'],
    [96, '#D9A55A'],
    [104, '#8E3B2E'],
  ];
  for (const [inset, color] of bands) {
    ctx.fillStyle = color;
    ctx.fillRect(inset, inset, 1024 - inset * 2, 512 - inset * 2);
  }
  // Field of diamonds.
  for (let y = 130; y < 512 - 130; y += 34) {
    for (let x = 130; x < 1024 - 130; x += 34) {
      const alt = ((x + y) / 34) % 2 === 0;
      ctx.fillStyle = alt ? '#E2B868' : '#3B5A6E';
      ctx.beginPath();
      ctx.moveTo(x + 17, y + 4);
      ctx.lineTo(x + 30, y + 17);
      ctx.lineTo(x + 17, y + 30);
      ctx.lineTo(x + 4, y + 17);
      ctx.fill();
    }
  }
  // Wool fuzz.
  const img = ctx.getImageData(0, 0, 1024, 512);
  for (let i = 0; i < img.data.length; i += 4) {
    const k = 0.86 + rand() * 0.2;
    img.data[i] *= k;
    img.data[i + 1] *= k;
    img.data[i + 2] *= k;
  }
  ctx.putImageData(img, 0, 0);
  return tex(c);
}

/** Wall: painted wainscot panels below a chair rail, striped wallpaper above. v=0 is the floor. */
function wallTexture() {
  const { c, ctx } = canvas(1024, 512);
  const rail = 1024 * (1 - 0.36);
  // Wallpaper.
  ctx.fillStyle = '#C9A27A';
  ctx.fillRect(0, 0, 512, rail);
  for (let x = 0; x < 512; x += 64) {
    ctx.fillStyle = '#BC936C';
    ctx.fillRect(x + 6, 0, 22, rail);
    ctx.fillStyle = 'rgba(255,240,215,0.18)';
    ctx.fillRect(x + 40, 0, 4, rail);
  }
  // Small sprigs between the stripes.
  ctx.fillStyle = 'rgba(120,70,50,0.35)';
  for (let y = 30; y < rail - 20; y += 70) {
    for (let x = 0; x < 512; x += 64) {
      const ox = x + 34 + ((y / 70) % 2) * 0;
      ctx.beginPath();
      ctx.ellipse(ox, y, 3, 6, 0.5, 0, Math.PI * 2);
      ctx.ellipse(ox + 5, y + 6, 3, 6, -0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Chair rail and wainscot.
  ctx.fillStyle = '#5B3A2A';
  ctx.fillRect(0, rail - 10, 512, 22);
  ctx.fillStyle = '#7A5038';
  ctx.fillRect(0, rail + 12, 512, 1024 - rail);
  ctx.strokeStyle = '#5E3C2B';
  ctx.lineWidth = 8;
  for (let x = 0; x < 512; x += 128) ctx.strokeRect(x + 18, rail + 50, 92, 1024 - rail - 120);
  ctx.strokeStyle = 'rgba(255,220,180,0.18)';
  ctx.lineWidth = 3;
  for (let x = 0; x < 512; x += 128) ctx.strokeRect(x + 24, rail + 56, 80, 1024 - rail - 132);
  // Skirting board.
  ctx.fillStyle = '#3F281D';
  ctx.fillRect(0, 1024 - 46, 512, 46);
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** Soft dark blob, used as a contact shadow where nothing else casts one. */
function blobTexture() {
  const { c, ctx } = canvas(256);
  const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 128);
  g.addColorStop(0, 'rgba(0,0,0,0.75)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.4)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return tex(c, false);
}

/** Window light: a bright warm sky with soft muntin shadows baked in. */
function windowTexture() {
  const { c, ctx } = canvas(512, 384);
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#FFE9C4');
  g.addColorStop(0.6, '#FFD49A');
  g.addColorStop(1, '#F4B676');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 384, 512);
  // Soft sunlit haze where the sun sits, top left.
  const sun = ctx.createRadialGradient(90, 120, 0, 90, 120, 260);
  sun.addColorStop(0, 'rgba(255,250,235,0.9)');
  sun.addColorStop(1, 'rgba(255,250,235,0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, 384, 512);
  // Distant rooftops along the bottom.
  ctx.fillStyle = 'rgba(196,128,92,0.55)';
  ctx.beginPath();
  ctx.moveTo(0, 512);
  for (const [x, y] of [[0, 430], [70, 410], [70, 440], [150, 400], [220, 440], [220, 420], [300, 395], [384, 430]]) ctx.lineTo(x, y);
  ctx.lineTo(384, 512);
  ctx.fill();
  return tex(c);
}

/** One wall as an inward-facing plane; u counts world units / 16 so the wallpaper keeps its scale. */
function wallPlane(length: number, height: number, x: number, z: number, rotY: number) {
  const g = new THREE.PlaneGeometry(length, height);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * length) / 16);
  g.rotateY(rotY);
  g.translate(x, FLOOR_Y + height / 2, z);
  return g;
}

const DIE = 1.3;

/** A die with real pips: opposite faces add up to seven. */
function spareDie(body: string, pip: string) {
  const h = DIE / 2;
  const o = DIE * 0.25;
  const layouts: Record<number, [number, number][]> = {
    1: [[0, 0]],
    2: [[-o, -o], [o, o]],
    3: [[-o, -o], [0, 0], [o, o]],
    4: [[-o, -o], [-o, o], [o, -o], [o, o]],
    5: [[-o, -o], [-o, o], [0, 0], [o, -o], [o, o]],
    6: [[-o, -o], [-o, 0], [-o, o], [o, -o], [o, 0], [o, o]],
  };
  // Each face: the value and the rotation that turns +Z towards it.
  const faces: [number, THREE.Euler][] = [
    [1, new THREE.Euler(-Math.PI / 2, 0, 0)], // top
    [6, new THREE.Euler(Math.PI / 2, 0, 0)], // bottom
    [2, new THREE.Euler(0, 0, 0)], // front
    [5, new THREE.Euler(0, Math.PI, 0)], // back
    [3, new THREE.Euler(0, Math.PI / 2, 0)], // right
    [4, new THREE.Euler(0, -Math.PI / 2, 0)], // left
  ];
  const parts = [tint(new RoundedBoxGeometry(DIE, DIE, DIE, 3, DIE * 0.17), body)];
  for (const [value, turn] of faces) {
    for (const [x, y] of layouts[value]) {
      const dot = new THREE.CircleGeometry(DIE * 0.085, 14).translate(x, y, h + 0.004);
      dot.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(turn));
      parts.push(tint(dot, pip));
    }
  }
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}

/** A mug, a stack of cards and a pencil: all baked into one vertex-coloured mesh. */
function tableProps(top: number) {
  const parts: THREE.BufferGeometry[] = [];
  const at = (g: THREE.BufferGeometry, x: number, y: number, z: number, rotY = 0) => {
    g.rotateY(rotY);
    g.translate(x, y, z);
    parts.push(g);
  };

  // Mug, back right.
  const mugProfile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(1.25, 0),
    new THREE.Vector2(1.35, 0.15),
    new THREE.Vector2(1.38, 2.9),
    new THREE.Vector2(1.24, 2.95),
    new THREE.Vector2(1.2, 2.2),
    new THREE.Vector2(0, 2.2),
  ];
  const mug = mergeGeometries([
    tint(new THREE.LatheGeometry(mugProfile, 28), '#E9DCC6'),
    tint(new THREE.CylinderGeometry(1.39, 1.39, 0.5, 28, 1, true).translate(0, 1.5, 0), '#C2412F'),
    tint(new THREE.TorusGeometry(0.72, 0.2, 10, 20, Math.PI * 1.1).rotateZ(-Math.PI * 0.55).translate(1.35, 1.5, 0), '#E9DCC6'),
    tint(new THREE.CircleGeometry(1.2, 24).rotateX(-Math.PI / 2).translate(0, 2.62, 0), '#4A2A18'),
  ]);
  mug.scale(0.8, 0.8, 0.8);
  at(mug, 15.6, top, -7.4, 0.5);

  // Stack of cards, front left, a little messy.
  const rand = seeded('cards');
  for (let i = 0; i < 9; i++) {
    const card = new RoundedBoxGeometry(2.3, 0.07, 3.3, 1, 0.05);
    at(tint(card, i === 8 ? '#2E6FB5' : i % 2 ? '#F3EBDD' : '#E7DCC8'), -14.8 + (rand() - 0.5) * 0.12, top + 0.04 + i * 0.075, 6.2, 0.15 + (rand() - 0.5) * 0.12);
  }
  at(tint(new RoundedBoxGeometry(2.3, 0.07, 3.3, 1, 0.05), '#2E6FB5'), -12.2, top + 0.04, 7.2, -0.35);

  // Pencil, lying at an angle near the cards.
  const pencil: THREE.BufferGeometry[] = [];
  pencil.push(tint(new THREE.CylinderGeometry(0.17, 0.17, 5.2, 6).rotateZ(Math.PI / 2), '#F2B632'));
  pencil.push(tint(new THREE.ConeGeometry(0.17, 0.6, 6).rotateZ(Math.PI / 2).translate(-2.9, 0, 0), '#E8C9A0'));
  pencil.push(tint(new THREE.ConeGeometry(0.06, 0.18, 6).rotateZ(Math.PI / 2).translate(-3.11, 0, 0), '#2B2B2B'));
  pencil.push(tint(new THREE.CylinderGeometry(0.18, 0.18, 0.3, 8).rotateZ(Math.PI / 2).translate(2.75, 0, 0), '#B9B9B9'));
  pencil.push(tint(new THREE.CylinderGeometry(0.17, 0.17, 0.4, 8).rotateZ(Math.PI / 2).translate(3.1, 0, 0), '#E58A9A'));
  at(mergeGeometries(pencil), -12.4, top + 0.17, -6.6, -0.4);

  // Two spare dice by the mug, one tipped onto another face.
  const white = spareDie('#F4F0E6', '#1E1E24');
  at(white, 12.7, top + DIE / 2, -8.6, 0.4);
  const red = spareDie('#D8443A', '#FBF6EC');
  red.rotateX(Math.PI / 2);
  at(red, 12.3, top + DIE / 2, -5.9, -0.3);

  const mesh = new THREE.Mesh(
    mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g))),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 }),
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Room furniture away from the table: a bookshelf on the back wall and a potted plant. */
function furniture() {
  const parts: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, color: string, x: number, y: number, z: number, ry = 0) => {
    const g = tint(new THREE.BoxGeometry(w, h, d), color);
    g.rotateY(ry);
    g.translate(x, y, z);
    parts.push(g);
  };
  const rand = seeded('books');

  // Bookshelf against the back wall, right of the window.
  const sx = 30;
  const sz = ROOM.minZ + 4.5;
  box(22, 1.2, 8.5, '#5B3826', sx, FLOOR_Y + 0.6, sz);
  for (const y of [9, 19, 29]) box(22, 1, 8.5, '#6E4630', sx, FLOOR_Y + y, sz);
  box(22, 1.2, 8.5, '#5B3826', sx, FLOOR_Y + 39, sz);
  box(1.2, 39.6, 8.5, '#5B3826', sx - 10.4, FLOOR_Y + 19.8, sz);
  box(1.2, 39.6, 8.5, '#5B3826', sx + 10.4, FLOOR_Y + 19.8, sz);
  box(22, 39.6, 0.6, '#3E2619', sx, FLOOR_Y + 19.8, sz - 4);
  const bookColors = ['#A63D33', '#2F5C7A', '#D9A441', '#3F7A4E', '#7A3F6E', '#E8DCC2', '#B8612E'];
  for (const shelf of [1.2, 10, 20]) {
    let x = sx - 9.6;
    while (x < sx + 8.5) {
      const w = 0.9 + rand() * 0.9;
      const h = 5 + rand() * 2.6;
      if (rand() < 0.12) {
        x += 1.6;
        continue;
      }
      box(w, h, 6 + rand(), bookColors[Math.floor(rand() * bookColors.length)], x + w / 2, FLOOR_Y + shelf + h / 2, sz + 0.5);
      x += w + 0.08;
    }
  }
  // A board-game box lying on the top shelf.
  box(9, 1.6, 6.5, '#D8443A', sx - 4, FLOOR_Y + 30.3, sz + 0.5, 0.05);
  box(9, 1.2, 6.5, '#2E6FB5', sx - 3.5, FLOOR_Y + 31.7, sz + 0.5, -0.08);

  // Potted plant, back left corner.
  const px = -42;
  const pz = ROOM.minZ + 8;
  const pot = tint(new THREE.CylinderGeometry(3.4, 2.6, 6.5, 20), '#B8612E');
  pot.translate(px, FLOOR_Y + 3.25, pz);
  parts.push(pot);
  const leafRand = seeded('plant');
  for (let i = 0; i < 14; i++) {
    const leaf = tint(new THREE.SphereGeometry(1, 8, 6), i % 3 ? '#3F7A4E' : '#5C9A5A');
    const a = (i / 14) * Math.PI * 2 + leafRand();
    const r = 1.5 + leafRand() * 2.5;
    leaf.scale(1.3, 3.6, 0.5);
    leaf.rotateZ((leafRand() - 0.5) * 1.1);
    leaf.rotateY(a);
    leaf.translate(px + Math.cos(a) * r, FLOOR_Y + 9.5 + leafRand() * 4, pz + Math.sin(a) * r);
    parts.push(leaf);
  }

  const mesh = new THREE.Mesh(
    mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g))),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
  );
  mesh.receiveShadow = true;

  return [mesh];
}

/**
 * The room around the board: a wooden table with legs, a rugged wood floor, walls with a sunny
 * window, a bookshelf, a plant and a few things lying on the tabletop. `boardBox` is the
 * board's footprint (y = 0 is the board's top surface; the board slab's underside is at y = -0.24).
 */
export function buildRoom(boardBox: THREE.Box3): THREE.Group {
  const root = new THREE.Group();
  const c = boardBox.getCenter(new THREE.Vector3());
  root.position.set(c.x, 0, c.z);
  const top = -0.24;

  // ---- tabletop: finite planks with a rounded edge.
  const maps = tableTextures();
  for (const t of Object.values(maps)) t.repeat.set(TABLE_W / 22, TABLE_D / 22);
  const tableMat = new THREE.MeshStandardMaterial({ ...maps, bumpScale: 1.2, roughness: 1, envMapIntensity: 0.9 });
  const tabletop = new THREE.Mesh(new RoundedBoxGeometry(TABLE_W, TABLE_T, TABLE_D, 3, 0.4), tableMat);
  // RoundedBox UVs are per face 0..1; scale them so the planks keep their size on the top.
  tabletop.position.y = top - TABLE_T / 2;
  tabletop.receiveShadow = true;
  tabletop.castShadow = true;
  root.add(tabletop);

  // ---- frame: apron under the edge and four turned legs, one merged mesh.
  const frameParts: THREE.BufferGeometry[] = [];
  const under = top - TABLE_T;
  const apronH = 2.4;
  const inset = 1.6;
  const ax = TABLE_W / 2 - inset;
  const az = TABLE_D / 2 - inset;
  frameParts.push(new THREE.BoxGeometry(ax * 2, apronH, 0.6).translate(0, under - apronH / 2, az));
  frameParts.push(new THREE.BoxGeometry(ax * 2, apronH, 0.6).translate(0, under - apronH / 2, -az));
  frameParts.push(new THREE.BoxGeometry(0.6, apronH, az * 2).translate(ax, under - apronH / 2, 0));
  frameParts.push(new THREE.BoxGeometry(0.6, apronH, az * 2).translate(-ax, under - apronH / 2, 0));
  const legH = under - FLOOR_Y;
  const legProfile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.55, 0),
    new THREE.Vector2(0.62, 0.5),
    new THREE.Vector2(0.5, 1.2),
    new THREE.Vector2(0.62, legH * 0.55),
    new THREE.Vector2(0.95, legH * 0.62),
    new THREE.Vector2(0.75, legH * 0.68),
    new THREE.Vector2(0.95, legH * 0.74),
    new THREE.Vector2(0.95, legH - apronH),
    new THREE.Vector2(0.95, legH),
    new THREE.Vector2(0, legH),
  ];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      frameParts.push(new THREE.LatheGeometry(legProfile, 16).translate(sx * (ax - 0.4), FLOOR_Y, sz * (az - 0.4)));
    }
  }
  const frame = new THREE.Mesh(
    mergeGeometries(frameParts.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => (g.deleteAttribute('uv'), g))),
    new THREE.MeshStandardMaterial({ color: '#6A4129', roughness: 0.6 }),
  );
  frame.castShadow = true;
  frame.receiveShadow = true;
  root.add(frame);

  root.add(tableProps(top));

  // ---- floor: darker, wider planks.
  const floorMaps = tableTextures();
  const fw = ROOM.maxX - ROOM.minX;
  const fd = ROOM.maxZ - ROOM.minZ;
  for (const t of Object.values(floorMaps)) t.repeat.set(fw / 34, fd / 34);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(fw, fd).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ ...floorMaps, color: '#9C7A62', bumpScale: 1.5, roughness: 0.9 }),
  );
  floor.position.set((ROOM.minX + ROOM.maxX) / 2, FLOOR_Y, (ROOM.minZ + ROOM.maxZ) / 2);
  floor.receiveShadow = true;
  root.add(floor);

  // ---- rug under the table, and a soft shadow where the table stands.
  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(56, 34).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 1 }),
  );
  rug.position.y = FLOOR_Y + 0.05;
  rug.receiveShadow = true;
  root.add(rug);
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(TABLE_W * 1.35, TABLE_D * 1.6).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.85 }),
  );
  blob.position.y = FLOOR_Y + 0.1;
  root.add(blob);

  // ---- walls with wainscot and wallpaper.
  const wallTex = wallTexture();
  const H = ROOM.height;
  const cx = (ROOM.minX + ROOM.maxX) / 2;
  const cz = (ROOM.minZ + ROOM.maxZ) / 2;
  const walls = new THREE.Mesh(
    mergeGeometries([
      wallPlane(fw, H, cx, ROOM.minZ, 0),
      wallPlane(fw, H, cx, ROOM.maxZ, Math.PI),
      wallPlane(fd, H, ROOM.minX, cz, Math.PI / 2),
      wallPlane(fd, H, ROOM.maxX, cz, -Math.PI / 2),
    ]),
    new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 }),
  );
  root.add(walls);

  // ---- a sunny window on the back wall, left of the shelf (the sun comes from back left).
  const winW = 26;
  const winH = 30;
  const winX = -14;
  const winY = FLOOR_Y + 24 + winH / 2;
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(winW, winH),
    new THREE.MeshBasicMaterial({ map: windowTexture(), fog: false, color: new THREE.Color(1.15, 1.1, 1.05) }),
  );
  glass.position.set(winX, winY, ROOM.minZ + 0.05);
  root.add(glass);
  const frameW: THREE.BufferGeometry[] = [];
  const bar = (w: number, h: number, x: number, y: number, d = 1, color = '#EFE4D2') =>
    frameW.push(tint(new THREE.BoxGeometry(w, h, d).translate(winX + x, winY + y, ROOM.minZ + d / 2), color));
  bar(winW + 2.4, 1.4, 0, winH / 2 + 0.7);
  bar(winW + 2.4, 1.4, 0, -winH / 2 - 0.7, 1);
  bar(winW + 4, 0.8, 0, -winH / 2 - 1.8, 3);
  bar(1.4, winH, -winW / 2 - 0.5, 0);
  bar(1.4, winH, winW / 2 + 0.5, 0);
  bar(0.7, winH, 0, 0, 0.6);
  bar(winW, 0.7, 0, 0, 0.6);
  // Gathered curtains on both sides and a rod above.
  for (const side of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      const fold = tint(new THREE.CylinderGeometry(0.9, 1.1, winH + 6, 8), k % 2 ? '#A8463A' : '#B8574A');
      fold.translate(winX + side * (winW / 2 + 2.2 + k * 1.3), winY - 1.5, ROOM.minZ + 1.6 + (k % 2) * 0.5);
      frameW.push(fold);
    }
  }
  frameW.push(tint(new THREE.CylinderGeometry(0.3, 0.3, winW + 16, 8).rotateZ(Math.PI / 2).translate(winX, winY + winH / 2 + 2.6, ROOM.minZ + 1.6), '#3F281D'));
  const winFrame = new THREE.Mesh(
    mergeGeometries(frameW),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
  );
  root.add(winFrame);

  for (const m of furniture()) root.add(m);
  return root;
}
