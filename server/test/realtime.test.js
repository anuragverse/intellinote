import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { readText, startTestApp, until, writeParagraph } from './helpers.js';

let app;
let owner;
let guest;
let ws;
before(async () => {
  app = await startTestApp();
  owner = await app.signUp('Olive Owner');
  guest = await app.signUp('Gus Guest');
  ws = `/workspaces/${owner.workspaceId}`;
  await owner.post(`${ws}/members`, { email: guest.email, role: 'editor' });
});
afterEach(async () => {
  owner.closeAll();
  guest.closeAll();
  await owner.patch(`${ws}/members/${guest.user.id}`, { role: 'editor' });
});
after(() => app.stop());

const newDocument = async (title = 'Page') => (await owner.post(`${ws}/documents`, { title })).document.id;
const synced = (...sessions) => until(() => sessions.every(({ provider }) => provider.state.synced), 'not synced');

const attempt = (query) =>
  new Promise((resolve) => {
    const socket = new WebSocket(`${app.wsUrl}${query}`);
    socket.onopen = () => { socket.close(); resolve('open'); };
    socket.onerror = () => resolve('refused');
  });

test('tickets: work once, expire, and are required', async () => {
  const page = await newDocument();
  assert.equal(await attempt(''), 'refused');
  assert.equal(await attempt('?ticket=made-up'), 'refused');
  const { ticket } = await owner.post(`/documents/${page}/ticket`);
  assert.equal(await attempt(`?ticket=${ticket}`), 'open');
  assert.equal(await attempt(`?ticket=${ticket}`), 'refused', 'second use');
  const { ticket: stale } = await owner.post(`/documents/${page}/ticket`);
  await sleep(450);
  assert.equal(await attempt(`?ticket=${stale}`), 'refused', 'expired');
  const outsider = await app.signUp('Otto Outsider');
  assert.equal((await outsider.post(`/documents/${page}/ticket`)).status, 404);
});

test('tickets: a member removed after getting one cannot use it', async () => {
  const third = await app.signUp('Tia Third');
  await owner.post(`${ws}/members`, { email: third.email, role: 'editor' });
  const page = await newDocument();
  const { ticket } = await third.post(`/documents/${page}/ticket`);
  await owner.delete(`${ws}/members/${third.user.id}`);
  assert.equal(await attempt(`?ticket=${ticket}`), 'refused');
});

test('concurrent edits converge and survive everyone leaving', async () => {
  const page = await newDocument();
  const a = owner.open(page);
  const b = guest.open(page);
  await synced(a, b);
  for (let i = 0; i < 20; i += 1) {
    writeParagraph(a.doc, `owner ${i}`, 0);
    writeParagraph(b.doc, `guest ${i}`, 0);
  }
  await until(() => readText(a.doc) === readText(b.doc) && a.doc.getXmlFragment('default').length === 40);
  const expected = readText(a.doc);

  owner.closeAll();
  guest.closeAll();
  await sleep(150);
  const again = owner.open(page);
  await synced(again);
  assert.equal(readText(again.doc), expected);
});

test('offline edits merge on reconnect', async () => {
  const page = await newDocument();
  const a = owner.open(page);
  const b = guest.open(page);
  await synced(a, b);
  b.provider.socket.close();
  await until(() => b.provider.state.status === 'offline');
  writeParagraph(b.doc, 'written offline');
  writeParagraph(a.doc, 'written online');
  assert.equal(b.provider.state.save, 'saving');
  await until(() => readText(a.doc).includes('offline') && readText(b.doc).includes('online'));
  assert.equal(readText(a.doc), readText(b.doc));
  await until(() => b.provider.state.save === 'saved');
});

test('viewers receive edits but cannot make them', async () => {
  await owner.patch(`${ws}/members/${guest.user.id}`, { role: 'viewer' });
  const page = await newDocument();
  const a = owner.open(page);
  const b = guest.open(page);
  await synced(a, b);
  assert.equal(b.provider.state.role, 'viewer');
  writeParagraph(b.doc, 'sneaky');
  writeParagraph(a.doc, 'allowed');
  await until(() => readText(b.doc).includes('allowed'));
  await sleep(100);
  assert.ok(!readText(a.doc).includes('sneaky'));
});

test('a role change reaches people who already have the document open', async () => {
  const page = await newDocument();
  const b = guest.open(page);
  await synced(b);
  assert.equal(b.provider.state.role, 'editor');
  await owner.patch(`${ws}/members/${guest.user.id}`, { role: 'viewer' });
  await until(() => b.provider.state.role === 'viewer' && b.provider.state.status === 'connected');
});

test('presence: names come from the ticket, not from the client', async () => {
  const page = await newDocument();
  const a = owner.open(page);
  const b = guest.open(page);
  await synced(a, b);
  b.provider.awareness.setLocalStateField('user', { name: 'Olive Owner' });
  b.provider.awareness.setLocalStateField('cursor', { at: 1 });
  const seen = () => a.provider.awareness.getStates().get(b.doc.clientID);
  await until(() => seen()?.cursor);
  assert.equal(seen().user.name, 'Gus Guest');
  guest.closeAll();
  await until(() => !seen(), 'cursor should disappear when its owner leaves');
});

test('titles update live, and archiving closes the document for everyone', async () => {
  const page = await newDocument();
  const b = guest.open(page);
  await synced(b);
  let title;
  let denied;
  b.provider.on('title', (event) => { title = event.title; });
  b.provider.on('denied', (error) => { denied = error; });
  await owner.patch(`/documents/${page}`, { title: 'New title' });
  await until(() => title === 'New title');
  await owner.post(`/documents/${page}/archive`);
  await until(() => denied);
  assert.equal(denied.error.code, 'ARCHIVED');
});

test('a corrupt message drops that client only', async () => {
  const page = await newDocument();
  const a = owner.open(page);
  await synced(a);
  const { ticket } = await guest.post(`/documents/${page}/ticket`);
  const code = await new Promise((resolve) => {
    const socket = new WebSocket(`${app.wsUrl}?ticket=${ticket}`);
    socket.onopen = () => socket.send(new Uint8Array([0, 2, 3, 255, 255, 255]));
    socket.onclose = (event) => resolve(event.code);
  });
  assert.equal(code, 4400);
  assert.equal(a.provider.state.status, 'connected');
});

test('search finds text written in the editor', async () => {
  const page = await newDocument('Groceries');
  const a = owner.open(page);
  await synced(a);
  writeParagraph(a.doc, 'Buy (organic) mangoes');
  await until(() => a.provider.state.save === 'saved');
  const { results } = await owner.get(`${ws}/search?q=${encodeURIComponent('(ORGANIC)')}`);
  assert.deepEqual(results, [{ id: page, title: 'Groceries', snippet: 'Buy (organic) mangoes' }]);
});
