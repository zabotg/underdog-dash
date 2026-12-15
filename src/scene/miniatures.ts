import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { HeroDef } from '../game';
import { eyes, finish, lathe, marble, merged, shadowed, tubLabel } from './figureKit';
import { glow } from './materials';
import { newcomers, newcomerStyles } from './toys';

/**
 * Toy piece builders keyed by `HeroDef.model`. Each returns a figure standing on y = 0, about 0.5–0.75
 * units tall, facing +Z. Children named `wing` flap, `hover` bobs and `spin` turns. Add a builder (and
 * a move style) here for a new hero; unknown models fall back to `pawn`.
 */
export type MiniatureBuilder = (hero: HeroDef) => THREE.Group;

/** How a piece travels from one space to the next. */
export type MoveStyle =
  | 'hop'
  | 'roll'
  | 'fly'
  | 'slide'
  | 'waddle'
  | 'zap'
  | 'run'
  | 'scoot'
  | 'pop'
  | 'rattle'
  | 'squeeze'
  | 'stomp'
  | 'tumble'
  | 'boing'
  | 'rock'
  | 'flutter'
  | 'crawl';

export const moveStyles: Record<string, MoveStyle> = {
  bowling: 'roll',
  slipper: 'fly',
  soap: 'slide',
  magnet: 'hop',
  beanTub: 'waddle',
  remote: 'zap',
  ...newcomerStyles,
};

export function moveStyleOf(hero: HeroDef): MoveStyle {
  return moveStyles[hero.model] ?? 'hop';
}

const pawn: MiniatureBuilder = (hero) => {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    lathe([[0, 0], [0.2, 0], [0.19, 0.06], [0.1, 0.18], [0.07, 0.42], [0.12, 0.46], [0.07, 0.5], [0, 0.5]]),
    finish('vinyl', hero.color),
  );
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 40, 28), finish('vinyl', hero.accent));
  head.position.y = 0.6;
  g.add(body, head);
  return shadowed(g);
};

/** A resin bowling ball with a marbled swirl and drilled finger holes. The `ball` child spins when it rolls. */
const bowling: MiniatureBuilder = (hero) => {
  const g = new THREE.Group();
  const r = 0.27;
  const ball = new THREE.Group();
  ball.name = 'ball';
  ball.position.y = r;
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(r, 64, 44),
    finish('gloss', '#FFFFFF', { map: marble(hero.color, hero.accent) }),
  );
  ball.add(shell);
  const holeMat = finish('rubber', '#0E0C16', { roughness: 0.9 });
  const lipMat = finish('gloss', '#2A2238');
  const holes: [number, number, number][] = [[-0.2, 0.42, 0.034], [0.2, 0.42, 0.034], [0, 0.05, 0.04]];
  for (const [x, y, hr] of holes) {
    const dir = new THREE.Vector3(x, y + 0.6, -0.55).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const hole = new THREE.Mesh(new THREE.CylinderGeometry(hr, hr * 0.92, 0.03, 24), holeMat);
    hole.position.copy(dir).multiplyScalar(r * 0.96);
    hole.quaternion.copy(q);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(hr, 0.006, 8, 28), lipMat);
    lip.position.copy(dir).multiplyScalar(r * 0.995);
    lip.quaternion.copy(q).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)));
    ball.add(hole, lip);
  }
  // Engraved weight mark on the side.
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.018, 20), finish('gloss', hero.accent));
  const dotDir = new THREE.Vector3(0.75, 0.2, -0.3).normalize();
  dot.position.copy(dotDir).multiplyScalar(r * 1.001);
  dot.lookAt(dotDir.clone().multiplyScalar(2));
  ball.add(dot);
  g.add(ball);
  g.add(eyes(r + 0.04, r * 0.8, 0.06, 0.085));
  return shadowed(g);
};

/** A rubber flip-flop with feathered wings, hovering nose-up above its base. */
const slipper: MiniatureBuilder = (hero) => {
  const g = new THREE.Group();
  const hover = new THREE.Group();
  hover.name = 'hover';
  hover.position.y = 0.32;
  hover.rotation.x = -0.45;
  const outline = new THREE.Shape();
  // Footprint: narrow heel at -z, wide toe at +z (drawn in x/y, then laid flat).
  outline.moveTo(0, -0.24);
  outline.bezierCurveTo(0.1, -0.24, 0.11, -0.12, 0.09, -0.02);
  outline.bezierCurveTo(0.08, 0.08, 0.14, 0.14, 0.13, 0.22);
  outline.bezierCurveTo(0.12, 0.3, 0.03, 0.32, 0, 0.32);
  outline.bezierCurveTo(-0.03, 0.32, -0.12, 0.3, -0.13, 0.22);
  outline.bezierCurveTo(-0.14, 0.14, -0.08, 0.08, -0.09, -0.02);
  outline.bezierCurveTo(-0.11, -0.12, -0.1, -0.24, 0, -0.24);
  const soleGeo = (depth: number) => {
    const geo = new THREE.ExtrudeGeometry(outline, { depth, bevelEnabled: true, bevelSize: 0.014, bevelThickness: 0.014, bevelSegments: 4, curveSegments: 28 });
    geo.rotateX(Math.PI / 2);
    return geo;
  };
  const bottom = new THREE.Mesh(soleGeo(0.03), finish('rubber', '#F4F2EA', { repeat: 6 }));
  const top = new THREE.Mesh(soleGeo(0.022), finish('rubber', hero.color, { repeat: 6, roughness: 0.55 }));
  top.position.y = 0.045;
  // Heel print worn into the footbed.
  const wear = new THREE.Mesh(new THREE.CircleGeometry(0.06, 28), finish('rubber', hero.color, { repeat: 3, roughness: 0.85 }));
  wear.rotation.x = -Math.PI / 2;
  wear.scale.set(0.9, 1.2, 1);
  wear.position.set(0, 0.0475 + 0.0001, -0.13);
  const strapMat = finish('rubber', '#FFFFFF', { roughness: 0.45 });
  const toe = new THREE.Vector3(0, 0.05, 0.18);
  for (const s of [-1, 1]) {
    const curve = new THREE.QuadraticBezierCurve3(toe, new THREE.Vector3(s * 0.06, 0.16, 0.06), new THREE.Vector3(s * 0.1, 0.05, -0.04));
    const strap = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.02, 12), strapMat);
    strap.scale.set(1, 1, 1);
    hover.add(strap);
    const plug = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.012, 16), strapMat);
    plug.position.set(s * 0.1, 0.05, -0.04);
    hover.add(plug);
  }
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 20, 14), strapMat);
  knob.position.copy(toe);
  hover.add(bottom, top, wear, knob);
  const featherMat = finish('feather', '#FFFFFF', { repeat: 1 });
  for (const s of [-1, 1]) {
    const wing = new THREE.Group();
    wing.name = 'wing';
    wing.userData.side = s;
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.07 - i * 0.01, 24, 14), featherMat);
      f.scale.set(1.55, 0.22, 0.58);
      f.position.set(s * (0.08 + i * 0.026), 0.02 + i * 0.018, -0.02 - i * 0.04);
      f.rotation.z = s * 0.4;
      f.rotation.y = s * -0.12 * i;
      wing.add(f);
    }
    wing.position.set(s * 0.09, 0.05, -0.02);
    hover.add(wing);
  }
  const face = eyes(0.13, 0.2, 0.045, 0.06);
  face.rotation.x = 0.45;
  hover.add(face);
  g.add(hover);
  return shadowed(g);
};

/** A waxy bar of soap with a stamped oval and a few iridescent bubbles. */
const soap: MiniatureBuilder = (hero) => {
  const g = new THREE.Group();
  const wax = finish('wax', hero.color);
  const bar = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.22, 0.32, 8, 0.09), wax);
  bar.position.y = 0.11;
  // Stamped oval: a raised rim around a slightly lighter, sunk panel.
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.008, 12, 64), wax);
  rim.rotation.x = Math.PI / 2;
  rim.scale.set(1.3, 0.8, 1);
  rim.position.y = 0.221;
  const panel = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.01, 48), finish('wax', hero.accent));
  panel.scale.set(1.3, 1, 0.8);
  panel.position.y = 0.216;
  const bubbleMat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    roughness: 0.03,
    transparent: true,
    opacity: 0.42,
    iridescence: 1,
    iridescenceIOR: 1.3,
    iridescenceThicknessMinimum: 180,
    iridescenceThicknessMaximum: 620,
    clearcoat: 1,
    depthWrite: false,
  });
  const bubbles = new THREE.Group();
  bubbles.name = 'spin';
  for (const [x, y, z, r] of [[0.08, 0.32, -0.04, 0.07], [-0.1, 0.29, 0.02, 0.05], [0.01, 0.4, 0.06, 0.04], [-0.03, 0.26, -0.08, 0.03]]) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 20), bubbleMat);
    b.position.set(x, y, z);
    b.castShadow = false;
    bubbles.add(b);
  }
  // A little lather where the bubbles sit.
  const foam = new THREE.Mesh(
    merged([[0.07, -0.03, 0.05], [0.0, 0.0, 0.04], [-0.07, 0.02, 0.045], [0.03, 0.05, 0.035], [-0.03, -0.05, 0.035]].map(([x, z, r]) => ({ geo: new THREE.SphereGeometry(1, 16, 10), pos: [x, 0.222, z] as [number, number, number], scale: [r, r * 0.5, r] as [number, number, number] }))),
    finish('fabric', '#FFFFFF', { roughness: 0.95 }),
  );
  g.add(bar, rim, panel, foam, bubbles, eyes(0.13, 0.165, 0.048, 0.08));
  return shadowed(g);
};

/** A red horseshoe magnet in glossy enamel, with ground steel pole pieces. */
const magnet: MiniatureBuilder = (hero) => {
  const g = new THREE.Group();
  const red = finish('enamel', hero.color);
  const steel = finish('steel', '#E4E8EE', { repeat: 2 });
  const R = 0.17;
  const tube = 0.075;
  const arc = new THREE.Mesh(new THREE.TorusGeometry(R, tube, 28, 64, Math.PI), red);
  arc.position.y = 0.42;
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(tube, tube, 0.2, 40), red);
    leg.position.set(s * R, 0.32, 0);
    const seam = new THREE.Mesh(new THREE.TorusGeometry(tube * 1.005, 0.004, 8, 40), finish('steel', '#5A5F69'));
    seam.rotation.x = Math.PI / 2;
    seam.position.set(s * R, 0.22, 0);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(tube, tube, 0.12, 40), steel);
    tip.position.set(s * R, 0.16, 0);
    const foot = new THREE.Mesh(new THREE.SphereGeometry(tube, 40, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), steel);
    foot.position.set(s * R, 0.1, 0);
    g.add(leg, seam, tip, foot);
  }
  // Pole letters stamped in white.
  const letterMat = finish('enamel', '#FFFFFF');
  for (const [s, bar] of [[-1, true], [1, false]] as const) {
    const parts = bar
      ? [{ geo: new THREE.BoxGeometry(0.008, 0.04, 0.004), pos: [-0.012, 0, 0] as [number, number, number] }, { geo: new THREE.BoxGeometry(0.008, 0.04, 0.004), pos: [0.012, 0, 0] as [number, number, number] }, { geo: new THREE.BoxGeometry(0.008, 0.046, 0.004), rot: [0, 0, 0.55] as [number, number, number] }]
      : [{ geo: new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.011, 0.016], [0, 0.021], [-0.011, 0.012], [0, 0], [0.011, -0.012], [0, -0.021], [-0.011, -0.016]].map(([x, y]) => new THREE.Vector3(x, y, 0))), 24, 0.004, 6) }];
    const letter = new THREE.Mesh(merged(parts), letterMat);
    letter.position.set(s * R, 0.3, tube * 0.99);
    g.add(letter);
  }
  const spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.03), glow('#9FE3FF', 6));
  spark.position.set(0, 0.12, 0);
  spark.name = 'spin';
  g.add(arc, spark, eyes(0.52, tube * 0.9, 0.045, 0.06));
  return shadowed(g);
};

/** An ice-cream tub that, of course, is full of beans: the lid sits ajar so they peek out. */
const beanTub: MiniatureBuilder = (hero) => {
  const g = new THREE.Group();
  const tub = new THREE.Mesh(
    lathe([[0, 0], [0.19, 0], [0.2, 0.01], [0.235, 0.355], [0.238, 0.362], [0.232, 0.368], [0.22, 0.36], [0.19, 0.02], [0, 0.02]], 64),
    finish('paper', hero.accent, { roughness: 0.55 }),
  );
  const label = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2282, 0.2072, 0.16, 64, 1, true),
    finish('paper', '#FFFFFF', { map: tubLabel(hero.color), roughness: 0.5 }),
  );
  label.position.y = 0.17;
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.2318, 0.227, 0.025, 64, 1, true), finish('paper', '#E5484D', { roughness: 0.5 }));
  stripe.position.y = 0.285;
  const beanGeo = new THREE.SphereGeometry(0.03, 18, 12);
  const shades = ['#5A2E1B', '#6B3420', '#4A2416'].map((c) => finish('gloss', c, { roughness: 0.3 }));
  for (let k = 0; k < 3; k++) {
    const parts = [];
    for (let i = k; i < 14; i += 3) {
      const a = (i / 14) * Math.PI * 2 + i;
      const rr = 0.04 + (i % 4) * 0.035;
      parts.push({ geo: beanGeo, pos: [Math.cos(a) * rr, 0.345 + (i % 3) * 0.012, Math.sin(a) * rr] as [number, number, number], rot: [0.3 * (i % 2), a, 0.2] as [number, number, number], scale: [1.45, 0.8, 0.9] as [number, number, number] });
    }
    g.add(new THREE.Mesh(merged(parts), shades[k]));
  }
  // A wooden spoon stuck in the beans.
  const spoon = new THREE.Group();
  spoon.position.set(0.09, 0.36, 0.03);
  spoon.rotation.set(0.15, 0.4, -0.5);
  const stick = new THREE.Mesh(new RoundedBoxGeometry(0.03, 0.16, 0.008, 2, 0.004), finish('wood', '#FFFFFF'));
  stick.position.y = 0.08;
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.03, 20, 10), finish('wood', '#FFFFFF'));
  bowl.scale.set(0.9, 1.2, 0.25);
  spoon.add(stick, bowl);
  const lid = new THREE.Mesh(
    lathe([[0, 0.03], [0.2, 0.03], [0.24, 0.025], [0.25, 0.0], [0.245, -0.03], [0.232, -0.03], [0.235, 0.01], [0, 0.015]], 64),
    finish('vinyl', hero.color),
  );
  lid.position.set(-0.04, 0.4, -0.04);
  lid.rotation.set(-0.25, 0, 0.18);
  g.add(tub, label, stripe, spoon, lid, eyes(0.18, 0.225, 0.05, 0.075));
  return shadowed(g);
};

/** A TV remote standing up, leaning back: soft-touch shell, rubber keys and a glowing IR tip. */
const remote: MiniatureBuilder = (hero) => {
  const g = new THREE.Group();
  const body = new THREE.Group();
  body.rotation.x = -0.18;
  const shell = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.62, 0.09, 6, 0.04), finish('rubber', hero.color, { roughness: 0.5, repeat: 2 }));
  shell.position.y = 0.31;
  // Glossy top plate around the keys.
  const plate = new THREE.Mesh(new RoundedBoxGeometry(0.17, 0.5, 0.01, 4, 0.004), finish('gloss', '#232733'));
  plate.position.set(0, 0.3, 0.043);
  body.add(shell, plate);
  const front = 0.05;
  const power = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.018, 28), finish('rubber', '#E5484D', { roughness: 0.45 }));
  power.rotation.x = Math.PI / 2;
  power.position.set(0.05, 0.53, front);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.012, 12, 40), finish('chrome', '#C9CFDB'));
  ring.position.set(0, 0.3, front);
  const ok = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.022, 32), finish('rubber', hero.accent, { roughness: 0.4 }));
  ok.rotation.x = Math.PI / 2;
  ok.position.set(0, 0.3, front);
  body.add(power, ring, ok);
  const key = new RoundedBoxGeometry(0.042, 0.026, 0.02, 3, 0.009);
  const keyParts = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) keyParts.push({ geo: key, pos: [(c - 1) * 0.052, 0.19 - r * 0.042, front] as [number, number, number] });
  body.add(new THREE.Mesh(merged(keyParts), finish('rubber', '#D3D8E2', { roughness: 0.6 })));
  const rocker = new RoundedBoxGeometry(0.026, 0.06, 0.02, 3, 0.009);
  body.add(new THREE.Mesh(merged([{ geo: rocker, pos: [-0.062, 0.37, front] }, { geo: rocker, pos: [0.062, 0.37, front] }]), finish('rubber', '#5F687A', { roughness: 0.6 })));
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.03, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), glow('#FF5A5A', 4));
  tip.position.y = 0.62;
  body.add(tip);
  // Battery cover seam on the back.
  const seam = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.2, 0.004, 2, 0.002), finish('rubber', '#' + new THREE.Color(hero.color).multiplyScalar(0.8).getHexString(), { roughness: 0.55 }));
  seam.position.set(0, 0.16, -0.045);
  body.add(seam);
  const face = eyes(0.45, 0.05, 0.04, 0.05);
  body.add(face);
  g.add(body);
  return shadowed(g);
};

export const miniatures: Record<string, MiniatureBuilder> = { pawn, bowling, slipper, soap, magnet, beanTub, remote, ...newcomers };

const baseGeo = lathe([[0, 0], [0.235, 0], [0.25, 0.006], [0.256, 0.02], [0.256, 0.042], [0.25, 0.054], [0.238, 0.06], [0, 0.06]], 64);
const rimGeo = new THREE.TorusGeometry(0.247, 0.009, 12, 72);

/** Figure on a round moulded base in the player's colour, so every piece is easy to tell apart. */
export function buildMiniature(hero: HeroDef): THREE.Group {
  const builder = miniatures[hero.model] ?? pawn;
  const g = new THREE.Group();
  const base = new THREE.Mesh(baseGeo, finish('vinyl', hero.color, { roughness: 0.36 }));
  const rim = new THREE.Mesh(rimGeo, finish('vinyl', '#FAFAF7', { roughness: 0.3 }));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.058;
  base.castShadow = true;
  base.receiveShadow = true;
  rim.castShadow = true;
  const figure = builder(hero);
  figure.position.y = 0.06;
  figure.name = 'figure';
  g.add(base, rim, figure);
  return g;
}
