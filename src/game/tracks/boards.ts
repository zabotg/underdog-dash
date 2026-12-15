import type { SpecialKind, TrackDef, TrackNode } from '../types';
import { loopTrack } from './loop';

/**
 * The four boards, all printed on the same loop of tiles:
 * - One Lap: one lap, plain spaces.
 * - Crazy Lap: one lap with special spaces.
 * - Two Laps: two laps, plain spaces.
 * - Two Crazy Laps: two laps with special spaces.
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
  build('one-lap', 'One Lap', 'One lap, plain spaces.', 1, false),
  build('crazy-lap', 'Crazy Lap', 'One lap with special spaces.', 1, true),
  build('two-laps', 'Two Laps', 'Two laps, plain spaces.', 2, false),
  build('two-crazy-laps', 'Two Crazy Laps', 'Two laps with special spaces.', 2, true),
];

export const SPECIAL_LABEL: Record<SpecialKind, { name: string; text: string }> = {
  boost: { name: 'Boost', text: 'Move ahead 2 spaces.' },
  banana: { name: 'Banana Peel', text: 'Go back 2 spaces.' },
  again: { name: 'Roll Again', text: 'Stop here with your own roll and you play again.' },
};
