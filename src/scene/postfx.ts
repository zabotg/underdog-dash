import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/** cinema: ambient occlusion at up to 1.5x pixel ratio; high: 1.25x; medium: 1x with lighter bloom. */
export type Quality = 'cinema' | 'high' | 'medium';
export const QUALITY_ORDER: Quality[] = ['cinema', 'high', 'medium'];

/** Vignette and a gentle warm grade, applied in linear space before tone mapping. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.32 },
    uWarmth: { value: 0.04 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    uniform float uWarmth;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 d = (vUv - 0.5) * vec2(1.15, 1.0);
      float v = smoothstep(0.9, 0.2, length(d));
      c.rgb *= mix(1.0 - uVignette, 1.0, v);
      c.rgb *= vec3(1.0 + uWarmth, 1.0, 1.0 - uWarmth);
      gl_FragColor = c;
    }`,
};

/**
 * Render pipeline: scene (MSAA, half-float) → ground-truth ambient occlusion → bloom on emissive
 * highlights → vignette/grade → filmic tone mapping. Only "cinema" runs the (expensive) AO pass.
 */
export class PostFX {
  readonly composer: EffectComposer;
  private readonly gtao: GTAOPass;
  private readonly bloom: UnrealBloomPass;
  private readonly renderer: THREE.WebGLRenderer;
  private quality: Quality = 'high';

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    this.renderer = renderer;
    const size = renderer.getSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));

    this.gtao = new GTAOPass(scene, camera, size.x, size.y);
    this.gtao.blendIntensity = 0.85;
    this.gtao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.6, thickness: 1.2, scale: 1, samples: 16 });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    this.gtao.enabled = false;
    this.composer.addPass(this.gtao);

    // Threshold sits above sunlit surfaces (~1.0 in linear HDR) so only emissive accents glow.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.55, 0.45, 1.6);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new ShaderPass(GradeShader));
    this.composer.addPass(new OutputPass());
  }

  get current(): Quality {
    return this.quality;
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.gtao.enabled = q === 'cinema';
    this.bloom.strength = q === 'medium' ? 0.4 : 0.55;
    this.resize();
  }

  resize() {
    const size = this.renderer.getSize(new THREE.Vector2());
    const dpr = window.devicePixelRatio || 1;
    const ratio = Math.min(dpr, { medium: 1, high: 1.25, cinema: 1.5 }[this.quality]);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(size.x, size.y, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(size.x, size.y);
  }

  render(dt: number) {
    this.composer.render(dt);
  }
}
