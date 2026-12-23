import { createServer } from 'node:http';
import { createApp } from './app.js';
import { config } from './config.js';
import { connectDatabase, disconnectDatabase } from './db.js';
import { attachRealtime } from './realtime/server.js';
import { saveAllRooms } from './realtime/rooms.js';

export async function startServer({ port = config.port, mongoUri } = {}) {
  await connectDatabase(mongoUri);
  const http = createServer(createApp());
  const realtime = attachRealtime(http);
  await new Promise((resolve, reject) => {
    http.once('error', reject);
    http.listen(port, resolve);
  });

  return {
    port: http.address().port,
    async stop() {
      await realtime.close();
      await saveAllRooms();
      http.close();
      http.closeAllConnections();
      await disconnectDatabase();
    },
  };
}
