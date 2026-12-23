import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import * as Y from 'yjs';
import { CollabProvider } from '../../web/lib/provider.js';

export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

function listen(handler) {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      handler(req, res, Buffer.concat(chunks));
    });
    server.listen(0, '127.0.0.1', () =>
      resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }),
    );
  });
}

async function fakeGemini() {
  const fake = { requests: [], next: [] };
  const reply = (res, status, body) =>
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  fake.ok = (text) => (res) =>
    reply(res, 200, { candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] });
  fake.fail = (status, extra = {}) => (res) =>
    reply(res, status, { error: { code: status, message: `fake ${status}`, status: 'FAKE', ...extra } });
  fake.hang = () => () => {};
  const { server, origin } = await listen((req, res, body) => {
    fake.requests.push({ url: req.url, body: JSON.parse(body.toString()) });
    (fake.next.shift() ?? fake.ok('AI answer'))(res);
  });
  return Object.assign(fake, { server, origin });
}

async function fakeCloudinary() {
  const fake = { uploads: [], destroyed: [], delivered: [], refuse: false };
  const { server, origin } = await listen((req, res, body) => {
    if (req.url.endsWith('/image/upload') && req.method === 'POST') {
      if (fake.refuse) return res.writeHead(403).end();
      fake.uploads.push(body);
      const publicId = `intellinote/test/${fake.uploads.length}`;
      return res.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          public_id: publicId,
          secure_url: `${fake.origin}/demo/image/upload/v1/${publicId}.png`,
          width: 1, height: 1, bytes: PNG.length, format: 'png',
        }),
      );
    }
    if (req.url.endsWith('/image/destroy')) {
      fake.destroyed.push(new URLSearchParams(body.toString()).get('public_id') ?? body.toString());
      return res.writeHead(200, { 'content-type': 'application/json' }).end('{"result":"ok"}');
    }
    fake.delivered.push(req.url);
    res.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
  });
  return Object.assign(fake, { server, origin });
}

if (process.platform === 'win32') process.env.MONGOMS_VERSION ??= '7.0.28';

export async function startTestApp() {
  const [mongo, gemini, cloudinary] = await Promise.all([
    MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } }),
    fakeGemini(),
    fakeCloudinary(),
  ]);
  Object.assign(process.env, {
    JWT_SECRET: 'test-secret-test-secret-test-secret-test',
    GEMINI_API_KEY: 'test-key',
    GEMINI_BASE_URL: gemini.origin,
    GEMINI_TIMEOUT_MS: '300',
    GEMINI_BUDGET_MS: '3000',
    GEMINI_RETRY_BASE_MS: '10',
    CLOUDINARY_CLOUD_NAME: 'demo',
    CLOUDINARY_API_KEY: 'key',
    CLOUDINARY_API_SECRET: 'secret',
    // The SDK reads this while loading, which is when it chooses http or https.
    CLOUDINARY_URL: `cloudinary://key:secret@demo?upload_prefix=${cloudinary.origin}`,
    SAVE_DEBOUNCE_MS: '50',
    SAVE_MAX_WAIT_MS: '200',
    VERSION_IDLE_MS: '60000',
    VERSION_KEEP: '5',
    WS_TICKET_TTL_MS: '400',
  });
  const { startServer } = await import('../src/server.js');
  const mongoUri = mongo.getUri('intellinote-test');
  const app = await startServer({ port: 0, mongoUri });
  const origin = `http://127.0.0.1:${app.port}`;
  const wsUrl = `ws://127.0.0.1:${app.port}/collab`;
  let users = 0;

  function client(cookie = '') {
    async function call(method, path, body) {
      const isForm = body instanceof FormData;
      const response = await fetch(`${origin}/api${path}`, {
        method,
        headers: { cookie, ...(body && !isForm && { 'content-type': 'application/json' }) },
        body: isForm ? body : body && JSON.stringify(body),
      });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      const text = await response.text();
      return { status: response.status, setCookie, ...(text && JSON.parse(text)) };
    }
    const providers = [];
    return {
      get: (path) => call('GET', path),
      post: (path, body) => call('POST', path, body),
      patch: (path, body) => call('PATCH', path, body),
      delete: (path) => call('DELETE', path),
      open(documentId) {
        const doc = new Y.Doc();
        const provider = new CollabProvider({
          doc,
          url: wsUrl,
          getTicket: async () => {
            const result = await call('POST', `/documents/${documentId}/ticket`);
            if (result.error) throw Object.assign(new Error(result.error.message), result);
            return result;
          },
        });
        providers.push(provider);
        return { doc, provider };
      },
      closeAll: () => providers.splice(0).forEach((provider) => provider.destroy()),
    };
  }

  return {
    origin, wsUrl, gemini, cloudinary, client,
    async signUp(name = 'Test User') {
      users += 1;
      const email = `user${users}@example.com`;
      const api = client();
      const { user } = await api.post('/auth/register', { name, email, password: 'password123' });
      const { workspaces } = await api.get('/workspaces');
      return Object.assign(api, { user, email, workspaceId: workspaces[0].id });
    },
    async stop() {
      await app.stop();
      gemini.server.close();
      cloudinary.server.close();
      await mongo.stop();
    },
  };
}

export async function until(check, message = 'Condition was not met in time') {
  for (let i = 0; i < 200; i += 1) {
    if (await check()) return;
    await sleep(20);
  }
  throw new Error(message);
}

export function writeParagraph(doc, text, at) {
  const fragment = doc.getXmlFragment('default');
  const paragraph = new Y.XmlElement('paragraph');
  paragraph.insert(0, [new Y.XmlText(text)]);
  fragment.insert(at ?? fragment.length, [paragraph]);
}

export const readText = (doc) => doc.getXmlFragment('default').toString();
