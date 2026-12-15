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
    pro: 'Com 6, amassa quem cruzar: cada atingido perde a próxima vez.',
    con: 'Com 1, tomba e não sai do lugar.',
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
    name: 'Chinelada',
    kind: 'optional',
    pro: 'Se terminar numa casa ocupada, pode dar uma chinelada num peão dali e mandá-lo duas casas para trás.',
    con: 'É leve: todo empurrão para trás contra ele vale uma casa a mais.',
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
    name: 'Escorregadio',
    kind: 'passive',
    faces: [5, 6],
    pro: 'Quando um poder o manda para trás, escorrega a mesma distância para frente. Uma vez por rodada, quem para na casa dele o faz escorregar uma casa para frente.',
    con: 'Não sabe frear: com 5 ou 6, escorrega para fora da pista e anda uma casa a menos.',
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
    name: 'Atração',
    kind: 'optional',
    faces: [1, 2, 3, 6],
    pro: 'Com 1, 2 ou 3, antes de andar, pode puxar para a sua casa todo peão a até quatro casas.',
    con: 'Com 6, gruda na geladeira e anda só 5.',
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
    name: 'Poça de feijão',
    kind: 'automatic',
    faces: [1, 2, 3, 4],
    pro: 'Com 1, 2, 3 ou 4, deixa uma poça de feijão na casa de onde saiu. O primeiro que cair nela escorrega seis casas para trás.',
    con: 'Escorrega no próprio feijão como todo mundo.',
    beforeMove(e) {
      if (e.roll <= 4) e.placePuddle(e.me.nodeId);
    },
  },

  remote: {
    id: 'remote',
    name: 'Trocar de canal',
    kind: 'optional',
    faces: [5, 1],
    pro: 'Com 5, depois de andar, pode trocar de lugar dois peões, ele incluído, que estejam a até cinco casas um do outro.',
    con: 'Com 1, a pilha acaba e ele não anda.',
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
    name: 'Vai buscar!',
    kind: 'automatic',
    faces: [1],
    pro: 'Com 1, corre até duas casas atrás do líder, no máximo quatro casas.',
    con: 'Se já estiver em primeiro e tirar 1, corre atrás do próprio rabo e não anda.',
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
    name: 'Via interditada',
    kind: 'passive',
    pro: 'Em cada volta, a primeira vez que cada adversário tenta passar por ele, para na casa dele, e o Conélio sai voando até duas casas para frente com as casas que sobraram.',
    con: 'Cone não corre: nunca anda mais que quatro casas. E só interdita a via uma vez por volta para cada adversário.',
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
    name: 'Estourei!',
    kind: 'passive',
    pro: 'Quando outro jogador tira 6 e ela não está na frente de todos, pula uma casa na hora (uma vez por rodada).',
    con: 'Assustada: na primeira vez da rodada que alguém para na casa dela, pula uma casa para trás.',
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
    name: 'Sem freio',
    kind: 'automatic',
    faces: [5, 6, 1],
    pro: 'Com 5 ou 6, anda duas casas a mais e recolhe quem estiver no caminho. Ao frear, arremessa todos duas casas à frente, tontos: perdem a próxima vez.',
    con: 'Com 1, a rodinha trava e ele não anda.',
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
    name: 'Aperta que vai',
    kind: 'optional',
    faces: [2, 5, 6],
    pro: 'Com 2, depois de andar, pode puxar todos duas casas para perto dela. Com 5, pode afastar todos duas casas; quem estiver na casa dela volta.',
    con: 'O fole pesa: com 6, anda só 5.',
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
    pro: 'Quem a empurra para trás ou a amassa volta três casas quando terminar a jogada.',
    con: 'Ela sofre o golpe mesmo assim.',
    screams: true,
  },

  pressure: {
    id: 'pressure',
    name: 'Vai explodir!',
    kind: 'passive',
    pro: 'Cada rodada em que alguém passa por ela vale uma carga. Com quatro cargas, dispara quatro casas, e quem estava ao lado dela volta duas.',
    con: 'Depois de explodir, fica sem pressão e perde a próxima vez.',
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
    name: 'Rebobinar',
    kind: 'automatic',
    faces: [1, 6],
    pro: 'Com 1, todo mundo volta para onde estava no começo da rodada, e depois ela anda a sua casa.',
    con: 'A fita enrosca: com 6, anda só 5.',
    adjustSteps: heavySix,
    beforeMove(e) {
      if (e.roll === 1) e.rewind();
    },
  },

  spring: {
    id: 'spring',
    name: 'Boing!',
    kind: 'passive',
    pro: 'Quando termina numa casa ocupada, quica uma casa para frente.',
    con: 'Quem termina na casa dela, até empurrado, é lançado duas casas para frente.',
    onOtherLands(e, landerId) {
      // Two springs (the Mola and a Papagaio copying her) would bounce each other forever.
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
    name: 'Cai, levanta e cai',
    kind: 'passive',
    faces: [1],
    pro: 'Nunca fica amassado. Se a jogada termina numa casa ocupada, tomba até a próxima casa vazia.',
    con: 'Com 1, cai sentado e não sai do lugar.',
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
    name: 'Fofoca',
    kind: 'passive',
    pro: 'Repete o poder de quem jogou logo antes dele, até a próxima vez dele.',
    con: 'Não escolhe quem copiar e copia a desvantagem também. Sem ninguém para copiar, não tem poder.',
    copies: true,
  },

  slime: {
    id: 'slime',
    name: 'Rastro de gosma',
    kind: 'passive',
    pro: 'Deixa gosma nas duas últimas casas por onde passou. Quem parar na gosma fica grudado e perde a próxima vez.',
    con: 'Lerda: nunca anda mais que cinco casas.',
    adjustSteps: (roll) => Math.min(roll, BALANCE.snailMax),
    onStop(e) {
      const turn = e.state.turn;
      if (turn.path.length === 0 || !turn.from) return;
      e.laySlime([turn.from, ...turn.path.slice(0, -1)].slice(-BALANCE.slimeLength));
    },
  },
};
