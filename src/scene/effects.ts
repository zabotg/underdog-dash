import * as THREE from 'three';
import { softDotTexture } from './materials';

interface Burst {
  points: THREE.Points;
  velocities: Float32Array;
  life: number;
  age: number;
  gravity: number;
  drag: number;
}

interface Confetti {
  mesh: THREE.InstancedMesh;
  pos: THREE.Vector3[];
  vel: THREE.Vector3[];
  rot: THREE.Euler[];
  spin: THREE.Vector3[];
  age: number;
}

/** Short-lived particle effects: dust puffs, sparkles and confetti. Advanced by the frame loop. */
export class Effects {
  private readonly bursts: Burst[] = [];
  private confetti: Confetti | null = null;
  private readonly scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  private burst(
    at: THREE.Vector3,
    count: number,
    opts: { color: THREE.ColorRepresentation; size: number; speed: number; up: number; life: number; gravity: number; additive?: boolean; spread?: number },
  ) {
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = opts.speed * (0.4 + Math.random() * 0.6);
      const spread = opts.spread ?? 0.1;
      positions.set([at.x + Math.cos(a) * spread, at.y + Math.random() * 0.05, at.z + Math.sin(a) * spread], i * 3);
      velocities.set([Math.cos(a) * s, opts.up * (0.5 + Math.random()), Math.sin(a) * s], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: opts.color,
      size: opts.size,
      map: softDotTexture(),
      transparent: true,
      depthWrite: false,
      blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      opacity: 1,
    });
    const points = new THREE.Points(geo, mat);
    this.scene.add(points);
    this.bursts.push({ points, velocities, life: opts.life, age: 0, gravity: opts.gravity, drag: 2.2 });
  }

  dust(at: THREE.Vector3, strength = 1) {
    this.burst(at, Math.round(14 * strength) + 4, {
      color: '#EADBC3',
      size: 0.22,
      speed: 1.1 * strength,
      up: 0.5,
      life: 0.7,
      gravity: 0.6,
      spread: 0.18,
    });
  }

  /** Soap bubbles drifting up. */
  bubbles(at: THREE.Vector3) {
    this.burst(at, 14, { color: '#F4F8FF', size: 0.16, speed: 0.35, up: 1.1, life: 1.3, gravity: -0.3, spread: 0.2 });
  }

  /** Beans and sauce splashing out of a puddle. */
  splash(at: THREE.Vector3) {
    this.burst(at, 26, { color: '#6B3A1F', size: 0.13, speed: 1.4, up: 1.8, life: 0.8, gravity: 4.5, spread: 0.15 });
  }

  /** A burst of white and red bits when the bowling ball knocks a piece down. */
  strike(at: THREE.Vector3) {
    this.burst(at, 30, { color: '#FFFFFF', size: 0.14, speed: 2.4, up: 2.0, life: 0.8, gravity: 5, spread: 0.1 });
    this.burst(at, 14, { color: '#E5484D', size: 0.12, speed: 2.0, up: 2.2, life: 0.8, gravity: 5, spread: 0.1 });
  }

  sparkle(at: THREE.Vector3, color: THREE.ColorRepresentation) {
    this.burst(at, 60, { color, size: 0.14, speed: 1.8, up: 2.2, life: 1.1, gravity: 2.5, additive: true });
    this.burst(at, 24, { color: '#ffffff', size: 0.09, speed: 1.2, up: 3, life: 0.9, gravity: 3, additive: true });
  }

  celebrate(at: THREE.Vector3, colors: string[]) {
    this.clearConfetti();
    const count = 260;
    const mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.07, 0.11),
      new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.6, metalness: 0.1 }),
      count,
    );
    const palette = [...colors, '#FFFFFF', '#F2C14E', '#FF7A9C'].map((c) => new THREE.Color(c));
    const pos: THREE.Vector3[] = [];
    const vel: THREE.Vector3[] = [];
    const rot: THREE.Euler[] = [];
    const spin: THREE.Vector3[] = [];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 1 + Math.random() * 2.5;
      pos.push(at.clone().add(new THREE.Vector3(0, 0.8, 0)));
      vel.push(new THREE.Vector3(Math.cos(a) * s, 4 + Math.random() * 4, Math.sin(a) * s));
      rot.push(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
      spin.push(new THREE.Vector3(Math.random() * 10 - 5, Math.random() * 10 - 5, Math.random() * 10 - 5));
      mesh.setColorAt(i, palette[i % palette.length]);
    }
    this.scene.add(mesh);
    this.confetti = { mesh, pos, vel, rot, spin, age: 0 };
  }

  clearConfetti() {
    if (!this.confetti) return;
    this.scene.remove(this.confetti.mesh);
    this.confetti.mesh.geometry.dispose();
    this.confetti = null;
  }

  update(dt: number) {
    for (let b = this.bursts.length - 1; b >= 0; b--) {
      const burst = this.bursts[b];
      burst.age += dt;
      const pos = burst.points.geometry.attributes.position as THREE.BufferAttribute;
      const v = burst.velocities;
      const damp = Math.exp(-burst.drag * dt);
      for (let i = 0; i < pos.count; i++) {
        v[i * 3] *= damp;
        v[i * 3 + 2] *= damp;
        v[i * 3 + 1] -= burst.gravity * dt;
        pos.setXYZ(i, pos.getX(i) + v[i * 3] * dt, pos.getY(i) + v[i * 3 + 1] * dt, pos.getZ(i) + v[i * 3 + 2] * dt);
      }
      pos.needsUpdate = true;
      const k = burst.age / burst.life;
      (burst.points.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - k * k);
      if (k >= 1) {
        this.scene.remove(burst.points);
        burst.points.geometry.dispose();
        (burst.points.material as THREE.Material).dispose();
        this.bursts.splice(b, 1);
      }
    }
    const c = this.confetti;
    if (c) {
      c.age += dt;
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const one = new THREE.Vector3(1, 1, 1);
      for (let i = 0; i < c.pos.length; i++) {
        c.vel[i].y -= 6 * dt;
        c.vel[i].multiplyScalar(Math.exp(-1.6 * dt));
        // Flutter: terminal fall speed and sideways drift.
        c.vel[i].y = Math.max(c.vel[i].y, -1.1);
        c.vel[i].x += Math.sin(c.age * 3 + i) * 0.6 * dt;
        c.pos[i].addScaledVector(c.vel[i], dt);
        c.rot[i].x += c.spin[i].x * dt;
        c.rot[i].y += c.spin[i].y * dt;
        c.rot[i].z += c.spin[i].z * dt;
        m.compose(c.pos[i], q.setFromEuler(c.rot[i]), one);
        c.mesh.setMatrixAt(i, m);
      }
      c.mesh.instanceMatrix.needsUpdate = true;
      if (c.age > 9) this.clearConfetti();
    }
  }
}
