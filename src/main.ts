import { bootError, bootStep, nextFrame } from './bootLog';
import '@fontsource-variable/bricolage-grotesque';
import './style.css';
import { boards, computerChoice, createDefaultRules, heroes, randomDice, DIE_FACES, type Action, type GameState, type PlayerSetup } from './game';
import { Sfx } from './audio/sfx';
import { BoardScene } from './scene/BoardScene';
import { moveStyles } from './scene/miniatures';
import { renderPortraits } from './scene/portraits';
import { RoomClient } from './net/client';
import type { Chunk } from './net/protocol';
import { Hud, type HudView } from './ui/hud';
import { CharacterPicker } from './ui/picker';

/**
 * Controller: shows the character cards, owns the current GameState, feeds actions to the rules,
 * lets the scene animate the resulting events, and locks input while anything is moving.
 */
async function main() {
  // Board labels are drawn on canvases, so wait for the font first.
  bootStep('início');
  // Never wait long for the font: some phones are slow to answer.
  await Promise.race([
    document.fonts.load('600 56px "Bricolage Grotesque Variable"').catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 2500)),
  ]);
  bootStep('fonte');
  await nextFrame();

  const rulesByBoard = new Map(boards.map((b) => [b.id, createDefaultRules(b)]));
  let rules = rulesByBoard.get(boards[0].id)!;
  const dice = randomDice(DIE_FACES);
  let state: GameState | null = null;
  let busy = false;

  const app = document.querySelector<HTMLDivElement>('#app')!;
  const stage = document.createElement('div');
  stage.className = 'stage';
  const hudRoot = document.createElement('div');
  hudRoot.className = 'hud';
  app.append(stage, hudRoot);

  const scene = new BoardScene(stage, rules.config.track, heroes);
  bootStep('cena 3D');
  await nextFrame();
  const sfx = new Sfx();
  const styleOf = (playerId: string) => {
    const p = state?.players.find((pl) => pl.id === playerId);
    return p ? (moveStyles[heroes[p.heroId].model] ?? 'hop') : 'hop';
  };
  scene.onEvent = (ev) => sfx.event(ev, styleOf);
  // ?q=media|alta|cinema fixes the starting quality; ?auto=0 disables automatic lowering.
  const params = new URLSearchParams(location.search);
  const startQuality = params.get('q');
  if (startQuality === 'media' || startQuality === 'alta' || startQuality === 'cinema') scene.setQuality(startQuality);
  // Phones start light: smoother and easier on the battery. Q still raises it.
  else if (matchMedia('(pointer: coarse)').matches) scene.setQuality('media');
  if (params.get('auto') === '0') scene.autoQuality = false;

  const qualityLabel = { cinema: 'cinema', alta: 'alta', media: 'média' } as const;
  /** Q cycles média → alta → cinema (cinema adds ambient occlusion and needs a strong GPU). */
  function toggleQuality() {
    const next = ({ media: 'alta', alta: 'cinema', cinema: 'media' } as const)[scene.quality];
    scene.setQuality(next);
    hud.flash(`Qualidade: ${qualityLabel[next]}`);
  }
  scene.onQualityChange = (q, automatic) => {
    if (automatic) hud.flash(`Qualidade reduzida para ${qualityLabel[q]} para manter 60 fps.`);
  };

  const activityOf = (action: Action): HudView['activity'] =>
    action.type === 'roll' ? 'roll' : action.type === 'usePower' ? 'power' : action.type === 'restart' ? 'restart' : 'move';

  // ---- online play: the room server owns the race, this device sends actions and animates results.
  const client = new RoomClient();
  /** The race on screen is an online one. */
  let online = false;
  /** An action was sent to the server and its answer has not arrived yet. */
  let sent = false;

  /** Seat index of the player who must act now. */
  function actorIndex(s: GameState) {
    const id = s.phase === 'choosingPower' && s.pending ? s.pending.playerId : s.players[s.currentPlayer].id;
    return s.players.findIndex((p) => p.id === id);
  }

  /** Online: the name of the other device whose turn it is, or null when this device may play. */
  function otherDeviceToAct(s: GameState | null): string | null {
    if (!online || !s || s.phase === 'finished' || s.phase === 'moving') return null;
    const i = actorIndex(s);
    if (client.controls(i)) return null;
    const owner = client.room?.seats[i]?.owner;
    if (owner === 'cpu') return 'computador';
    return client.room?.devices.find((d) => d.id === owner)?.name ?? 'outro aparelho';
  }

  /** The id of the computer player who must act now, if any (online, only the host plays for it). */
  function computerToAct(s: GameState | null): string | null {
    if (!s || s.phase === 'finished' || s.phase === 'moving') return null;
    if (online && !client.isHost) return null;
    const i = actorIndex(s);
    return s.setup[i]?.cpu ? s.players[i].id : null;
  }

  let computerTimer = 0;
  /** Lets the computer take its turn after a short pause, so people can follow it. */
  function scheduleComputer() {
    clearTimeout(computerTimer);
    if (busy || !computerToAct(state)) return;
    computerTimer = window.setTimeout(() => {
      if (busy || !state || !computerToAct(state)) return;
      const action: Action | null = state.phase === 'awaitingRoll' ? { type: 'roll', value: dice() } : computerChoice(rules, state);
      if (action) run(action, true);
    }, state!.phase === 'awaitingRoll' ? 700 : 950);
  }

  const view = (): HudView => {
    const other = otherDeviceToAct(state);
    const cpu = computerToAct(state) !== null;
    return { busy: busy || sent || cpu || other !== null, computer: !busy && cpu, waitingFor: busy ? undefined : (other ?? undefined) };
  };

  async function run(action: Action, byComputer = false) {
    if (busy || !state) return;
    // People can restart at any time, but cannot play the computer's turn for it.
    if (!byComputer && action.type !== 'restart' && computerToAct(state)) return;
    if (online) {
      if (sent) return;
      if (action.type !== 'restart' && otherDeviceToAct(state)) return void hud.flash('Não é a sua vez.');
      sent = true;
      client.act(action);
      hud.render(state, { busy: true, activity: activityOf(action), computer: byComputer });
      return;
    }
    let result = rules.reduce(state, action);
    if (result.error) {
      hud.flash(result.error);
      return;
    }
    busy = true;
    // The HUD keeps showing the state the board is animating *from*; it catches up after each chunk.
    hud.render(state, { busy, activity: activityOf(action), computer: byComputer });
    try {
      // Animate this action, then auto-walk one space at a time until input is needed again.
      for (;;) {
        await scene.play(result.events, result.state);
        state = result.state;
        if (state.phase !== 'moving') break;
        hud.render(state, { busy, activity: 'move' });
        result = rules.reduce(state, { type: 'step' });
        if (result.error) throw new Error(result.error);
      }
    } finally {
      busy = false;
      hud.render(state!, view());
      scheduleComputer();
    }
  }

  /** Results from the room server, animated one batch at a time. */
  const incoming: Chunk[][] = [];
  let draining = false;
  async function drain() {
    if (draining) return;
    draining = true;
    busy = true;
    sent = false;
    try {
      while (incoming.length > 0) {
        for (const chunk of incoming.shift()!) {
          const first = chunk.events[0]?.type;
          hud.render(state!, { busy, activity: first === 'rolled' ? 'roll' : first === 'restarted' ? 'restart' : 'move' });
          await scene.play(chunk.events, chunk.state);
          state = chunk.state;
        }
      }
    } finally {
      busy = false;
      draining = false;
      hud.render(state!, view());
      scheduleComputer();
    }
  }

  client.onUpdate = (chunks) => {
    if (!online) return;
    incoming.push(chunks);
    drain();
  };
  client.onStarted = (room, startState) => {
    online = true;
    incoming.length = 0;
    picker.hide();
    beginRace(startState, room.boardId);
  };
  client.onRoom = (room) => {
    picker.setRoom(room);
    // The host went back to the character cards: everyone follows.
    if (online && (!room || !room.started)) {
      online = false;
      state = null;
      clearTimeout(computerTimer);
      hud.setVisible(false);
      picker.show();
    } else if (online && state) hud.render(state, view());
  };
  client.onError = (message) => {
    sent = false;
    if (picker.open) picker.showError(message);
    else hud.flash(message);
    if (state) hud.render(state, view());
  };
  client.onConnection = (connected) => {
    if (online) hud.flash(connected ? 'Conectado de novo.' : 'Sem conexão com a sala. Tentando de novo...');
  };

  function startRace(players: PlayerSetup[], boardId = rules.config.track.id) {
    online = false;
    rules = rulesByBoard.get(boardId) ?? rules;
    beginRace(rules.createGame(players), boardId);
  }

  function beginRace(start: GameState, boardId: string) {
    rules = rulesByBoard.get(boardId) ?? rules;
    hud.setRules(rules);
    scene.setTrack(rules.config.track);
    state = start;
    hud.setPlayers(state);
    hud.setVisible(true);
    hud.render(state, view());
    scene.sync(state);
    scheduleComputer();
    // Frame the board for the race HUD first, then fly there.
    fit();
    scene.recenterCamera();
  }

  function changeCharacters() {
    if (busy) return;
    if (online) {
      if (client.isHost) client.backToLobby();
      else hud.flash('Só quem criou a sala pode começar outra corrida.');
      return;
    }
    clearTimeout(computerTimer);
    hud.setVisible(false);
    picker.show(state?.setup ?? []);
  }

  const heroList = Object.values(heroes);
  // Drawn in the background; cards and portraits fill in as each one is ready.
  const portraits = renderPortraits(heroList, (heroId, url) => {
    picker.setPortrait(heroId, url);
    hud.refreshPortraits();
    if (Object.keys(portraits).length === heroList.length) bootStep('retratos');
  });
  const hud = new Hud(hudRoot, rules, {
    roll: () => run({ type: 'roll', value: dice() }),
    chooseRoute: (to) => run({ type: 'chooseRoute', to }),
    usePower: (option) => run({ type: 'usePower', option }),
    skipPower: () => run({ type: 'skipPower' }),
    previewPower: (targets) => scene.previewTargets(targets),
    restart: () => run({ type: 'restart' }),
    changeCharacters,
    recenter: () => scene.recenterCamera(),
  }, portraits);
  const picker = new CharacterPicker(hudRoot, rules, heroList, portraits, boards, client);
  picker.onStart = startRace;

  scene.onRoutePick = (to) => run({ type: 'chooseRoute', to });
  scene.onTokenPick = (playerId) => {
    const options = state?.pending?.options ?? [];
    const matches = options.map((o, i) => (o.targets.includes(playerId) ? i : -1)).filter((i) => i >= 0);
    // A click picks a target only when it names exactly one option (the slipper's choice of victim).
    if (matches.length === 1) run({ type: 'usePower', option: matches[0] });
    else if (matches.length > 1) hud.flash('Escolha a troca nos botões abaixo.');
  };

  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement;
    if (picker.open) {
      // Space presses the focused card; Enter always starts the race.
      if (target.tagName === 'BUTTON' && e.key === ' ') return;
      if (picker.handleKey(e.key)) e.preventDefault();
      return;
    }
    if (!state) return;
    // Let focused buttons handle Space/Enter themselves.
    if (target.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
    if (state.phase === 'finished' && e.key === 'Enter') return void run({ type: 'restart' });
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (state.phase === 'awaitingRoll') run({ type: 'roll', value: dice() });
      return;
    }
    if (e.key === 'Escape' && state.phase === 'choosingPower') return void run({ type: 'skipPower' });
    if (e.key === 'c' || e.key === 'C') return void scene.recenterCamera();
    if (e.key === 'q' || e.key === 'Q') return void toggleQuality();
    if (e.key === 'm' || e.key === 'M') return void hud.flash(sfx.toggle() ? 'Som ligado' : 'Som desligado');
    const n = Number(e.key);
    if (state.phase === 'choosingRoute' && n >= 1 && n <= state.routeOptions.length) {
      run({ type: 'chooseRoute', to: state.routeOptions[n - 1] });
    } else if (state.phase === 'choosingPower' && state.pending && n >= 1 && n <= state.pending.options.length) {
      run({ type: 'usePower', option: n - 1 });
    }
  });

  const fit = () => scene.setInsets(hud.insets());
  window.addEventListener('resize', fit);
  fit();
  picker.show();
  bootStep('pronto');
  // A shared link (?sala=CODE) opens straight into that room; a reload rejoins the room it was in.
  const roomCode = params.get('sala');
  if (roomCode) {
    picker.setMode('online');
    client.join(roomCode);
  } else if (sessionStorage.getItem('pdc-online') === '1') {
    picker.setMode('online');
  }

  if (import.meta.env.DEV) {
    // Read-only hook for manual debugging and browser smoke tests.
    Object.assign(window, {
      __race: {
        get state() { return state; },
        get busy() { return busy; },
        screenOf: (nodeId: string) => scene.screenPositionOf(nodeId),
        screenOfPlayer: (playerId: string) => scene.screenPositionOfPlayer(playerId),
        get stats() { return scene.stats; },
        scene,
        start: (heroIds: string[], boardId?: string) => (picker.hide(),
          startRace(heroIds.map((heroId, i) => ({ name: `Jogador ${i + 1}`, heroId })), boardId)),
      },
    });
  }
}

main().catch(bootError);
