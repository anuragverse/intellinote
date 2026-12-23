import { WebSocketServer } from 'ws';
import { documentFor } from '../lib/access.js';
import { HttpError } from '../lib/errors.js';
import { redeemTicket } from './tickets.js';
import { joinRoom, leaveRoom } from './rooms.js';
import { CLOSE } from './protocol.js';

const PATH = '/collab';
const HEARTBEAT_MS = 30_000;
const MAX_QUEUED = 50;

function refuse(socket, status, text) {
  socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

export function attachRealtime(httpServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });

  httpServer.on('upgrade', async (request, socket, head) => {
    const ignore = () => {};
    socket.on('error', ignore);
    try {
      const url = new URL(request.url, 'http://localhost');
      if (url.pathname !== PATH) return refuse(socket, 404, 'Not Found');
      const ticket = redeemTicket(url.searchParams.get('ticket') ?? '');
      if (!ticket) return refuse(socket, 401, 'Unauthorized');

      // Access may have changed since the ticket was issued.
      const { item, role } = await documentFor(ticket.user.id, ticket.documentId);
      if (item.archivedAt) return refuse(socket, 410, 'Gone');

      wss.handleUpgrade(request, socket, head, (webSocket) => {
        socket.off('error', ignore);
        handleConnection(webSocket, {
          documentId: ticket.documentId,
          user: ticket.user,
          role,
        });
      });
    } catch (error) {
      if (!(error instanceof HttpError)) console.error('WebSocket upgrade failed:', error);
      refuse(socket, error.status ?? 500, 'Refused');
    }
  });

  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.isAlive) {
        socket.terminate();
        continue;
      }
      socket.isAlive = false;
      socket.ping();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();

  return {
    async close() {
      clearInterval(heartbeat);
      for (const socket of wss.clients) socket.close(1001, 'Server restarting');
    },
  };
}

function handleConnection(socket, connection) {
  let room = null;
  const queued = [];

  socket.binaryType = 'nodebuffer';
  socket.isAlive = true;
  socket.on('pong', () => {
    socket.isAlive = true;
  });
  socket.on('error', (error) => console.warn('WebSocket error:', error.message));

  const receive = (data) => {
    try {
      room.receive(socket, new Uint8Array(data));
    } catch (error) {
      console.warn('Dropped a client after a bad message:', error.message);
      socket.close(CLOSE.BAD_MESSAGE, 'Bad message');
    }
  };

  socket.on('message', (data, isBinary) => {
    if (!isBinary) return socket.close(CLOSE.BAD_MESSAGE, 'Binary frames only');
    if (room) return receive(data);
    if (queued.push(data) > MAX_QUEUED) socket.close(CLOSE.BAD_MESSAGE, 'Too many messages');
  });
  socket.on('close', () => {
    if (room) leaveRoom(socket, room);
  });

  joinRoom(socket, connection).then(
    (joined) => {
      room = joined;
      if (room) queued.splice(0).forEach(receive);
    },
    (error) => {
      console.error('Could not open document:', error);
      socket.close(1011, 'Could not open document');
    },
  );
}
