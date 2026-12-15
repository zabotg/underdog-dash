import { BALANCE, getNode, type GameState, type PendingPower, type Rules } from '../game';
import { el, powerTags, proCon } from './dom';
import './chipCard.css';

export interface HudHandlers {
  roll: () => void;
  chooseRoute: (to: string) => void;
  usePower: (option: number) => void;
  skipPower: () => void;
  previewPower: (targets: string[] | null) => void;
  restart: () => void;
  changeCharacters: () => void;
  recenter: () => void;
}

export interface HudView {
  busy: boolean;
  /** What the board is animating while busy. */
  activity?: 'roll' | 'move' | 'power' | 'restart';
  /** The computer is deciding for the player whose turn it is. */
  computer?: boolean;
  /** Online: the other device whose turn it is. */
  waitingFor?: string;
}

interface Chip {
  root: HTMLElement;
  button: HTMLButtonElement;
  badge: HTMLElement;
  card: HTMLElement;
  /** The part of the card that changes during the race (copies, charges, lost turns). */
  status: HTMLElement;
  key: string;
}

/**
 * Plain-DOM overlay, kept small on purpose: the line-up as portraits along the top, and one bar at the
 * bottom with the die, whose turn it is, their power and the buttons. It never changes the state.
 */
export class Hud {
  private rules: Rules;
  private readonly handlers: HudHandlers;
  private readonly portraits: Record<string, string>;
  private chips: Chip[] = [];
  private readonly lineup = el('ol', 'lineup-bar');
  private readonly dieValue = el('span', 'die-value', '–');
  private readonly heroArt = el('img', 'bar-portrait');
  private readonly heroName = el('h2', 'bar-name');
  private readonly heroPower = el('div', 'bar-power');
  private readonly prompt = el('p', 'prompt');
  private readonly actions = el('div', 'actions');
  private readonly toast = el('div', 'toast');
  private readonly victory = el('div', 'victory');
  private readonly restartButton = el('button', 'tool', 'Restart');
  private readonly tools = el('div', 'tools');
  private readonly bar = el('section', 'action-bar');
  private restartArmed = false;
  private restartTimer = 0;
  private toastTimer = 0;
  private lastActionsKey = '';
  private lastHeroKey = '';

  private readonly root: HTMLElement;

  constructor(root: HTMLElement, rules: Rules, handlers: HudHandlers, portraits: Record<string, string>) {
    this.root = root;
    this.rules = rules;
    this.handlers = handlers;
    this.portraits = portraits;

    this.heroArt.alt = '';
    const who = el('div', 'bar-hero');
    const whoText = el('div', 'bar-hero-text');
    whoText.append(this.heroName, this.heroPower);
    who.append(this.heroArt, whoText);
    const die = el('div', 'die-readout');
    die.append(this.dieValue);
    const body = el('div', 'bar-body');
    body.append(this.prompt, this.actions);
    this.bar.append(die, who, body);
    this.bar.setAttribute('aria-live', 'polite');

    this.restartButton.addEventListener('click', () => this.onRestartClick());
    const change = el('button', 'tool', 'New race');
    change.title = 'Choose characters and a board for a new race';
    change.addEventListener('click', () => handlers.changeCharacters());
    const center = el('button', 'tool', 'Recenter');
    center.title = 'Bring the camera back to the whole table (C key)';
    center.addEventListener('click', () => handlers.recenter());
    this.tools.append(center, change, this.restartButton);
    this.toast.setAttribute('role', 'status');
    this.victory.hidden = true;
    root.append(this.lineup, this.bar, this.tools, this.toast, this.victory);
    this.setVisible(false);
  }

  /** Hides the race HUD while the character cards are up. */
  setVisible(visible: boolean) {
    for (const part of [this.lineup, this.bar, this.tools]) part.hidden = !visible;
    if (!visible) this.victory.hidden = true;
  }

  /** Portraits are drawn in the background: put in the ones that were not ready yet. */
  refreshPortraits() {
    for (const img of this.root.querySelectorAll<HTMLImageElement>('img[data-hero]')) {
      const url = this.portraits[img.dataset.hero!];
      if (url && img.src !== url) img.src = url;
    }
  }

  /** The rules of the board being raced on. */
  setRules(rules: Rules) {
    this.rules = rules;
  }

  /**
   * Builds the portrait row for a new line-up. Hovering, focusing or tapping a portrait shows that
   * character's card; it never touches the race.
   */
  setPlayers(state: GameState) {
    this.chips = state.players.map((player, i) => {
      const hero = this.rules.hero(player.heroId);
      const chip = el('li', 'chip');
      chip.style.setProperty('--hero', hero.color);
      const button = el('button', 'chip-face');
      button.type = 'button';
      button.setAttribute('aria-expanded', 'false');
      button.setAttribute('aria-label', `P${i + 1}: ${hero.name}. See powers`);
      const img = el('img');
      img.src = this.portraits[hero.id] ?? '';
      img.dataset.hero = hero.id;
      img.alt = '';
      button.append(img, el('span', 'chip-seat', `P${i + 1}`));
      const badge = el('span', 'chip-badge');
      const card = el('div', 'chip-card');
      card.id = `chip-card-${player.id}`;
      card.setAttribute('role', 'tooltip');
      button.setAttribute('aria-describedby', card.id);
      const status = el('p', 'chip-card-status');
      chip.append(button, badge, card);
      const entry: Chip = { root: chip, button, badge, card, status, key: '' };
      button.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = !chip.classList.contains('open');
        for (const c of this.chips) this.setCardOpen(c, false);
        this.setCardOpen(entry, open);
      });
      button.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') this.setCardOpen(entry, false);
      });
      return entry;
    });
    if (!this.closeCardsBound) {
      this.closeCardsBound = true;
      document.addEventListener('pointerdown', (e) => {
        if (!(e.target as HTMLElement).closest?.('.chip')) for (const c of this.chips) this.setCardOpen(c, false);
      });
    }
    this.lineup.replaceChildren(...this.chips.map((c) => c.root));
    this.lastActionsKey = '';
    this.lastHeroKey = '';
    this.victory.hidden = true;
  }

  /** Space the HUD covers, so the scene can frame the board in the rest. */
  insets() {
    if (this.bar.hidden) return { top: 16, bottom: 16, left: 16, right: 16 };
    const top = this.lineup.getBoundingClientRect();
    const barRect = this.bar.getBoundingClientRect();
    return { top: top.bottom + 8, bottom: window.innerHeight - barRect.top + 8, left: 16, right: 16 };
  }

  render(state: GameState, view: HudView) {
    const current = this.rules.currentPlayer(state);
    const hero = this.rules.hero(current.heroId);

    state.players.forEach((player, i) => {
      const chip = this.chips[i];
      if (!chip) return;
      const active = state.phase !== 'finished' && i === state.currentPlayer;
      chip.root.classList.toggle('active', active);
      chip.root.classList.toggle('winner', state.winner === player.id);
      chip.root.classList.toggle('skipping', player.skipTurns > 0);
      const laps = this.rules.config.track.laps ?? 1;
      const lap = laps > 1 ? `Lap ${getNode(this.rules.config.track, player.nodeId).lap ?? 1}/${laps}` : '';
      chip.badge.textContent = state.winner === player.id ? 'Won' : player.skipTurns > 0 ? 'Loses a turn' : lap;
      chip.badge.hidden = chip.badge.textContent === '';
      this.fillCard(chip, state, i);
    });

    this.bar.style.setProperty('--hero', hero.color);
    const heroKey = `${current.id}-${current.copyOf}-${state.phase === 'finished'}`;
    if (heroKey !== this.lastHeroKey) {
      this.lastHeroKey = heroKey;
      const ability = this.rules.activeAbility(state, current.id);
      this.heroArt.src = this.portraits[hero.id] ?? '';
      this.heroArt.dataset.hero = hero.id;
      this.heroName.textContent = hero.name;
      const copied = current.copyOf ? this.rules.hero(current.copyOf).name : null;
      const power = el('span', 'bar-power-name', copied ? `${ability.name} (copying ${copied})` : ability.name);
      this.heroPower.replaceChildren(power, powerTags(ability));
      this.heroPower.title = `Strength: ${ability.pro}\nWeakness: ${ability.con}`;
    }
    const roll = state.turn.roll ?? state.lastRoll?.value ?? null;
    this.dieValue.textContent = roll === null ? '–' : String(roll);
    this.dieValue.classList.toggle('stale', state.turn.roll === null);

    this.prompt.textContent = this.promptText(state, view);
    this.renderActions(state, view);
    this.renderVictory(state);
    this.restartButton.disabled = view.busy;
  }

  private closeCardsBound = false;

  private setCardOpen(chip: Chip, open: boolean) {
    chip.root.classList.toggle('open', open);
    chip.button.setAttribute('aria-expanded', String(open));
  }

  /** The character card behind a portrait: power, strength, weakness and what is going on with it now. */
  private fillCard(chip: Chip, state: GameState, index: number) {
    const player = state.players[index];
    const hero = this.rules.hero(player.heroId);
    const ability = this.rules.activeAbility(state, player.id);
    const notes: string[] = [];
    if (state.setup[index]?.cpu) notes.push('Played by the computer.');
    if (player.copyOf) notes.push(`Copying ${this.rules.hero(player.copyOf).name}'s power.`);
    if (hero.id === 'pressao' || player.copyOf === 'pressao') notes.push(`Pressure: ${player.charges} of ${BALANCE.pressureCharges}.`);
    const lap = getNode(this.rules.config.track, player.nodeId).lap ?? 1;
    const caught = player.caught.filter((m) => m.endsWith(`@${lap}`)).map((m) => this.label(state, m.split('@')[0]));
    if (caught.length > 0) notes.push(`Already stopped this lap: ${caught.join(', ')}.`);
    if (player.skipTurns > 0) notes.push('Loses the next turn.');
    const key = `${ability.id}|${notes.join('|')}`;
    if (key === chip.key) return;
    chip.key = key;
    const head = el('div', 'chip-card-head');
    head.append(el('strong', 'chip-card-name', `${hero.name} (P${index + 1})`));
    chip.status.textContent = notes.join(' ');
    chip.status.hidden = notes.length === 0;
    chip.card.replaceChildren(head, powerTags(ability), el('h3', 'chip-card-power', ability.name), proCon(ability), chip.status);
  }

  flash(message: string) {
    this.toast.textContent = message;
    this.toast.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove('show'), 2600);
  }

  private label(state: GameState, playerId: string) {
    const i = state.players.findIndex((p) => p.id === playerId);
    return `${this.rules.hero(state.players[i].heroId).name.split(' ').at(-1)} (P${i + 1})`;
  }

  private promptText(state: GameState, view: HudView): string {
    const n = state.turn.remainingSteps;
    if (view.busy && view.activity === 'roll') return 'Rolling the die.';
    if (view.busy && view.activity === 'power') return 'Power in action!';
    if (view.busy && view.activity === 'move') return n === 1 ? 'Moving. 1 space to go.' : `Moving. ${n} spaces to go.`;
    if (state.phase === 'finished') return 'Race over.';
    if (view.computer) return 'Computer thinking...';
    if (view.waitingFor) return `Waiting for ${view.waitingFor}.`;
    if (state.phase === 'choosingRoute') return 'Pick your path.';
    if (state.phase === 'choosingPower' && state.pending) {
      return { slipper: 'Slap whom?', magnet: 'Pull the nearby pieces?', remote: 'Swap whom?' }[
        state.pending.abilityId
      ] ?? 'Use the power?';
    }
    if (view.busy) return '';
    return 'Your turn.';
  }

  private optionLabel(state: GameState, pending: PendingPower, targets: string[]) {
    const names = targets.map((t) => this.label(state, t));
    if (pending.abilityId === 'slipper') return names[0];
    if (pending.abilityId === 'remote') return `${names[0]} and ${names[1]}`;
    if (pending.abilityId === 'magnet') return 'Pull';
    return names.join(', ');
  }

  private renderActions(state: GameState, view: HudView) {
    const key = JSON.stringify([state.phase, state.routeOptions, state.pending, view.busy, state.currentPlayer]);
    if (key === this.lastActionsKey) return;
    this.lastActionsKey = key;
    this.actions.replaceChildren();
    this.handlers.previewPower(null);

    if (state.phase === 'choosingRoute') {
      state.routeOptions.forEach((to, i) => {
        const b = el('button', 'secondary');
        b.append(el('kbd', '', String(i + 1)), `${this.rules.stepsVia(state, to)} spaces`);
        b.title = getNode(this.rules.config.track, to).id;
        b.disabled = view.busy;
        b.addEventListener('click', () => this.handlers.chooseRoute(to));
        this.actions.append(b);
      });
      return;
    }
    if (state.phase === 'choosingPower' && state.pending) {
      const pending = state.pending;
      pending.options.forEach((option, i) => {
        const b = el('button', 'primary');
        b.append(el('kbd', '', String(i + 1)), this.optionLabel(state, pending, option.targets));
        b.disabled = view.busy;
        b.addEventListener('click', () => this.handlers.usePower(i));
        b.addEventListener('pointerenter', () => this.handlers.previewPower(option.targets));
        b.addEventListener('focus', () => this.handlers.previewPower(option.targets));
        b.addEventListener('pointerleave', () => this.handlers.previewPower(null));
        b.addEventListener('blur', () => this.handlers.previewPower(null));
        this.actions.append(b);
      });
      const skip = el('button', 'secondary', 'Not now');
      skip.append(el('kbd', '', 'Esc'));
      skip.disabled = view.busy;
      skip.addEventListener('click', () => this.handlers.skipPower());
      this.actions.append(skip);
      return;
    }
    if (state.phase === 'finished') {
      const b = el('button', 'primary', 'Play again');
      b.append(el('kbd', '', 'Enter'));
      b.addEventListener('click', () => this.handlers.restart());
      this.actions.append(b);
      return;
    }
    const roll = el('button', 'primary', 'Roll die');
    roll.append(el('kbd', '', 'Space'));
    roll.disabled = view.busy || state.phase !== 'awaitingRoll';
    roll.addEventListener('click', () => this.handlers.roll());
    this.actions.append(roll);
  }

  private renderVictory(state: GameState) {
    if (!state.winner) {
      this.victory.hidden = true;
      return;
    }
    if (!this.victory.hidden) return;
    const index = state.players.findIndex((p) => p.id === state.winner);
    const hero = this.rules.hero(state.players[index].heroId);
    this.victory.style.setProperty('--hero', hero.color);
    const card = el('div', 'victory-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Race result');
    const img = el('img', 'victory-portrait');
    img.src = this.portraits[hero.id] ?? '';
    img.alt = '';
    const again = el('button', 'primary', 'Play again');
    again.addEventListener('click', () => this.handlers.restart());
    const change = el('button', 'secondary', 'Characters');
    change.addEventListener('click', () => this.handlers.changeCharacters());
    const buttons = el('div', 'victory-actions');
    buttons.append(again, change);
    const text = el('div', 'victory-text');
    text.append(el('h2', '', `${hero.name} wins!`), el('p', '', `P${index + 1}, in round ${state.round}.`), buttons);
    card.append(img, text);
    this.victory.replaceChildren(card);
    this.victory.hidden = false;
    again.focus();
  }

  private onRestartClick() {
    if (this.restartArmed) {
      this.disarmRestart();
      this.handlers.restart();
      return;
    }
    this.restartArmed = true;
    this.restartButton.textContent = 'Confirm';
    this.restartButton.classList.add('armed');
    this.restartTimer = window.setTimeout(() => this.disarmRestart(), 3000);
  }

  private disarmRestart() {
    this.restartArmed = false;
    clearTimeout(this.restartTimer);
    this.restartButton.textContent = 'Restart';
    this.restartButton.classList.remove('armed');
  }
}
