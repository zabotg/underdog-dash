import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface Pose {
  target: THREE.Vector3;
  radius: number;
  polar: number;
  azimuth: number;
}

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * Perspective camera driven by OrbitControls (left drag orbits, right drag pans, wheel zooms), with a
 * fly-in intro, a "recentre" flight, and a gentle follow of the moving piece while the player is not
 * steering the camera themselves.
 */
export class CameraRig {
  // A near plane of 0.5 (the closest zoom is 5) keeps depth precise enough that the printed board
  // top never flickers against the slab when the camera stands far back on small screens.
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.5, 600);
  readonly controls: OrbitControls;
  private readonly bounds: THREE.Box3;
  private home: Pose;
  /** The home view is the quarter-turned one used on tall screens. */
  private tallHome = false;
  private flight: { from: Pose; to: Pose; t: number; duration: number } | null = null;
  private followPoint: THREE.Vector3 | null = null;
  private lastUserInput = -Infinity;
  private clock = 0;
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private width = 1;
  private height = 1;
  /** Follow the moving piece. */
  follow = true;

  constructor(dom: HTMLElement, bounds: THREE.Box3) {
    this.bounds = bounds;
    this.controls = new OrbitControls(this.camera, dom);
    const c = this.controls;
    c.enableDamping = true;
    c.dampingFactor = 0.07;
    c.rotateSpeed = 0.55;
    c.zoomSpeed = 0.9;
    c.panSpeed = 0.9;
    c.minDistance = 5;
    c.maxDistance = 55;
    c.minPolarAngle = 0.12;
    c.maxPolarAngle = 1.33;
    c.screenSpacePanning = false;
    c.zoomToCursor = true;
    // Touch works like a map: one finger drags the table, a pinch zooms toward the fingers, and two
    // fingers moving together turn and tilt the view.
    c.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
    c.addEventListener('start', () => {
      this.lastUserInput = this.clock;
      this.flight = null;
    });
    c.addEventListener('change', () => {
      if (this.isUserSteering()) this.lastUserInput = this.clock;
    });
    this.home = this.computeHome();
    this.applyPose(this.home);
  }

  private isUserSteering() {
    return this.clock - this.lastUserInput < 0.05;
  }

  setViewport(width: number, height: number, insets: Insets) {
    this.width = width;
    this.height = height;
    this.insets = insets;
    this.camera.aspect = width / height;
    // Shift the principal point so the board centres in the area the HUD leaves free.
    const freeCx = insets.left + (width - insets.left - insets.right) / 2;
    const freeCy = insets.top + (height - insets.top - insets.bottom) / 2;
    this.camera.setViewOffset(width, height, width / 2 - freeCx, height / 2 - freeCy, width, height);
    this.camera.updateProjectionMatrix();
    const atHome = !this.flight && this.controls.target.distanceTo(this.home.target) < 0.01;
    this.home = this.computeHome();
    if (atHome) this.applyPose(this.home);
  }

  /**
   * Spherical pose that frames the whole board in the free area. The board is long and thin, so on a
   * tall screen (a phone held upright) it is turned a quarter so its length runs down the screen.
   */
  private computeHome(): Pose {
    const freeW = Math.max(160, this.width - this.insets.left - this.insets.right);
    const freeH = Math.max(160, this.height - this.insets.top - this.insets.bottom);
    const wide = this.fit({ polar: 0.86, azimuth: -0.08 });
    const tall = freeW < freeH ? this.fit({ polar: 0.72, azimuth: Math.PI / 2 - 0.06 }) : wide;
    const home = tall.radius < wide.radius * 0.95 ? tall : wide;
    this.tallHome = home === tall && tall !== wide;
    // Never let the zoom limit cut off the home view (small screens stand further back).
    this.controls.maxDistance = Math.max(55, home.radius * 1.2);
    return home;
  }

  private fit(angles: { polar: number; azimuth: number }): Pose {
    const target = this.bounds.getCenter(new THREE.Vector3());
    target.y = 0.6;
    const pose: Pose = { target, radius: 30, ...angles };
    const corners: THREE.Vector3[] = [];
    for (const x of [this.bounds.min.x, this.bounds.max.x])
      for (const y of [this.bounds.min.y, this.bounds.max.y])
        for (const z of [this.bounds.min.z, this.bounds.max.z]) corners.push(new THREE.Vector3(x, y, z));
    const freeW = Math.max(160, this.width - this.insets.left - this.insets.right);
    const freeH = Math.max(160, this.height - this.insets.top - this.insets.bottom);
    const limX = freeW / this.width;
    const limY = freeH / this.height;
    const cam = this.camera.clone();
    cam.clearViewOffset();
    cam.aspect = this.width / this.height;
    cam.updateProjectionMatrix();
    let lo = 8;
    let hi = 120;
    for (let i = 0; i < 24; i++) {
      const r = (lo + hi) / 2;
      this.placeCamera(cam, { ...pose, radius: r });
      const fits = corners.every((p) => {
        const v = p.clone().project(cam);
        return Math.abs(v.x) <= limX * 0.96 && Math.abs(v.y) <= limY * 0.96 && v.z < 1;
      });
      if (fits) hi = r;
      else lo = r;
    }
    pose.radius = hi;
    return pose;
  }

  private placeCamera(cam: THREE.Camera, pose: Pose) {
    const offset = new THREE.Vector3().setFromSphericalCoords(pose.radius, pose.polar, pose.azimuth);
    cam.position.copy(pose.target).add(offset);
    cam.lookAt(pose.target);
    cam.updateMatrixWorld();
  }

  private applyPose(pose: Pose) {
    this.controls.target.copy(pose.target);
    this.placeCamera(this.camera, pose);
    this.controls.update();
  }

  private currentPose(): Pose {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const s = new THREE.Spherical().setFromVector3(offset);
    return { target: this.controls.target.clone(), radius: s.radius, polar: s.phi, azimuth: s.theta };
  }

  private fly(to: Pose, duration: number, from = this.currentPose()) {
    let dAz = to.azimuth - from.azimuth;
    while (dAz > Math.PI) dAz -= Math.PI * 2;
    while (dAz < -Math.PI) dAz += Math.PI * 2;
    this.flight = { from, to: { ...to, azimuth: from.azimuth + dAz }, t: 0, duration };
  }

  /** Sweeping fly-in from high above. */
  intro(duration = 3.4) {
    const from: Pose = {
      target: this.home.target.clone().add(new THREE.Vector3(0, 2, -4)),
      radius: this.home.radius * 1.9,
      polar: 0.35,
      azimuth: this.home.azimuth + 1.25,
    };
    this.applyPose(from);
    this.fly(this.home, duration, from);
  }

  recenter() {
    this.followPoint = null;
    this.fly(this.home, 1.4);
  }

  /** Ask the camera to drift toward a point of interest (ignored while the user is steering). */
  focus(point: THREE.Vector3) {
    this.followPoint = point.clone();
  }

  update(dt: number) {
    this.clock += dt;
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.duration);
      const e = easeInOutCubic(f.t);
      this.applyPose({
        target: f.from.target.clone().lerp(f.to.target, e),
        radius: THREE.MathUtils.lerp(f.from.radius, f.to.radius, e),
        polar: THREE.MathUtils.lerp(f.from.polar, f.to.polar, e),
        azimuth: THREE.MathUtils.lerp(f.from.azimuth, f.to.azimuth, e),
      });
      if (f.t >= 1) this.flight = null;
      return;
    }
    // On a tall screen the home view already shows the whole board; following there would only push
    // half of it off screen, so the camera follows only once the player has zoomed in.
    const zoomedIn = this.camera.position.distanceTo(this.controls.target) < this.home.radius * 0.8;
    if (this.follow && this.followPoint && this.clock - this.lastUserInput > 2.5 && (!this.tallHome || zoomedIn)) {
      const desired = this.followPoint.clone();
      desired.y = Math.max(0.4, desired.y * 0.5);
      const delta = desired.sub(this.controls.target).multiplyScalar(1 - Math.exp(-dt * 1.6));
      this.controls.target.add(delta);
      this.camera.position.add(delta);
    }
    // Keep the orbit centre over the board. The camera moves along with any correction: moving only the
    // centre would make the view swing around a point the player cannot see.
    const margin = 4;
    const t = this.controls.target;
    const before = t.clone();
    t.x = THREE.MathUtils.clamp(t.x, this.bounds.min.x - margin, this.bounds.max.x + margin);
    t.z = THREE.MathUtils.clamp(t.z, this.bounds.min.z - margin, this.bounds.max.z + margin);
    t.y = THREE.MathUtils.clamp(t.y, -2, 4);
    this.camera.position.add(t.clone().sub(before));
    this.controls.update(dt);
  }

  get flying() {
    return this.flight !== null;
  }
}
