import type { Server } from 'node:http';
import { defineConfig, type Plugin } from 'vitest/config';
import { attachRooms } from './server/rooms.ts';

/** Serves the game rooms (several devices in one race) from the same server as the game. */
function rooms(): Plugin {
  return {
    name: 'salas',
    configureServer(server) {
      if (server.httpServer) attachRooms(server.httpServer as Server);
      // Start-up steps and errors sent by devices (see src/bootLog.ts), so a phone's problem shows here.
      server.hot.on('pdc:log', (data: { kind: string; text: string; ua: string; w: number; h: number; dpr: number }) => {
        const device = /iPhone|iPad|Android/i.exec(data.ua)?.[0] ?? 'PC';
        server.config.logger.info(`[aparelho ${device} ${data.w}x${data.h}@${data.dpr}] ${data.kind}: ${data.text}\n  ${data.ua}`, { timestamp: true });
      });
    },
    configurePreviewServer(server) {
      attachRooms(server.httpServer as Server);
    },
  };
}

export default defineConfig({
  plugins: [rooms()],
  // Open to the local network, so phones and other computers can play (one server, one set of rooms).
  server: { host: true },
  preview: { host: true },
  build: {
    // Three.js alone is ~550 kB minified; one chunk is fine for a local prototype.
    chunkSizeWarningLimit: 900,
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
