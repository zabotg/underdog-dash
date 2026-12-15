import { MAX_PLAYERS, MIN_PLAYERS, type HeroDef, type PlayerSetup, type Rules, type TrackDef } from '../game';
import type { RoomClient } from '../net/client';
import type { RoomInfo } from '../net/protocol';
import { moveStyleOf } from '../scene/miniatures';
import { MOVE_LABEL, el, powerTags, proCon } from './dom';
import './roomError.css';

export type Mode = 'solo' | 'local' | 'online';

const MODES: { id: Mode; name: string; blurb: string; lead: string }[] = [
  {
    id: 'solo',
    name: 'Sozinho',
    blurb: 'Você contra o computador.',
    lead: `Escolha primeiro o seu personagem, depois de 1 a ${MAX_PLAYERS - 1} adversários para o computador jogar.`,
  },
  {
    id: 'local',
    name: 'Local',
    blurb: 'Todos no mesmo aparelho, um de cada vez.',
    lead: `Escolha de ${MIN_PLAYERS} a ${MAX_PLAYERS} personagens, um para cada pessoa. A ordem em que vocês escolhem é a ordem de jogo.`,
  },
  {
    id: 'online',
    name: 'Online',
    blurb: 'Cada um no seu celular ou computador.',
    lead: 'Crie uma sala e abra o link nos outros aparelhos, ou entre com o código de uma sala. Cada aparelho escolhe os seus personagens.',
  },
];

/** The start screen, one question at a time. Online adds a room step before the board. */
type Step = 'mode' | 'room' | 'board' | 'cards';

/**
 * The screen before a race, in steps: how to play (alone against the computer, several people on one
 * device, or each on their own device), then the board, then the character cards. Players pick in
 * turn order: the first card picked plays first. Picking a card again takes it back out.
 *
 * Online, the room server holds the line-up: picks are sent to it and the screen shows what it says.
 */
export class CharacterPicker {
  private readonly root = el('div', 'picker');
  private readonly cards = new Map<string, HTMLButtonElement>();
  private readonly cardImages = new Map<string, HTMLImageElement>();
  private readonly lineup = el('ol', 'lineup');
  private readonly start = el('button', 'primary start', 'Começar corrida');
  private readonly heroes: HeroDef[];
  private picked: string[] = [];
  /** Heroes played by the computer. */
  private readonly computer = new Set<string>();
  private readonly boardButtons = new Map<string, HTMLButtonElement>();
  private readonly boards: TrackDef[];
  private boardId: string;
  private mode: Mode = 'solo';
  private readonly modeButtons = new Map<Mode, HTMLButtonElement>();
  private readonly lead = el('p', 'picker-lead');
  private readonly roomPanel = el('section', 'room-panel');
  private readonly roomError = el('p', 'room-error');
  private readonly client: RoomClient;
  private step: Step = 'mode';
  private readonly sections = new Map<Step, HTMLElement>();
  private readonly back = el('button', 'picker-back', 'Voltar');
  private readonly stepTitle = el('h2', 'picker-step');
  private readonly summary = el('p', 'picker-summary');
  private readonly title = el('h1', 'picker-title', 'Desgovernados');
  onStart: (players: PlayerSetup[], boardId: string) => void = () => { };

  constructor(
    parent: HTMLElement,
    rules: Rules,
    heroes: HeroDef[],
    portraits: Record<string, string>,
    boards: TrackDef[],
    client: RoomClient,
  ) {
    this.heroes = heroes;
    this.boards = boards;
    this.boardId = boards[0].id;
    this.client = client;
    this.roomError.hidden = true;
    this.roomError.setAttribute('role', 'alert');
    const panel = el('div', 'picker-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-labelledby', 'picker-title');
    const head = el('header', 'picker-head');
    this.title.id = 'picker-title';
    this.back.type = 'button';
    this.back.addEventListener('click', () => this.goBack());
    head.append(this.back, this.title, this.stepTitle, this.summary);

    // Step 1: how to play.
    const modeRow = el('div', 'step-options mode-choice');
    modeRow.setAttribute('role', 'radiogroup');
    modeRow.setAttribute('aria-label', 'Modo de jogo');
    for (const mode of MODES) {
      const b = el('button', 'step-option mode-option');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.dataset.mode = mode.id;
      b.append(el('strong', '', mode.name), el('span', '', mode.blurb));
      b.addEventListener('click', () => {
        this.setMode(mode.id);
        this.goTo(mode.id === 'online' ? 'room' : 'board');
      });
      this.modeButtons.set(mode.id, b);
      modeRow.append(b);
    }

    // Online: create or join a room.
    const roomStep = el('div', 'step-room');
    roomStep.append(this.roomPanel);

    // Step 2: the board.
    const boardRow = el('div', 'step-options board-choice');
    boardRow.setAttribute('role', 'radiogroup');
    boardRow.setAttribute('aria-label', 'Tabuleiro');
    for (const board of boards) {
      const b = el('button', 'step-option board-option');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.append(el('strong', '', board.name), el('span', '', board.blurb ?? ''));
      b.addEventListener('click', () => {
        if (this.mode === 'online') this.client.setBoard(board.id);
        else this.boardId = board.id;
        this.goTo('cards');
      });
      this.boardButtons.set(board.id, b);
      boardRow.append(b);
    }

    // Step 3: the characters.
    const cardsStep = el('div', 'step-cards');
    const grid = el('div', 'card-grid');
    heroes.forEach((hero) => {
      const ability = rules.ability(hero.id);
      const card = el('button', 'hero-card');
      card.type = 'button';
      card.style.setProperty('--hero', hero.color);
      card.setAttribute('aria-pressed', 'false');
      const art = el('div', 'card-art');
      const img = el('img');
      if (portraits[hero.id]) img.src = portraits[hero.id];
      img.alt = '';
      this.cardImages.set(hero.id, img);
      art.append(img, el('span', 'seat'));
      const body = el('div', 'card-body');
      body.append(
        el('h2', 'card-name', hero.name),
        powerTags(ability),
        el('h3', 'card-power', ability.name),
        proCon(ability),
        el('p', 'card-move', MOVE_LABEL[moveStyleOf(hero)]),
      );
      card.append(art, body);
      card.addEventListener('click', () => this.toggle(hero.id));
      this.cards.set(hero.id, card);
      grid.append(card);
    });
    const foot = el('footer', 'picker-foot');
    this.start.addEventListener('click', () => this.confirm());
    foot.append(this.lineup, this.start);
    cardsStep.append(this.lead, grid, foot);

    this.sections.set('mode', modeRow).set('room', roomStep).set('board', boardRow).set('cards', cardsStep);
    panel.append(head, modeRow, roomStep, boardRow, cardsStep);
    this.root.append(panel);
    this.root.hidden = true;
    parent.append(this.root);
  }

  /** A portrait finished drawing. */
  setPortrait(heroId: string, url: string) {
    const img = this.cardImages.get(heroId);
    if (img) img.src = url;
  }

  get open() {
    return !this.root.hidden;
  }

  show(current: PlayerSetup[] = []) {
    if (this.mode !== 'online') {
      this.picked = current.map((p) => p.heroId);
      this.computer.clear();
      for (const p of current) if (p.cpu) this.computer.add(p.heroId);
      if (current.length > 0) this.mode = current.some((p) => p.cpu) ? 'solo' : 'local';
    }
    this.root.hidden = false;
    // Back from a race (or into a room): straight to the cards. A fresh start asks how to play.
    const toCards = current.length > 0 || (this.mode === 'online' && !!this.client.room);
    this.goTo(toCards ? 'cards' : 'mode');
  }

  /** Shows one step and moves focus into it. */
  private goTo(step: Step) {
    this.step = step;
    this.update();
    this.root.scrollTop = 0;
    const focus =
      step === 'mode'
        ? this.modeButtons.get(this.mode)
        : step === 'board'
          ? this.boardButtons.get(this.client.room?.boardId ?? this.boardId)
          : step === 'cards'
            ? this.cards.get(this.heroes[0].id)
            : this.roomPanel.querySelector<HTMLElement>('button, input');
    focus?.focus({ preventScroll: true });
  }

  private goBack() {
    if (this.step === 'room' || this.step === 'board' && this.mode !== 'online') return this.goTo('mode');
    if (this.step === 'board') return this.goTo('room');
    if (this.step === 'cards') {
      // Online, only the host chooses the board.
      if (this.mode === 'online' && !this.client.isHost) return this.goTo('room');
      return this.goTo('board');
    }
  }

  hide() {
    this.root.hidden = true;
  }

  /** Keyboard: Enter starts (cards are buttons: Tab and Space pick them). Returns true if the key was used. */
  handleKey(key: string): boolean {
    if (key === 'Escape' && this.step !== 'mode') {
      this.goBack();
      return true;
    }
    if (key === 'Enter' && this.step === 'cards' && !this.start.disabled) {
      this.confirm();
      return true;
    }
    return false;
  }

  /** Solo: everyone after your own pick is played by the computer. Local: everyone is a person. */
  setMode(mode: Mode) {
    if (this.mode === 'online' && mode !== 'online' && this.client.room) this.client.leave();
    sessionStorage.setItem('pdc-online', mode === 'online' ? '1' : '0');
    if (mode === 'online') this.client.connect();
    this.mode = mode;
    if (mode !== 'online') {
      this.computer.clear();
      if (mode === 'solo') for (const id of this.picked.slice(1)) this.computer.add(id);
    }
    this.update();
  }

  /** A message from the room server (room not found, seat taken...), shown in the room panel. */
  showError(message: string) {
    this.roomError.textContent = message;
    this.roomError.hidden = false;
    clearTimeout(this.errorTimer);
    this.errorTimer = window.setTimeout(() => (this.roomError.hidden = true), 6000);
  }
  private errorTimer = 0;
  /** A guest is sent to the cards once, when it joins; later room updates leave it where it is. */
  private joinedBefore = false;

  /** The room changed on the server (online mode). */
  setRoom(room: RoomInfo | null) {
    this.roomError.hidden = true;
    if (room) this.mode = 'online';
    if (room) this.boardId = room.boardId;
    if (!this.open) return this.update();
    if (room && !this.client.isHost && !this.joinedBefore && (this.step === 'mode' || this.step === 'room')) {
      this.joinedBefore = true;
      return this.goTo('cards');
    }
    if (room && this.step === 'mode') return this.goTo('room');
    if (!room) {
      this.joinedBefore = false;
      if (this.mode === 'online' && this.step !== 'mode') return this.goTo('room');
    }
    this.update();
  }

  private toggle(heroId: string) {
    if (this.mode === 'online') {
      if (!this.client.room) return this.client.create();
      return this.client.pick(heroId);
    }
    const i = this.picked.indexOf(heroId);
    if (i >= 0) {
      this.picked.splice(i, 1);
      this.computer.delete(heroId);
    } else if (this.picked.length < MAX_PLAYERS) {
      this.picked.push(heroId);
      if (this.mode === 'solo' && this.picked.length > 1) this.computer.add(heroId);
    }
    this.update();
  }

  private confirm() {
    if (this.mode === 'online') return this.client.start();
    if (this.picked.length < MIN_PLAYERS) return;
    this.hide();
    this.onStart(
      this.picked.map((heroId, i) => ({ name: `Jogador ${i + 1}`, heroId, cpu: this.computer.has(heroId) })),
      this.boardId,
    );
  }

  private update() {
    const room = this.mode === 'online' ? this.client.room : null;
    const online = this.mode === 'online';
    const isHost = online && this.client.isHost;
    const seats = online ? (room?.seats ?? []) : this.picked.map((heroId) => ({ heroId, owner: this.computer.has(heroId) ? 'cpu' : 'me' }));
    const boardId = room?.boardId ?? this.boardId;

    for (const [step, section] of this.sections) section.hidden = step !== this.step;
    this.root.dataset.step = this.step;
    this.back.hidden = this.step === 'mode';
    this.title.classList.toggle('small', this.step !== 'mode');
    const boardName = this.boards.find((b) => b.id === boardId)?.name ?? '';
    const modeName = MODES.find((m) => m.id === this.mode)!.name;
    this.stepTitle.textContent = {
      mode: 'Como vocês vão jogar?',
      room: 'Sala online',
      board: 'Qual tabuleiro?',
      cards: this.mode === 'solo' ? 'Escolha os personagens' : 'Escolham os personagens',
    }[this.step];
    this.summary.textContent =
      this.step === 'board' ? modeName : this.step === 'cards' ? [modeName, boardName, room ? `Sala ${room.code}` : ''].filter(Boolean).join(', ') : '';
    this.summary.hidden = !this.summary.textContent;
    for (const [id, b] of this.modeButtons) b.setAttribute('aria-checked', String(id === this.mode));
    this.lead.textContent = MODES.find((m) => m.id === this.mode)!.lead;
    for (const [id, b] of this.boardButtons) {
      b.setAttribute('aria-checked', String(id === boardId));
      b.disabled = online && !isHost;
    }
    this.renderRoomPanel();

    for (const [id, card] of this.cards) {
      const seat = seats.findIndex((s) => s.heroId === id);
      const owner = seats[seat]?.owner;
      const mine = !online || owner === this.client.id || (owner === 'cpu' && isHost);
      card.classList.toggle('picked', seat >= 0);
      card.classList.toggle('taken', seat >= 0 && !mine);
      card.setAttribute('aria-pressed', String(seat >= 0));
      card.querySelector('.seat')!.textContent = seat >= 0 ? `J${seat + 1}` : '';
    }

    const ownerLabel = (owner: string) => {
      if (owner === 'cpu') return 'Computador';
      if (!online || owner === this.client.id) return online ? 'Você' : 'Pessoa';
      return room?.devices.find((d) => d.id === owner)?.name ?? 'Outro aparelho';
    };
    const emptyText = online
      ? room
        ? 'Toque nas cartas para escolher os seus personagens.'
        : 'Crie ou entre em uma sala para escolher.'
      : this.mode === 'solo'
        ? 'Escolha o seu personagem.'
        : 'Ninguém escolhido ainda.';
    this.lineup.replaceChildren(
      ...(seats.length === 0
        ? [el('li', 'lineup-empty', emptyText)]
        : seats.map((seat, i) => {
          const hero = this.heroes.find((h) => h.id === seat.heroId)!;
          const li = el('li');
          li.style.setProperty('--hero', hero.color);
          const cpu = seat.owner === 'cpu';
          // Online only the host can hand its own seats to the computer.
          const canSwitch = !online || (isHost && (cpu || seat.owner === this.client.id));
          const who = el(canSwitch ? 'button' : 'span', 'lineup-who', ownerLabel(seat.owner));
          who.classList.toggle('cpu', cpu);
          if (who instanceof HTMLButtonElement) {
            who.type = 'button';
            who.title = 'Trocar entre pessoa e computador';
            who.setAttribute('aria-label', `${hero.name}: ${cpu ? 'computador' : 'pessoa'}. Trocar`);
            who.addEventListener('click', () => {
              if (online) return this.client.setComputer(seat.heroId, !cpu);
              if (cpu) this.computer.delete(seat.heroId);
              else this.computer.add(seat.heroId);
              this.update();
            });
          }
          li.append(el('span', 'lineup-seat', `J${i + 1}`), el('span', '', hero.name), who);
          return li;
        })),
    );

    const missing = MIN_PLAYERS - seats.length;
    let label: string;
    if (online && !room) label = 'Crie ou entre em uma sala';
    else if (online && !isHost) label = 'Quem criou a sala começa a corrida';
    else if (missing > 0 && this.mode === 'solo') label = seats.length === 0 ? 'Escolha o seu personagem' : 'Escolha um adversário';
    else if (missing > 0) label = `Escolha mais ${missing === 1 ? '1 personagem' : `${missing} personagens`}`;
    else label = 'Começar corrida';
    this.start.disabled = missing > 0 || (online && (!room || !isHost));
    this.start.replaceChildren(label);
    if (!this.start.disabled) this.start.append(el('kbd', '', 'Enter'));
  }

  /** Online: create or join a room, or show the room's code, link and devices. */
  private renderRoomPanel() {
    this.roomPanel.hidden = this.mode !== 'online';
    if (this.mode !== 'online') return;
    const room = this.client.room;
    if (!room) {
      const create = el('button', 'primary room-create', 'Criar sala');
      create.type = 'button';
      create.addEventListener('click', () => this.client.create());
      const form = el('form', 'room-join');
      const input = el('input');
      input.name = 'code';
      input.placeholder = 'Código';
      input.maxLength = 4;
      input.autocomplete = 'off';
      input.setAttribute('autocapitalize', 'characters');
      input.setAttribute('aria-label', 'Código da sala');
      const join = el('button', 'secondary', 'Entrar');
      join.type = 'submit';
      form.append(input, join);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const code = input.value.trim();
        if (code.length === 4) this.client.join(code);
        else this.showError('O código da sala tem 4 letras.');
      });
      this.roomPanel.replaceChildren(create, el('span', 'room-or', 'ou'), form, this.roomError);
      return;
    }
    const code = el('div', 'room-code');
    code.append(el('span', 'room-code-label', 'Sala'), el('strong', '', room.code));
    const link = room.links[0] ?? `${location.origin}/?sala=${room.code}`;
    const share = el('div', 'room-share');
    share.append(el('span', '', 'Nos outros aparelhos, na mesma rede Wi-Fi, abra:'), el('code', 'room-link', link));
    if (room.links.length === 0) share.append(el('small', '', 'Para outros aparelhos acharem o jogo, rode o servidor com npm run dev -- --host.'));
    const devices = el('ul', 'room-devices');
    for (const d of room.devices) {
      const li = el('li', d.online ? 'online' : 'offline');
      const tags = [d.id === this.client.id ? 'você' : '', d.id === room.hostId ? 'criou a sala' : '', d.online ? '' : 'desconectado'].filter(Boolean);
      li.textContent = tags.length > 0 ? `${d.name} (${tags.join(', ')})` : d.name;
      devices.append(li);
    }
    const leave = el('button', 'secondary room-leave', 'Sair da sala');
    leave.type = 'button';
    leave.addEventListener('click', () => this.client.leave());
    const next = el('button', 'primary room-next', this.client.isHost ? 'Escolher tabuleiro' : 'Escolher personagens');
    next.type = 'button';
    next.addEventListener('click', () => this.goTo(this.client.isHost ? 'board' : 'cards'));
    this.roomPanel.replaceChildren(code, share, devices, leave, next, this.roomError);
  }

  /** The board picked on this screen (local modes). */
  get board() {
    return this.boards.find((b) => b.id === this.boardId) ?? this.boards[0];
  }
}
