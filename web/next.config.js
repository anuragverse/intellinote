import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';

// Only the origin counts, so a trailing slash or path in the setting does no harm.
const apiOrigin = new URL(process.env.API_ORIGIN || 'http://localhost:4000').origin;

// Lets phones on the same Wi-Fi open the development server.
const localAddresses = Object.values(networkInterfaces())
  .flat()
  .filter(({ family, internal }) => family === 'IPv4' && !internal)
  .map(({ address }) => address);

const socketUrl = process.env.NEXT_PUBLIC_WS_URL || `${apiOrigin.replace(/^http/, 'ws')}/collab`;

export default {
  env: { NEXT_PUBLIC_WS_URL: socketUrl },
  allowedDevOrigins: localAddresses,
  agentRules: false,
  devIndicators: { position: 'bottom-right' },
  turbopack: { root: fileURLToPath(new URL('..', import.meta.url)) },
  // Forwarding the API keeps the session cookie first-party and httpOnly.
  rewrites: async () => [{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }],
  // Longer than the server's own limit on AI requests (GEMINI_BUDGET_MS).
  experimental: { proxyTimeout: 60_000, agentUpgrade: false },
};
