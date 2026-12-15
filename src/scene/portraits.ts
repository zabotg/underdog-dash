import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { HeroDef } from '../game';
import { buildMiniature } from './miniatures';

/**
 * Renders each hero's 3D piece once, in the background, into a transparent PNG for the character cards, using a small
 * throwaway WebGL context so the cards show exactly the piece that will be on the board.
 */
export function renderPortraits(
  heroes: HeroDef[],
  onEach: (heroId: string, url: string) => void = () => {},
  size = 280,
): Record<string, string> {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(size, size, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = false;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.7;
  scene.add(new THREE.HemisphereLight('#EAF2FF', '#8A7A6A', 0.8));
  const key = new THREE.DirectionalLight('#FFF1DE', 2.4);
  key.position.set(1.5, 3, 2.2);
  scene.add(key);
  const camera = new THREE.PerspectiveCamera(26, 1, 0.05, 50);

  // One portrait per task, so the screen shows up first and fills in as they are ready.
  const out: Record<string, string> = {};
  const queue = [...heroes];
  const next = () => {
    const hero = queue.shift();
    if (!hero) {
      pmrem.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      return;
    }
    const piece = buildMiniature(hero);
    piece.rotation.y = -0.5;
    scene.add(piece);
    const box = new THREE.Box3().setFromObject(piece);
    const center = box.getCenter(new THREE.Vector3());
    const radius = box.getSize(new THREE.Vector3()).length() / 2;
    const dist = (radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))) * 0.78;
    camera.position.copy(center).add(new THREE.Vector3(0, 0.6, 1).normalize().multiplyScalar(dist));
    camera.lookAt(center);
    renderer.render(scene, camera);
    out[hero.id] = renderer.domElement.toDataURL('image/png');
    scene.remove(piece);
    onEach(hero.id, out[hero.id]);
    setTimeout(next, 0);
  };
  setTimeout(next, 0);
  return out;
}
