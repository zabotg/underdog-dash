import type { SpecialKind, TrackDef, TrackNode } from '../types';
import { loopTrack } from './loop';

/**
 * The four boards, all printed on the same loop of tiles:
 * - Volta Completa: one lap, plain spaces.
 * - Volta Maluca: one lap with special spaces.
 * - Duas Voltas: two laps, plain spaces.
 * - Duas Voltas Malucas: two laps with special spaces.
 *
 * A second lap is just more spaces in the data: lap 2 reuses the tile positions of lap 1, so the
 * rules need nothing new (and the scene draws one tile per position).
 */

/** Special spaces by position along the lap (1 = the first space after the start). */
const SPECIALS: Record<number, SpecialKind> = {
  4: 'boost',
  9: 'banana',
  13: 'again',
  17: 'boost',
  23: 'banana',
  26: 'again',
};

/** Tile positions of one lap, in order: start, the 29 path spaces, then the finish tile. */
const lap = loopTrack.nodes.filter((n) => n.kind !== 'finish');
const finishTile = loopTrack.nodes.find((n) => n.kind === 'finish')!;
/** The empty cell between the finish and the start, used to close the loop for a second lap. */
const gapPos = { x: finishTile.pos.x, y: 0, z: (finishTile.pos.z + lap[0].pos.z) / 2 };

function build(id: string, name: string, blurb: string, laps: 1 | 2, specials: boolean): TrackDef {
  const nodes: TrackNode[] = [];
  const add = (node: TrackNode) => nodes.push(node);
  for (let l = 1; l <= laps; l++) {
    const prefix = l === 1 ? '' : `v${l}-`;
    lap.forEach((tile, i) => {
      const nodeId = i === 0 ? (l === 1 ? 'start' : `${prefix}start`) : `${prefix}${tile.id}`;
      const next = i < lap.length - 1 ? `${prefix}${lap[i + 1].id}` : l === laps ? 'finish' : `${prefix}line`;
      const node: TrackNode = { id: nodeId, kind: i === 0 && l === 1 ? 'start' : 'path', pos: { ...tile.pos }, next: [{ to: next }], lap: l };
      if (specials && SPECIALS[i]) node.special = SPECIALS[i];
      add(node);
    });
    if (l < laps) {
      // Over the finish line and back up to the start for the next lap.
      const nextPrefix = `v${l + 1}-`;
      add({ id: `${prefix}line`, kind: 'path', pos: { ...finishTile.pos }, next: [{ to: `${prefix}gap` }], lap: l });
      add({ id: `${prefix}gap`, kind: 'path', pos: { ...gapPos }, next: [{ to: `${nextPrefix}start` }], lap: l });
    }
  }
  add({ id: 'finish', kind: 'finish', pos: { ...finishTile.pos }, next: [], lap: laps });
  return { id, name, blurb, laps, nodes };
}

export const boards: TrackDef[] = [
  build('volta-completa', 'Volta Completa', 'Uma volta, casas normais.', 1, false),
  build('volta-maluca', 'Volta Maluca', 'Uma volta com casas especiais.', 1, true),
  build('duas-voltas', 'Duas Voltas', 'Duas voltas, casas normais.', 2, false),
  build('duas-voltas-malucas', 'Duas Voltas Malucas', 'Duas voltas com casas especiais.', 2, true),
];

export const SPECIAL_LABEL: Record<SpecialKind, { name: string; text: string }> = {
  boost: { name: 'Embalo', text: 'Avança 2 casas.' },
  banana: { name: 'Casca de banana', text: 'Volta 2 casas.' },
  again: { name: 'Jogue de novo', text: 'Quem para aqui com o próprio dado joga outra vez.' },
};
