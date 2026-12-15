# Desgovernados

A 3D board race for the browser, on computers and phones. Two to six characters race to the finish, and each one has a power with a strength and a weakness.

## Running it on a computer

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
npm install
npm run dev
```

Open the address the terminal prints, usually <http://localhost:5173>.

To play without waiting, especially on a phone, use the production build. It loads much faster than the development server:

```sh
npm run play
```

It runs at <http://localhost:4173>, and on your network at the same IP with port 4173.

## Playing on a phone

The phone must be on the same Wi-Fi network as the computer running the game.

1. On the computer, run `npm run dev` or `npm run play`. Both are already open to the network.
2. The terminal prints a `Network` line, for example `http://192.168.0.4:5173/`. Open that address in the phone's browser.
3. If macOS asks whether Node may accept incoming connections, allow it. Without that, the phone can't find the game.

If nothing loads on the phone, check that both devices are on the same network. Guest networks and some corporate networks block connections between devices.

## Game modes

The start screen asks one thing at a time: first the mode, then the board, and last the characters. The **Back** button (or Esc) goes back one step.

- **Solo:** you pick your character, then the rivals, and the computer plays them.
- **Local:** everyone plays on the same device, taking turns.
- **Online:** each person plays on their own phone or computer.
  1. On one device, tap **Online**, then **Create room**. A 4-letter code and a link appear.
  2. On the other devices, open the link, or tap **Online** and type the code.
  3. Each device picks its own characters. The room's creator picks the board, can add computer players, and starts the race.
  4. During the race, each device plays only on its own characters' turns. The server rolls the die, and everyone sees the same race.

  All devices must open the same address, with the same IP and the same port. Each server has its own rooms.

## Boards

| Board | What it is |
|---|---|
| One Lap | One lap, plain spaces. |
| Crazy Lap | One lap with special spaces. |
| Two Laps | Two laps, plain spaces. |
| Two Crazy Laps | Two laps with special spaces. |

The special spaces are **Boost** (move ahead 2 spaces), **Banana Peel** (go back 2 spaces) and **Roll Again** (stop there with your own roll and you play again).

## Controls

| Action | Computer | Phone |
|---|---|---|
| Roll the die | Space, Enter or the **Roll die** button | **Roll die** button |
| See a character's power | Hover over its portrait at the top | Tap its portrait at the top |
| Pick a power option | Keys 1, 2, 3… or the buttons | Buttons |
| Skip a power | Esc | Button |
| Rotate the camera | Drag with the left button | Twist two fingers |
| Move the camera | Drag with the right button | Drag with one finger |
| Zoom | Mouse wheel | Pinch, zooming toward your fingers |
| Recenter the camera | C or the **Recenter** button | **Recenter** button |
| Graphics quality (medium, high, cinema) | Q | |
| Sound on or off | M | |

To force a quality on load, add `?q=medium`, `?q=high` or `?q=cinema` to the address. The game also lowers the quality on its own if it runs slowly, unless the address has `?auto=0`.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the development server, already open to other devices on the network. |
| `npm run play` | Builds for production and serves it on port 4173. The fastest way to play, with online rooms. |
| `npm test` | Checks the race rules. |
| `npm run build` | Builds for production into `dist/`. |
| `npm run balance -- <races> <seed> <board>` | Simulates races between random line-ups and shows how often each character wins compared with its fair share. |

Example simulation: `npm run balance -- 4000 1 two-crazy-laps`. The boards are `one-lap`, `crazy-lap`, `two-laps` and `two-crazy-laps`.

## Character balance

The power numbers live in `BALANCE`, in `src/game/abilities.ts`, and were tuned with thousands of simulated races on each board. In the last run, with 8,000 races per board, every character won between 0.83 and 1.18 times its fair share (1.00 is exactly fair). When you change a power, run `npm run balance` on all four boards.

## Project layout

| Folder | What's in it |
|---|---|
| `src/game/` | Race rules in plain TypeScript: boards, characters, powers and the computer player. |
| `src/scene/` | 3D scene with Three.js: table, room, board, miniatures and animations. |
| `src/ui/` | Start screen and race information, in HTML and CSS. |
| `src/audio/` | Sound effects. |
| `src/net/` and `server/` | Online rooms: the room server runs inside Vite's server and applies the rules. |
| `scripts/balance.ts` | Balance simulation. |
| `public/sfx/` | Recorded sounds, with their license in `LICENSE.txt`. |

## Credits

The recorded sounds come from [Kenney](https://kenney.nl)'s audio packs, under the CC0 license. The full list is in `public/sfx/LICENSE.txt`.
