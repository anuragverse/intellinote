import { randomBytes } from 'node:crypto';
import { config } from '../config.js';

/**
 * One-time tickets for opening a WebSocket.
 *
 * Browsers cannot set headers on a WebSocket, and the session cookie belongs to the web app's
 * origin rather than this server's. So the browser first asks the REST API, which checks the
 * session and role, and then connects with the ticket it gets back. A ticket names one user
 * and one document, works once, and expires in seconds, so a leaked URL is worthless.
 */
const tickets = new Map();

export function issueTicket(claims) {
  const now = Date.now();
  for (const [token, ticket] of tickets) {
    if (ticket.expiresAt > now) break;
    tickets.delete(token);
  }
  const token = randomBytes(32).toString('base64url');
  tickets.set(token, { ...claims, expiresAt: now + config.ticketTtlMs });
  return token;
}

export function redeemTicket(token) {
  const ticket = tickets.get(token);
  tickets.delete(token);
  return ticket && ticket.expiresAt > Date.now() ? ticket : null;
}
