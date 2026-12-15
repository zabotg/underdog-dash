import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { HeroDef } from '../game';
import { ParametricGeometry } from 'three/examples/jsm/geometries/ParametricGeometry.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cassetteLabel, eyes, finish, lathe, marble, merged, polka, shadowed, shellBands, wireGrid } from './figureKit';

/**
 * Figures for the second wave of characters. Same conventions as `miniatures.ts`: standing on y = 0,
 * facing +Z, about 0.5–0.75 tall. Named children are animated by the frame loop while idle:
 * `wag` swings, `valve` and `jitter` tremble, `shake` rattles, `bellows` breathe, `reel` spins,
 * `coil` bounces, `wobble` rocks, `stalk` sways and `wing` flaps.
 */
type Builder = (hero: HeroDef) => THREE.Group;

const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
};

type V3 = [number, number, number];

/** Caramelo: a street dog with one floppy ear, its tongue out, a red collar and a wagging tail. */
const dog: Builder = (hero) => {
  const g = new THREE.Group();
  const fur = finish('fur', hero.color, { repeat: 2 });
  const light = finish('fur', hero.accent, { repeat: 2 });
  const body = mesh(new THREE.CapsuleGeometry(0.11, 0.2, 12, 32), fur, 0, 0.21, -0.03);
  body.rotation.x = Math.PI / 2;
  const belly = mesh(new THREE.SphereGeometry(0.1, 32, 20), light, 0, 0.17, 0.02);
  belly.scale.set(0.9, 0.7, 1.4);
  g.add(body, belly);
  for (const [x, z] of [[-0.07, 0.1], [0.07, 0.1], [-0.07, -0.13], [0.07, -0.13]]) {
    g.add(mesh(new THREE.CylinderGeometry(0.036, 0.03, 0.14, 20), fur, x, 0.075, z));
    const paw = mesh(new THREE.SphereGeometry(0.038, 20, 12), light, x, 0.018, z + 0.012);
    paw.scale.set(1, 0.65, 1.2);
    g.add(paw);
  }
  const head = new THREE.Group();
  head.position.set(0, 0.36, 0.14);
  head.add(mesh(new THREE.SphereGeometry(0.12, 36, 26), fur));
  const muzzle = mesh(new THREE.SphereGeometry(0.065, 28, 18), light, 0, -0.035, 0.09);
  muzzle.scale.set(1, 0.8, 1);
  const nose = mesh(new THREE.SphereGeometry(0.026, 20, 14), finish('gloss', '#1C1622', { roughness: 0.25 }), 0, -0.012, 0.153);
  nose.scale.set(1.25, 0.85, 0.9);
  head.add(muzzle, nose);
  const tongue = mesh(new RoundedBoxGeometry(0.045, 0.012, 0.075, 3, 0.006), finish('slime', '#FF7AA2'), 0.02, -0.088, 0.122);
  tongue.rotation.x = 0.7;
  head.add(tongue);
  const earUp = mesh(new THREE.ConeGeometry(0.046, 0.11, 20), fur, 0.075, 0.12, -0.01);
  earUp.rotation.z = -0.3;
  earUp.scale.z = 0.55;
  const earDown = mesh(new THREE.SphereGeometry(0.06, 24, 16), fur, -0.115, 0.0, -0.005);
  earDown.scale.set(0.35, 1.1, 0.75);
  earDown.rotation.z = 0.35;
  head.add(earUp, earDown, eyes(0.04, 0.095, 0.034, 0.05));
  // Brows give the mutt a hopeful look.
  const brow = merged([-1, 1].map((s) => ({ geo: new THREE.CapsuleGeometry(0.006, 0.026, 4, 8), pos: [s * 0.05, 0.088, 0.1] as V3, rot: [0, 0, s * -1.25] as V3 })));
  head.add(mesh(brow, finish('fur', '#7A3E17')));
  // Red collar with a brass tag.
  const collar = mesh(new THREE.TorusGeometry(0.085, 0.016, 12, 40), finish('fabric', '#D33A3A'), 0, 0.29, 0.1);
  collar.rotation.x = Math.PI / 2 - 0.55;
  const tag = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.006, 24), finish('chrome', '#E3B341', { roughness: 0.25 }), 0, 0.245, 0.2);
  tag.rotation.x = Math.PI / 2 - 0.3;
  g.add(collar, tag);
  const tail = new THREE.Group();
  tail.name = 'wag';
  tail.position.set(0, 0.25, -0.17);
  const tip = mesh(new THREE.CylinderGeometry(0.016, 0.027, 0.15, 16), fur, 0, 0.06, -0.03);
  tip.rotation.x = -0.6;
  tail.add(tip);
  g.add(head, tail);
  return shadowed(g);
};

/** Conelius: a scuffed PVC traffic cone with retroreflective bands and wide, scared eyes. */
const cone: Builder = (hero) => {
  const g = new THREE.Group();
  const rubber = finish('rubber', '#2A2A30', { repeat: 2 });
  g.add(mesh(new RoundedBoxGeometry(0.42, 0.045, 0.42, 4, 0.018), rubber, 0, 0.022));
  const bottom = 0.045;
  const top = 0.64;
  const radius = (y: number) => 0.17 - ((y - bottom) / (top - bottom)) * 0.14;
  // Moulded collar where the cone meets the base.
  g.add(mesh(lathe([[0.19, bottom], [0.19, bottom + 0.012], [0.172, bottom + 0.03], [0, bottom + 0.03]], 64), finish('vinyl', hero.color, { roughness: 0.5 })));
  g.add(mesh(lathe([[0.17, bottom], [0.033, top - 0.008], [0.026, top], [0, top]], 64), finish('vinyl', hero.color, { grime: true, roughness: 0.38 })));
  for (const y of [0.22, 0.4]) {
    const band = mesh(
      new THREE.CylinderGeometry(radius(y + 0.035) + 0.003, radius(y - 0.035) + 0.003, 0.07, 64, 1, true),
      finish('reflective', '#F3F5F8'),
      0,
      y,
    );
    g.add(band);
  }
  const face = eyes(0.31, radius(0.31) - 0.01, 0.05, 0.055);
  face.children.forEach((c, i) => {
    // Small pupils: he is scared.
    if (i % 2 === 1) c.scale.multiplyScalar(0.6);
  });
  g.add(face);
  // Worried brows.
  g.add(mesh(merged([-1, 1].map((s) => ({ geo: new THREE.CapsuleGeometry(0.007, 0.04, 4, 8), pos: [s * 0.055, 0.375, radius(0.375) + 0.004] as V3, rot: [0, 0, s * 1.2] as V3 }))), finish('rubber', '#3A1F12')));
  return shadowed(g);
};

/** Pipoca Nervosa: a glossy golden kernel bursting into fluffy popcorn on top, on little legs. */
const popcorn: Builder = (hero) => {
  const g = new THREE.Group();
  const body = new THREE.Group();
  body.name = 'jitter';
  const kernel = mesh(lathe([[0, 0.065], [0.04, 0.066], [0.09, 0.085], [0.135, 0.15], [0.152, 0.22], [0.145, 0.28], [0.1, 0.315], [0, 0.32]], 48), finish('gloss', '#F0B238', { roughness: 0.2 }));
  // The dark tip cap where the kernel grew on the cob.
  const cap = mesh(new THREE.SphereGeometry(0.035, 20, 12), finish('rubber', '#8A4B1C'), 0, 0.068, 0);
  cap.scale.y = 0.5;
  body.add(kernel, cap);
  const puff = finish('fabric', hero.accent, { roughness: 0.92, repeat: 2 });
  const puffs: [number, number, number, number][] = [
    [0, 0.4, 0, 0.11], [0.09, 0.36, 0.03, 0.08], [-0.09, 0.37, 0.02, 0.085], [0.04, 0.45, -0.06, 0.08], [-0.05, 0.46, 0.05, 0.075], [0.02, 0.34, 0.09, 0.07],
    [-0.06, 0.34, -0.07, 0.07], [0.08, 0.42, 0.06, 0.06], [-0.01, 0.5, -0.01, 0.06],
  ];
  const lump = mergeVertices(new THREE.IcosahedronGeometry(1, 5));
  // Popcorn is lumpy: push the sphere's vertices in and out a little.
  const pos = lump.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(pos, i);
    const k = 1 + Math.sin(v.x * 7) * Math.sin(v.y * 6) * Math.sin(v.z * 8) * 0.12 + Math.sin(v.x * 13 + v.z * 9) * 0.025;
    pos.setXYZ(i, v.x * k, v.y * k, v.z * k);
  }
  lump.computeVertexNormals();
  body.add(mesh(merged(puffs.map(([x, y, z, r], i) => ({ geo: lump, pos: [x, y, z] as V3, rot: [i, i * 2, i * 3] as V3, scale: [r, r, r] as V3 }))), puff));
  // A few golden hull flakes stuck to the fluff.
  body.add(mesh(merged([[0.1, 0.43, 0.04], [-0.1, 0.42, -0.02], [0.05, 0.37, 0.1]].map(([x, y, z], i) => ({ geo: new THREE.SphereGeometry(0.022, 12, 8), pos: [x, y, z] as V3, rot: [i, i, 0] as V3, scale: [1, 0.3, 0.8] as V3 }))), finish('gloss', '#D9962B')));
  body.add(eyes(0.2, 0.135, 0.04, 0.055));
  const legMat = finish('rubber', '#E8862A', { roughness: 0.5 });
  for (const s of [-1, 1]) {
    body.add(mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.08, 12), legMat, s * 0.05, 0.04, 0));
    const foot = mesh(new THREE.SphereGeometry(0.03, 18, 12), legMat, s * 0.05, 0.012, 0.015);
    foot.scale.set(1, 0.5, 1.4);
    body.add(foot);
  }
  g.add(body);
  return shadowed(g);
};

/** Carrinho de Mercado: a chrome wire basket on four castors; one castor never stops trembling. */
const cart: Builder = (hero) => {
  const g = new THREE.Group();
  const steel = finish('chrome', hero.accent, { roughness: 0.22 });
  const basket = mesh(
    new THREE.BoxGeometry(0.42, 0.22, 0.32),
    finish('chrome', hero.accent, { roughness: 0.25, alphaMap: wireGrid(), repeat: 2, side: THREE.DoubleSide }),
    0,
    0.3,
  );
  g.add(basket);
  // Thick wire frame along the basket's top and bottom edges.
  const frame = (y: number) => {
    const w = 0.21;
    const d = 0.16;
    const path = new THREE.CurvePath<THREE.Vector3>();
    const pts: V3[] = [[-w, y, -d], [w, y, -d], [w, y, d], [-w, y, d], [-w, y, -d]];
    for (let i = 0; i < 4; i++) path.add(new THREE.LineCurve3(new THREE.Vector3(...pts[i]), new THREE.Vector3(...pts[i + 1])));
    return new THREE.TubeGeometry(path, 64, 0.008, 8, true);
  };
  g.add(new THREE.Mesh(mergedTubes([frame(0.41), frame(0.19)]), steel));
  for (const [x, z] of [[-0.2, -0.15], [0.2, -0.15], [-0.2, 0.15], [0.2, 0.15]]) {
    g.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 12), steel, x, 0.13, z));
  }
  const handle = mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.44, 32), finish('vinyl', hero.color, { ribs: 40, roughness: 0.5 }), 0, 0.47, -0.21);
  handle.rotation.z = Math.PI / 2;
  const caps = merged([-1, 1].map((s) => ({ geo: new THREE.SphereGeometry(0.027, 16, 10), pos: [s * 0.22, 0.47, -0.21] as V3 })));
  g.add(handle, mesh(caps, finish('vinyl', '#2A2E36')));
  for (const s of [-1, 1]) g.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 12), steel, s * 0.2, 0.43, -0.19));
  const tyre = finish('rubber', '#1D1D24');
  const hub = finish('vinyl', '#B8BEC8');
  [[-0.17, -0.12], [0.17, -0.12], [-0.17, 0.12], [0.17, 0.12]].forEach(([x, z], i) => {
    const wheel = new THREE.Group();
    wheel.position.set(x, 0.042, z);
    const t = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.012, 12, 28), tyre);
    t.rotation.y = Math.PI / 2;
    const h = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.026, 20), hub);
    h.rotation.z = Math.PI / 2;
    wheel.add(t, h);
    if (i === 2) {
      wheel.name = 'shake';
      wheel.userData.base = wheel.position.clone();
    }
    g.add(wheel);
  });
  // Castor forks.
  g.add(mesh(merged([[-0.17, -0.12], [0.17, -0.12], [-0.17, 0.12], [0.17, 0.12]].map(([x, z]) => ({ geo: new THREE.BoxGeometry(0.036, 0.05, 0.012), pos: [x, 0.07, z] as V3 }))), steel));
  g.add(eyes(0.33, 0.17, 0.045, 0.07));
  return shadowed(g);
};

function mergedTubes(geos: THREE.BufferGeometry[]) {
  return merged(geos.map((geo) => ({ geo })));
}

/** Sanfona: a pearloid accordion with a moustache and a woven straw hat; the bellows breathe. */
const accordion: Builder = (hero) => {
  const g = new THREE.Group();
  const pearl = finish('gloss', '#FFFFFF', { map: marblePearl(hero.color), roughness: 0.2, repeat: 2 });
  for (const s of [-1, 1]) g.add(mesh(new RoundedBoxGeometry(0.1, 0.34, 0.22, 5, 0.03), pearl, s * 0.17, 0.23));
  // Chrome grille trim on the treble side and bass buttons on the other.
  const chrome = finish('chrome', '#E4E7EC');
  const keys = finish('vinyl', '#FFFDF5', { roughness: 0.25 });
  const blackKeys = finish('gloss', '#1C1A1F');
  g.add(mesh(merged(Array.from({ length: 5 }, (_, i) => ({ geo: new RoundedBoxGeometry(0.06, 0.036, 0.02, 2, 0.006), pos: [0.17, 0.12 + i * 0.05, 0.115] as V3 }))), keys));
  g.add(mesh(merged(Array.from({ length: 4 }, (_, i) => ({ geo: new RoundedBoxGeometry(0.036, 0.022, 0.02, 2, 0.006), pos: [0.155, 0.145 + i * 0.05, 0.126] as V3 }))), blackKeys));
  const bass = new THREE.SphereGeometry(0.011, 12, 8);
  const bassParts = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) bassParts.push({ geo: bass, pos: [-0.222, 0.15 + r * 0.05, -0.05 + c * 0.05] as V3 });
  g.add(mesh(merged(bassParts), keys));
  const bellows = new THREE.Group();
  bellows.name = 'bellows';
  bellows.position.y = 0.23;
  const pleatA = finish('fabric', hero.accent, { repeat: 1 });
  const pleatB = finish('fabric', '#3A2A2E', { repeat: 1 });
  const fold = new THREE.CylinderGeometry(0.018, 0.018, 1, 4, 1);
  fold.rotateY(Math.PI / 4);
  const pleat = (k: number) =>
    merged(Array.from({ length: 4 }, (_, i) => ({ geo: fold, pos: [-0.105 + (i * 2 + k) * 0.03, 0, 0] as V3, scale: [0.9, 0.3, 5.6] as V3 })));
  bellows.add(mesh(pleat(0), pleatA), mesh(pleat(1), pleatB));
  // Metal corner guards on the bellows.
  bellows.add(mesh(merged([-1, 1].flatMap((sy) => [-1, 1].map((sz) => ({ geo: new THREE.BoxGeometry(0.24, 0.018, 0.018), pos: [0, sy * 0.145, sz * 0.095] as V3 })))), chrome));
  g.add(bellows);
  const stache = finish('fur', '#1F1A1C', { repeat: 1 });
  for (const s of [-1, 1]) {
    const half = mesh(new THREE.CapsuleGeometry(0.023, 0.07, 8, 16), stache, s * 0.045, 0.2, 0.125);
    half.rotation.z = s * 1.2;
    g.add(half);
  }
  g.add(eyes(0.3, 0.115, 0.038, 0.055));
  const hat = mesh(lathe([[0, 0.1], [0.05, 0.1], [0.07, 0.095], [0.08, 0.02], [0.15, 0.012], [0.165, 0.004], [0.16, 0], [0, 0]], 48), finish('straw', '#E8C872', { repeat: 2 }), 0, 0.4);
  hat.rotation.z = -0.12;
  hat.add(mesh(new THREE.CylinderGeometry(0.0812, 0.0812, 0.026, 48, 1, true), finish('fabric', '#C0392B'), 0, 0.035));
  g.add(hat);
  return shadowed(g);
};

function marblePearl(color: string) {
  const c = new THREE.Color(color);
  const light = '#' + c.clone().lerp(new THREE.Color('#ffffff'), 0.3).getHexString();
  return marble(color, light, true);
}

/** Galinha de Borracha: the squeaky rubber chicken, long neck, beak wide open, stubby wings. */
const chicken: Builder = (hero) => {
  const g = new THREE.Group();
  const rubber = finish('rubber', hero.color, { roughness: 0.42, repeat: 2 });
  const orange = finish('rubber', hero.accent, { roughness: 0.4 });
  const red = finish('rubber', '#E63946', { roughness: 0.4 });
  const body = mesh(new THREE.SphereGeometry(0.14, 40, 28), rubber, 0, 0.18, -0.02);
  body.scale.set(0.85, 0.8, 1.25);
  const tail = mesh(new THREE.ConeGeometry(0.06, 0.14, 24), rubber, 0, 0.27, -0.19);
  tail.rotation.x = -0.9;
  const neckCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.24, 0.06), new THREE.Vector3(0, 0.36, 0.08), new THREE.Vector3(0, 0.47, 0.13)]);
  const neck = new THREE.Mesh(new THREE.TubeGeometry(neckCurve, 20, 0.044, 20), rubber);
  const head = new THREE.Group();
  head.position.set(0, 0.52, 0.14);
  head.add(mesh(new THREE.SphereGeometry(0.07, 32, 22), rubber));
  const upper = mesh(new THREE.ConeGeometry(0.03, 0.09, 20), orange, 0, 0.012, 0.1);
  upper.rotation.x = Math.PI / 2 - 0.35;
  const lower = mesh(new THREE.ConeGeometry(0.025, 0.07, 20), orange, 0, -0.025, 0.09);
  lower.rotation.x = Math.PI / 2 + 0.45;
  const mouth = mesh(new THREE.SphereGeometry(0.018, 14, 10), finish('rubber', '#7A1F2B'), 0, -0.008, 0.075);
  head.add(upper, lower, mouth, mesh(new THREE.SphereGeometry(0.02, 16, 12), red, 0, -0.06, 0.06));
  head.add(mesh(merged([0, 1, 2].map((i) => ({ geo: new THREE.SphereGeometry(0.026, 16, 12), pos: [0, 0.07 + (i === 1 ? 0.012 : 0), -0.03 + i * 0.03] as V3, scale: [0.6, 1, 1] as V3 }))), red));
  head.add(eyes(0.02, 0.05, 0.026, 0.04));
  g.add(body, tail, neck, head);
  for (const s of [-1, 1]) {
    const wing = mesh(new THREE.SphereGeometry(0.06, 24, 16), rubber, s * 0.11, 0.2, -0.03);
    wing.scale.set(0.3, 0.7, 1.1);
    wing.rotation.x = -0.3;
    g.add(wing);
  }
  // Mould seam running around the body, like every squeaky toy.
  const seam = mesh(new THREE.TorusGeometry(0.14, 0.0035, 6, 64), rubber, 0, 0.18, -0.02);
  seam.rotation.y = Math.PI / 2;
  seam.scale.set(1.25, 0.8, 1);
  g.add(seam);
  const legs = merged([-1, 1].flatMap((s) => [
    { geo: new THREE.CylinderGeometry(0.012, 0.012, 0.08, 10), pos: [s * 0.05, 0.05, 0] as V3 },
    ...[-0.5, 0, 0.5].map((a) => ({ geo: new THREE.CapsuleGeometry(0.008, 0.035, 4, 8), pos: [s * 0.05 + Math.sin(a) * 0.02, 0.008, 0.02 + Math.cos(a) * 0.015] as V3, rot: [Math.PI / 2, 0, -a] as V3 })),
  ]));
  g.add(mesh(legs, orange));
  return shadowed(g);
};

/** Mrs. Pressure: a spun-aluminium pressure cooker with bakelite handles and a trembling valve. */
const cooker: Builder = (hero) => {
  const g = new THREE.Group();
  const steel = finish('steel', '#' + new THREE.Color(hero.color).lerp(new THREE.Color('#ffffff'), 0.35).getHexString());
  const bright = finish('chrome', '#D3D9E0', { roughness: 0.36 });
  const bakelite = finish('gloss', hero.accent, { roughness: 0.35 });
  g.add(mesh(lathe([[0, 0], [0.18, 0], [0.19, 0.008], [0.2, 0.03], [0.2, 0.25], [0.205, 0.26], [0, 0.26]], 72), steel));
  g.add(mesh(new THREE.TorusGeometry(0.2, 0.008, 10, 72), bright, 0, 0.26).rotateX(Math.PI / 2));
  g.add(mesh(lathe([[0, 0.07], [0.06, 0.068], [0.12, 0.058], [0.18, 0.03], [0.205, 0.012], [0.215, 0], [0.214, -0.012], [0, -0.012]], 72), bright, 0, 0.27));
  // Bakelite handles with brass screws.
  const handle = mesh(new RoundedBoxGeometry(0.3, 0.042, 0.062, 4, 0.018), bakelite, -0.31, 0.3);
  const grip = mesh(new RoundedBoxGeometry(0.08, 0.036, 0.06, 4, 0.014), bakelite, 0.23, 0.22);
  const bracket = mesh(new RoundedBoxGeometry(0.06, 0.03, 0.05, 2, 0.01), bright, -0.19, 0.29);
  const screwGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.006, 14);
  const screws = mesh(merged([[-0.25, 0.3, 0.032], [-0.4, 0.3, 0.032], [0.23, 0.22, 0.031]].map((p) => ({ geo: screwGeo, pos: p as V3, rot: [Math.PI / 2, 0, 0] as V3 }))), finish('chrome', '#D4AF37', { roughness: 0.3 }));
  const valve = new THREE.Group();
  valve.name = 'valve';
  valve.position.set(0, 0.34, 0);
  valve.add(
    mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.05, 16), bright, 0, 0.025),
    mesh(lathe([[0, 0], [0.034, 0], [0.04, 0.01], [0.036, 0.03], [0.02, 0.036], [0, 0.038]], 24), bakelite, 0, 0.05),
  );
  // Safety plug and a little brand plate.
  const plug = mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 16), finish('rubber', '#C0392B'), 0.08, 0.33, 0.04);
  const plate = mesh(new RoundedBoxGeometry(0.09, 0.03, 0.006, 2, 0.003), bright, 0, 0.075, 0.199);
  g.add(handle, grip, bracket, screws, valve, plug, plate, eyes(0.17, 0.19, 0.045, 0.07));
  return shadowed(g);
};

/** Fita K7: a cassette standing on its edge, with a printed label, screws, tape arms and turning reels. */
const cassette: Builder = (hero) => {
  const g = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.08;
  body.add(mesh(new RoundedBoxGeometry(0.44, 0.28, 0.07, 5, 0.018), finish('vinyl', '#2B2733', { roughness: 0.35 }), 0, 0.14));
  // Trapezoid tape guide along the bottom edge.
  const guide = mesh(new RoundedBoxGeometry(0.26, 0.05, 0.074, 3, 0.01), finish('vinyl', '#221F29', { roughness: 0.5 }), 0, 0.03);
  body.add(guide);
  const labelTex = cassetteLabel(hero.color, hero.accent);
  const labelMat = finish('paper', '#FFFFFF', { map: labelTex });
  const front = mesh(new THREE.PlaneGeometry(0.37, 0.156), labelMat, 0, 0.165, 0.0355);
  const back = mesh(new THREE.PlaneGeometry(0.37, 0.156), labelMat, 0, 0.165, -0.0355);
  back.rotation.y = Math.PI;
  body.add(front, back);
  const screwGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.004, 14);
  const screwPos: [number, number][] = [[-0.2, 0.025], [0.2, 0.025], [-0.2, 0.255], [0.2, 0.255], [0, 0.03]];
  body.add(mesh(merged(screwPos.flatMap(([x, y]) => [0.036, -0.036].map((z) => ({ geo: screwGeo, pos: [x, y, z] as V3, rot: [Math.PI / 2, 0, 0] as V3 })))), finish('chrome', '#AEB4BE', { roughness: 0.3 })));
  for (const s of [-1, 1]) {
    const reel = new THREE.Group();
    reel.name = 'reel';
    reel.position.set(s * 0.085, 0.09, 0.038);
    const hub = mesh(new THREE.TorusGeometry(0.016, 0.006, 10, 24), finish('vinyl', '#FFFFFF', { roughness: 0.3 }));
    reel.add(hub);
    reel.add(mesh(merged([0, 1, 2, 3, 4, 5].map((k) => ({ geo: new THREE.BoxGeometry(0.004, 0.014, 0.004), pos: [Math.sin((k / 6) * Math.PI * 2) * 0.011, Math.cos((k / 6) * Math.PI * 2) * 0.011, 0] as V3, rot: [0, 0, -(k / 6) * Math.PI * 2] as V3 }))), finish('vinyl', '#FFFFFF')));
    body.add(reel);
  }
  body.add(eyes(0.235, 0.045, 0.032, 0.08));
  const tape = finish('gloss', '#4A2C1A', { roughness: 0.25 });
  for (const s of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.2, 0.2, 0),
      new THREE.Vector3(s * 0.29, 0.15, 0.04),
      new THREE.Vector3(s * 0.28, 0.06, 0.08),
    ]);
    const ribbon = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.011, 10), tape);
    ribbon.scale.z = 1;
    body.add(ribbon);
    body.add(mesh(new THREE.SphereGeometry(0.025, 18, 12), tape, s * 0.28, 0.06, 0.08));
  }
  g.add(mesh(merged([-1, 1].map((s) => ({ geo: new THREE.CylinderGeometry(0.013, 0.015, 0.09, 12), pos: [s * 0.09, 0.045, 0] as V3 }))), tape));
  g.add(body);
  return shadowed(g);
};

/** Dona Mola: a powder-coated coil spring wearing canvas sneakers, with bulging eyes on top. */
const spring: Builder = (hero) => {
  const g = new THREE.Group();
  const coil = new THREE.Group();
  coil.name = 'coil';
  coil.position.y = 0.08;
  const turns = 5;
  const height = 0.34;
  const points = Array.from({ length: turns * 32 + 1 }, (_, i) => {
    const a = (i / 32) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a) * 0.13, (i / (turns * 32)) * height, Math.sin(a) * 0.13);
  });
  const metal = finish('enamel', hero.color);
  coil.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), turns * 48, 0.022, 16), metal));
  coil.add(mesh(lathe([[0, 0.03], [0.13, 0.03], [0.142, 0.022], [0.145, 0.008], [0.14, 0], [0, 0]], 48), metal, 0, height));
  coil.add(eyes(height + 0.07, 0.03, 0.065, 0.075));
  g.add(coil);
  const canvas = finish('fabric', '#E5484D', { repeat: 2 });
  const sole = finish('rubber', '#F4F2EA', { roughness: 0.6 });
  const stripe = finish('vinyl', '#FFFFFF');
  for (const s of [-1, 1]) {
    g.add(mesh(new RoundedBoxGeometry(0.12, 0.03, 0.21, 3, 0.012), sole, s * 0.08, 0.015, 0.03));
    const upper = mesh(new THREE.SphereGeometry(0.06, 28, 18, 0, Math.PI * 2, 0, Math.PI / 2), canvas, s * 0.08, 0.028, 0.03);
    upper.scale.set(0.95, 0.75, 1.65);
    g.add(upper);
    const toe = mesh(new THREE.SphereGeometry(0.045, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), sole, s * 0.08, 0.028, 0.1);
    toe.scale.set(1.15, 0.6, 0.7);
    g.add(toe);
    g.add(mesh(new THREE.TorusGeometry(0.058, 0.004, 6, 32, Math.PI), stripe, s * 0.08, 0.032, 0.02).rotateY(Math.PI / 2).rotateZ(Math.PI));
    g.add(mesh(merged([0, 1, 2].map((k) => ({ geo: new THREE.BoxGeometry(0.05, 0.005, 0.006), pos: [s * 0.08, 0.07 - k * 0.006, 0.03 + k * 0.022] as V3, rot: [-0.5, 0, 0] as V3 }))), finish('fabric', '#FFFFFF')));
  }
  return shadowed(g);
};

/** Wobbly Joe: an inflatable vinyl punching clown, always smiling, always rocking. */
const rolyPoly: Builder = (hero) => {
  const g = new THREE.Group();
  const toy = new THREE.Group();
  toy.name = 'wobble';
  const vinyl = finish('vinyl', hero.color, { roughness: 0.25 });
  const white = finish('vinyl', hero.accent, { roughness: 0.25 });
  const red = finish('vinyl', '#E63946', { roughness: 0.25 });
  const base = mesh(new THREE.SphereGeometry(0.2, 48, 32), vinyl, 0, 0.19);
  base.scale.y = 0.95;
  // Belly patch: a cap of the same sphere, a hair bigger, so it hugs the curve.
  const belly = mesh(new THREE.SphereGeometry(0.2015, 40, 20, 0, Math.PI * 2, 0, 0.5), white, 0, 0.19, 0);
  belly.rotation.x = Math.PI / 2;
  belly.scale.set(1, 1, 0.95);
  const buttons = mesh(merged([0.24, 0.15].map((y) => ({ geo: new THREE.SphereGeometry(0.02, 16, 12), pos: [0, y, Math.sqrt(0.2 ** 2 - (y - 0.19) ** 2) + 0.012] as V3 }))), red);
  // Ruffled collar where the head meets the body.
  const ruffleGeo = new THREE.TorusGeometry(0.1, 0.03, 12, 72);
  const rp = ruffleGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rp.count; i++) {
    const x = rp.getX(i);
    const y = rp.getY(i);
    const a = Math.atan2(y, x);
    rp.setZ(i, rp.getZ(i) + Math.sin(a * 14) * 0.008);
  }
  ruffleGeo.computeVertexNormals();
  const ruffle = mesh(ruffleGeo, white, 0, 0.355);
  ruffle.rotation.x = Math.PI / 2;
  ruffle.scale.set(1, 1, 0.5);
  // Inflation seam around the middle.
  const seam = mesh(new THREE.TorusGeometry(0.2, 0.004, 8, 96), vinyl, 0, 0.19);
  seam.rotation.x = Math.PI / 2;
  const head = mesh(new THREE.SphereGeometry(0.12, 44, 30), white, 0, 0.45);
  const nose = mesh(new THREE.SphereGeometry(0.028, 24, 16), finish('gloss', '#E63946'), 0, 0.44, 0.12);
  const smile = mesh(new THREE.TorusGeometry(0.05, 0.01, 10, 32, Math.PI), red, 0, 0.415, 0.105);
  smile.rotation.z = Math.PI;
  const cheeks = mesh(merged([-1, 1].map((s) => ({ geo: new THREE.CircleGeometry(0.022, 20), pos: [s * 0.07, 0.425, 0.1] as V3, rot: [0, s * 0.6, 0] as V3 }))), finish('vinyl', '#FF9AA8', { roughness: 0.5 }));
  const hat = mesh(new THREE.ConeGeometry(0.06, 0.14, 32), finish('vinyl', '#FFFFFF', { map: polka(hero.color, '#FFD23F') }), 0, 0.6);
  const pom = mesh(new THREE.IcosahedronGeometry(0.026, 3), finish('fabric', '#FFFFFF'), 0, 0.68);
  toy.add(base, belly, buttons, ruffle, seam, head, nose, smile, cheeks, hat, pom, eyes(0.48, 0.105, 0.03, 0.045));
  g.add(toy);
  return shadowed(g);
};

/** Papagaio Fofoqueiro: a feathered green parrot with a hooked beak, long tail and flapping wings. */
const parrot: Builder = (hero) => {
  const g = new THREE.Group();
  const green = finish('feather', hero.color, { repeat: 3 });
  const yellow = finish('feather', hero.accent, { repeat: 3 });
  const red = finish('feather', '#E63946', { repeat: 3 });
  const body = mesh(new THREE.SphereGeometry(0.13, 36, 26), green, 0, 0.24, 0);
  body.scale.set(0.9, 1.25, 0.95);
  const belly = mesh(new THREE.SphereGeometry(0.1, 32, 20), yellow, 0, 0.22, 0.05);
  belly.scale.set(0.8, 1.1, 0.7);
  const head = mesh(new THREE.SphereGeometry(0.1, 36, 24), green, 0, 0.44, 0.02);
  // Bare white face patch around the eyes, like a real macaw.
  const facePatch = mesh(merged([-1, 1].map((s) => ({ geo: new THREE.SphereGeometry(1, 24, 16), pos: [s * 0.047, 0.462, 0.072] as V3, rot: [0, s * 0.45, s * -0.2] as V3, scale: [0.038, 0.046, 0.016] as V3 }))), finish('vinyl', '#F5F1E8', { roughness: 0.6 }));
  const beakMat = finish('gloss', '#2B2733', { roughness: 0.3 });
  const beak = mesh(new THREE.SphereGeometry(0.045, 24, 16), beakMat, 0, 0.41, 0.11);
  beak.scale.set(0.8, 1.1, 1);
  const hook = mesh(new THREE.ConeGeometry(0.02, 0.05, 16), beakMat, 0, 0.38, 0.14);
  hook.rotation.x = Math.PI;
  const crest = mesh(merged([-0.3, 0, 0.3].map((a, i) => ({ geo: new THREE.ConeGeometry(0.022, 0.09 - Math.abs(a) * 0.08, 12), pos: [Math.sin(a) * 0.02, 0.55 - i * 0.004, -0.01 - i * 0.02] as V3, rot: [-0.4 - i * 0.25, 0, a] as V3 }))), red);
  g.add(body, belly, head, facePatch, beak, hook, crest, eyes(0.47, 0.085, 0.03, 0.045));
  const tailFeather = new RoundedBoxGeometry(0.04, 0.016, 0.22, 3, 0.007);
  for (const [i, c] of [[0, red], [1, green], [2, yellow]] as const) {
    const feather = mesh(tailFeather, c, (i - 1) * 0.035, 0.12, -0.18);
    feather.rotation.x = 0.5;
    feather.rotation.y = (i - 1) * 0.12;
    g.add(feather);
  }
  for (const s of [-1, 1]) {
    const wing = new THREE.Group();
    wing.name = 'wing';
    wing.userData.side = s;
    wing.position.set(s * 0.1, 0.3, -0.01);
    const w = mesh(new THREE.SphereGeometry(0.08, 28, 18), green, s * 0.03, -0.04, 0);
    w.scale.set(0.35, 1.2, 0.8);
    const tipF = mesh(new THREE.SphereGeometry(0.04, 20, 12), red, s * 0.03, -0.13, -0.01);
    tipF.scale.set(0.4, 1, 0.7);
    wing.add(w, tipF);
    g.add(wing);
  }
  const scaly = finish('rubber', '#6E6A72', { roughness: 0.6 });
  g.add(mesh(merged([-1, 1].flatMap((s) => [
    { geo: new THREE.CylinderGeometry(0.014, 0.016, 0.09, 12), pos: [s * 0.045, 0.045, 0.02] as V3 },
    ...[-0.5, 0.5, Math.PI].map((a) => ({ geo: new THREE.CapsuleGeometry(0.008, 0.028, 4, 8), pos: [s * 0.045 + Math.sin(a) * 0.018, 0.008, 0.02 + Math.cos(a) * 0.018] as V3, rot: [Math.PI / 2, 0, -a] as V3 })),
  ])), scaly));
  return shadowed(g);
};

/** Lesma Lerda: a slow, glistening snail with a coiled, banded shell, swaying eye stalks and a slime trail. */
const snail: Builder = (hero) => {
  const g = new THREE.Group();
  const skin = finish('slime', hero.accent, { repeat: 2 });
  const foot = mesh(new THREE.CapsuleGeometry(0.08, 0.3, 12, 28), skin, 0, 0.07, 0.02);
  foot.rotation.x = Math.PI / 2;
  foot.scale.set(1, 1, 0.65);
  const neck = mesh(new THREE.CapsuleGeometry(0.065, 0.12, 12, 24), skin, 0, 0.17, 0.18);
  neck.rotation.x = 0.3;
  // Glossy trail behind it (it is the slime power, after all).
  const trail = mesh(new THREE.CircleGeometry(0.06, 28), new THREE.MeshPhysicalMaterial({ color: hero.accent, roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.55, depthWrite: false }), 0, 0.003, -0.24);
  trail.rotation.x = -Math.PI / 2;
  trail.scale.set(0.9, 1.6, 1);
  trail.castShadow = false;
  g.add(foot, neck, trail);
  // A planispiral shell: a tube that widens as it winds outwards.
  const turns = 2.6;
  const a = 0.022;
  const b = Math.log(0.165 / a) / (turns * Math.PI * 2);
  const shellGeo = new ParametricGeometry((u: number, v: number, target: THREE.Vector3) => {
    const t = u * turns * Math.PI * 2;
    const R = a * Math.exp(b * t);
    const r = R * 0.48;
    const phi = v * Math.PI * 2;
    const rr = R - r * 0.2 + r * Math.cos(phi);
    target.set(rr * Math.cos(t), rr * Math.sin(t), r * Math.sin(phi) * 0.9);
  }, 160, 24);
  const shell = mesh(shellGeo, finish('gloss', '#FFFFFF', { map: shellBands(hero.color, '#F3E9FF'), roughness: 0.25 }), 0, 0.25, -0.06);
  shell.rotation.y = Math.PI / 2;
  shell.rotation.x = 0;
  g.add(shell);
  for (const s of [-1, 1]) {
    const stalk = new THREE.Group();
    stalk.name = 'stalk';
    stalk.userData.side = s;
    stalk.position.set(s * 0.035, 0.24, 0.22);
    const stem = mesh(new THREE.CylinderGeometry(0.011, 0.017, 0.14, 14), skin, 0, 0.07, 0);
    const ball = mesh(new THREE.SphereGeometry(0.03, 24, 16), finish('gloss', '#FBFAF6'), 0, 0.15, 0);
    const pupil = mesh(new THREE.SphereGeometry(0.015, 16, 12), finish('gloss', '#151320'), 0, 0.15, 0.022);
    stalk.add(stem, ball, pupil);
    stalk.rotation.z = s * -0.25;
    g.add(stalk);
  }
  const smile = mesh(new THREE.TorusGeometry(0.025, 0.006, 8, 20, Math.PI), finish('rubber', '#5B2A4A'), 0, 0.17, 0.25);
  smile.rotation.z = Math.PI;
  g.add(smile);
  return shadowed(g);
};

export const newcomers: Record<string, Builder> = {
  dog,
  cone,
  popcorn,
  cart,
  accordion,
  chicken,
  cooker,
  cassette,
  spring,
  rolyPoly,
  parrot,
  snail,
};

export const newcomerStyles = {
  dog: 'run',
  cone: 'scoot',
  popcorn: 'pop',
  cart: 'rattle',
  accordion: 'squeeze',
  chicken: 'waddle',
  cooker: 'stomp',
  cassette: 'tumble',
  spring: 'boing',
  rolyPoly: 'rock',
  parrot: 'flutter',
  snail: 'crawl',
} as const;
