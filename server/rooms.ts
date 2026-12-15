import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import { WebSocketServer, type WebSocket } from 'ws';
import { boards, createDefaultRules, MAX_PLAYERS, MIN_PLAYERS, type Action, type GameState, type Rules } from '../src/game';
import { ROOM_PATH, type Chunk, type ClientMessage, type RoomInfo, type Seat, type ServerMessage } from '../src/net/protocol';

/**
 * Game rooms for playing on several devices. A device creates a room and gets a short code; others
 * join with it. Each device picks its own characters, the host picks the board and starts. During
 * the race the server owns the state: it accepts an action only from the device whose player must
 * act (the host acts for the computer's players), rolls the die itself, applies the rules and sends
 * every device the same result to animate.
 */

interface DeviceConn {
  id: string;
  name: string;
  socket: WebSocket | null;
}

interface Room {
  code: string;
  hostId: string;
  devices: Map<string, DeviceConn>;
  seats: Seat[];
  boardId: string;
  rules: Rules;
  game: GameState | null;
  /** When the last device went offline, to clean up abandoned rooms. */
  emptySince: number | null;
}

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const ABANDONED_MS = 30 * 60 * 1000;

const rulesByBoard = new Map(boards.map((b) => [b.id, createDefaultRules(b)]));
const rooms = new Map<string, Room>();
/** The room each device is in, so a reconnecting device finds its way back. */
const roomOfDevice = new Map<string, string>();

function send(socket: WebSocket | null, message: ServerMessage) {
  if (socket && socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

function newCode() {
  for (;;) {
    const code = Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join('');
    if (!rooms.has(code)) return code;
  }
}

/** Addresses on the local network where this server can be reached. */
function lanLinks(server: Server, code: string) {
  const address = server.address() as AddressInfo | null;
  const port = address?.port;
  // A server that only listens on this computer cannot be reached from other devices.
  if (!port || address.address === '::1' || address.address === '127.0.0.1') return [];
  const ips = Object.values(networkInterfaces())
    .flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal && !n.address.startsWith('169.254.'))
    .map((n) => n!.address);
  return ips.map((ip) => `http://${ip}:${port}/?sala=${code}`);
}

export function attachRooms(server: Server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    if (!req.url?.startsWith(ROOM_PATH)) return;
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  const info = (room: Room): RoomInfo => ({
    code: room.code,
    hostId: room.hostId,
    devices: [...room.devices.values()].map((d) => ({ id: d.id, name: d.name, online: d.socket !== null })),
    seats: room.seats,
    boardId: room.boardId,
    started: room.game !== null,
    links: lanLinks(server, room.code),
  });

  const broadcastRoom = (room: Room) => {
    const roomInfo = info(room);
    for (const d of room.devices.values()) send(d.socket, { t: 'room', room: roomInfo, you: d.id });
  };

  const leave = (deviceId: string) => {
    const code = roomOfDevice.get(deviceId);
    const room = code ? rooms.get(code) : undefined;
    roomOfDevice.delete(deviceId);
    if (!room) return;
    room.devices.delete(deviceId);
    if (!room.game) room.seats = room.seats.filter((s) => s.owner !== deviceId);
    if (room.devices.size === 0) {
      rooms.delete(room.code);
      return;
    }
    if (room.hostId === deviceId) room.hostId = room.devices.keys().next().value!;
    broadcastRoom(room);
  };

  const enter = (room: Room, device: DeviceConn) => {
    if (roomOfDevice.get(device.id) !== room.code) leave(device.id);
    roomOfDevice.set(device.id, room.code);
    room.devices.set(device.id, device);
    room.emptySince = null;
    broadcastRoom(room);
    if (room.game) send(device.socket, { t: 'started', room: info(room), state: room.game });
  };

  /** The player who must act now, and whether this device may act for them. */
  const mayAct = (room: Room, deviceId: string, action: Action) => {
    const state = room.game!;
    if (action.type === 'restart') return deviceId === room.hostId;
    const actorId = state.phase === 'choosingPower' && state.pending ? state.pending.playerId : state.players[state.currentPlayer].id;
    const seat = room.seats[state.players.findIndex((p) => p.id === actorId)];
    return seat?.owner === deviceId || (seat?.owner === 'cpu' && deviceId === room.hostId);
  };

  const play = (room: Room, deviceId: string, action: Action) => {
    if (!room.game) return 'A corrida ainda não começou.';
    if (!mayAct(room, deviceId, action)) return action.type === 'restart' ? 'Só quem criou a sala pode reiniciar.' : 'Não é a sua vez.';
    // The server rolls: a device cannot choose its own number.
    const real: Action = action.type === 'roll' ? { type: 'roll', value: 1 + Math.floor(Math.random() * 6) } : action;
    let result = room.rules.reduce(room.game, real);
    if (result.error) return result.error;
    const chunks: Chunk[] = [{ events: result.events, state: result.state }];
    for (let guard = 0; result.state.phase === 'moving' && guard < 500; guard++) {
      result = room.rules.reduce(result.state, { type: 'step' });
      if (result.error) break;
      chunks.push({ events: result.events, state: result.state });
    }
    room.game = chunks[chunks.length - 1].state;
    for (const d of room.devices.values()) send(d.socket, { t: 'update', chunks });
    return null;
  };

  wss.on('connection', (socket) => {
    let device: DeviceConn | null = null;

    socket.on('message', (data) => {
      let message: ClientMessage;
      try {
        message = JSON.parse(String(data));
      } catch {
        return;
      }
      const fail = (text: string) => send(socket, { t: 'error', message: text });

      if (message.t === 'hello') {
        const id = String(message.deviceId).slice(0, 64);
        const code = roomOfDevice.get(id);
        const room = code ? rooms.get(code) : undefined;
        const known = room?.devices.get(id);
        device = known ?? { id, name: String(message.name).slice(0, 24) || 'Aparelho', socket };
        device.socket = socket;
        if (room) enter(room, device);
        else send(socket, { t: 'room', room: null, you: id });
        return;
      }
      if (!device) return fail('Conexão ainda não identificada.');
      const me = device;
      const room = rooms.get(roomOfDevice.get(me.id) ?? '');

      switch (message.t) {
        case 'create': {
          leave(me.id);
          const code = newCode();
          const created: Room = {
            code,
            hostId: me.id,
            devices: new Map(),
            seats: [],
            boardId: boards[0].id,
            rules: rulesByBoard.get(boards[0].id)!,
            game: null,
            emptySince: null,
          };
          rooms.set(code, created);
          console.log(`[sala] ${code} criada por ${me.name}`);
          enter(created, me);
          return;
        }
        case 'join': {
          const target = rooms.get(String(message.code).toUpperCase().trim());
          if (!target) {
            console.log(`[sala] ${me.name} tentou entrar em ${String(message.code).toUpperCase()}, que não existe neste servidor`);
            return fail('Sala não encontrada. Confira o código e se os dois aparelhos abriram o mesmo endereço.');
          }
          // Two devices with the same name are told apart by a number.
          const names = new Set([...target.devices.values()].filter((d) => d.id !== me.id).map((d) => d.name));
          const base = me.name.replace(/ \d+$/, '');
          for (let n = 2; names.has(me.name); n++) me.name = `${base} ${n}`;
          console.log(`[sala] ${me.name} entrou em ${target.code}`);
          enter(target, me);
          return;
        }
        case 'leave':
          leave(me.id);
          send(socket, { t: 'room', room: null, you: me.id });
          return;
      }

      if (!room) return fail('Você não está em uma sala.');
      const isHost = room.hostId === me.id;
      switch (message.t) {
        case 'pick': {
          if (room.game) return fail('A corrida já começou.');
          const i = room.seats.findIndex((s) => s.heroId === message.heroId);
          if (i >= 0) {
            const seat = room.seats[i];
            if (seat.owner !== me.id && !(seat.owner === 'cpu' && isHost)) return fail('Outro aparelho já escolheu esse personagem.');
            room.seats.splice(i, 1);
          } else {
            if (!room.rules.config.heroes[message.heroId]) return;
            if (room.seats.length >= MAX_PLAYERS) return fail(`A corrida já tem ${MAX_PLAYERS} personagens.`);
            room.seats.push({ heroId: message.heroId, owner: me.id });
          }
          broadcastRoom(room);
          return;
        }
        case 'seatOwner': {
          if (!isHost || room.game) return;
          const seat = room.seats.find((s) => s.heroId === message.heroId);
          if (!seat || (seat.owner !== me.id && seat.owner !== 'cpu')) return;
          seat.owner = message.cpu ? 'cpu' : me.id;
          broadcastRoom(room);
          return;
        }
        case 'board': {
          if (!isHost || room.game) return;
          const rules = rulesByBoard.get(message.boardId);
          if (!rules) return;
          room.boardId = message.boardId;
          room.rules = rules;
          broadcastRoom(room);
          return;
        }
        case 'start': {
          if (!isHost) return fail('Só quem criou a sala pode começar.');
          if (room.seats.length < MIN_PLAYERS) return fail(`Escolham pelo menos ${MIN_PLAYERS} personagens.`);
          room.game = room.rules.createGame(
            room.seats.map((s, i) => ({ name: `Jogador ${i + 1}`, heroId: s.heroId, cpu: s.owner === 'cpu' })),
          );
          const roomInfo = info(room);
          for (const d of room.devices.values()) send(d.socket, { t: 'started', room: roomInfo, state: room.game });
          return;
        }
        case 'action': {
          const error = play(room, me.id, message.action);
          if (error) fail(error);
          return;
        }
        case 'backToLobby': {
          if (!isHost) return fail('Só quem criou a sala pode começar outra corrida.');
          room.game = null;
          // Seats of devices that left during the race go away now.
          room.seats = room.seats.filter((s) => s.owner === 'cpu' || room.devices.has(s.owner));
          broadcastRoom(room);
          return;
        }
      }
    });

    socket.on('close', () => {
      if (!device || device.socket !== socket) return;
      device.socket = null;
      const room = rooms.get(roomOfDevice.get(device.id) ?? '');
      if (!room) return;
      if ([...room.devices.values()].every((d) => d.socket === null)) room.emptySince = Date.now();
      broadcastRoom(room);
    });
  });

  const sweep = setInterval(() => {
    for (const room of rooms.values()) {
      if (room.emptySince !== null && Date.now() - room.emptySince > ABANDONED_MS) {
        for (const id of room.devices.keys()) roomOfDevice.delete(id);
        rooms.delete(room.code);
      }
    }
  }, 60_000);
  sweep.unref();
  server.on('close', () => {
    clearInterval(sweep);
    wss.close();
  });
}
