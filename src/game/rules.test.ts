import { describe, expect, it } from 'vitest';
import {
  abilities,
  boards,
  createDefaultRules,
  createRules,
  distanceToFinish,
  heroes,
  randomDice,
  scriptedDice,
  loopTrack,
  validateTrack,
  type Action,
  type GameEvent,
  type GameState,
  type PlayerSetup,
  type Rules,
  type TrackDef,
} from './index';

/**
 * Fixture: start → n1 → n2 → fork, then three routes (forks stay possible in track data).
 *   main:  fork → m1 … m10 → finish        (11 steps)
 *   A:     fork → a1 → a2 → a3 → m6        (8 steps)
 *   B:     fork → b1 → b2 → m8             (5 steps)
 */
const mains = Array.from({ length: 10 }, (_, i) => `m${i + 1}`);
const at = (x: number) => ({ x, y: 0, z: 0 });
const fixture: TrackDef = {
  id: 'fixture',
  name: 'Fixture',
  nodes: [
    { id: 'start', kind: 'start', pos: at(0), next: [{ to: 'n1' }] },
    { id: 'n1', kind: 'path', pos: at(1), next: [{ to: 'n2' }] },
    { id: 'n2', kind: 'path', pos: at(2), next: [{ to: 'fork' }] },
    { id: 'fork', kind: 'fork', pos: at(3), next: [{ to: 'm1' }, { to: 'a1' }, { to: 'b1' }] },
    ...mains.map((id, i) => ({ id, kind: 'path' as const, pos: at(4 + i), next: [{ to: mains[i + 1] ?? 'finish' }] })),
    { id: 'a1', kind: 'path', pos: at(4), next: [{ to: 'a2' }] },
    { id: 'a2', kind: 'path', pos: at(5), next: [{ to: 'a3' }] },
    { id: 'a3', kind: 'path', pos: at(6), next: [{ to: 'm6' }] },
    { id: 'b1', kind: 'path', pos: at(4), next: [{ to: 'b2' }] },
    { id: 'b2', kind: 'path', pos: at(5), next: [{ to: 'm8' }] },
    { id: 'finish', kind: 'finish', pos: at(14), next: [] },
  ],
};

/** The way a piece would have walked to a space: main spaces via the main route, shortcut spaces via theirs. */
function trailTo(id: string): string[] {
  const head = ['start', 'n1', 'n2', 'fork'];
  if (head.includes(id)) return head.slice(0, head.indexOf(id) + 1);
  const k = Number(id.slice(1));
  const prefix = id[0];
  return [...head, ...Array.from({ length: k }, (_, i) => `${prefix}${i + 1}`)];
}

const rulesFor = (track: TrackDef = fixture) => createRules({ track, heroes, abilities, dieFaces: 6 });
const lineup = (...heroIds: string[]): PlayerSetup[] => heroIds.map((heroId, i) => ({ name: `Jogador ${i + 1}`, heroId }));

/** Test driver: plays actions like the UI does, auto-stepping through plain movement. */
class Driver {
  state: GameState;
  events: GameEvent[] = [];
  readonly rules: Rules;

  constructor(heroIds: string[], rules = rulesFor()) {
    this.rules = rules;
    this.state = rules.createGame(lineup(...heroIds));
  }

  /** Puts pieces on spaces (by player index) with a plausible trail. */
  place(positions: Record<number, string>) {
    for (const [i, id] of Object.entries(positions)) {
      const p = this.state.players[Number(i)];
      p.nodeId = id;
      p.trail = trailTo(id);
    }
    return this;
  }

  act(action: Action) {
    const result = this.rules.reduce(this.state, action);
    if (result.error) throw new Error(result.error);
    this.state = result.state;
    this.events.push(...result.events);
    return result;
  }

  roll(value: number) {
    this.events = [];
    this.act({ type: 'roll', value });
    this.walk();
  }

  choose(to: string) {
    this.act({ type: 'chooseRoute', to });
    this.walk();
  }

  use(option = 0) {
    this.act({ type: 'usePower', option });
    this.walk();
  }

  walk() {
    while (this.state.phase === 'moving') this.act({ type: 'step' });
  }

  at(i: number) {
    return this.state.players[i].nodeId;
  }

  types() {
    return this.events.map((e) => e.type);
  }
}

describe('game setup', () => {
  it('starts two to six pieces on the start space', () => {
    const rules = rulesFor();
    const state = rules.createGame(lineup('bola', 'chinelo', 'sabonete', 'ima', 'pote', 'controle'));
    expect(state.players.map((p) => p.nodeId)).toEqual(Array(6).fill('start'));
    expect(state.players.every((p) => p.skipTurns === 0 && p.trail.join() === 'start')).toBe(true);
    expect(state).toMatchObject({ currentPlayer: 0, phase: 'awaitingRoll', round: 1, puddles: {} });
    expect(() => rules.createGame(lineup('bola'))).toThrow();
    expect(() => rules.createGame(lineup('bola', 'bola', 'bola', 'bola', 'bola', 'bola', 'bola'))).toThrow();
  });

  it('does not mutate the previous state', () => {
    const d = new Driver(['chinelo', 'sabonete']);
    const before = structuredClone(d.state);
    d.rules.reduce(d.state, { type: 'roll', value: 2 });
    expect(d.state).toEqual(before);
  });
});

describe('turns', () => {
  it('passes the turn in order and counts rounds', () => {
    const d = new Driver(['chinelo', 'sabonete', 'pote']);
    d.roll(3);
    expect(d.state.currentPlayer).toBe(1);
    d.roll(3);
    d.roll(3);
    expect(d.state.currentPlayer).toBe(0);
    expect(d.state.round).toBe(2);
    expect(d.events.filter((e) => e.type === 'roundEnded')).toHaveLength(1);
  });

  it('asks for a route at a fork and walks the chosen one', () => {
    const d = new Driver(['chinelo', 'sabonete']);
    d.roll(5);
    expect(d.state.phase).toBe('choosingRoute');
    expect(d.state.routeOptions).toEqual(['m1', 'a1', 'b1']);
    expect(d.state.turn.remainingSteps).toBe(2);
    d.choose('a1');
    expect(d.at(0)).toBe('a2');
  });

  it('rejects out-of-turn and invalid actions', () => {
    const d = new Driver(['chinelo', 'sabonete']);
    expect(d.rules.reduce(d.state, { type: 'roll', value: 0 }).error).toBeDefined();
    expect(d.rules.reduce(d.state, { type: 'roll', value: 7 }).error).toBeDefined();
    expect(d.rules.reduce(d.state, { type: 'roll', value: 1.5 }).error).toBeDefined();
    expect(d.rules.reduce(d.state, { type: 'step' }).error).toBeDefined();
    expect(d.rules.reduce(d.state, { type: 'usePower', option: 0 }).error).toBeDefined();
    expect(d.rules.reduce(d.state, { type: 'skipPower' }).error).toBeDefined();
    expect(d.rules.reduce(d.state, { type: 'chooseRoute', to: 'm1' }).error).toBeDefined();
  });
});

const kinds = (d: Driver, ...types: string[]) => d.events.filter((e) => types.includes(e.type));

const ids = (d: Driver, type: string, key = 'playerId') => d.events.filter((e) => e.type === type).map((e) => (e as unknown as Record<string, string>)[key]);

describe('Bola de Boliche', () => {
  it('with a 6 squashes every piece it crosses, and they lose their next turn', () => {
    const d = new Driver(['bola', 'chinelo', 'sabonete', 'pote']).place({ 1: 'n2', 2: 'm3', 3: 'm5' });
    d.roll(6);
    d.choose('m1');
    expect(d.at(0)).toBe('m3');
    expect(ids(d, 'struck', 'targetId')).toEqual(['p2', 'p3']);
    expect(ids(d, 'turnSkipped')).toEqual(['p2', 'p3']);
    expect(d.state.currentPlayer).toBe(3);
  });

  it('squashes nobody with other numbers', () => {
    const d = new Driver(['bola', 'chinelo']).place({ 1: 'n1' });
    d.roll(5);
    expect(d.types()).not.toContain('struck');
  });

  it('with a 1 topples and stays where it is', () => {
    const d = new Driver(['bola', 'chinelo']);
    d.roll(1);
    expect(d.at(0)).toBe('start');
    expect(d.types()).toContain('toppled');
    expect(d.state.currentPlayer).toBe(1);
  });
});

describe('Chinelo Voador', () => {
  it('may slap a piece on the space it ends on, sending it two spaces back', () => {
    const d = new Driver(['chinelo', 'ima']).place({ 1: 'n2' });
    d.roll(2);
    expect(d.state.pending).toMatchObject({ abilityId: 'slipper', stage: 'after', options: [{ targets: ['p2'] }] });
    d.use(0);
    expect(d.at(1)).toBe('start');
    expect(d.events).toContainEqual({ type: 'forcedMove', playerId: 'p2', path: ['n2', 'n1', 'start'], direction: 'back', cause: 'slipper' });
    expect(d.state.currentPlayer).toBe(1);
  });

  it('can decline, and is not offered anything on an empty space', () => {
    const d = new Driver(['chinelo', 'ima']).place({ 1: 'n2' });
    d.roll(2);
    d.act({ type: 'skipPower' });
    expect(d.at(1)).toBe('n2');
    const e = new Driver(['chinelo', 'ima']);
    e.roll(2);
    expect(e.state.phase).toBe('awaitingRoll');
  });

  it('blocks rolling until the decision is made', () => {
    const d = new Driver(['chinelo', 'ima']).place({ 1: 'n2' });
    d.roll(2);
    expect(d.rules.reduce(d.state, { type: 'roll', value: 3 }).error).toMatch(/poder/);
    expect(d.rules.reduce(d.state, { type: 'usePower', option: 5 }).error).toBeDefined();
  });

  it('is light: pushes send it one space further', () => {
    const d = new Driver(['chinelo', 'pote']).place({ 0: 'm3' });
    d.state.puddles = { m5: 'p2' };
    d.roll(2);
    expect(d.at(0)).toBe('n1');
  });
});

describe('Sabonete Fugitivo', () => {
  it('slides forward when a power sends it back', () => {
    const d = new Driver(['chinelo', 'sabonete']).place({ 1: 'n2' });
    d.state.players[1].usedRound = 1;
    d.roll(2);
    d.use(0);
    // From n2 two spaces forward; at the fork it takes the exit closest to the finish.
    expect(d.at(1)).toBe('b1');
    expect(d.events).toContainEqual({ type: 'redirected', playerId: 'p2', distance: 2 });
  });

  it('turns a slap and a bean puddle into a ride to the finish', () => {
    const d = new Driver(['chinelo', 'sabonete', 'pote']).place({ 1: 'n2' });
    d.state.players[1].usedRound = 1;
    d.state.puddles = { b1: 'p3' };
    d.roll(2);
    d.use(0);
    expect(d.state.winner).toBe('p2');
    expect(d.types().filter((t) => ['redirected', 'forcedMove', 'puddleTriggered'].includes(t))).toEqual([
      'redirected',
      'forcedMove',
      'puddleTriggered',
      'redirected',
      'forcedMove',
    ]);
  });

  it('wins if a push slides it across the finish', () => {
    const d = new Driver(['chinelo', 'sabonete']).place({ 0: 'm8', 1: 'm9' });
    d.state.players[1].usedRound = 1;
    d.roll(1);
    d.use(0);
    expect(d.state.winner).toBe('p2');
  });

  it('once a round, slips one space ahead when someone stops on it', () => {
    const d = new Driver(['chinelo', 'sabonete', 'ima']).place({ 0: 'm1', 1: 'm3', 2: 'm1' });
    d.roll(2);
    expect(d.at(1)).toBe('m4');
    d.roll(1);
    d.roll(3);
    expect(d.at(1)).toBe('m5');
  });

  it('walks one space less on a 5 or 6', () => {
    const d = new Driver(['sabonete', 'chinelo']).place({ 0: 'm1' });
    d.roll(6);
    expect(d.at(0)).toBe('m6');
  });
});

describe('Pote de Sorvete com Feijão', () => {
  it('with a 2 to 4 leaves a puddle where it started; the first piece to land there slides back', () => {
    const d = new Driver(['pote', 'chinelo']).place({ 0: 'm1' });
    d.roll(4);
    expect(d.state.puddles).toEqual({ m1: 'p1' });
    expect(d.at(0)).toBe('m5');
    d.roll(4);
    d.choose('m1');
    expect(d.events).toContainEqual({ type: 'puddleTriggered', playerId: 'p2', nodeId: 'm1' });
    expect(d.at(1)).toBe('start');
    expect(d.state.puddles).toEqual({});
  });

  it('only triggers on a landing, not when a piece passes over it', () => {
    const d = new Driver(['chinelo', 'pote']).place({ 0: 'fork' });
    d.state.puddles = { m1: 'p2' };
    d.roll(2);
    d.choose('m1');
    expect(d.at(0)).toBe('m2');
    expect(d.state.puddles).toEqual({ m1: 'p2' });
  });

  it('leaves no puddle with a 5 or 6', () => {
    const d = new Driver(['pote', 'chinelo']);
    d.roll(5);
    expect(d.state.puddles).toEqual({});
  });
});

describe('Ímã de Geladeira', () => {
  it('with a 2 or 3 may pull every piece within five spaces before moving', () => {
    const d = new Driver(['ima', 'chinelo', 'pote', 'bola']).place({ 0: 'm3', 1: 'm1', 2: 'm5', 3: 'm9' });
    d.roll(2);
    expect(d.state.pending).toMatchObject({ abilityId: 'magnet', stage: 'before', options: [{ targets: ['p2', 'p3'] }] });
    d.use(0);
    expect([d.at(1), d.at(2), d.at(3)]).toEqual(['m3', 'm3', 'm9']);
    expect(d.state.players[1].trail).toEqual(trailTo('m3'));
    expect(d.at(0)).toBe('m5');
  });

  it('sends the Sabonete forward instead of pulling it back', () => {
    const d = new Driver(['ima', 'sabonete']).place({ 0: 'm3', 1: 'm5' });
    d.roll(3);
    d.use(0);
    expect(d.at(1)).toBe('m7');
  });

  it('has nothing to offer with other numbers, and walks only 5 on a 6', () => {
    const d = new Driver(['ima', 'chinelo']).place({ 0: 'm1', 1: 'm2' });
    d.roll(6);
    expect(d.state.pending).toBeNull();
    expect(d.at(0)).toBe('m6');
  });
});

describe('Controle Remoto', () => {
  it('with a 5 may swap two pieces, itself included, up to five spaces apart', () => {
    const d = new Driver(['controle', 'chinelo', 'pote', 'bola']).place({ 1: 'm1', 2: 'm3', 3: 'm10' });
    d.roll(5);
    d.choose('m1');
    expect(d.at(0)).toBe('m2');
    expect(d.state.pending?.options).toEqual([{ targets: ['p1', 'p2'] }, { targets: ['p1', 'p3'] }, { targets: ['p2', 'p3'] }]);
    d.use(2);
    expect([d.at(1), d.at(2)]).toEqual(['m3', 'm1']);
    expect(d.state.players[1].trail.at(-1)).toBe('m3');
  });

  it('has nothing to offer when everyone is far apart', () => {
    const d = new Driver(['controle', 'chinelo']).place({ 1: 'm10' });
    d.roll(5);
    d.choose('m1');
    expect(d.state.phase).toBe('awaitingRoll');
  });

  it('with a 1 runs out of battery and does not move', () => {
    const d = new Driver(['controle', 'chinelo']);
    d.roll(1);
    expect(d.at(0)).toBe('start');
    expect(d.events).toContainEqual({ type: 'quirk', playerId: 'p1', quirk: 'battery' });
  });
});

describe('Caramelo', () => {
  it('with a 1 dashes to two spaces behind the leader', () => {
    const d = new Driver(['caramelo', 'chinelo']).place({ 0: 'm1', 1: 'm6' });
    d.roll(1);
    expect(d.at(0)).toBe('m4');
    expect(d.events).toContainEqual({ type: 'forcedMove', playerId: 'p1', path: ['m1', 'm2', 'm3', 'm4'], direction: 'forward', cause: 'fetch' });
    expect(d.state.players[0].trail.slice(-4)).toEqual(['m1', 'm2', 'm3', 'm4']);
  });

  it('runs at most four spaces to get there', () => {
    const d = new Driver(['caramelo', 'chinelo'], createDefaultRules(boards[0]));
    const leader = d.state.players[1];
    leader.nodeId = 'c20';
    leader.trail = ['start', ...Array.from({ length: 20 }, (_, i) => `c${i + 1}`)];
    d.roll(1);
    // Two behind the leader is c18, eighteen spaces away; the dog stops after four.
    expect(d.at(0)).toBe('c4');
  });

  it('chases its own tail when it is already first', () => {
    const d = new Driver(['caramelo', 'chinelo']).place({ 0: 'm5', 1: 'm1' });
    d.roll(1);
    expect(d.at(0)).toBe('m5');
    expect(d.types()).toContain('chasedTail');
  });

  it('just walks its space when it is already close behind the leader', () => {
    const d = new Driver(['caramelo', 'chinelo']).place({ 0: 'm4', 1: 'm6' });
    d.roll(1);
    expect(d.at(0)).toBe('m5');
    expect(d.types()).not.toContain('fetched');
  });
});

describe('Conélio', () => {
  it('stops each rival once a lap, the first time it tries to pass, and flies with the leftover steps (up to two)', () => {
    const d = new Driver(['bola', 'caramelo', 'conelio']).place({ 0: 'm1', 1: 'm1', 2: 'm2' });
    d.roll(5);
    expect(d.at(0)).toBe('m2');
    expect(d.events).toContainEqual({ type: 'blocked', playerId: 'p3', moverId: 'p1', nodeId: 'm2', leftover: 4 });
    expect(d.at(2)).toBe('m4');
    // Another rival is caught too, the first time it tries.
    d.roll(5);
    expect(d.at(1)).toBe('m4');
    expect(d.at(2)).toBe('m6');
    d.roll(1);
    // The Bola was already caught once: it goes straight past now.
    d.roll(6);
    expect(d.at(0)).toBe('m8');
    expect(d.types()).not.toContain('blocked');
  });

  it('does not block a piece that lands exactly on it', () => {
    const d = new Driver(['bola', 'conelio']).place({ 0: 'm1', 1: 'm3' });
    d.roll(2);
    expect([d.at(0), d.at(1)]).toEqual(['m3', 'm3']);
    expect(d.types()).not.toContain('blocked');
  });

  it('never walks more than four spaces', () => {
    const d = new Driver(['conelio', 'bola']).place({ 0: 'm1' });
    d.roll(6);
    expect(d.at(0)).toBe('m5');
  });
});

describe('Pipoca Nervosa', () => {
  it('pops a space when another player rolls a 6, before they move, once per round', () => {
    const d = new Driver(['chinelo', 'ima', 'pipoca']).place({ 0: 'm2', 1: 'm2', 2: 'm1' });
    d.roll(6);
    expect(d.at(2)).toBe('m2');
    expect(d.types().slice(0, 3)).toEqual(['rolled', 'popped', 'forcedMove']);
    expect(d.at(0)).toBe('m8');
    d.roll(6);
    expect(d.at(2)).toBe('m2');
  });

  it('does not pop on its own 6', () => {
    const d = new Driver(['pipoca', 'chinelo']).place({ 0: 'm1' });
    d.roll(6);
    expect(d.at(0)).toBe('m7');
  });

  it('jumps back a space when someone stops on it', () => {
    const d = new Driver(['chinelo', 'pipoca']).place({ 0: 'm1', 1: 'm3' });
    d.roll(2);
    expect([d.at(0), d.at(1)]).toEqual(['m3', 'm2']);
  });
});

describe('Carrinho de Mercado', () => {
  it('with a 5 walks two more, picks everyone up and throws them two ahead, dizzy', () => {
    const d = new Driver(['carrinho', 'chinelo', 'ima']).place({ 0: 'm1', 1: 'm2', 2: 'm4' });
    d.roll(5);
    expect(d.at(0)).toBe('m8');
    expect([d.at(1), d.at(2)]).toEqual(['m10', 'm10']);
    expect(kinds(d, 'collected')).toHaveLength(2);
    expect(ids(d, 'turnSkipped')).toEqual(['p2', 'p3']);
    expect(d.state.players[1].trail.slice(-9)).toEqual(['m2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'm10']);
  });

  it('with a 1 locks a wheel and does not move', () => {
    const d = new Driver(['carrinho', 'chinelo']).place({ 0: 'm3' });
    d.roll(1);
    expect(d.at(0)).toBe('m3');
    expect(d.types()).toContain('jammed');
  });

  it('with other numbers leaves everyone where they are', () => {
    const d = new Driver(['carrinho', 'chinelo']).place({ 0: 'm1', 1: 'm2' });
    d.roll(3);
    expect(d.at(1)).toBe('m2');
  });
});

describe('Sanfona', () => {
  it('with a 2 may draw everyone two spaces closer, without passing her', () => {
    const d = new Driver(['sanfona', 'chinelo', 'ima', 'pote']).place({ 0: 'm3', 1: 'm1', 2: 'm9', 3: 'm4' });
    d.roll(2);
    expect(d.state.pending?.abilityId).toBe('accordion');
    d.use(0);
    expect(d.at(0)).toBe('m5');
    expect([d.at(1), d.at(2), d.at(3)]).toEqual(['m3', 'm7', 'm5']);
  });

  it('with a 5 may push everyone two spaces away; whoever shares her space goes back', () => {
    const d = new Driver(['sanfona', 'bola', 'ima', 'pote']).place({ 0: 'm1', 1: 'm6', 2: 'm8', 3: 'm2' });
    d.roll(5);
    d.use(0);
    expect(d.at(0)).toBe('m6');
    expect([d.at(1), d.at(2), d.at(3)]).toEqual(['m4', 'm10', 'fork']);
  });

  it('walks only 5 on a 6', () => {
    const d = new Driver(['sanfona', 'chinelo']).place({ 0: 'm1' });
    d.roll(6);
    expect(d.at(0)).toBe('m6');
  });
});

describe('Galinha de Borracha', () => {
  it('screams when slapped: the slapper goes back once its turn is over', () => {
    const d = new Driver(['bola', 'galinha', 'chinelo']).place({ 0: 'm3', 1: 'm5', 2: 'm3' });
    d.state.currentPlayer = 2;
    d.roll(2);
    d.use(0);
    expect(d.at(1)).toBe('m3');
    expect(d.events).toContainEqual({ type: 'screamed', playerId: 'p2', attackerId: 'p3' });
    // Three back, plus one because the slipper is light.
    expect(d.events).toContainEqual({ type: 'forcedMove', playerId: 'p3', path: ['m5', 'm4', 'm3', 'm2', 'm1'], direction: 'back', cause: 'chicken' });
  });

  it('gets even with the bowling ball too', () => {
    const d = new Driver(['bola', 'galinha']).place({ 0: 'm1', 1: 'm3' });
    d.roll(6);
    expect(d.state.players[1].skipTurns).toBe(0);
    expect(d.types()).toContain('turnSkipped');
    expect(d.at(0)).toBe('m4');
  });
});

describe('Dona Pressão', () => {
  it('gains at most one charge per round when pieces go past her', () => {
    const d = new Driver(['chinelo', 'bola', 'pressao']).place({ 0: 'm1', 1: 'm1', 2: 'm3' });
    d.roll(4);
    expect(d.state.players[2].charges).toBe(1);
    d.roll(3);
    expect(d.state.players[2].charges).toBe(1);
  });

  it('at four charges shoots four spaces ahead, pushes back her neighbours, then rests a turn', () => {
    const d = new Driver(['chinelo', 'pote', 'pressao']).place({ 0: 'm1', 1: 'm3', 2: 'm3' });
    d.state.players[2].charges = 3;
    d.roll(4);
    expect(d.at(2)).toBe('m7');
    expect(d.at(1)).toBe('m1');
    expect(d.at(0)).toBe('m5');
    expect(d.state.players[2]).toMatchObject({ charges: 0, skipTurns: 1 });
  });
});

describe('Fita K7', () => {
  it('with a 1 rewinds everyone to the start of the round, then walks its space', () => {
    const d = new Driver(['fita', 'chinelo', 'ima']).place({ 0: 'm4', 1: 'm6', 2: 'm9' });
    d.state.roundStart = { p1: trailTo('n1'), p2: trailTo('m1'), p3: trailTo('m2') };
    d.state.players[1].skipTurns = 1;
    d.roll(1);
    expect([d.at(0), d.at(1), d.at(2)]).toEqual(['n2', 'm1', 'm2']);
    expect(kinds(d, 'rewound')[0]).toMatchObject({ moves: [{ playerId: 'p1' }, { playerId: 'p2' }, { playerId: 'p3' }] });
    expect(ids(d, 'turnSkipped')).toEqual(['p2']);
  });

  it('remembers where each round began', () => {
    const d = new Driver(['fita', 'chinelo']);
    d.roll(3);
    d.roll(2);
    expect(d.state.roundStart).toEqual({ p1: trailTo('fork'), p2: trailTo('n2') });
  });

  it('walks only 5 on a 6', () => {
    const d = new Driver(['fita', 'chinelo']).place({ 0: 'm1' });
    d.roll(6);
    expect(d.at(0)).toBe('m6');
  });
});

describe('Dona Mola', () => {
  it('does not launch another spring (a Papagaio copying her), so two springs never bounce forever', () => {
    const d = new Driver(['mola', 'papagaio']).place({ 0: 'm2', 1: 'm1' });
    d.roll(1);
    expect(d.state.players[1].copyOf).toBe('mola');
    d.roll(2);
    // The Papagaio lands on the Mola: she does not launch it, it only bounces off her by itself.
    expect(d.events.filter((e) => e.type === 'boinged').map((e) => [e.playerId, e.targetId])).toEqual([['p2', 'p2']]);
    expect(d.at(1)).toBe('m4');
  });

  it('launches whoever stops on her two spaces ahead', () => {
    const d = new Driver(['bola', 'mola']).place({ 0: 'm1', 1: 'm3' });
    d.roll(2);
    expect(d.at(0)).toBe('m5');
    expect(d.at(1)).toBe('m3');
  });

  it('works on pieces pushed onto her as well', () => {
    const d = new Driver(['chinelo', 'ima', 'mola']).place({ 0: 'm3', 1: 'm5', 2: 'm3' });
    d.roll(2);
    d.use(0);
    expect(ids(d, 'boinged', 'targetId')).toEqual(['p2']);
    expect(d.at(1)).toBe('m5');
  });

  it('bounces a space ahead when she stops on an occupied space', () => {
    const d = new Driver(['mola', 'bola']).place({ 0: 'm1', 1: 'm3' });
    d.roll(2);
    expect(d.at(0)).toBe('m4');
  });
});

describe('João-Bobo', () => {
  it('tips over to the next empty space when its walk ends on an occupied one', () => {
    const d = new Driver(['joao', 'chinelo', 'ima']).place({ 0: 'm1', 1: 'm3', 2: 'm4' });
    d.roll(2);
    expect(d.at(0)).toBe('m5');
    expect(d.types()).toContain('wobbled');
  });

  it('cannot be squashed', () => {
    const d = new Driver(['bola', 'joao']).place({ 0: 'm1', 1: 'm3' });
    d.roll(6);
    expect(kinds(d, 'struck')).toEqual([{ type: 'struck', playerId: 'p1', targetId: 'p2', nodeId: 'm3', resisted: true }]);
    expect(d.state.currentPlayer).toBe(1);
  });

  it('with a 1 sits down and does not move', () => {
    const d = new Driver(['joao', 'chinelo']);
    d.roll(1);
    expect(d.at(0)).toBe('start');
  });
});

describe('Papagaio Fofoqueiro', () => {
  it('repeats the power of whoever played just before it', () => {
    const d = new Driver(['chinelo', 'papagaio']).place({ 0: 'm1', 1: 'm1' });
    d.roll(3);
    expect(d.events).toContainEqual({ type: 'copied', playerId: 'p2', heroId: 'chinelo' });
    d.roll(3);
    expect(d.state.pending?.abilityId).toBe('slipper');
    d.use(0);
    expect(d.at(0)).toBe('m1');
  });

  it('copies the weakness too', () => {
    const d = new Driver(['bola', 'papagaio']);
    d.roll(2);
    d.roll(1);
    expect(d.at(1)).toBe('start');
    expect(d.types()).toContain('toppled');
  });

  it('starts out copying the last seat', () => {
    const d = new Driver(['papagaio', 'pote']);
    expect(d.state.players[0].copyOf).toBe('pote');
    expect(d.rules.activeAbility(d.state, 'p1').id).toBe('beans');
  });
});

describe('Lesma Lerda', () => {
  it('leaves slime where it walked; whoever stops on it is stuck for a turn', () => {
    const d = new Driver(['lesma', 'chinelo']).place({ 0: 'm1', 1: 'fork' });
    d.roll(3);
    expect(d.at(0)).toBe('m4');
    expect(d.state.slime).toEqual({ m2: 'p1', m3: 'p1' });
    d.roll(2);
    d.choose('m1');
    expect(d.events).toContainEqual({ type: 'slimed', playerId: 'p2', nodeId: 'm2' });
    expect(d.state.slime).toEqual({ m3: 'p1' });
    expect(d.state.players[1].skipTurns).toBe(1);
  });

  it('keeps slime on the last two spaces it left and never walks more than five', () => {
    const d = new Driver(['lesma', 'chinelo']).place({ 0: 'm1', 1: 'n1' });
    d.roll(2);
    d.roll(1);
    d.roll(6);
    expect(d.at(0)).toBe('m8');
    expect(d.state.slime).toEqual({ m6: 'p1', m7: 'p1' });
  });
});

describe('special spaces', () => {
  const special = (kind: 'boost' | 'banana' | 'again', at: string) => {
    const track = structuredClone(fixture);
    track.nodes.find((n) => n.id === at)!.special = kind;
    return rulesFor(track);
  };

  it('a boost sends whoever stops there two spaces ahead', () => {
    const d = new Driver(['bola', 'chinelo'], special('boost', 'm3')).place({ 0: 'm1' });
    d.roll(2);
    expect(d.at(0)).toBe('m5');
  });

  it('a banana peel sends whoever stops there two spaces back, even the soap', () => {
    const d = new Driver(['sabonete', 'chinelo'], special('banana', 'm3')).place({ 0: 'm1' });
    d.roll(2);
    expect(d.at(0)).toBe('m1');
  });

  it('"play again" gives another turn only to a piece that walked there itself', () => {
    const d = new Driver(['bola', 'chinelo'], special('again', 'm3')).place({ 0: 'm1' });
    d.roll(2);
    expect(d.state.currentPlayer).toBe(0);
    d.roll(2);
    expect(d.state.currentPlayer).toBe(1);
  });
});

describe('victory and restart', () => {
  it('reaching the finish wins even with steps left, and blocks further actions', () => {
    const d = new Driver(['chinelo', 'sabonete']).place({ 0: 'm9' });
    d.roll(6);
    expect(d.state).toMatchObject({ phase: 'finished', winner: 'p1' });
    expect(d.rules.reduce(d.state, { type: 'roll', value: 1 }).error).toBeDefined();
  });

  it('restart restores positions, turns, bridge, puddles and lost turns', () => {
    const d = new Driver(['bola', 'chinelo', 'pote']).place({ 1: 'n2' });
    d.roll(6);
    d.choose('a1');
    d.state.puddles = { m4: 'p3' };
    d.act({ type: 'restart' });
    expect(d.state).toEqual(d.rules.createGame(lineup('bola', 'chinelo', 'pote')));
  });
});

describe('whole races', () => {
  it.each(boards.map((b) => [b.name, b] as const))('random races on %s always end, keeping trails consistent', (_name, board) => {
    const rules = createDefaultRules(board);
    let seed = 7;
    const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const ids = Object.keys(heroes);
    for (let race = 0; race < 300; race++) {
      const pool = [...ids];
      const picked = Array.from({ length: 2 + Math.floor(random() * 5) }, () => pool.splice(Math.floor(random() * pool.length), 1)[0]);
      let state = rules.createGame(lineup(...picked));
      let actions = 0;
      while (state.phase !== 'finished') {
        expect(actions++).toBeLessThan(5000);
        let action: Action;
        if (state.phase === 'awaitingRoll') action = { type: 'roll', value: 1 + Math.floor(random() * 6) };
        else if (state.phase === 'choosingRoute') action = { type: 'chooseRoute', to: state.routeOptions[Math.floor(random() * state.routeOptions.length)] };
        else if (state.phase === 'choosingPower') action = random() < 0.8 ? { type: 'usePower', option: Math.floor(random() * state.pending!.options.length) } : { type: 'skipPower' };
        else action = { type: 'step' };
        const result = rules.reduce(state, action);
        expect(result.error).toBeUndefined();
        state = result.state;
        for (const p of state.players) expect(p.trail.at(-1)).toBe(p.nodeId);
      }
      expect(state.winner).not.toBeNull();
    }
  }, 60_000);
});

describe('track data', () => {
  it('the loop track is valid and 30 steps long', () => {
    expect(() => validateTrack(loopTrack)).not.toThrow();
    expect(loopTrack.nodes).toHaveLength(31);
    expect(distanceToFinish(loopTrack, 'start')).toBe(30);
  });

  it('has four boards: one or two laps, with or without special spaces', () => {
    expect(boards.map((b) => [b.id, distanceToFinish(b, 'start')])).toEqual([
      ['volta-completa', 30],
      ['volta-maluca', 30],
      ['duas-voltas', 62],
      ['duas-voltas-malucas', 62],
    ]);
    for (const b of boards) expect(() => validateTrack(b)).not.toThrow();
    expect(boards[1].nodes.filter((n) => n.special)).toHaveLength(6);
    expect(boards[3].nodes.filter((n) => n.special)).toHaveLength(12);
  });

  it('rejects broken track data', () => {
    const broken: TrackDef = structuredClone(fixture);
    broken.nodes[0].next = [{ to: 'nowhere' }];
    expect(() => validateTrack(broken)).toThrow(/unknown space/);
    const deadEnd: TrackDef = structuredClone(fixture);
    deadEnd.nodes[1].next = [];
    expect(() => validateTrack(deadEnd)).toThrow(/dead end/);
  });

  it('every hero has a known ability, and the default rules use a six-sided die', () => {
    for (const h of Object.values(heroes)) expect(abilities[h.abilityId]).toBeDefined();
    expect(Object.keys(heroes)).toHaveLength(18);
    const rules = createDefaultRules();
    const state = rules.createGame(lineup('bola', 'chinelo'));
    expect(rules.reduce(state, { type: 'roll', value: 6 }).error).toBeUndefined();
    expect(rules.reduce(state, { type: 'roll', value: 7 }).error).toBeDefined();
  });
});

describe('dice', () => {
  it('random dice stay within 1..faces', () => {
    expect(randomDice(6, () => 0)()).toBe(1);
    expect(randomDice(6, () => 0.999999)()).toBe(6);
  });

  it('random dice are uniform (chi-square over 60 000 rolls)', () => {
    const roll = randomDice(6);
    const counts = Array(6).fill(0);
    const n = 60_000;
    for (let i = 0; i < n; i++) counts[roll() - 1]++;
    const expected = n / 6;
    const chi2 = counts.reduce((sum, c) => sum + (c - expected) ** 2 / expected, 0);
    // 5 degrees of freedom: p = 0.001 at 20.5. A biased die fails this by orders of magnitude.
    expect(chi2).toBeLessThan(20.5);
  });

  it('scripted dice replay values and fail loudly when exhausted', () => {
    const dice = scriptedDice([2]);
    expect(dice()).toBe(2);
    expect(() => dice()).toThrow();
  });
});
