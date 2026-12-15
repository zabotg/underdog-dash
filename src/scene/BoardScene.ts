import * as THREE from 'three';
import { BALANCE, getNode, type GameEvent, type GameState, type HeroDef, type TrackDef } from '../game';
import { Animator, easeInOut } from './animator';
import { CameraRig, type Insets } from './cameraRig';
import { BoardDie } from './die';
import { Effects } from './effects';
import { buildEnvironment, type Environment } from './environment';
import { TILE_RADIUS, makeTextSprite, seeded, tileTop } from './layout';
import { glow } from './materials';
import { buildMiniature, moveStyleOf, type MoveStyle } from './miniatures';
import { PostFX, QUALITY_ORDER, type Quality } from './postfx';
import { bootStep } from '../bootLog';
import { buildBoard, spotKey, type BoardPieces } from './board';
import { buildRoom } from './room';

export type { Insets, Quality };

interface Token {
  playerId: string;
  index: number;
  hero: HeroDef;
  style: MoveStyle;
  group: THREE.Group;
  figure: THREE.Object3D;
  crown: THREE.Object3D;
  skipLabel: THREE.Sprite;
  targetRing: THREE.Mesh;
  /** Height of the figure's top, in world units. */
  height: number;
  nodeId: string;
}

interface Highlight {
  group: THREE.Group;
  ring: THREE.Mesh;
  label: THREE.Sprite;
  index: number;
}

const TOKEN_SCALE = 1.45;

/** Parameters of the generic walk cycles used by most characters. */
interface Gait {
  ms: number;
  /** Little hops per space. */
  hops: number;
  height: number;
  /** Stretch in the air, squash on landing. */
  squash?: number;
  /** Side-to-side rocking. */
  tilt?: number;
  /** Leaning into the move. */
  lean?: number;
  /** Random trembling. */
  shake?: number;
  /** Forward somersaults per space. */
  flips?: number;
  /** Squeezing along the direction of travel. */
  accordion?: number;
  dust?: number;
}

const GAITS: Record<string, Gait> = {
  run: { ms: 300, hops: 2, height: 0.14, squash: 0.06, lean: 0.25, dust: 0.4 },
  scoot: { ms: 420, hops: 3, height: 0.035, tilt: 0.14, dust: 0.3 },
  pop: { ms: 380, hops: 3, height: 0.26, squash: 0.12, shake: 0.02, dust: 0.2 },
  rattle: { ms: 360, hops: 1, height: 0.02, shake: 0.03, lean: -0.08, dust: 0.5 },
  squeeze: { ms: 520, hops: 1, height: 0.08, accordion: 0.45, dust: 0.3 },
  stomp: { ms: 440, hops: 1, height: 0.36, squash: 0.28, dust: 1 },
  tumble: { ms: 440, hops: 1, height: 0.45, flips: 1, dust: 0.5 },
  boing: { ms: 560, hops: 1, height: 1.05, squash: 0.45, dust: 0.7 },
  rock: { ms: 460, hops: 2, height: 0.03, tilt: 0.38, dust: 0.3 },
  flutter: { ms: 420, hops: 1, height: 0.55, lean: 0.35, dust: 0.2 },
  crawl: { ms: 620, hops: 1, height: 0.0, accordion: 0.25 },
  // Thrown across several spaces in one arc by a power.
  leapSpring: { ms: 700, hops: 1, height: 1.6, squash: 0.45, dust: 0.8 },
  leapThrow: { ms: 620, hops: 1, height: 1.0, flips: 1, dust: 0.8 },
  leapRocket: { ms: 620, hops: 1, height: 1.3, lean: -0.5, dust: 1.2 },
  leapPop: { ms: 420, hops: 1, height: 0.7, squash: 0.3, shake: 0.03, dust: 0.3 },
  leapCone: { ms: 520, hops: 1, height: 0.9, flips: 1, dust: 0.6 },
};

/** Forced moves that cross several spaces in a single arc instead of space by space. */
const LEAPS: Record<string, string> = { spring: 'leapSpring', cart: 'leapThrow', pressure: 'leapRocket', popcorn: 'leapPop', cone: 'leapCone' };

/** Speech bubbles for the characters' small reactions. */
const QUIRK_TEXT: Record<string, string> = {
  attracted: 'Grudou!',
  slipped: 'Escorregou!',
  scared: 'Que susto!',
  battery: 'Acabou a pilha!',
  fell: 'Caiu sentado!',
  deflated: 'Sem pressão...',
  knockedOver: 'Tombou!',
};
const CHEVRON_Y = 0.45;

/**
 * Renders a race. It knows nothing about rules: `sync(state)` makes the board show a state,
 * `play(events, state)` animates the events that led to it, then syncs.
 */
export class BoardScene {
  /** Called when the player clicks a space that is currently offered as a route. */
  onRoutePick: (nodeId: string) => void = () => {};
  /** Called when the player clicks a piece while a power is waiting for a target. */
  onTokenPick: (playerId: string) => void = () => {};
  /** Called as each event starts animating (for sound). */
  onEvent: (ev: GameEvent) => void = () => {};
  /** Called when the renderer lowers quality on its own because frames are slow. */
  onQualityChange: (q: Quality, automatic: boolean) => void = () => {};

  private readonly container: HTMLElement;
  private track: TrackDef;
  private readonly heroes: Record<string, HeroDef>;
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly rig: CameraRig;
  private readonly post: PostFX;
  private readonly env: Environment;
  private readonly animator = new Animator();
  private readonly timer = new THREE.Timer();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private board: BoardPieces;
  private readonly die = new BoardDie();
  private readonly effects: Effects;
  private tokens = new Map<string, Token>();
  private readonly highlights = new Map<string, Highlight>();
  private readonly puddles = new Map<string, THREE.Group>();
  private readonly slimes = new Map<string, THREE.Mesh>();
  private readonly marker = new THREE.Group();
  private readonly markerMat = glow('#ffffff', 5);
  private readonly flows = new Map<string, THREE.Vector3>();
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private routeOptions: string[] = [];
  private powerTargets = new Set<string>();
  private preview = new Set<string>();
  private currentPlayerId = '';
  private elapsed = 0;
  private pointerDown: { x: number; y: number; t: number } | null = null;
  private perf = { frames: 0, time: 0, settled: 0 };
  /** Lower quality automatically when the frame rate drops. */
  autoQuality = true;
  private cpuMs = 0;
  private readonly frameTimes: number[] = [];

  constructor(container: HTMLElement, track: TrackDef, heroes: Record<string, HeroDef>) {
    this.container = container;
    this.track = track;
    this.heroes = heroes;

    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // The board is static most of the time: shadows are re-rendered only while something moves.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    container.appendChild(this.renderer.domElement);

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) this.animator.speed = 0.35;

    bootStep('renderizador');
    this.env = buildEnvironment(this.scene, this.renderer);
    bootStep('ambiente');
    this.env.setShadowQuality(true);
    this.board = buildBoard(track);
    this.scene.add(this.board.root);
    bootStep('tabuleiro');
    this.scene.add(buildRoom(new THREE.Box3().setFromObject(this.board.root)));
    bootStep('mesa e cômodo');
    const dieSpot = this.board.dieSpot;
    this.die.root.position.copy(dieSpot);
    this.scene.add(this.die.root);
    this.effects = new Effects(this.scene);
    this.die.onBounce = (at, strength) => this.effects.dust(at.setY(dieSpot.y + 0.2), Math.min(1.2, strength));
    this.buildMarker();
    this.marker.visible = false;
    this.computeFlows();

    const bounds = new THREE.Box3().setFromPoints(track.nodes.map((n) => tileTop(track, n)));
    bounds.expandByVector(new THREE.Vector3(0.9, 0.6, 0.9));
    this.rig = new CameraRig(this.renderer.domElement, bounds);
    this.post = new PostFX(this.renderer, this.scene, this.rig.camera);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', (e) => (this.pointerDown = { x: e.clientX, y: e.clientY, t: performance.now() }));
    dom.addEventListener('pointerup', (e) => this.onPointerUp(e));
    dom.addEventListener('pointermove', (e) => this.onPointerMove(e));
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    this.rig.intro();
    this.renderer.setAnimationLoop((time) => this.frame(time));
  }

  /** Switches to another board (all boards share the same footprint, so the camera and room stay). */
  setTrack(track: TrackDef) {
    if (track === this.track) return;
    this.animator.flush();
    this.track = track;
    this.scene.remove(this.board.root);
    this.board.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const mat of [m.material].flat()) {
        (mat as THREE.MeshStandardMaterial).map?.dispose();
        mat.dispose();
      }
    });
    this.board = buildBoard(track);
    this.scene.add(this.board.root);
    for (const h of this.highlights.values()) this.scene.remove(h.group);
    this.highlights.clear();
    for (const p of this.puddles.values()) this.scene.remove(p);
    this.puddles.clear();
    for (const s of this.slimes.values()) this.scene.remove(s);
    this.slimes.clear();
    for (const t of this.tokens.values()) this.scene.remove(t.group);
    this.tokens.clear();
    this.computeFlows();
    this.renderer.shadowMap.needsUpdate = true;
  }

  private computeFlows() {
    const track = this.track;
    this.flows.clear();
    for (const n of track.nodes) {
      const pred = track.nodes.find((p) => p.next.some((l) => l.to === n.id));
      const succ = n.next[0] ? getNode(track, n.next[0].to) : undefined;
      const a = pred ?? n;
      const b = succ ?? n;
      const d = new THREE.Vector3(b.pos.x - a.pos.x, 0, b.pos.z - a.pos.z);
      this.flows.set(n.id, d.lengthSq() > 0 ? d.normalize() : new THREE.Vector3(0, 0, 1));
    }
  }

  /** Spaces of different laps can share a tile: pieces on either stand together. */
  private sameSpot(a: string, b: string) {
    return a === b || (a !== '' && b !== '' && spotKey(getNode(this.track, a)) === spotKey(getNode(this.track, b)));
  }

  setInsets(insets: Insets) {
    this.insets = insets;
    this.resize();
  }

  setQuality(q: Quality) {
    this.post.setQuality(q);
    this.env.setShadowQuality(q !== 'media');
    this.renderer.shadowMap.needsUpdate = true;
    this.perf = { frames: 0, time: 0, settled: 0 };
    this.frameTimes.length = 0;
  }

  get quality(): Quality {
    return this.post.current;
  }

  recenterCamera() {
    this.rig.recenter();
  }

  /** CSS-pixel position of a space's centre on screen. */
  screenPositionOf(nodeId: string): { x: number; y: number } {
    return this.toScreen(tileTop(this.track, getNode(this.track, nodeId)));
  }

  /** CSS-pixel position of a piece on screen. */
  screenPositionOfPlayer(playerId: string): { x: number; y: number } {
    const t = this.tokens.get(playerId)!;
    return this.toScreen(t.group.position.clone().setY(t.group.position.y + t.height * 0.5));
  }

  private toScreen(world: THREE.Vector3) {
    const p = world.clone().project(this.rig.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height };
  }

  get cameraBusy(): boolean {
    return this.rig.flying;
  }

  /** Emphasises the pieces an option of a power would affect (null clears). */
  previewTargets(ids: string[] | null) {
    this.preview = new Set(ids ?? []);
  }

  /** Makes the board show `state` without animation. Safe to call at any time. */
  sync(state: GameState) {
    this.animator.flush();
    this.renderer.shadowMap.needsUpdate = true;
    const ids = new Set(state.players.map((p) => p.id));
    for (const [id, token] of this.tokens) {
      if (!ids.has(id) || token.hero.id !== state.players.find((p) => p.id === id)?.heroId) {
        this.scene.remove(token.group);
        this.tokens.delete(id);
      }
    }
    state.players.forEach((player, index) => {
      let token = this.tokens.get(player.id);
      if (!token) token = this.createToken(player.id, index, player.heroId);
      token.nodeId = player.nodeId;
      token.crown.visible = state.winner === player.id;
      token.skipLabel.visible = player.skipTurns > 0 && state.phase !== 'finished';
      token.figure.position.set(0, 0.06, 0);
      token.figure.scale.set(1, 1, 1);
      token.figure.rotation.set(0, token.figure.rotation.y, 0);
      const ball = token.figure.getObjectByName('ball');
      if (ball) ball.rotation.set(ball.rotation.x, 0, 0);
    });
    for (const token of this.tokens.values()) token.group.position.copy(this.slotPosition(token.playerId));

    this.currentPlayerId = state.players[state.currentPlayer].id;
    this.markerMat.color.set(this.currentHero().color);
    this.markerMat.emissive.set(this.currentHero().color);
    this.marker.visible = state.phase !== 'finished';

    this.die.setOwnerColor(this.currentHero().color);

    this.routeOptions = [...state.routeOptions];
    for (const [id, h] of this.highlights) h.group.visible = this.routeOptions.includes(id);
    this.routeOptions.forEach((id, i) => this.showHighlight(id, i + 1));
    const lit = new Set(this.routeOptions.map((id) => this.board.tileTops.get(id)));
    for (const top of new Set(this.board.tileTops.values())) {
      const on = lit.has(top);
      top.emissive.set(on ? '#FFE9B0' : '#000000');
      top.emissiveIntensity = on ? 0.5 : 0;
    }

    this.powerTargets = new Set(state.pending?.options.flatMap((o) => o.targets) ?? []);
    this.preview.clear();

    for (const [nodeId, puddle] of this.puddles) {
      if (state.puddles[nodeId] === undefined) {
        this.scene.remove(puddle);
        this.puddles.delete(nodeId);
      }
    }
    for (const nodeId of Object.keys(state.puddles)) if (!this.puddles.has(nodeId)) this.addPuddle(nodeId).scale.setScalar(1);
    for (const [nodeId, slime] of this.slimes) {
      if (state.slime[nodeId] === undefined) {
        this.scene.remove(slime);
        this.slimes.delete(nodeId);
      }
    }
    for (const nodeId of Object.keys(state.slime)) if (!this.slimes.has(nodeId)) this.addSlime(nodeId).scale.setScalar(1);
    this.renderer.domElement.style.cursor = '';
  }

  /** Animates the events in order, then syncs to the final state. */
  async play(events: GameEvent[], finalState: GameState) {
    for (const ev of events) {
      this.onEvent(ev);
      switch (ev.type) {
        case 'rolled':
          this.die.setOwnerColor(this.heroOf(ev.playerId).color);
          await this.die.roll(ev.value, this.animator);
          break;
        case 'moved':
          await this.travel(this.tokens.get(ev.playerId)!, ev.to, this.tokens.get(ev.playerId)!.style);
          break;
        case 'struck':
          await this.struck(ev.targetId, ev.resisted);
          break;
        case 'chasedTail': {
          const fig = this.tokens.get(ev.playerId)!.figure;
          const y0 = fig.rotation.y;
          this.floatText(ev.playerId, 'Correu atrás do rabo!', this.heroOf(ev.playerId).color);
          await this.animator.tween(900, (t) => (fig.rotation.y = y0 + easeInOut(t) * Math.PI * 4));
          break;
        }
        case 'fetched':
          this.floatText(ev.playerId, 'Vai buscar!', this.heroOf(ev.playerId).color);
          await this.animator.wait(250);
          break;
        case 'blocked': {
          const mover = this.tokens.get(ev.moverId)!;
          this.effects.strike(mover.group.position.clone().setY(mover.group.position.y + 0.3));
          await this.floatText(ev.playerId, 'Via interditada!', this.heroOf(ev.playerId).color);
          break;
        }
        case 'popped': {
          const token = this.tokens.get(ev.playerId)!;
          this.effects.sparkle(token.group.position.clone().setY(token.group.position.y + 0.5), '#FFF3C4');
          this.floatText(ev.playerId, 'Estourei!', token.hero.color);
          await this.animator.wait(200);
          break;
        }
        case 'collected': {
          const target = this.tokens.get(ev.targetId)!;
          this.effects.sparkle(target.group.position.clone().setY(target.group.position.y + 0.4), this.heroOf(ev.playerId).color);
          this.floatText(ev.targetId, 'Sobe aí!', this.heroOf(ev.playerId).color);
          break;
        }
        case 'jammed':
          await this.shake(ev.playerId, 'Rodinha travou!');
          break;
        case 'squeezed':
          await this.squeeze(ev.playerId, ev.mode);
          break;
        case 'screamed':
          await this.shake(ev.playerId, 'AAAAAAAAA!', 1.6);
          break;
        case 'pressureRose': {
          const token = this.tokens.get(ev.playerId)!;
          this.effects.dust(token.group.position.clone().setY(token.group.position.y + token.height), 0.4);
          await this.shake(ev.playerId, `Pressão ${ev.charges}/${BALANCE.pressureCharges}`, 0.6);
          break;
        }
        case 'exploded': {
          const token = this.tokens.get(ev.playerId)!;
          this.effects.strike(token.group.position.clone().setY(token.group.position.y + 0.3));
          this.effects.dust(token.group.position.clone(), 1.6);
          await this.floatText(ev.playerId, 'Vai explodir!', token.hero.color);
          break;
        }
        case 'rewound':
          await this.rewind(ev.playerId, ev.moves);
          break;
        case 'boinged': {
          const mola = this.tokens.get(ev.playerId)!;
          this.floatText(ev.playerId, 'Boing!', mola.hero.color);
          await this.animator.tween(260, (t) => {
            const k = Math.sin(t * Math.PI) * 0.45;
            mola.figure.scale.set(1 + k * 0.4, 1 - k, 1 + k * 0.4);
          });
          mola.figure.scale.set(1, 1, 1);
          break;
        }
        case 'wobbled':
          this.floatText(ev.playerId, 'Opa!', this.heroOf(ev.playerId).color);
          break;
        case 'quirk':
          await this.shake(ev.playerId, QUIRK_TEXT[ev.quirk] ?? '!', 0.8);
          break;
        case 'copied': {
          const token = this.tokens.get(ev.playerId)!;
          this.effects.sparkle(token.group.position.clone().setY(token.group.position.y + token.height), this.heroes[ev.heroId].color);
          await this.floatText(ev.playerId, `Copiou ${this.heroes[ev.heroId].name}!`, this.heroes[ev.heroId].color);
          break;
        }
        case 'slimeLaid': {
          for (const [nodeId, slime] of this.slimes) {
            if (slime.userData.owner === ev.playerId && !ev.nodes.includes(nodeId)) {
              this.scene.remove(slime);
              this.slimes.delete(nodeId);
            }
          }
          const fresh = ev.nodes.filter((n) => !this.slimes.has(n)).map((n) => this.addSlime(n, ev.playerId));
          await this.animator.tween(300, (t) => fresh.forEach((m) => m.scale.setScalar(easeInOut(t))));
          break;
        }
        case 'slimed': {
          const slime = this.slimes.get(ev.nodeId);
          if (slime) {
            this.slimes.delete(ev.nodeId);
            this.scene.remove(slime);
          }
          this.tokens.get(ev.playerId)!.skipLabel.visible = true;
          await this.shake(ev.playerId, 'Grudou na gosma!');
          break;
        }
        case 'special': {
          const token = this.tokens.get(ev.playerId)!;
          const at = token.group.position.clone().setY(token.group.position.y + 0.3);
          if (ev.special === 'boost') {
            this.effects.sparkle(at, '#1FBF75');
            await this.floatText(ev.playerId, 'Embalo! +2', '#1FBF75');
          } else if (ev.special === 'banana') {
            const fig = token.figure;
            const y0 = fig.rotation.y;
            this.floatText(ev.playerId, 'Casca de banana!', '#C9A000');
            await this.animator.tween(520, (t) => {
              fig.rotation.y = y0 + easeInOut(t) * Math.PI * 2;
              fig.rotation.z = Math.sin(t * Math.PI) * 0.35;
            });
            fig.rotation.set(0, y0, 0);
          } else {
            this.effects.sparkle(at, '#8E5CF7');
            await this.floatText(ev.playerId, 'Joga de novo!', '#8E5CF7');
          }
          break;
        }
        case 'toppled':
          await this.topple(ev.playerId);
          break;
        case 'puddlePlaced':
          await this.placePuddle(ev.nodeId);
          break;
        case 'puddleTriggered': {
          const at = tileTop(this.track, getNode(this.track, ev.nodeId));
          this.effects.splash(at.clone().setY(at.y + 0.05));
          this.floatText(ev.playerId, 'Feijão!', '#6B3A1F');
          const puddle = this.puddles.get(ev.nodeId);
          if (puddle) {
            this.puddles.delete(ev.nodeId);
            await this.animator.tween(260, (t) => puddle.scale.setScalar(1 - t));
            this.scene.remove(puddle);
          }
          break;
        }
        case 'forcedMove':
          await this.forcedMove(ev.playerId, ev.path, ev.direction, ev.cause);
          break;
        case 'redirected': {
          const token = this.tokens.get(ev.playerId)!;
          this.effects.bubbles(token.group.position.clone().setY(token.group.position.y + 0.3));
          await this.floatText(ev.playerId, 'Escorregou pra frente!', token.hero.color);
          break;
        }
        case 'swapped':
          await this.swap(ev.playerId, ev.a, ev.b);
          break;
        case 'turnSkipped': {
          const token = this.tokens.get(ev.playerId)!;
          token.skipLabel.visible = false;
          await this.floatText(ev.playerId, 'Perde a vez', '#2B2F45');
          break;
        }
        case 'turnEnded':
          await this.animator.wait(200);
          this.currentPlayerId = ev.nextPlayerId;
          this.markerMat.color.set(this.currentHero().color);
          this.markerMat.emissive.set(this.currentHero().color);
          break;
        case 'won':
          await this.celebrate(ev.playerId);
          break;
        case 'restarted':
          this.effects.clearConfetti();
          this.rig.recenter();
          break;
        case 'powerOffered': {
          const token = this.tokens.get(ev.playerId)!;
          this.effects.sparkle(token.group.position.clone().setY(token.group.position.y + token.height), token.hero.color);
          break;
        }
        case 'powerSkipped':
        case 'routeChoiceRequired':
        case 'roundEnded':
          break;
      }
    }
    this.sync(finalState);
  }

  // ---------------------------------------------------------------- building

  private buildMarker() {
    const chevron = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.24, 32), this.markerMat);
    chevron.rotation.x = Math.PI;
    chevron.name = 'chevron';
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.025, 12, 64), this.markerMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.02;
    ring.name = 'ring';
    this.marker.add(chevron, ring);
    this.scene.add(this.marker);
  }

  private createToken(playerId: string, index: number, heroId: string): Token {
    const hero = this.heroes[heroId];
    const group = buildMiniature(hero);
    group.scale.setScalar(TOKEN_SCALE);
    const figure = group.getObjectByName('figure')!;
    const height = new THREE.Box3().setFromObject(group).max.y;

    const crown = new THREE.Group();
    const gold = new THREE.MeshStandardMaterial({ color: '#F2C14E', metalness: 1, roughness: 0.25 });
    crown.add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.09, 0.06, 32, 1, true), gold));
    for (let i = 0; i < 5; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.08, 16), gold);
      const a = (i / 5) * Math.PI * 2;
      spike.position.set(Math.cos(a) * 0.095, 0.065, Math.sin(a) * 0.095);
      crown.add(spike);
    }
    crown.position.y = height + 0.06;
    crown.visible = false;

    const skipLabel = makeTextSprite('Perde a vez', { size: 0.24, color: '#ffffff', background: 'rgba(43,47,69,0.92)' });
    skipLabel.position.y = height + 0.32;
    skipLabel.visible = false;

    const targetRing = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.03, 10, 48), glow('#ffffff', 4));
    targetRing.rotation.x = Math.PI / 2;
    targetRing.position.y = 0.03;
    targetRing.visible = false;

    group.add(crown, skipLabel, targetRing);
    this.scene.add(group);
    const token: Token = { playerId, index, hero, style: moveStyleOf(hero), group, figure, crown, skipLabel, targetRing, height, nodeId: '' };
    this.tokens.set(playerId, token);
    return token;
  }

  private addPuddle(nodeId: string) {
    const at = tileTop(this.track, getNode(this.track, nodeId));
    const g = new THREE.Group();
    const rand = seeded(`puddle-${nodeId}`);
    const shape = new THREE.Shape();
    const n = 14;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const r = 0.3 + (i === n ? 0 : (rand() - 0.5) * 0.08);
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r * 0.85;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    const sauce = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.012, bevelSegments: 3 }),
      new THREE.MeshStandardMaterial({ color: '#5E2F17', roughness: 0.12 }),
    );
    sauce.rotation.x = -Math.PI / 2;
    const beanMat = new THREE.MeshStandardMaterial({ color: '#7A3E20', roughness: 0.25 });
    const bean = new THREE.SphereGeometry(0.035, 12, 8);
    for (let i = 0; i < 7; i++) {
      const b = new THREE.Mesh(bean, beanMat);
      const a = rand() * Math.PI * 2;
      const r = rand() * 0.2;
      b.position.set(Math.cos(a) * r, 0.03, Math.sin(a) * r);
      b.scale.set(1.4, 0.7, 0.9);
      b.rotation.y = rand() * Math.PI;
      g.add(b);
    }
    g.add(sauce);
    g.position.set(at.x, at.y + 0.014, at.z);
    g.rotation.y = rand() * Math.PI;
    g.traverse((c) => ((c as THREE.Mesh).receiveShadow = true));
    this.scene.add(g);
    this.puddles.set(nodeId, g);
    return g;
  }

  private showHighlight(nodeId: string, index: number) {
    let h = this.highlights.get(nodeId);
    const node = getNode(this.track, nodeId);
    const top = tileTop(this.track, node);
    const color = '#FFE7A8';
    if (!h) {
      const group = new THREE.Group();
      group.position.copy(top);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(TILE_RADIUS + 0.04, 0.035, 12, 48), glow(color, 5));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.09;
      ring.userData.nodeId = nodeId;
      // A soft column of light rising from the space.
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(TILE_RADIUS * 0.85, TILE_RADIUS * 0.95, 1.6, 32, 1, true),
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          // Premultiplied additive: colour already carries the fade, so no alpha maths can go NaN.
          blending: THREE.CustomBlending,
          blendSrc: THREE.OneFactor,
          blendDst: THREE.OneFactor,
          side: THREE.DoubleSide,
          uniforms: { uColor: { value: new THREE.Color(color) } },
          vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
          fragmentShader:
            'uniform vec3 uColor; varying vec2 vUv; void main(){ float t = clamp(1.0 - vUv.y, 0.0, 1.0); float a = t * t * 0.55; gl_FragColor = vec4(uColor * 1.4 * a, 1.0); }',
        }),
      );
      beam.position.y = 0.8;
      const label = makeTextSprite(String(index), { size: 0.5, border: color });
      label.position.y = 1.9;
      group.add(ring, beam, label);
      this.scene.add(group);
      h = { group, ring, label, index };
      this.highlights.set(nodeId, h);
    } else if (h.index !== index) {
      h.index = index;
      h.group.remove(h.label);
      h.label = makeTextSprite(String(index), { size: 0.5, border: color });
      h.label.position.y = 1.9;
      h.group.add(h.label);
    }
    h.group.visible = true;
  }

  // ---------------------------------------------------------------- layout

  private heroOf(playerId: string): HeroDef {
    return this.tokens.get(playerId)!.hero;
  }

  private currentHero(): HeroDef {
    return this.heroOf(this.currentPlayerId);
  }

  /** Where a piece stands: alone in the middle of the seat, or in a ring when several share it. */
  private slotPosition(playerId: string, nodeId = this.tokens.get(playerId)!.nodeId): THREE.Vector3 {
    const sharing = [...this.tokens.values()]
      .filter((t) => t.playerId === playerId || this.sameSpot(t.nodeId, nodeId))
      .sort((a, b) => a.index - b.index);
    const i = sharing.findIndex((t) => t.playerId === playerId);
    const k = sharing.length;
    const base = tileTop(this.track, getNode(this.track, nodeId));
    if (k === 1) return base;
    const flow = this.flows.get(nodeId)!;
    const side = new THREE.Vector3(-flow.z, 0, flow.x);
    if (k === 2) return base.addScaledVector(side, (i - 0.5) * 0.62);
    const r = 0.3 + 0.05 * k;
    const a = (i / k) * Math.PI * 2 + Math.PI / 2;
    return base.addScaledVector(side, Math.cos(a) * r).addScaledVector(flow, Math.sin(a) * r);
  }

  // ---------------------------------------------------------------- animations

  /**
   * Moves a piece to a space in its own way, nudging any piece that has to make room. Resolves when
   * the piece has landed.
   */
  private async travel(token: Token, to: string, style: MoveStyle, speed = 1) {
    const fromPos = token.group.position.clone();
    const others = [...this.tokens.values()].filter((t) => t !== token);
    const fromNode = token.nodeId;
    token.nodeId = to;
    const toPos = this.slotPosition(token.playerId);
    const movers = others.filter((t) => this.sameSpot(t.nodeId, to) || this.sameSpot(t.nodeId, fromNode));
    const otherFrom = movers.map((t) => t.group.position.clone());
    const otherTo = movers.map((t) => this.slotPosition(t.playerId));
    const nudge = (e: number) => movers.forEach((o, k) => o.group.position.lerpVectors(otherFrom[k], otherTo[k], e));
    const dir = toPos.clone().sub(fromPos).setY(0);
    const dist = dir.length();
    const yaw = dist > 0.001 ? Math.atan2(dir.x, dir.z) : token.figure.rotation.y;
    const fig = token.figure;
    const startYaw = fig.rotation.y;
    let dYaw = yaw - startYaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    const rise = Math.max(0, toPos.y - fromPos.y);
    const ms = (v: number) => v / speed;
    this.rig.focus(toPos);

    switch (style) {
      case 'roll': {
        const ball = fig.getObjectByName('ball');
        const r = 0.27 * TOKEN_SCALE;
        const spin0 = ball?.rotation.x ?? 0;
        fig.rotation.y = yaw;
        await this.animator.tween(ms(380), (t) => {
          const e = easeInOut(t);
          token.group.position.lerpVectors(fromPos, toPos, e);
          token.group.position.y += Math.sin(t * Math.PI) * (0.06 + rise);
          if (ball) ball.rotation.x = spin0 + (e * dist) / r;
          nudge(e);
        });
        this.effects.dust(toPos.clone().setY(toPos.y + 0.02), 0.35);
        break;
      }
      case 'fly': {
        await this.animator.tween(ms(480), (t) => {
          const e = easeInOut(t);
          token.group.position.lerpVectors(fromPos, toPos, e);
          token.group.position.y += Math.sin(t * Math.PI) * (0.9 + rise);
          fig.rotation.y = startYaw + dYaw * Math.min(1, t * 3);
          fig.rotation.x = -Math.sin(t * Math.PI) * 0.5 + (t > 0.25 && t < 0.75 ? (t - 0.25) * 2 * Math.PI * 2 : t >= 0.75 ? Math.PI * 2 : 0);
          nudge(e);
        });
        fig.rotation.x = 0;
        this.effects.dust(toPos.clone().setY(toPos.y + 0.02), 0.4);
        break;
      }
      case 'slide': {
        await this.animator.tween(ms(400), (t) => {
          const e = easeInOut(t);
          token.group.position.lerpVectors(fromPos, toPos, e);
          token.group.position.y += Math.sin(t * Math.PI) * rise * 1.1;
          fig.rotation.y = startYaw + dYaw * Math.min(1, t * 2.5);
          fig.rotation.z = Math.sin(t * Math.PI * 3) * 0.12 * (1 - t);
          fig.rotation.x = Math.sin(t * Math.PI) * 0.18;
          nudge(e);
        });
        fig.rotation.set(0, fig.rotation.y, 0);
        this.effects.bubbles(toPos.clone().setY(toPos.y + 0.15));
        break;
      }
      case 'zap': {
        // Like a TV switching off and on again on the next space.
        await this.animator.tween(ms(140), (t) => {
          fig.scale.set(1 + t * 0.5, 1 - t * 0.96, 1 + t * 0.5);
        });
        token.group.position.copy(toPos);
        fig.rotation.y = yaw;
        nudge(1);
        this.effects.sparkle(toPos.clone().setY(toPos.y + 0.25), token.hero.accent);
        await this.animator.tween(ms(180), (t) => {
          const e = Math.min(1, t * 1.2);
          fig.scale.set(1.5 - e * 0.5, 0.04 + e * 0.96 + Math.sin(t * Math.PI) * 0.12, 1.5 - e * 0.5);
        });
        fig.scale.set(1, 1, 1);
        break;
      }
      case 'hop':
      case 'waddle':
        break;
      default: {
        const gait = GAITS[style];
        if (!gait) break;
        fig.rotation.y = yaw;
        await this.animator.tween(ms(gait.ms), (t) => {
          const e = easeInOut(t);
          const wave = Math.sin(t * Math.PI * gait.hops);
          token.group.position.lerpVectors(fromPos, toPos, e);
          token.group.position.y += Math.abs(wave) * gait.height + Math.sin(t * Math.PI) * rise;
          const air = Math.abs(wave) * (gait.squash ?? 0);
          let sx = 1 - air * 0.3;
          let sy = 1 + air * 0.6;
          let sz = 1 - air * 0.3;
          if (gait.accordion) {
            const squeeze = Math.sin(t * Math.PI * 2) * gait.accordion;
            sz *= 1 - squeeze * 0.5;
            sx *= 1 + squeeze * 0.25;
          }
          fig.scale.set(sx, sy, sz);
          fig.rotation.z = (gait.tilt ?? 0) * wave;
          fig.rotation.x = (gait.lean ?? 0) * Math.sin(t * Math.PI) + (gait.flips ?? 0) * Math.PI * 2 * e;
          if (gait.shake) {
            fig.position.x = (Math.random() - 0.5) * gait.shake;
            fig.rotation.z += (Math.random() - 0.5) * gait.shake * 4;
          }
          nudge(e);
        });
        fig.rotation.set(0, yaw, 0);
        fig.position.set(0, 0.06, 0);
        if ((gait.squash ?? 0) > 0.15) {
          await this.animator.tween(ms(140), (t) => {
            const k = Math.sin(t * Math.PI) * (gait.squash ?? 0) * 0.6;
            fig.scale.set(1 + k * 0.5, 1 - k, 1 + k * 0.5);
          });
        }
        fig.scale.set(1, 1, 1);
        if (gait.dust) this.effects.dust(toPos.clone().setY(toPos.y + 0.02), gait.dust);
        token.group.position.copy(toPos);
        nudge(1);
        return;
      }
    }
    if (style === 'waddle' || style === 'hop') {
      await this.legacyStep(token, fromPos, toPos, style, startYaw, dYaw, rise, ms, nudge);
    }
    token.group.position.copy(toPos);
    nudge(1);
  }

  /** The original two gaits: the bean tub's waddle and the plain hop. */
  private async legacyStep(
    token: Token,
    fromPos: THREE.Vector3,
    toPos: THREE.Vector3,
    style: MoveStyle,
    startYaw: number,
    dYaw: number,
    rise: number,
    ms: (v: number) => number,
    nudge: (e: number) => void,
  ) {
    const fig = token.figure;
    switch (style) {
      case 'waddle': {
        const mid = fromPos.clone().lerp(toPos, 0.5);
        for (const [a, b, s] of [[fromPos, mid, 1], [mid, toPos, -1]] as const) {
          await this.animator.tween(ms(210), (t) => {
            const e = easeInOut(t);
            token.group.position.lerpVectors(a, b, e);
            token.group.position.y += Math.sin(t * Math.PI) * (0.22 + rise * 0.6);
            fig.rotation.y = startYaw + dYaw * Math.min(1, t * 2);
            fig.rotation.z = Math.sin(t * Math.PI) * 0.22 * s;
            nudge(s > 0 ? e * 0.5 : 0.5 + e * 0.5);
          });
        }
        fig.rotation.z = 0;
        this.effects.dust(toPos.clone().setY(toPos.y + 0.02), 0.5);
        break;
      }
      default: {
        await this.animator.tween(ms(110), (t) => {
          const e = easeInOut(t);
          fig.scale.set(1 + e * 0.12, 1 - e * 0.18, 1 + e * 0.12);
          fig.rotation.y = startYaw + dYaw * e;
        });
        await this.animator.tween(ms(330), (t) => {
          const e = easeInOut(t);
          token.group.position.lerpVectors(fromPos, toPos, e);
          token.group.position.y += Math.sin(t * Math.PI) * (0.55 + rise);
          const stretch = Math.sin(t * Math.PI);
          fig.scale.set(1 - stretch * 0.08, 1 + stretch * 0.14, 1 - stretch * 0.08);
          nudge(e);
        });
        this.effects.dust(toPos.clone().setY(toPos.y + 0.02), 0.8);
        await this.animator.tween(ms(150), (t) => {
          const s = Math.sin(t * Math.PI) * (1 - t * 0.3);
          fig.scale.set(1 + s * 0.14, 1 - s * 0.2, 1 + s * 0.14);
        });
        fig.scale.set(1, 1, 1);
      }
    }
    token.group.position.copy(toPos);
    nudge(1);
  }

  /** Pushes, slides and pulls caused by powers and puddles. */
  private async forcedMove(playerId: string, path: string[], direction: 'back' | 'forward' | 'pull', cause: string) {
    const token = this.tokens.get(playerId)!;
    if (cause === 'slipper') await this.slap(playerId);
    if (direction === 'pull') {
      const magnet = this.tokens.get(this.currentPlayerId)!;
      this.effects.sparkle(token.group.position.clone().setY(token.group.position.y + 0.3), '#9FE3FF');
      await this.travel(token, path[path.length - 1], 'slide', 0.9);
      this.effects.sparkle(magnet.group.position.clone().setY(magnet.group.position.y + 0.5), magnet.hero.color);
      return;
    }
    if (cause === 'chicken') this.floatText(playerId, 'Troco da galinha!', '#E0A800');
    if (direction === 'forward' && LEAPS[cause] && path.length > 2) {
      await this.travel(token, path[path.length - 1], LEAPS[cause] as MoveStyle);
      return;
    }
    for (const to of path.slice(1)) {
      if (direction === 'forward') {
        if (cause === 'ride') await this.travel(token, to, 'slide', 2.4);
        else if (cause === 'fetch') await this.travel(token, to, token.style, 1.8);
        else if (cause === 'wobble') await this.travel(token, to, 'rock', 1.2);
        else if (LEAPS[cause]) await this.travel(token, to, LEAPS[cause] as MoveStyle);
        else await this.travel(token, to, 'slide', 1.5);
      } else {
        // Knocked back: a tumbling hop the wrong way.
        const fig = token.figure;
        const fromPos = token.group.position.clone();
        token.nodeId = to;
        const toPos = this.slotPosition(playerId);
        this.rig.focus(toPos);
        await this.animator.tween(300, (t) => {
          const e = easeInOut(t);
          token.group.position.lerpVectors(fromPos, toPos, e);
          token.group.position.y += Math.sin(t * Math.PI) * (0.45 + Math.max(0, toPos.y - fromPos.y));
          fig.rotation.x = -t * Math.PI * 2;
        });
        fig.rotation.x = 0;
        this.effects.dust(toPos.clone().setY(toPos.y + 0.02), 0.6);
      }
    }
  }

  /** The Chinelo winds up and smacks. */
  private async slap(targetId: string) {
    const slapper = this.tokens.get(this.currentPlayerId)!;
    const target = this.tokens.get(targetId)!;
    const fig = slapper.figure;
    const dir = target.group.position.clone().sub(slapper.group.position);
    const yaw = dir.lengthSq() > 1e-6 ? Math.atan2(dir.x, dir.z) : fig.rotation.y;
    fig.rotation.y = yaw;
    await this.animator.tween(160, (t) => {
      fig.rotation.x = -easeInOut(t) * 1.1;
      fig.position.y = 0.06 + t * 0.25;
    });
    await this.animator.tween(110, (t) => {
      fig.rotation.x = -1.1 + easeInOut(t) * 2.4;
    });
    this.effects.strike(target.group.position.clone().setY(target.group.position.y + 0.3));
    this.floatText(targetId, 'Chinelada!', slapper.hero.color);
    await this.animator.tween(180, (t) => {
      fig.rotation.x = 1.3 * (1 - t);
      fig.position.y = 0.31 - t * 0.25;
    });
    fig.rotation.x = 0;
    fig.position.y = 0.06;
  }

  private async struck(targetId: string, resisted = false) {
    const token = this.tokens.get(targetId)!;
    const fig = token.figure;
    this.effects.strike(token.group.position.clone().setY(token.group.position.y + 0.25));
    this.floatText(targetId, resisted ? 'Nem amassou!' : 'Strike!', this.heroOf(this.currentPlayerId).color);
    await this.animator.tween(420, (t) => {
      const squash = t < 0.3 ? t / 0.3 : 1 - (t - 0.3) / 0.7;
      fig.scale.set(1 + squash * 0.45, 1 - squash * 0.7, 1 + squash * 0.45);
      fig.rotation.z = Math.sin(t * Math.PI * 4) * 0.2 * (1 - t);
    });
    fig.scale.set(1, 1, 1);
    fig.rotation.z = 0;
    token.skipLabel.visible = !resisted;
  }

  /** A quick tremble with a speech bubble. */
  private async shake(playerId: string, text: string, strength = 1) {
    const token = this.tokens.get(playerId)!;
    const fig = token.figure;
    this.floatText(playerId, text, token.hero.color);
    await this.animator.tween(420, (t) => {
      const k = (1 - t) * strength;
      fig.position.x = Math.sin(t * 60) * 0.03 * k;
      fig.rotation.z = Math.sin(t * 47) * 0.12 * k;
      fig.scale.setScalar(1 + Math.sin(t * Math.PI) * 0.12 * k);
    });
    fig.position.x = 0;
    fig.rotation.z = 0;
    fig.scale.set(1, 1, 1);
  }

  /** The accordion squeezes in (pulling everyone close) or opens wide (pushing them away). */
  private async squeeze(playerId: string, mode: 'in' | 'out') {
    const token = this.tokens.get(playerId)!;
    const fig = token.figure;
    this.floatText(playerId, mode === 'in' ? 'Aperta!' : 'Abre!', token.hero.color);
    this.effects.dust(token.group.position.clone().setY(token.group.position.y + 0.1), 1.4);
    await this.animator.tween(520, (t) => {
      const k = Math.sin(t * Math.PI);
      const x = mode === 'in' ? 1 - k * 0.45 : 1 + k * 0.5;
      fig.scale.set(x, 1 + (1 - x) * 0.3, 1);
    });
    fig.scale.set(1, 1, 1);
  }

  /** Every piece runs backwards to where the round began, all at once, like a tape rewinding. */
  private async rewind(playerId: string, moves: { playerId: string; from: string; to: string }[]) {
    const fita = this.tokens.get(playerId)!;
    this.floatText(playerId, 'Rebobinando...', fita.hero.color);
    const movers = moves.map((m) => this.tokens.get(m.playerId)!);
    const from = new Map([...this.tokens.values()].map((t) => [t.playerId, t.group.position.clone()]));
    for (const m of moves) this.tokens.get(m.playerId)!.nodeId = m.to;
    const to = new Map([...this.tokens.values()].map((t) => [t.playerId, this.slotPosition(t.playerId)]));
    const yaw = new Map(movers.map((t) => [t.playerId, t.figure.rotation.y]));
    await this.animator.tween(900, (t) => {
      const e = easeInOut(t);
      for (const tok of this.tokens.values()) {
        tok.group.position.lerpVectors(from.get(tok.playerId)!, to.get(tok.playerId)!, e);
        if (yaw.has(tok.playerId)) {
          tok.group.position.y += Math.sin(t * Math.PI) * 0.35;
          tok.figure.rotation.y = yaw.get(tok.playerId)! - Math.sin(t * Math.PI) * Math.PI * 2;
        }
      }
    });
    for (const tok of movers) tok.figure.rotation.y = yaw.get(tok.playerId)!;
  }

  /** A glossy green smear of slime on a space. */
  private addSlime(nodeId: string, owner = '') {
    const at = tileTop(this.track, getNode(this.track, nodeId));
    const rand = seeded(`slime-${nodeId}`);
    const shape = new THREE.Shape();
    const n = 16;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const r = 0.36 + (i === n ? 0 : (rand() - 0.5) * 0.1);
      const x = Math.cos(a) * r * 1.15;
      const y = Math.sin(a) * r * 0.7;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    const slime = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.008, bevelSegments: 3 }),
      new THREE.MeshPhysicalMaterial({ color: '#A6E35A', roughness: 0.05, transmission: 0, transparent: true, opacity: 0.8, clearcoat: 1 }),
    );
    slime.rotation.x = -Math.PI / 2;
    slime.rotation.z = rand() * Math.PI;
    slime.position.set(at.x, at.y + 0.008, at.z);
    slime.receiveShadow = true;
    slime.userData.owner = owner;
    this.scene.add(slime);
    this.slimes.set(nodeId, slime);
    return slime;
  }

  private async topple(playerId: string) {
    const token = this.tokens.get(playerId)!;
    const fig = token.figure;
    await this.animator.tween(420, (t) => {
      fig.rotation.z = Math.sin(t * Math.PI * 3) * 0.5 * (1 - t);
      fig.position.y = 0.06 + Math.abs(Math.sin(t * Math.PI * 2)) * 0.08 * (1 - t);
    });
    fig.rotation.z = 0;
    token.skipLabel.visible = true;
    await this.floatText(playerId, 'Tombou! Perde a vez', '#2B2F45');
  }

  private async placePuddle(nodeId: string) {
    const puddle = this.addPuddle(nodeId);
    const at = puddle.position.clone();
    this.effects.splash(at.clone().setY(at.y + 0.05));
    await this.animator.tween(320, (t) => puddle.scale.setScalar(easeInOut(t)));
  }

  private async swap(remoteId: string, a: string, b: string) {
    const ta = this.tokens.get(a)!;
    const tb = this.tokens.get(b)!;
    const remote = this.tokens.get(remoteId)!;
    this.effects.sparkle(remote.group.position.clone().setY(remote.group.position.y + 0.6), remote.hero.accent);
    this.floatText(remoteId, 'Trocou de canal!', remote.hero.color);
    await this.animator.tween(180, (t) => {
      for (const tok of [ta, tb]) tok.figure.scale.set(1 + t * 0.5, 1 - t * 0.96, 1 + t * 0.5);
    });
    [ta.nodeId, tb.nodeId] = [tb.nodeId, ta.nodeId];
    for (const tok of this.tokens.values()) tok.group.position.copy(this.slotPosition(tok.playerId));
    for (const tok of [ta, tb]) this.effects.sparkle(tok.group.position.clone().setY(tok.group.position.y + 0.25), remote.hero.accent);
    this.renderer.shadowMap.needsUpdate = true;
    await this.animator.tween(220, (t) => {
      for (const tok of [ta, tb]) tok.figure.scale.set(1.5 - t * 0.5, 0.04 + t * 0.96, 1.5 - t * 0.5);
    });
    ta.figure.scale.set(1, 1, 1);
    tb.figure.scale.set(1, 1, 1);
  }

  private async floatText(playerId: string, text: string, background: string) {
    const token = this.tokens.get(playerId)!;
    const sprite = makeTextSprite(text, { size: 0.36, color: '#ffffff', background });
    const start = token.group.position.clone().add(new THREE.Vector3(0, token.height + 0.55, 0));
    this.scene.add(sprite);
    await this.animator.tween(1000, (t) => {
      sprite.position.copy(start).add(new THREE.Vector3(0, t * 0.6, 0));
      sprite.material.opacity = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
    });
    this.scene.remove(sprite);
    sprite.material.map?.dispose();
    sprite.material.dispose();
  }

  private async celebrate(playerId: string) {
    const token = this.tokens.get(playerId)!;
    token.crown.visible = true;
    const y0 = token.group.position.y;
    this.rig.focus(token.group.position);
    this.effects.celebrate(token.group.position, [...this.tokens.values()].map((t) => t.hero.color));
    this.effects.sparkle(token.group.position.clone().setY(y0 + 1), '#F2C14E');
    await this.animator.tween(1300, (t) => {
      token.group.position.y = y0 + Math.abs(Math.sin(t * Math.PI * 3)) * 0.4 * (1 - t * 0.5);
      token.figure.rotation.y = t * Math.PI * 4;
    });
    token.group.position.y = y0;
    token.figure.rotation.y = 0;
  }

  // ---------------------------------------------------------------- frame loop

  /** Renderer and camera statistics for debugging. */
  get stats() {
    const info = this.renderer.info.render;
    const r = (v: THREE.Vector3) => v.toArray().map((n) => +n.toFixed(2));
    return {
      calls: info.calls,
      triangles: info.triangles,
      cpuMs: +this.cpuMs.toFixed(2),
      quality: this.post.current,
      camera: r(this.rig.camera.position),
      target: r(this.rig.controls.target),
    };
  }

  private frame(time: number) {
    const start = performance.now();
    this.renderer.info.reset();
    this.timer.update(time);
    const dt = Math.min(0.05, this.timer.getDelta());
    this.elapsed += dt;
    const t = this.elapsed;
    this.animator.update(dt);
    this.effects.update(dt);
    this.rig.update(dt);

    for (const token of this.tokens.values()) {
      token.figure.traverse((c) => {
        if (c.name === 'wing') c.rotation.z = (c.userData.side as number) * (0.25 + Math.sin(t * 14 + token.index) * 0.45);
        else if (c.name === 'hover') c.position.y = 0.32 + Math.sin(t * 2.4 + token.index) * 0.035;
        else if (c.name === 'spin') c.rotation.y = t * 1.4;
        else if (c.name === 'wag') c.rotation.y = Math.sin(t * 14 + token.index) * 0.6;
        else if (c.name === 'valve') c.rotation.z = Math.sin(t * 31 + token.index) * 0.12;
        else if (c.name === 'shake') c.position.x = (c.userData.base as THREE.Vector3).x + Math.sin(t * 43) * 0.006;
        else if (c.name === 'bellows') c.scale.x = 1 + Math.sin(t * 2.2 + token.index) * 0.12;
        else if (c.name === 'reel') c.rotation.z = -t * 3;
        else if (c.name === 'coil') c.scale.y = 1 + Math.sin(t * 3.5 + token.index) * 0.05;
        else if (c.name === 'wobble') c.rotation.z = Math.sin(t * 1.8 + token.index) * 0.12;
        else if (c.name === 'jitter') c.position.x = Math.sin(t * 37 + token.index) * 0.004;
        else if (c.name === 'stalk') c.rotation.z = (c.userData.side as number) * -0.25 + Math.sin(t * 1.5 + (c.userData.side as number)) * 0.12;
      });
      const targeted = this.powerTargets.has(token.playerId);
      token.targetRing.visible = targeted;
      if (targeted) {
        const focus = this.preview.size === 0 || this.preview.has(token.playerId);
        token.targetRing.scale.setScalar((focus ? 1.08 : 0.9) + Math.sin(t * 6) * 0.06);
      }
    }

    const current = this.tokens.get(this.currentPlayerId);
    if (current) {
      this.marker.position.copy(current.group.position);
      const chevron = this.marker.getObjectByName('chevron')!;
      chevron.position.y = current.height + CHEVRON_Y + Math.sin(t * 3) * 0.06;
      chevron.rotation.y = t * 1.2;
    }

    const pulse = 1 + Math.sin(t * 5) * 0.05;
    for (const id of this.routeOptions) {
      const h = this.highlights.get(id);
      if (h) h.ring.scale.setScalar(pulse);
    }

    if (this.animator.active) this.renderer.shadowMap.needsUpdate = true;
    this.env.updateFog(this.rig.camera.position.distanceTo(this.rig.controls.target));
    this.post.render(dt);
    this.cpuMs = this.cpuMs * 0.95 + (performance.now() - start) * 0.05;
    this.watchPerformance(dt);
  }

  /**
   * Steps quality down when the typical frame (median, so one-off hitches like shader compilation or a
   * screenshot don't count) misses 57 fps in two consecutive 2-second windows. Never steps back up.
   */
  private watchPerformance(dt: number) {
    const p = this.perf;
    if (!this.autoQuality || document.hidden) return;
    p.settled += dt;
    if (p.settled < 1.5) return;
    this.frameTimes.push(dt);
    p.time += dt;
    if (p.time < 2) return;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    this.frameTimes.length = 0;
    p.time = 0;
    p.frames = median > 1 / 57 ? p.frames + 1 : 0;
    const i = QUALITY_ORDER.indexOf(this.post.current);
    if (p.frames >= 2 && i < QUALITY_ORDER.length - 1) {
      const next = QUALITY_ORDER[i + 1];
      this.setQuality(next);
      this.onQualityChange(next, true);
    }
  }

  private resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.rig.setViewport(w, h, this.insets);
    this.post.resize();
  }

  // ---------------------------------------------------------------- picking

  private pick(e: PointerEvent): { node?: string; player?: string } | null {
    if (this.routeOptions.length === 0 && this.powerTargets.size === 0) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.rig.camera);
    if (this.powerTargets.size > 0) {
      const groups = [...this.tokens.values()].filter((t) => this.powerTargets.has(t.playerId));
      const hit = this.raycaster.intersectObjects(groups.map((t) => t.group), true)[0];
      if (!hit) return null;
      const owner = groups.find((t) => {
        let o: THREE.Object3D | null = hit.object;
        while (o && o !== t.group) o = o.parent;
        return o === t.group;
      });
      return owner ? { player: owner.playerId } : null;
    }
    const targets: THREE.Object3D[] = [];
    for (const id of this.routeOptions) {
      targets.push(this.board.tiles.get(id)!);
      const h = this.highlights.get(id);
      if (h) targets.push(h.ring);
    }
    const hit = this.raycaster.intersectObjects(targets, false)[0];
    const node = hit?.object.userData.nodeId as string | undefined;
    return node ? { node } : null;
  }

  private onPointerMove(e: PointerEvent) {
    if (e.buttons !== 0) return;
    this.renderer.domElement.style.cursor = this.pick(e) ? 'pointer' : '';
  }

  /** A click is a short press without dragging; drags belong to the camera. */
  private onPointerUp(e: PointerEvent) {
    const down = this.pointerDown;
    this.pointerDown = null;
    if (!down || e.button !== 0) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || performance.now() - down.t > 500) return;
    const hit = this.pick(e);
    if (hit?.node) this.onRoutePick(hit.node);
    if (hit?.player) this.onTokenPick(hit.player);
  }
}
