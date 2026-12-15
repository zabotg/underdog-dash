import type { Action, GameEvent, GameState } from '../game/types';

/**
 * Messages between the game and the room server (WebSocket at `/room`). The server runs the rules:
 * devices send actions, the server rolls the die, applies them and sends everyone the result.
 */

export const ROOM_PATH = '/room';

/** One seat in the race: a character and who plays it (a device id, or the computer). */
export interface Seat {
  heroId: string;
  owner: string | 'cpu';
}

export interface Device {
  id: string;
  name: string;
  online: boolean;
}

export interface RoomInfo {
  code: string;
  hostId: string;
  devices: Device[];
  seats: Seat[];
  boardId: string;
  started: boolean;
  /** Addresses other devices on the network can open to join. */
  links: string[];
}

/** One animated step of the race: the events to play, then the state they lead to. */
export interface Chunk {
  events: GameEvent[];
  state: GameState;
}

export type ClientMessage =
  | { t: 'hello'; deviceId: string; name: string }
  | { t: 'create' }
  | { t: 'join'; code: string }
  | { t: 'leave' }
  | { t: 'pick'; heroId: string }
  | { t: 'seatOwner'; heroId: string; cpu: boolean }
  | { t: 'board'; boardId: string }
  | { t: 'start' }
  | { t: 'action'; action: Action }
  | { t: 'backToLobby' };

export type ServerMessage =
  | { t: 'room'; room: RoomInfo | null; you: string }
  | { t: 'started'; room: RoomInfo; state: GameState }
  | { t: 'update'; chunks: Chunk[] }
  | { t: 'error'; message: string };
