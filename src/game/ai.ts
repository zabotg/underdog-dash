import type { Rules } from './rules';
import type { Action, GameState } from './types';

/**
 * The computer player: takes the shortest route and uses an optional power only when, after the
 * move plays out, it is further ahead of its best rival than it would be without it. Rolling is not
 * decided here: the caller rolls the die as for anyone else.
 */

/** How far ahead of the best rival a player is (bigger is better). */
function lead(rules: Rules, state: GameState, playerId: string) {
  if (state.winner) return state.winner === playerId ? 1000 : -1000;
  const mine = rules.stepsToFinish(state, playerId);
  const rivals = state.players.filter((p) => p.id !== playerId).map((p) => rules.stepsToFinish(state, p.id));
  return Math.min(...rivals) - mine;
}

/** Plays a move forward until someone has to decide something. */
function settle(rules: Rules, state: GameState) {
  for (let guard = 0; state.phase === 'moving' && guard < 500; guard++) {
    const result = rules.reduce(state, { type: 'step' });
    if (result.error) break;
    state = result.state;
  }
  return state;
}

/** The computer's decision for a route or power choice; null when the state needs a roll or a step. */
export function computerChoice(rules: Rules, state: GameState): Action | null {
  if (state.phase === 'choosingRoute') {
    const best = state.routeOptions.reduce((a, b) => (rules.stepsVia(state, b) < rules.stepsVia(state, a) ? b : a));
    return { type: 'chooseRoute', to: best };
  }
  if (state.phase === 'choosingPower' && state.pending) {
    const me = state.pending.playerId;
    const candidates: Action[] = [{ type: 'skipPower' }, ...state.pending.options.map((_, i) => ({ type: 'usePower', option: i }) as Action)];
    let best = candidates[0];
    let bestScore = -Infinity;
    for (const action of candidates) {
      const result = rules.reduce(state, action);
      if (result.error) continue;
      const score = lead(rules, settle(rules, result.state), me);
      if (score > bestScore) {
        bestScore = score;
        best = action;
      }
    }
    return best;
  }
  return null;
}
