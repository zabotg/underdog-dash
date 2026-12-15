import type { AbilityDef, Engine, PowerOption } from './types';

/**
 * Tuning numbers. Every character has a strength and a weakness; these numbers were set by simulating
 * thousands of races between random line-ups (`npm run balance`) until no character wins much more or
 * much less than its fair share. Change them together with a new simulation run.
 */
export const BALANCE = {
  /** Steps a bean puddle sends back. */
  puddleSlide: 6,
  /** Steps the rubber chicken's attacker goes back. */
  chickenRevenge: 3,
  magnetRange: 4,
  remoteRange: 5,
  popSpaces: 1,
  pressureCharges: 4,
  pressureBoost: 4,
  cartOvershoot: 2,
  cartJam: 0,
  springSelf: 1,
  springLaunch: 2,
  snailMax: 5,
  /** Steps lost on a 6 by the heavy pieces (tub, accordion, cassette). */
  heavySix: 1,
  /** Most steps the cone flies after blocking (it flies the blocked piece's leftover steps, up to this). */
  coneFlight: 2,
  coneMax: 4,
  magnetSix: 5,
  /** How many spaces behind the leader the dog stops. */
  fetchBehind: 2,
  /** The most spaces the dog runs to get there. */
  fetchMax: 4,
  /** How many of the spaces the snail just left get slime. */
  slimeLength: 2,
};

/** Pieces still racing within `max` spaces of a space, excluding `me` and anyone already there. */
function around(e: Engine, nodeId: string, max: number) {
  return e.state.players.filter(
    (p) => p.id !== e.me.id && p.nodeId !== nodeId && e.distance(p.nodeId, nodeId, max) <= max,
  );
}

/** The next space forward; at a fork, the one closest to the finish. */
function nextSpace(e: Engine, id: string): string {
  const node = e.track.nodes.find((n) => n.id === id)!;
  return node.next.map((l) => l.to).reduce((a, b) => (e.toFinish(b) < e.toFinish(a) ? b : a));
}

/** True while the owner stands where its own walk this turn ended (not after being moved again). */
function endedOwnWalk(e: Engine) {
  const turn = e.state.turn;
  return e.state.players[e.state.currentPlayer].id === e.me.id && turn.path.length > 0 && turn.path[turn.path.length - 1] === e.me.nodeId;
}

const heavySix = (roll: number) => (roll === 6 ? 6 - BALANCE.heavySix : roll);

/**
 * Each character's power, written only against the shared `Engine`: pushes, pulls and swaps go through
 * the same rules (passives, puddles, slime, finish), which is what lets powers chain into each other.
 */
export const abilities: Record<string, AbilityDef> = {
  strike: {
    id: 'strike',
    name: 'Strike',
    kind: 'automatic',
    faces: [6, 1],
    pro: 'With a 6, it flattens everyone it rolls over: each one hit loses their next turn.',
    con: 'With a 1, it tips over and stays put.',
    onEnter(e, nodeId) {
      if (e.roll !== 6) return;
      for (const target of e.othersAt(nodeId)) e.strike(target.id);
    },
    beforeMove(e) {
      if (e.roll !== 1) return;
      e.emit({ type: 'toppled', playerId: e.me.id });
      e.setSteps(0);
    },
  },

  slipper: {
    id: 'slipper',
    name: 'Slap!',
    kind: 'optional',
    pro: 'If it ends on an occupied space, it can slap a piece there and send it two spaces back.',
    con: 'Lightweight: every push back against it sends it one space further.',
    pushedFurther: 1,
    afterMove(e) {
      return e.othersAt(e.me.nodeId).map((p) => ({ targets: [p.id] }));
    },
    resolve(e, option) {
      e.pushBack(option.targets[0], 2, 'slipper');
    },
  },

  slippery: {
    id: 'slippery',
    name: 'Slippery',
    kind: 'passive',
    faces: [5, 6],
    pro: 'When a power sends it back, it slides the same distance forward instead. Once per round, anyone who stops on its space makes it slide one space forward.',
    con: 'Can\'t brake: with a 5 or 6, it skids off the track and moves one space less.',
    slidesWhenPushed: true,
    adjustSteps: (roll) => (roll >= 5 ? roll - 1 : roll),
    onOtherLands(e) {
      if (e.me.usedRound === e.state.round) return;
      e.me.usedRound = e.state.round;
      e.emit({ type: 'redirected', playerId: e.me.id, distance: 1 });
      e.slideForward(e.me.id, 1, 'slippery');
    },
  },

  magnet: {
    id: 'magnet',
    name: 'Pull',
    kind: 'optional',
    faces: [1, 2, 3, 6],
    pro: 'With a 1, 2 or 3, before moving, it can pull every piece within four spaces onto its own space.',
    con: 'With a 6, it sticks to the fridge and moves only 5.',
    adjustSteps: (roll) => (roll === 6 ? BALANCE.magnetSix : roll),
    beforeMove(e) {
      if (e.roll > 3) return;
      const pulled = around(e, e.me.nodeId, BALANCE.magnetRange);
      return pulled.length > 0 ? [{ targets: pulled.map((p) => p.id) }] : undefined;
    },
    resolve(e, option) {
      for (const id of option.targets) e.pull(id, e.me.nodeId);
    },
  },

  beans: {
    id: 'beans',
    name: 'Bean Puddle',
    kind: 'automatic',
    faces: [1, 2, 3, 4],
    pro: 'With a 1, 2, 3 or 4, it leaves a bean puddle on the space it left. The first piece to land in it slides six spaces back.',
    con: 'Slips on its own beans like everyone else.',
    beforeMove(e) {
      if (e.roll <= 4) e.placePuddle(e.me.nodeId);
    },
  },

  remote: {
    id: 'remote',
    name: 'Change Channel',
    kind: 'optional',
    faces: [5, 1],
    pro: 'With a 5, after moving, it can swap two pieces (itself included) that are within five spaces of each other.',
    con: 'With a 1, the battery dies and it doesn\'t move.',
    beforeMove(e) {
      if (e.roll !== 1) return;
      e.emit({ type: 'quirk', playerId: e.me.id, quirk: 'battery' });
      e.setSteps(0);
    },
    afterMove(e) {
      if (e.roll !== 5) return;
      const all = e.state.players;
      const options: PowerOption[] = [];
      for (let i = 0; i < all.length; i++) {
        for (let j = i + 1; j < all.length; j++) {
          const [a, b] = [all[i], all[j]];
          if (a.nodeId !== b.nodeId && e.distance(a.nodeId, b.nodeId, BALANCE.remoteRange) <= BALANCE.remoteRange) {
            options.push({ targets: [a.id, b.id] });
          }
        }
      }
      return options;
    },
    resolve(e, option) {
      e.swap(option.targets[0], option.targets[1]);
    },
  },

  fetch: {
    id: 'fetch',
    name: 'Fetch!',
    kind: 'automatic',
    faces: [1],
    pro: 'With a 1, it runs up to two spaces behind the leader, four spaces at most.',
    con: 'If it\'s already in first and rolls a 1, it chases its own tail and doesn\'t move.',
    beforeMove(e) {
      if (e.roll !== 1) return;
      const mine = e.toFinish(e.me.nodeId);
      const rivals = e.state.players.filter((p) => p.id !== e.me.id);
      const leader = rivals.reduce((a, b) => (e.toFinish(b.nodeId) < e.toFinish(a.nodeId) ? b : a));
      if (e.toFinish(leader.nodeId) >= mine) {
        e.emit({ type: 'chasedTail', playerId: e.me.id });
        e.setSteps(0);
        return;
      }
      const spot = leader.trail[Math.max(0, leader.trail.length - 1 - BALANCE.fetchBehind)];
      // Already right behind the leader: it just walks its one space.
      if (e.toFinish(spot) >= mine) return;
      const full = e.forwardPath(e.me.nodeId, spot, 99);
      if (!full) return;
      const path = full.slice(0, BALANCE.fetchMax + 1);
      e.emit({ type: 'fetched', playerId: e.me.id, leaderId: leader.id });
      e.setSteps(0);
      e.moveAlong(e.me.id, path, 'fetch');
    },
  },

  cone: {
    id: 'cone',
    name: 'Road Closed',
    kind: 'passive',
    pro: 'Each lap, the first time each rival tries to pass it, the rival stops on its space and Conelius flies up to two spaces forward with the leftover steps.',
    con: 'Cones don\'t run: it never moves more than four spaces. And it closes the road only once per lap for each rival.',
    adjustSteps: (roll) => Math.min(roll, BALANCE.coneMax),
    onOtherStep(e, moverId) {
      const left = e.state.turn.remainingSteps;
      const mark = `${moverId}@${e.track.nodes.find((n) => n.id === e.me.nodeId)?.lap ?? 1}`;
      if (left <= 0 || e.me.caught.includes(mark)) return;
      e.me.caught.push(mark);
      e.emit({ type: 'blocked', playerId: e.me.id, moverId, nodeId: e.me.nodeId, leftover: left });
      e.setSteps(0);
      e.slideForward(e.me.id, Math.min(left, BALANCE.coneFlight), 'cone');
    },
  },

  popcorn: {
    id: 'popcorn',
    name: 'Pop!',
    kind: 'passive',
    pro: 'When another player rolls a 6 and it isn\'t ahead of everyone, it hops one space right away (once per round).',
    con: 'Jumpy: the first time each round someone stops on its space, it hops one space back.',
    onAnyRoll(e, rollerId, value) {
      if (value !== 6 || rollerId === e.me.id || e.me.usedRound === e.state.round) return;
      const mine = e.toFinish(e.me.nodeId);
      if (e.state.players.every((p) => p.id === e.me.id || e.toFinish(p.nodeId) > mine)) return;
      e.me.usedRound = e.state.round;
      e.emit({ type: 'popped', playerId: e.me.id, rollerId });
      e.slideForward(e.me.id, BALANCE.popSpaces, 'popcorn');
    },
    onOtherLands(e) {
      // `charges` remembers the round of the last scare: once per round.
      if (e.me.charges === e.state.round) return;
      e.me.charges = e.state.round;
      e.emit({ type: 'quirk', playerId: e.me.id, quirk: 'scared' });
      e.pushBack(e.me.id, 1, 'scare');
    },
  },

  cart: {
    id: 'cart',
    name: 'No Brakes',
    kind: 'automatic',
    faces: [5, 6, 1],
    pro: 'With a 5 or 6, it moves two extra spaces and scoops up everyone in its way. When it stops, it throws them two spaces ahead, dizzy: they lose their next turn.',
    con: 'With a 1, a wheel jams and it doesn\'t move.',
    adjustSteps: (roll) => (roll >= 5 ? roll + BALANCE.cartOvershoot : roll),
    beforeMove(e) {
      if (e.roll !== 1) return;
      e.emit({ type: 'jammed', playerId: e.me.id });
      e.setSteps(0);
      e.pushBack(e.me.id, BALANCE.cartJam, 'jam');
    },
    onEnter(e, nodeId) {
      if (e.roll < 5) return;
      for (const p of e.othersAt(nodeId)) e.pickUp(p.id);
    },
    onStop(e, passengers) {
      for (const id of passengers) {
        e.slideForward(id, 2, 'cart');
        e.skipNextTurn(id);
      }
    },
  },

  accordion: {
    id: 'accordion',
    name: 'Squeeze Box',
    kind: 'optional',
    faces: [2, 5, 6],
    pro: 'With a 2, after moving, it can pull everyone two spaces closer. With a 5, it can push everyone two spaces away; anyone on its space goes back.',
    con: 'The bellows are heavy: with a 6, it moves only 5.',
    adjustSteps: heavySix,
    afterMove(e) {
      if (e.roll !== 2 && e.roll !== 5) return;
      const others = e.state.players.filter((p) => p.id !== e.me.id);
      return others.length > 0 ? [{ targets: others.map((p) => p.id) }] : undefined;
    },
    resolve(e) {
      const squeeze = e.roll === 2;
      e.emit({ type: 'squeezed', playerId: e.me.id, mode: squeeze ? 'in' : 'out' });
      for (const p of e.state.players) {
        if (p.id === e.me.id || e.state.winner) continue;
        const here = e.me.nodeId;
        const ahead = p.nodeId === here ? 0 : e.forwardDistance(here, p.nodeId, 99);
        const behind = p.nodeId === here ? 0 : e.forwardDistance(p.nodeId, here, 99);
        if (squeeze) {
          if (p.nodeId === here) continue;
          if (Number.isFinite(ahead)) e.pushBack(p.id, Math.min(2, ahead), 'accordion');
          else if (Number.isFinite(behind)) {
            const path = e.forwardPath(p.nodeId, here, 99)!;
            e.moveAlong(p.id, path.slice(0, Math.min(2, behind) + 1), 'accordion');
          }
        } else if (Number.isFinite(behind)) e.pushBack(p.id, 2, 'accordion');
        else if (Number.isFinite(ahead)) e.slideForward(p.id, 2, 'accordion');
      }
    },
  },

  scream: {
    id: 'scream',
    name: 'AAAAAAAAA!',
    kind: 'passive',
    pro: 'Whoever pushes it back or flattens it goes back three spaces when their move ends.',
    con: 'It still takes the hit.',
    screams: true,
  },

  pressure: {
    id: 'pressure',
    name: 'Gonna Blow!',
    kind: 'passive',
    pro: 'Each round someone passes it adds a charge. At four charges, it blasts four spaces ahead, and anyone next to it goes back two.',
    con: 'After blowing, it runs out of steam and loses its next turn.',
    onPassed(e) {
      // At most one charge per round, however many pieces go past.
      if (e.me.usedRound === e.state.round) return;
      e.me.usedRound = e.state.round;
      e.me.charges += 1;
      e.emit({ type: 'pressureRose', playerId: e.me.id, charges: e.me.charges });
      if (e.me.charges < BALANCE.pressureCharges) return;
      e.me.charges = 0;
      const from = e.me.nodeId;
      const left = e.othersAt(from);
      e.emit({ type: 'exploded', playerId: e.me.id, nodeId: from });
      e.slideForward(e.me.id, BALANCE.pressureBoost, 'pressure');
      for (const p of left) e.pushBack(p.id, 2, 'pressure');
      e.emit({ type: 'quirk', playerId: e.me.id, quirk: 'deflated' });
      e.skipNextTurn(e.me.id);
    },
  },

  rewind: {
    id: 'rewind',
    name: 'Rewind',
    kind: 'automatic',
    faces: [1, 6],
    pro: 'With a 1, everyone goes back to where they were at the start of the round, then it moves its one space.',
    con: 'The tape tangles: with a 6, it moves only 5.',
    adjustSteps: heavySix,
    beforeMove(e) {
      if (e.roll === 1) e.rewind();
    },
  },

  spring: {
    id: 'spring',
    name: 'Boing!',
    kind: 'passive',
    pro: 'When it ends on an occupied space, it bounces one space forward.',
    con: 'Anyone who ends on its space, even when pushed there, is launched two spaces forward.',
    onOtherLands(e, landerId) {
      // Two springs (the spring and a parrot copying her) would bounce each other forever.
      const lander = e.player(landerId);
      if (lander.heroId === 'mola' || lander.copyOf === 'mola') return;
      e.emit({ type: 'boinged', playerId: e.me.id, targetId: landerId });
      e.slideForward(landerId, BALANCE.springLaunch, 'spring');
    },
    onLand(e) {
      if (e.othersAt(e.me.nodeId).length === 0) return;
      e.emit({ type: 'boinged', playerId: e.me.id, targetId: e.me.id });
      e.slideForward(e.me.id, BALANCE.springSelf, 'spring');
    },
  },

  wobble: {
    id: 'wobble',
    name: 'Up and Down',
    kind: 'passive',
    faces: [1],
    pro: 'It can\'t be flattened. If its move ends on an occupied space, it tips over to the next empty space.',
    con: 'With a 1, it falls on its bottom and stays put.',
    unsquashable: true,
    beforeMove(e) {
      if (e.roll !== 1) return;
      e.emit({ type: 'quirk', playerId: e.me.id, quirk: 'fell' });
      e.setSteps(0);
    },
    onLand(e) {
      if (!endedOwnWalk(e) || e.othersAt(e.me.nodeId).length === 0) return;
      const path = [e.me.nodeId];
      let at = e.me.nodeId;
      do {
        at = nextSpace(e, at);
        path.push(at);
      } while (e.toFinish(at) > 0 && e.othersAt(at).length > 0);
      e.emit({ type: 'wobbled', playerId: e.me.id });
      e.moveAlong(e.me.id, path, 'wobble');
    },
  },

  copy: {
    id: 'copy',
    name: 'Gossip',
    kind: 'passive',
    pro: 'It repeats the power of whoever played just before it, until its next turn.',
    con: 'It can\'t choose whom to copy, and it copies the weakness too. With no one to copy, it has no power.',
    copies: true,
  },

  slime: {
    id: 'slime',
    name: 'Slime Trail',
    kind: 'passive',
    pro: 'It leaves slime on the last two spaces it crossed. Anyone who stops on the slime gets stuck and loses their next turn.',
    con: 'Sluggish: it never moves more than five spaces.',
    adjustSteps: (roll) => Math.min(roll, BALANCE.snailMax),
    onStop(e) {
      const turn = e.state.turn;
      if (turn.path.length === 0 || !turn.from) return;
      e.laySlime([turn.from, ...turn.path.slice(0, -1)].slice(-BALANCE.slimeLength));
    },
  },
};
