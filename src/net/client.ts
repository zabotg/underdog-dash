import type { Action, GameState } from '../game';
import { ROOM_PATH, type Chunk, type ClientMessage, type RoomInfo, type ServerMessage } from './protocol';

/** This tab's id, kept for the session so a reload rejoins the same room and seats. */
function deviceId() {
  let id = sessionStorage.getItem('pdc-device');
  if (!id) {
    id = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    sessionStorage.setItem('pdc-device', id);
  }
  return id;
}

function deviceName() {
  return /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'Phone' : 'Computer';
}

/**
 * The connection to the room server. Reconnects on its own; the server remembers this device, so
 * a dropped connection or a reload puts it back in its room.
 */
export class RoomClient {
  readonly id = deviceId();
  room: RoomInfo | null = null;
  connected = false;
  onRoom: (room: RoomInfo | null) => void = () => {};
  onStarted: (room: RoomInfo, state: GameState) => void = () => {};
  onUpdate: (chunks: Chunk[]) => void = () => {};
  onError: (message: string) => void = () => {};
  onConnection: (connected: boolean) => void = () => {};

  private socket: WebSocket | null = null;
  private queue: ClientMessage[] = [];
  private retry = 0;

  connect() {
    if (this.socket) return;
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${ROOM_PATH}`;
    const socket = new WebSocket(url);
    this.socket = socket;
    socket.addEventListener('open', () => {
      this.connected = true;
      this.retry = 0;
      this.onConnection(true);
      socket.send(JSON.stringify({ t: 'hello', deviceId: this.id, name: deviceName() } satisfies ClientMessage));
      for (const m of this.queue.splice(0)) socket.send(JSON.stringify(m));
    });
    socket.addEventListener('message', (e) => {
      const message = JSON.parse(String(e.data)) as ServerMessage;
      switch (message.t) {
        case 'room':
          this.room = message.room;
          this.onRoom(message.room);
          break;
        case 'started':
          this.room = message.room;
          this.onStarted(message.room, message.state);
          break;
        case 'update':
          this.onUpdate(message.chunks);
          break;
        case 'error':
          this.onError(message.message);
          break;
      }
    });
    socket.addEventListener('close', () => {
      this.socket = null;
      if (this.connected) this.onConnection(false);
      this.connected = false;
      // Try again, more slowly each time, up to every 5 seconds.
      this.retry = Math.min(this.retry + 1, 10);
      window.setTimeout(() => this.connect(), Math.min(5000, 300 * this.retry));
    });
  }

  private send(message: ClientMessage) {
    this.connect();
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
    else this.queue.push(message);
  }

  create() {
    this.send({ t: 'create' });
  }
  join(code: string) {
    this.send({ t: 'join', code });
  }
  leave() {
    this.send({ t: 'leave' });
  }
  pick(heroId: string) {
    this.send({ t: 'pick', heroId });
  }
  setComputer(heroId: string, cpu: boolean) {
    this.send({ t: 'seatOwner', heroId, cpu });
  }
  setBoard(boardId: string) {
    this.send({ t: 'board', boardId });
  }
  start() {
    this.send({ t: 'start' });
  }
  act(action: Action) {
    this.send({ t: 'action', action });
  }
  backToLobby() {
    this.send({ t: 'backToLobby' });
  }

  get isHost() {
    return this.room?.hostId === this.id;
  }

  /** Whether this device plays the given seat (the host also plays the computer's). */
  controls(seatIndex: number) {
    const owner = this.room?.seats[seatIndex]?.owner;
    return owner === this.id || (owner === 'cpu' && this.isHost);
  }
}
