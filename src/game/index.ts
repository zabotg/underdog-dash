import { abilities } from './abilities';
import { heroes } from './heroes';
import { createRules, type Rules } from './rules';
import { boards, SPECIAL_LABEL } from './tracks/boards';
import { loopTrack } from './tracks/loop';
import type { PlayerSetup, TrackDef } from './types';

export * from './types';
export { createRules, MAX_PLAYERS, MIN_PLAYERS, type Rules, type RulesConfig } from './rules';
export { randomDice, scriptedDice, type Dice } from './dice';
export { availableExits, distanceToFinish, getNode, trackDistance, validateTrack } from './track';
export { abilities, boards, heroes, loopTrack, SPECIAL_LABEL };
export { BALANCE } from './abilities';
export { computerChoice } from './ai';

export const DIE_FACES = 6;

export const defaultPlayers: PlayerSetup[] = [
  { name: 'Jogador 1', heroId: 'bola' },
  { name: 'Jogador 2', heroId: 'chinelo' },
];

export function createDefaultRules(track: TrackDef = boards[0]): Rules {
  return createRules({ track, heroes, abilities, dieFaces: DIE_FACES });
}
