import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Animator } from './animator';
import { glow, plastic } from './materials';

/** Pip layouts on a 3x3 grid (0..2). */
const PIPS: Record<number, [number, number][]> = {
  1: [[1, 1]],
  2: [[0, 0], [2, 2]],
  3: [[0, 0], [1, 1], [2, 2]],
  4: [[0, 0], [2, 0], [0, 2], [2, 2]],
  5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]],
  6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]],
};

function faceTextures(value: number) {
  const size = 256;
  const make = (draw: (ctx: CanvasRenderingContext2D) => void, srgb: boolean) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    draw(canvas.getContext('2d')!);
    const tex = new THREE.CanvasTexture(canvas);
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  };
  const pip = (fill: (x: number, y: number) => void) => {
    for (const [gx, gy] of PIPS[value]) fill(64 + gx * 64, 64 + gy * 64);
  };
  const map = make((ctx) => {
    ctx.fillStyle = '#FBF6EC';
    ctx.fillRect(0, 0, size, size);
    pip((x, y) => {
      const r = value === 1 ? 30 : 22;
      const g = ctx.createRadialGradient(x - 4, y - 5, 2, x, y, r);
      g.addColorStop(0, value === 1 ? '#C9283E' : '#3A3552');
      g.addColorStop(1, value === 1 ? '#7E1022' : '#16142A');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }, true);
  // Bump: pips are pressed in.
  const bumpMap = make((ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    pip((x, y) => {
      const r = value === 1 ? 32 : 24;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, '#000000');
      g.addColorStop(0.75, '#404040');
      g.addColorStop(1, '#ffffff');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }, false);
  return { map, bumpMap };
}

// Box face order: +x, -x, +y, -y, +z, -z. Opposite faces add up to 7.
const FACE_VALUES = [3, 4, 1, 6, 2, 5];

/** Rotation that puts `value` on the top face. */
function restingQuaternion(value: number, yaw: number): THREE.Quaternion {
  const e: Record<number, THREE.Euler> = {
    1: new THREE.Euler(0, 0, 0),
    6: new THREE.Euler(Math.PI, 0, 0),
    3: new THREE.Euler(0, 0, Math.PI / 2),
    4: new THREE.Euler(0, 0, -Math.PI / 2),
    2: new THREE.Euler(-Math.PI / 2, 0, 0),
    5: new THREE.Euler(Math.PI / 2, 0, 0),
  };
  const base = new THREE.Quaternion().setFromEuler(e[value]);
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(base);
}

const SIZE = 0.62;

/** A six-sided die resting on a round plastic stand; `roll` throws it and settles on the result. */
export class BoardDie {
  readonly root = new THREE.Group();
  /** Called at each bounce with the die's world position (for dust). */
  onBounce: (at: THREE.Vector3, strength: number) => void = () => {};
  private readonly cube: THREE.Mesh;
  private readonly ringMat = glow('#ffffff', 4);
  private readonly restY = 0.2 + SIZE / 2;

  constructor() {
    const materials = FACE_VALUES.map((v) => {
      const { map, bumpMap } = faceTextures(v);
      return new THREE.MeshPhysicalMaterial({ map, bumpMap, bumpScale: 2, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.15 });
    });
    this.cube = new THREE.Mesh(new RoundedBoxGeometry(SIZE, SIZE, SIZE, 6, 0.09), materials);
    this.cube.castShadow = true;
    this.cube.position.y = this.restY;

    const pedestal = new THREE.Mesh(
      new THREE.LatheGeometry(
        [[0, 0], [0.62, 0], [0.66, 0.04], [0.66, 0.14], [0.6, 0.2], [0, 0.2]].map(([x, y]) => new THREE.Vector2(x, y)),
        64,
      ),
      plastic('#F7F3EA'),
    );
    pedestal.receiveShadow = true;
    pedestal.castShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.025, 12, 80), this.ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.145;
    const trim = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.015, 8, 80), plastic('#FFD45A'));
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 0.2;
    this.root.add(pedestal, ring, trim, this.cube);
    this.show(1);
  }

  /** Tints the ring around the die with the active player's colour. */
  setOwnerColor(color: string) {
    this.ringMat.color.set(color);
    this.ringMat.emissive.set(color);
  }

  show(value: number, yaw = 0.35) {
    this.cube.quaternion.copy(restingQuaternion(value, yaw));
    this.cube.position.set(0, this.restY, 0);
  }

  /** Throws the die up, tumbles it through two bounces, and lands it showing `value`. */
  async roll(value: number, animator: Animator) {
    const end = restingQuaternion(value, Math.random() * Math.PI * 2);
    const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.4, Math.random() - 0.5).normalize();
    const spins = 3 + Math.random() * 2;
    const start = this.cube.quaternion.clone();
    // Arc heights and durations for the throw and its bounces.
    const hops = [
      { h: 1.6, d: 0.46 },
      { h: 0.45, d: 0.22 },
      { h: 0.12, d: 0.12 },
    ];
    const total = hops.reduce((s, h) => s + h.d, 0) + 0.16;
    const drift = new THREE.Vector2((Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25);
    let bounced = 0;
    await animator.tween(total * 1000, (t) => {
      const time = t * total;
      let acc = 0;
      let y = 0;
      for (let i = 0; i < hops.length; i++) {
        const { h, d } = hops[i];
        if (time <= acc + d) {
          const k = (time - acc) / d;
          y = 4 * h * k * (1 - k);
          break;
        }
        acc += d;
        if (i >= bounced) {
          bounced = i + 1;
          const at = new THREE.Vector3();
          this.cube.getWorldPosition(at);
          this.onBounce(at, h);
        }
      }
      const tumble = Math.min(1, time / (total - 0.2));
      const ease = 1 - Math.pow(1 - tumble, 3);
      const spinning = new THREE.Quaternion().setFromAxisAngle(axis, ease * spins * Math.PI * 2).multiply(start);
      const settle = THREE.MathUtils.smoothstep(tumble, 0.55, 1);
      this.cube.quaternion.copy(spinning).slerp(end, settle);
      const side = Math.sin(t * Math.PI);
      this.cube.position.set(drift.x * side, this.restY + y, drift.y * side);
    });
    this.cube.quaternion.copy(end);
    this.cube.position.set(0, this.restY, 0);
  }
}
