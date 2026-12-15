// Pure data types for the race. Nothing here may import Three.js or touch the DOM.

/** A connection from one space to the next. A space with several links is a fork. */
export interface TrackLink {
  to: string;
}

export type NodeKind = 'start' | 'path' | 'fork' | 'finish';

/** A printed space with an effect on whoever stops there. */
export type SpecialKind = 'boost' | 'banana' | 'again';

export interface TrackNode {
  id: string;
  kind: NodeKind;
  /** Board-space position. `y` is the height of the track deck above the table. */
  pos: { x: number; y: number; z: number };
  next: TrackLink[];
  /** Effect of the space, if it is a special one. */
  special?: SpecialKind;
  /** Which lap of the race this space belongs to (several spaces may share a tile, one per lap). */
  lap?: number;
}

export interface TrackDef {
  id: string;
  name: string;
  /** One line for the board picker, in pt-BR. */
  blurb?: string;
  laps?: number;
  nodes: TrackNode[];
}

export interface HeroDef {
  id: string;
  name: string;
  abilityId: string;
  /** Display colours. Kept as strings so rules stay renderer-agnostic. */
  color: string;
  accent: string;
  /** Key into the scene's miniature registry. Unknown keys fall back to a generic pawn. */
  model: string;
}

export type Phase = 'awaitingRoll' | 'moving' | 'choosingRoute' | 'choosingPower' | 'finished';

export interface PlayerSetup {
  name: string;
  heroId: string;
  /** Played by the computer. */
  cpu?: boolean;
}

export interface PlayerState {
  id: string;
  name: string;
  heroId: string;
  nodeId: string;
  /** Spaces this piece has stood on, oldest first; the last one is `nodeId`. "Back" walks this trail. */
  trail: string[];
  /** Turns this player will lose before playing again. */
  skipTurns: number;
  /** A counter owned by the piece's power (Mrs. Pressure's charges). */
  charges: number;
  /** Last round in which a once-per-round power was used, 0 if never. */
  usedRound: number;
  /** For the parrot: the hero whose power it is repeating, or null. */
  copyOf: string | null;
  /** Pieces this piece's power already caught once (the cone stops each rival only once). */
  caught: string[];
}

export interface TurnState {
  /** Die result this turn, null before rolling. */
  roll: number | null;
  /** Steps left to walk this turn. */
  remainingSteps: number;
  /** Space the turn started on. */
  from: string | null;
  /** Spaces visited this turn, in order (excluding the starting space). */
  path: string[];
  /** Pieces riding along with the mover (the shopping cart's catch). */
  passengers: string[];
  /** Pieces that attacked the rubber chicken this turn and step back once the turn is over. */
  revenge: string[];
  /** The mover stopped on a "play again" space. */
  again: boolean;
}

/** One choice of an optional power: the players it affects. */
export interface PowerOption {
  targets: string[];
}

/** An optional ("pode usar") power waiting for the current player's decision. */
export interface PendingPower {
  playerId: string;
  abilityId: string;
  /** Whether the turn continues with the move (`before`) or ends (`after`) once decided. */
  stage: 'before' | 'after';
  options: PowerOption[];
}

export interface GameState {
  trackId: string;
  setup: PlayerSetup[];
  players: PlayerState[];
  currentPlayer: number;
  round: number;
  phase: Phase;
  turn: TurnState;
  /** Spaces the current player may choose between (only in `choosingRoute`). */
  routeOptions: string[];
  /** Set only in `choosingPower`. */
  pending: PendingPower | null;
  /** Bean puddles on the track: space id → id of the player who left it. */
  puddles: Record<string, string>;
  /** Slime left by the snail: space id → id of the player who left it. */
  slime: Record<string, string>;
  /** Each piece's trail when the current round began (what the cassette rewinds to). */
  roundStart: Record<string, string[]>;
  lastRoll: { playerId: string; value: number } | null;
  winner: string | null;
}

export type Action =
  | { type: 'roll'; value: number }
  | { type: 'step' }
  | { type: 'chooseRoute'; to: string }
  | { type: 'usePower'; option: number }
  | { type: 'skipPower' }
  | { type: 'restart' };

/** Why a piece was moved by something other than its own roll. */
export type ForcedCause =
  | 'slipper'
  | 'puddle'
  | 'magnet'
  | 'slippery'
  | 'fetch'
  | 'cone'
  | 'popcorn'
  | 'ride'
  | 'cart'
  | 'jam'
  | 'accordion'
  | 'chicken'
  | 'pressure'
  | 'spring'
  | 'wobble'
  | 'slip'
  | 'scare'
  | 'boost'
  | 'banana';

export type GameEvent =
  | { type: 'rolled'; playerId: string; value: number }
  | { type: 'powerOffered'; playerId: string; abilityId: string }
  | { type: 'powerSkipped'; playerId: string; abilityId: string }
  | { type: 'moved'; playerId: string; from: string; to: string; remaining: number }
  | { type: 'routeChoiceRequired'; playerId: string; options: string[] }
  /** `resisted` when the target cannot be squashed and keeps its turn. */
  | { type: 'struck'; playerId: string; targetId: string; nodeId: string; resisted: boolean }
  | { type: 'toppled'; playerId: string }
  | { type: 'puddlePlaced'; playerId: string; nodeId: string }
  | { type: 'puddleTriggered'; playerId: string; nodeId: string }
  /** A piece pushed back, slid forward or pulled; `path` starts at its old space. */
  | { type: 'forcedMove'; playerId: string; path: string[]; direction: 'back' | 'forward' | 'pull'; cause: ForcedCause }
  /** A passive power turned a push back into a slide forward of the same distance. */
  | { type: 'redirected'; playerId: string; distance: number }
  | { type: 'swapped'; playerId: string; a: string; b: string; aTo: string; bTo: string }
  /** Caramelo: first already, so it chases its own tail instead of moving. */
  | { type: 'chasedTail'; playerId: string }
  /** Caramelo dashes to one space behind the leader (a forcedMove follows). */
  | { type: 'fetched'; playerId: string; leaderId: string }
  /** Conelius stops a piece trying to pass it, then flies the steps it had left. */
  | { type: 'blocked'; playerId: string; moverId: string; nodeId: string; leftover: number }
  /** Pipoca pops forward because someone rolled a 6. */
  | { type: 'popped'; playerId: string; rollerId: string }
  | { type: 'collected'; playerId: string; targetId: string; nodeId: string }
  /** The cart's wheel locks on a 1 and it rolls back. */
  | { type: 'jammed'; playerId: string }
  /** Sanfona squeezes everyone in (`in`) or pushes them away (`out`). */
  | { type: 'squeezed'; playerId: string; mode: 'in' | 'out' }
  | { type: 'screamed'; playerId: string; attackerId: string }
  | { type: 'pressureRose'; playerId: string; charges: number }
  | { type: 'exploded'; playerId: string; nodeId: string }
  /** Fita K7 puts every piece back where it stood when the round began. */
  | { type: 'rewound'; playerId: string; moves: { playerId: string; from: string; to: string }[] }
  | { type: 'boinged'; playerId: string; targetId: string }
  /** Wobbly Joe ended on an occupied space and tips over to the next one. */
  | { type: 'wobbled'; playerId: string }
  /** A small reaction from a character's drawback, shown as a speech bubble. */
  | { type: 'quirk'; playerId: string; quirk: Quirk }
  | { type: 'copied'; playerId: string; heroId: string }
  | { type: 'slimeLaid'; playerId: string; nodes: string[] }
  | { type: 'slimed'; playerId: string; nodeId: string }
  /** A piece stopped on a special space. */
  | { type: 'special'; playerId: string; nodeId: string; special: SpecialKind }
  | { type: 'turnSkipped'; playerId: string }
  | { type: 'turnEnded'; playerId: string; nextPlayerId: string }
  | { type: 'roundEnded'; round: number }
  | { type: 'won'; playerId: string }
  | { type: 'restarted' };

export type Quirk = 'attracted' | 'slipped' | 'scared' | 'battery' | 'fell' | 'deflated' | 'knockedOver';

export interface ReduceResult {
  state: GameState;
  events: GameEvent[];
  /** Set when the action was rejected; `state` is then the unchanged input. */
  error?: string;
}

/** How a power is used: on its own when its number comes up, by the player's choice, or always on. */
export type PowerKind = 'automatic' | 'optional' | 'passive';

/**
 * Tools the rules hand to abilities. All moves made through them follow the shared rules: pushes
 * consult passives, landing on a puddle triggers it, reaching the finish wins.
 */
export interface Engine {
  readonly state: GameState;
  readonly track: TrackDef;
  /** The player whose ability is running. */
  readonly me: PlayerState;
  readonly roll: number;
  player(id: string): PlayerState;
  /** Other pieces still racing on a space. */
  othersAt(nodeId: string): PlayerState[];
  /** Spaces between two spaces along the track, either direction, or Infinity beyond `max`. */
  distance(a: string, b: string, max: number): number;
  /** Spaces from `from` forward to `to`, or Infinity if not reachable within `max`. */
  forwardDistance(from: string, to: string, max: number): number;
  /** Fewest steps from a space to the finish. */
  toFinish(nodeId: string): number;
  /** Spaces from `from` forward to `to`, both included, or null if unreachable within `max`. */
  forwardPath(from: string, to: string, max: number): string[] | null;
  /** Pushes a piece back along its trail; the ability's owner counts as the attacker. */
  pushBack(playerId: string, steps: number, cause: ForcedCause): void;
  /** Moves a piece forward without choices; at a fork it takes the exit closest to the finish. */
  slideForward(playerId: string, steps: number, cause: ForcedCause): void;
  /** Moves a piece forward along a given path that starts on its current space. */
  moveAlong(playerId: string, path: string[], cause: ForcedCause): void;
  pull(playerId: string, toNodeId: string): void;
  swap(a: string, b: string): void;
  /** Squashes a piece: it loses its next turn unless it cannot be squashed. */
  strike(playerId: string): void;
  skipNextTurn(playerId: string): void;
  placePuddle(nodeId: string): void;
  /** Changes how many steps the mover has left (0 ends the walk). */
  setSteps(steps: number): void;
  /** Takes a piece along on the mover's walk. */
  pickUp(playerId: string): void;
  /** Puts every piece back where it stood when the round began. */
  rewind(): void;
  /** Replaces the owner's slime trail with these spaces. */
  laySlime(nodes: string[]): void;
  emit(event: GameEvent): void;
}

export interface AbilityDef {
  id: string;
  /** Card title, in pt-BR. */
  name: string;
  kind: PowerKind;
  /** Die faces that trigger it, if any (shown on the card). */
  faces?: number[];
  /** What it is good at, in pt-BR (card text). */
  pro: string;
  /** What it pays for it, in pt-BR (card text). */
  con: string;
  /** Steps walked for a roll (caps and bonuses). Defaults to the roll. */
  adjustSteps?(roll: number): number;
  /** Whenever anyone rolls (the roller included), before the roller's own `beforeMove`. */
  onAnyRoll?(e: Engine, rollerId: string, value: number): void;
  /** After rolling, before moving. Return options to offer an optional power. */
  beforeMove?(e: Engine): PowerOption[] | void;
  /** Each time the owner enters a space during its own move. */
  onEnter?(e: Engine, nodeId: string): void;
  /** When another piece, walking its own roll, steps onto the owner's space. */
  onOtherStep?(e: Engine, moverId: string): void;
  /** When another piece goes past the owner's space (enters it and leaves it in the same move). */
  onPassed?(e: Engine, moverId: string): void;
  /** When another piece ends any move on the owner's space. */
  onOtherLands?(e: Engine, landerId: string): void;
  /** When the owner ends any move. */
  onLand?(e: Engine): void;
  /** When the owner's walk stops, before it lands, with the pieces that rode along. */
  onStop?(e: Engine, passengers: string[]): void;
  /** After the owner's move ends (and any puddle under it has acted). Return options to offer. */
  afterMove?(e: Engine): PowerOption[] | void;
  /** Applies the chosen option of an offered power. */
  resolve?(e: Engine, option: PowerOption): void;
  /** Passive: turn a push back of `steps` into a slide forward. */
  slidesWhenPushed?: boolean;
  /** Passive: whoever pushes it back or squashes it steps back 3 once their turn is over. */
  screams?: boolean;
  /** Passive: squashing does not cost it a turn. */
  unsquashable?: boolean;
  /** Passive: pushes back against it go this many spaces further. */
  pushedFurther?: number;
  /** Passive: repeats the power of whoever played just before it. */
  copies?: boolean;
}
