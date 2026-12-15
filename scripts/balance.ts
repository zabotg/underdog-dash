// Simulates many races between random line-ups and reports how often each character wins compared
// with a fair share. Run with `npm run balance -- [races] [seed] [board id]`.
import { boards, computerChoice, createDefaultRules, heroes, MAX_PLAYERS, MIN_PLAYERS, type Action, type GameState, type Rules } from '../src/game';

const races = Number(process.argv[2] ?? 20000);
let seed = Number(process.argv[3] ?? 1);
const random = () => {
  // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const board = boards.find((b) => b.id === (process.argv[4] ?? boards[0].id));
if (!board) throw new Error(`Tabuleiro desconhecido. Use um destes: ${boards.map((b) => b.id).join(', ')}`);
const rules = createDefaultRules(board);
const ids = Object.keys(heroes);

/** The computer player decides; the die is random. */
function choose(r: Rules, s: GameState): Action {
  if (s.phase === 'awaitingRoll') return { type: 'roll', value: 1 + Math.floor(random() * 6) };
  return computerChoice(r, s) ?? { type: 'step' };
}

interface Tally {
  races: number;
  wins: number;
  fair: number;
  /** Wins and fair share by number of players. */
  byCount: Record<number, { wins: number; fair: number }>;
}
const tally = new Map(ids.map((id) => [id, { races: 0, wins: 0, fair: 0, byCount: {} } as Tally]));
const seatWins = Array(MAX_PLAYERS).fill(0);
const seatFair = Array(MAX_PLAYERS).fill(0);
let rounds = 0;

for (let i = 0; i < races; i++) {
  const n = MIN_PLAYERS + Math.floor(random() * (MAX_PLAYERS - MIN_PLAYERS + 1));
  const pool = [...ids];
  const lineup = Array.from({ length: n }, () => pool.splice(Math.floor(random() * pool.length), 1)[0]);
  let s = rules.createGame(lineup.map((heroId, k) => ({ name: `J${k + 1}`, heroId })));
  for (let guard = 0; s.phase !== 'finished'; guard++) {
    if (guard > 20000) throw new Error(`Race ${i} did not end: ${lineup.join(', ')}`);
    const res = rules.reduce(s, choose(rules, s));
    if (res.error) throw new Error(res.error);
    s = res.state;
  }
  rounds += s.round;
  const winner = s.players.findIndex((p) => p.id === s.winner);
  lineup.forEach((id, k) => {
    const t = tally.get(id)!;
    t.races += 1;
    t.fair += 1 / n;
    seatFair[k] += 1 / n;
    const c = (t.byCount[n] ??= { wins: 0, fair: 0 });
    c.fair += 1 / n;
    if (k === winner) {
      t.wins += 1;
      c.wins += 1;
    }
  });
  seatWins[winner] += 1;
}

const rows = [...tally.entries()]
  .map(([id, t]) => ({ id, ...t, index: t.wins / t.fair }))
  .sort((a, b) => b.index - a.index);
console.log(`${board.name}: ${races} corridas, média de ${(rounds / races).toFixed(1)} rodadas\n`);
const counts = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);
console.log(`personagem            corridas  vitórias  esperado  índice   por nº de jogadores (${counts.join(' / ')})`);
for (const r of rows) {
  const flag = r.index > 1.2 ? '  ▲ forte' : r.index < 0.8 ? '  ▼ fraco' : '';
  console.log(
    `${heroes[r.id].name.padEnd(26)}${String(r.races).padStart(5)}${String(r.wins).padStart(10)}${r.fair.toFixed(1).padStart(10)}${r.index.toFixed(2).padStart(8)}   ${counts.map((n) => (r.byCount[n] ? (r.byCount[n].wins / r.byCount[n].fair).toFixed(2) : '  - ')).join(' ')}${flag}`,
  );
}
console.log('\nvantagem por posição (1.00 = justo):');
console.log(seatWins.map((w, k) => `J${k + 1} ${(w / seatFair[k]).toFixed(2)}`).join('   '));
