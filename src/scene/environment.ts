import * as THREE from 'three';

export interface Environment {
  sun: THREE.DirectionalLight;
  setShadowQuality(high: boolean): void;
  /** Keeps the far end of the room softly dimmed whatever the zoom. */
  updateFog(cameraDistance: number): void;
}

/** Warm dusk of a living room corner: what the far walls fade into. */
const ROOM_HAZE = new THREE.Color('#3B2A22');

/**
 * A tiny stand-in room used only to bake image-based light: warm walls, a dark floor, a bright
 * window where the sun comes from and a lamp glow on the other side. It gives the glossy toys warm
 * reflections without lighting anything flat and white.
 */
function lightingRoom(sunDir: THREE.Vector3) {
  const scene = new THREE.Scene();
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(20, 10, 20),
    [
      new THREE.MeshBasicMaterial({ color: '#6E4E3C', side: THREE.BackSide }),
      new THREE.MeshBasicMaterial({ color: '#6E4E3C', side: THREE.BackSide }),
      new THREE.MeshBasicMaterial({ color: '#8A6A55', side: THREE.BackSide }), // ceiling
      new THREE.MeshBasicMaterial({ color: '#3A2A20', side: THREE.BackSide }), // floor
      new THREE.MeshBasicMaterial({ color: '#6E4E3C', side: THREE.BackSide }),
      new THREE.MeshBasicMaterial({ color: '#6E4E3C', side: THREE.BackSide }),
    ],
  );
  scene.add(box);
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(6, 4.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.7, 2.0) }));
  pane.position.copy(sunDir).multiplyScalar(9);
  pane.lookAt(0, 0, 0);
  scene.add(pane);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2, 1.1) }));
  lamp.position.set(-7, 3.5, 7);
  scene.add(lamp);
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 1.15, 0.95) }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = 4.9;
  scene.add(ceiling);
  return scene;
}

/** Interior light: sunlight through the back-left window, a warm room bounce and a dim haze far off. */
export function buildEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer): Environment {
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 38), THREE.MathUtils.degToRad(235));

  scene.background = ROOM_HAZE.clone();

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(lightingRoom(sunDir), 0.04).texture;
  scene.environmentIntensity = 0.75;
  pmrem.dispose();

  const fog = new THREE.Fog(ROOM_HAZE, 80, 180);
  scene.fog = fog;

  // Warm ceiling bounce above, darker wood bounce below.
  scene.add(new THREE.HemisphereLight('#FFE6C8', '#5A3B2A', 0.85));

  const sun = new THREE.DirectionalLight('#FFDDB0', 2.6);
  sun.position.copy(sunDir).multiplyScalar(40);
  sun.castShadow = true;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 2;
  const cam = sun.shadow.camera;
  cam.left = -22;
  cam.right = 22;
  cam.top = 20;
  cam.bottom = -20;
  cam.near = 5;
  cam.far = 90;
  scene.add(sun, sun.target);

  return {
    sun,
    setShadowQuality(high: boolean) {
      const size = high ? 2048 : 1024;
      if (sun.shadow.mapSize.x === size && sun.shadow.map) return;
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    },
    updateFog(distance: number) {
      fog.near = distance + 30;
      fog.far = distance + 150;
    },
  };
}
