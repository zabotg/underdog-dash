import {
  availableExits,
  distanceToFinish,
  forwardDistance,
  forwardPath,
  getNode,
  startNode,
  trackDistance,
  validateTrack,
} from './track';
import { BALANCE } from './abilities';
import type {
  AbilityDef,
  Action,
  Engine,
  ForcedCause,
  GameEvent,
  GameState,
  HeroDef,
  PlayerSetup,
  PlayerState,
  PowerOption,
  ReduceResult,
  TrackDef,
  TurnState,
} from './types';

export interface RulesConfig {
  track: TrackDef;
  heroes: Record<string, HeroDef>;
  abilities: Record<string, AbilityDef>;
  /** Highest die face. Rolls must be integers in [1, dieFaces]. */
  dieFaces: number;
}

export interface Rules {
  readonly config: RulesConfig;
  createGame(players: PlayerSetup[]): GameState;
  reduce(state: GameState, action: Action): ReduceResult;
  currentPlayer(state: GameState): PlayerState;
  hero(heroId: string): HeroDef;
  ability(heroId: string): AbilityDef;
  /** The power a piece is using right now (the parrot's copied one, for the parrot). */
  activeAbility(state: GameState, playerId: string): AbilityDef;
  stepsToFinish(state: GameState, playerId: string): number;
  /** Steps to the finish if the player takes `to` as their next space. */
  stepsVia(state: GameState, to: string): number;
}

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

function freshTurn(): TurnState {
  return { roll: null, remainingSteps: 0, from: null, path: [], passengers: [], revenge: [], again: false };
}

/** Guards against chain reactions that would never settle: how deep one can nest... */
const MAX_CHAIN = 60;
/** ...and how many landings one action may cause in all (two springs can bounce each other forever). */
const MAX_LANDINGS = 120;

export function createRules(config: RulesConfig): Rules {
  const { track, heroes, abilities, dieFaces } = config;
  validateTrack(track);
  for (const hero of Object.values(heroes)) {
    if (!abilities[hero.abilityId]) throw new Error(`Hero "${hero.id}" uses unknown ability "${hero.abilityId}"`);
  }

  const hero = (heroId: string): HeroDef => {
    const def = heroes[heroId];
    if (!def) throw new Error(`Unknown hero "${heroId}"`);
    return def;
  };
  const ability = (heroId: string): AbilityDef => abilities[hero(heroId).abilityId];
  /** The power a piece is using right now: its own, or the one the parrot is repeating. */
  const abilityOf = (p: PlayerState): AbilityDef => ability(p.copyOf ?? p.heroId);
  /** Steps walked for a roll: the active power's adjustment, then the piece's own (the parrot's). */
  const stepsFor = (p: PlayerState, roll: number) => {
    const own = ability(p.heroId);
    const active = abilityOf(p);
    let steps = active.adjustSteps ? active.adjustSteps(roll) : roll;
    if (active !== own && own.adjustSteps) steps = own.adjustSteps(steps);
    return steps;
  };
  /** The parrot repeats whoever played before it (for its first turn, the last seat). */
  const copyFor = (copier: PlayerState, source: PlayerState) =>
    ability(copier.heroId).copies && !ability(source.heroId).copies && source.id !== copier.id ? source.heroId : null;
  const currentPlayer = (state: GameState): PlayerState => state.players[state.currentPlayer];
  const snapshot = (players: PlayerState[]) => Object.fromEntries(players.map((p) => [p.id, [...p.trail]]));

  function createGame(setup: PlayerSetup[]): GameState {
    if (setup.length < MIN_PLAYERS || setup.length > MAX_PLAYERS) {
      throw new Error(`A race needs ${MIN_PLAYERS} to ${MAX_PLAYERS} players`);
    }
    setup.forEach((p) => hero(p.heroId));
    const start = startNode(track).id;
    const players: PlayerState[] = setup.map((p, i) => ({
      id: `p${i + 1}`,
      name: p.name,
      heroId: p.heroId,
      nodeId: start,
      trail: [start],
      skipTurns: 0,
      charges: 0,
      usedRound: 0,
      copyOf: null,
      caught: [],
    }));
    players.forEach((p, i) => (p.copyOf = copyFor(p, players[(i - 1 + players.length) % players.length])));
    return {
      trackId: track.id,
      setup: setup.map((p) => ({ ...p })),
      players,
      currentPlayer: 0,
      round: 1,
      phase: 'awaitingRoll',
      turn: freshTurn(),
      routeOptions: [],
      pending: null,
      puddles: {},
      slime: {},
      roundStart: snapshot(players),
      lastRoll: null,
      winner: null,
    };
  }

  /**
   * Resolves one action on a private draft. Every movement goes through the helpers below so that the
   * shared rules always apply: passives redirect pushes, passing and landing wake the powers of the
   * pieces involved, and reaching the finish wins at once, whoever moved the piece.
   */
  class Resolution {
    readonly d: GameState;
    readonly events: GameEvent[] = [];
    private depth = 0;
    private landings = 0;

    constructor(draft: GameState) {
      this.d = draft;
    }

    get me(): PlayerState {
      return currentPlayer(this.d);
    }

    player(id: string): PlayerState {
      const p = this.d.players.find((pl) => pl.id === id);
      if (!p) throw new Error(`Unknown player "${id}"`);
      return p;
    }

    riding(id: string) {
      return this.d.turn.passengers.includes(id);
    }

    /** The rules as seen by one piece's power: `me` is that piece. */
    engine(owner: PlayerState = this.me): Engine {
      const me = owner;
      return {
        state: this.d,
        track,
        me,
        roll: this.d.turn.roll ?? 0,
        player: (id) => this.player(id),
        othersAt: (nodeId) => this.d.players.filter((p) => p.id !== me.id && p.nodeId === nodeId),
        distance: (a, b, max) => trackDistance(track, a, b, max),
        forwardDistance: (a, b, max) => forwardDistance(track, a, b, max),
        toFinish: (nodeId) => distanceToFinish(track, nodeId),
        forwardPath: (a, b, max) => forwardPath(track, a, b, max),
        pushBack: (id, steps, cause) => this.pushBack(id, steps, cause, me.id),
        slideForward: (id, steps, cause) => this.slideForward(id, steps, cause),
        moveAlong: (id, path, cause) => this.moveAlong(id, path, cause),
        pull: (id, to) => this.pull(id, to, me),
        swap: (a, b) => this.swap(a, b, me.id),
        strike: (id) => this.strike(id, me.id),
        skipNextTurn: (id) => {
          const p = this.player(id);
          p.skipTurns = Math.max(p.skipTurns, 1);
        },
        placePuddle: (nodeId) => {
          if (this.d.puddles[nodeId] !== undefined || getNode(track, nodeId).kind === 'finish') return;
          this.d.puddles[nodeId] = me.id;
          this.events.push({ type: 'puddlePlaced', playerId: me.id, nodeId });
        },
        setSteps: (steps) => {
          this.d.turn.remainingSteps = Math.max(0, steps);
        },
        pickUp: (id) => {
          if (!this.riding(id)) {
            this.d.turn.passengers.push(id);
            this.events.push({ type: 'collected', playerId: me.id, targetId: id, nodeId: this.player(id).nodeId });
          }
        },
        rewind: () => this.rewind(me.id),
        laySlime: (nodes) => {
          for (const [nodeId, owner] of Object.entries(this.d.slime)) if (owner === me.id) delete this.d.slime[nodeId];
          const laid = nodes.filter((n) => getNode(track, n).kind === 'path' || getNode(track, n).kind === 'fork');
          for (const n of laid) this.d.slime[n] = me.id;
          this.events.push({ type: 'slimeLaid', playerId: me.id, nodes: laid });
        },
        emit: (event) => this.events.push(event),
      };
    }

    win(id: string) {
      const d = this.d;
      d.winner = id;
      d.phase = 'finished';
      d.routeOptions = [];
      d.pending = null;
      d.turn.remainingSteps = 0;
      this.events.push({ type: 'won', playerId: id });
    }

    /**
     * A piece ended a move on a space, by any means. In order: the finish wins, a puddle sends it
     * back, a spring there launches it, then its own landing power. Each reaction lands again.
     */
    land(id: string) {
      if (this.d.winner || this.depth > MAX_CHAIN || this.landings >= MAX_LANDINGS) return;
      this.depth += 1;
      this.landings += 1;
      try {
        const p = this.player(id);
        const at = p.nodeId;
        if (getNode(track, at).kind === 'finish') {
          this.win(id);
          return;
        }
        if (this.d.puddles[at] !== undefined) {
          const owner = this.d.puddles[at];
          delete this.d.puddles[at];
          this.events.push({ type: 'puddleTriggered', playerId: id, nodeId: at });
          this.pushBack(id, BALANCE.puddleSlide, 'puddle', owner);
          return;
        }
        const special = getNode(track, at).special;
        if (special === 'boost' || special === 'banana') {
          this.events.push({ type: 'special', playerId: id, nodeId: at, special });
          if (special === 'boost') this.slideForward(id, 2, 'boost');
          else this.pushBack(id, 2, 'banana');
          return;
        }
        if (special === 'again' && id === this.me.id && this.d.turn.path[this.d.turn.path.length - 1] === at && !this.d.turn.again) {
          this.d.turn.again = true;
          this.events.push({ type: 'special', playerId: id, nodeId: at, special });
        }
        const slimer = this.d.slime[at];
        if (slimer !== undefined && slimer !== id) {
          delete this.d.slime[at];
          this.events.push({ type: 'slimed', playerId: id, nodeId: at });
          p.skipTurns = Math.max(p.skipTurns, 1);
        }
        for (const owner of this.d.players) {
          if (owner.id === id || owner.nodeId !== at || this.riding(owner.id) || this.d.winner) continue;
          abilityOf(owner).onOtherLands?.(this.engine(owner), id);
          if (p.nodeId !== at) return;
        }
        abilityOf(p).onLand?.(this.engine(p));
      } finally {
        this.depth -= 1;
      }
    }

    /** A piece left a space it had entered during the same move: whoever stands there was passed. */
    passed(moverId: string, nodeId: string) {
      for (const owner of this.d.players) {
        if (owner.id === moverId || owner.nodeId !== nodeId || this.riding(owner.id) || this.d.winner) continue;
        abilityOf(owner).onPassed?.(this.engine(owner), moverId);
      }
    }

    /** Remembers that `by` hit the rubber chicken; it pays once its turn is over. */
    provoke(targetId: string, by: string | undefined) {
      if (!by || by === targetId || !abilityOf(this.player(targetId)).screams) return;
      this.events.push({ type: 'screamed', playerId: targetId, attackerId: by });
      if (!this.d.turn.revenge.includes(by)) this.d.turn.revenge.push(by);
    }

    strike(id: string, by: string) {
      const target = this.player(id);
      const resisted = !!abilityOf(target).unsquashable;
      this.events.push({ type: 'struck', playerId: by, targetId: id, nodeId: target.nodeId, resisted });
      if (!resisted) target.skipTurns = Math.max(target.skipTurns, 1);
      this.provoke(id, by);
    }

    pushBack(id: string, steps: number, cause: ForcedCause, by?: string) {
      if (this.d.winner) return;
      const p = this.player(id);
      this.provoke(id, by);
      if (by && by !== id && abilityOf(p).slidesWhenPushed) {
        this.events.push({ type: 'redirected', playerId: id, distance: steps });
        this.slideForward(id, steps, 'slippery');
        return;
      }
      const total = steps + (by && by !== id ? (abilityOf(p).pushedFurther ?? 0) : 0);
      const path = [p.nodeId];
      for (let i = 0; i < total && p.trail.length > 1; i++) {
        p.trail.pop();
        path.push(p.trail[p.trail.length - 1]);
      }
      if (path.length === 1) return;
      p.nodeId = path[path.length - 1];
      this.events.push({ type: 'forcedMove', playerId: id, path, direction: 'back', cause });
      this.land(id);
    }

    /** Forward without choosing: at a fork the piece takes the exit closest to the finish. */
    slideForward(id: string, steps: number, cause: ForcedCause) {
      if (this.d.winner) return;
      const p = this.player(id);
      const path = [p.nodeId];
      let at = p.nodeId;
      for (let i = 0; i < steps && getNode(track, at).kind !== 'finish'; i++) {
        const exits = availableExits(track, at);
        at = exits.reduce((a, b) => (distanceToFinish(track, b) < distanceToFinish(track, a) ? b : a));
        path.push(at);
      }
      this.moveAlong(id, path, cause);
    }

    /** Walks a piece forward along `path` (which starts where it stands), then lands it. */
    moveAlong(id: string, path: string[], cause: ForcedCause) {
      if (this.d.winner || path.length < 2) return;
      const p = this.player(id);
      for (const to of path.slice(1)) {
        p.nodeId = to;
        p.trail.push(to);
      }
      this.events.push({ type: 'forcedMove', playerId: id, path: [...path], direction: 'forward', cause });
      for (const mid of path.slice(1, -1)) this.passed(id, mid);
      this.land(id);
    }

    pull(id: string, to: string, puller: PlayerState) {
      if (this.d.winner) return;
      const p = this.player(id);
      const ahead = forwardDistance(track, to, p.nodeId, 2);
      if (ahead > 0 && Number.isFinite(ahead) && abilityOf(p).slidesWhenPushed) {
        this.events.push({ type: 'redirected', playerId: id, distance: ahead });
        this.slideForward(id, ahead, 'slippery');
        return;
      }
      const from = p.nodeId;
      p.nodeId = to;
      p.trail = [...puller.trail];
      this.events.push({ type: 'forcedMove', playerId: id, path: [from, to], direction: 'pull', cause: 'magnet' });
      this.land(id);
    }

    swap(a: string, b: string, by: string) {
      if (this.d.winner) return;
      const pa = this.player(a);
      const pb = this.player(b);
      [pa.nodeId, pb.nodeId] = [pb.nodeId, pa.nodeId];
      [pa.trail, pb.trail] = [pb.trail, pa.trail];
      this.events.push({ type: 'swapped', playerId: by, a, b, aTo: pa.nodeId, bTo: pb.nodeId });
      this.land(a);
      this.land(b);
    }

    rewind(by: string) {
      const moves = this.d.players.map((p) => {
        const trail = this.d.roundStart[p.id] ?? [p.nodeId];
        const move = { playerId: p.id, from: p.nodeId, to: trail[trail.length - 1] };
        p.trail = [...trail];
        p.nodeId = move.to;
        return move;
      });
      this.events.push({ type: 'rewound', playerId: by, moves: moves.filter((m) => m.from !== m.to) });
    }

    offer(stage: 'before' | 'after', options: PowerOption[]) {
      const me = this.me;
      const def = abilityOf(me);
      this.d.phase = 'choosingPower';
      this.d.routeOptions = [];
      this.d.pending = { playerId: me.id, abilityId: def.id, stage, options };
      this.events.push({ type: 'powerOffered', playerId: me.id, abilityId: def.id });
    }

    /** After a roll, a step or a decision: win, keep moving, ask for a route, or end the move. */
    settle() {
      const d = this.d;
      if (d.winner) return;
      const me = this.me;
      const node = getNode(track, me.nodeId);
      if (node.kind === 'finish') {
        this.win(me.id);
        return;
      }
      if (d.turn.remainingSteps <= 0) {
        this.finishMove();
        return;
      }
      const exits = availableExits(track, node.id);
      if (exits.length > 1) {
        d.phase = 'choosingRoute';
        d.routeOptions = exits;
        this.events.push({ type: 'routeChoiceRequired', playerId: me.id, options: [...exits] });
      } else {
        d.phase = 'moving';
        d.routeOptions = [];
      }
    }

    finishMove() {
      const me = this.me;
      const def = abilityOf(me);
      const riders = this.d.turn.passengers;
      this.d.turn.passengers = [];
      def.onStop?.(this.engine(), riders);
      // A piece that did not walk was already landed by whatever moved it.
      if (this.d.turn.path.length > 0) this.land(me.id);
      if (this.d.winner) return;
      const options = def.afterMove?.(this.engine());
      if (this.d.winner) return;
      if (options && options.length > 0) this.offer('after', options);
      else this.endTurn();
    }

    step(to: string) {
      const me = this.me;
      const turn = this.d.turn;
      const from = me.nodeId;
      if (turn.path.length > 0) this.passed(me.id, from);
      if (this.d.winner) return;
      me.nodeId = to;
      me.trail.push(to);
      turn.remainingSteps -= 1;
      turn.path.push(to);
      this.events.push({ type: 'moved', playerId: me.id, from, to, remaining: turn.remainingSteps });
      for (const id of turn.passengers) {
        const rider = this.player(id);
        rider.nodeId = to;
        rider.trail.push(to);
        this.events.push({ type: 'forcedMove', playerId: id, path: [from, to], direction: 'forward', cause: 'ride' });
      }
      abilityOf(me).onEnter?.(this.engine(), to);
      for (const owner of this.d.players) {
        if (owner.id === me.id || owner.nodeId !== to || this.riding(owner.id) || this.d.winner) continue;
        abilityOf(owner).onOtherStep?.(this.engine(owner), me.id);
      }
      this.settle();
    }

    /** Settles the rubber chicken's grudges, then passes the turn on, skipping players who lost theirs. */
    endTurn() {
      const d = this.d;
      for (let guard = 0; d.turn.revenge.length > 0 && guard < MAX_CHAIN; guard++) {
        const id = d.turn.revenge.shift()!;
        const chicken = d.players.find((p) => abilityOf(p).screams);
        this.pushBack(id, BALANCE.chickenRevenge, 'chicken', chicken?.id);
        if (d.winner) return;
      }
      const leaving = this.me;
      if (d.turn.again && leaving.skipTurns === 0) {
        // A "play again" space: same player, fresh turn.
        d.phase = 'awaitingRoll';
        d.turn = freshTurn();
        d.routeOptions = [];
        d.pending = null;
        this.events.push({ type: 'turnEnded', playerId: leaving.id, nextPlayerId: leaving.id });
        return;
      }
      let index = d.currentPlayer;
      for (let guard = 0; guard <= d.players.length * 2; guard++) {
        index = (index + 1) % d.players.length;
        if (index === 0) {
          this.events.push({ type: 'roundEnded', round: d.round });
          d.round += 1;
          d.roundStart = snapshot(d.players);
        }
        const next = d.players[index];
        if (next.skipTurns > 0) {
          next.skipTurns -= 1;
          this.events.push({ type: 'turnSkipped', playerId: next.id });
          continue;
        }
        if (ability(next.heroId).copies) {
          next.copyOf = copyFor(next, leaving);
          if (next.copyOf) this.events.push({ type: 'copied', playerId: next.id, heroId: next.copyOf });
        }
        break;
      }
      d.currentPlayer = index;
      d.phase = 'awaitingRoll';
      d.turn = freshTurn();
      d.routeOptions = [];
      d.pending = null;
      this.events.push({ type: 'turnEnded', playerId: leaving.id, nextPlayerId: this.me.id });
    }

    /** Continues the turn after an offered power was used or declined. */
    afterDecision(stage: 'before' | 'after') {
      this.d.pending = null;
      if (this.d.winner) return;
      if (stage === 'before') this.settle();
      else this.endTurn();
    }
  }

  function reduce(state: GameState, action: Action): ReduceResult {
    const reject = (error: string): ReduceResult => ({ state, events: [], error });

    if (action.type === 'restart') {
      return { state: createGame(state.setup), events: [{ type: 'restarted' }] };
    }
    if (state.phase === 'finished') return reject('The race is over. Restart to play again.');

    const r = new Resolution(structuredClone(state));
    const d = r.d;
    const me = r.me;
    const def = abilityOf(me);

    switch (action.type) {
      case 'roll': {
        if (state.phase === 'choosingPower') return reject('First decide whether to use the power.');
        if (state.phase !== 'awaitingRoll') return reject('The die was already rolled this turn.');
        if (!Number.isInteger(action.value) || action.value < 1 || action.value > dieFaces) {
          return reject(`The die must show a whole number from 1 to ${dieFaces}.`);
        }
        d.turn = { ...freshTurn(), roll: action.value, remainingSteps: stepsFor(me, action.value), from: me.nodeId };
        d.lastRoll = { playerId: me.id, value: action.value };
        r.events.push({ type: 'rolled', playerId: me.id, value: action.value });
        for (const owner of d.players) {
          if (!d.winner) abilities[hero(owner.heroId).abilityId].onAnyRoll?.(r.engine(owner), me.id, action.value);
        }
        if (d.winner) break;
        d.turn.from = me.nodeId;
        const options = def.beforeMove?.(r.engine());
        if (options && options.length > 0) r.offer('before', options);
        else r.settle();
        break;
      }
      case 'step': {
        if (state.phase === 'choosingRoute') return reject('Pick a route before going on.');
        if (state.phase !== 'moving') return reject('There is no move to finish.');
        r.step(availableExits(track, me.nodeId)[0]);
        break;
      }
      case 'chooseRoute': {
        if (state.phase !== 'choosingRoute') return reject('There is no route to pick now.');
        if (!state.routeOptions.includes(action.to)) return reject('That route is not available.');
        r.step(action.to);
        break;
      }
      case 'usePower': {
        const pending = d.pending;
        if (state.phase !== 'choosingPower' || !pending) return reject('There is no power to use now.');
        const option = pending.options[action.option];
        if (!option) return reject('That power option does not exist.');
        def.resolve?.(r.engine(), option);
        r.afterDecision(pending.stage);
        break;
      }
      case 'skipPower': {
        const pending = d.pending;
        if (state.phase !== 'choosingPower' || !pending) return reject('There is no power to turn down now.');
        r.events.push({ type: 'powerSkipped', playerId: me.id, abilityId: pending.abilityId });
        r.afterDecision(pending.stage);
        break;
      }
    }
    return { state: d, events: r.events };
  }

  return {
    config,
    createGame,
    reduce,
    currentPlayer,
    hero,
    ability,
    activeAbility: (state, playerId) => abilityOf(state.players.find((p) => p.id === playerId)!),
    stepsToFinish: (state, playerId) => {
      const player = state.players.find((p) => p.id === playerId);
      if (!player) throw new Error(`Unknown player "${playerId}"`);
      return distanceToFinish(track, player.nodeId);
    },
    stepsVia: (_state, to) => 1 + distanceToFinish(track, to),
  };
}
