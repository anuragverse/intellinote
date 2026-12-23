import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import * as Y from 'yjs';
import { Document } from '../src/models/index.js';
import { PNG, readText, startTestApp, until, writeParagraph } from './helpers.js';

let app;
let owner;
let guest;
let ws;
before(async () => {
  app = await startTestApp();
  owner = await app.signUp('Olive Owner');
  guest = await app.signUp('Gus Guest');
  ws = `/workspaces/${owner.workspaceId}`;
});
afterEach(() => {
  owner.closeAll();
  guest.closeAll();
});
after(() => app.stop());

const newDocument = async (title = 'Page') => (await owner.post(`${ws}/documents`, { title })).document.id;
const versionsOf = async (page) => (await owner.get(`/documents/${page}/versions`)).versions;
async function open(user, page) {
  const session = user.open(page);
  await until(() => session.provider.state.synced);
  return session;
}

test('versions: one is kept when the last person leaves, and none without changes', async () => {
  const page = await newDocument();
  const { doc } = await open(owner, page);
  writeParagraph(doc, 'three small words');
  await sleep(50);
  owner.closeAll();
  await until(async () => (await versionsOf(page)).length === 1);
  const [version] = await versionsOf(page);
  assert.deepEqual([version.kind, version.words, version.editors], ['auto', 3, ['Olive Owner']]);
  await open(owner, page);
  owner.closeAll();
  await sleep(200);
  assert.equal((await versionsOf(page)).length, 1);
});

test('versions: restoring reaches open editors, brings drawings back and can be undone', async () => {
  const page = await newDocument();
  const a = await open(owner, page);
  writeParagraph(a.doc, 'the good text');
  const drawing = new Y.XmlElement('drawing');
  drawing.setAttribute('drawingId', 'd1');
  a.doc.getXmlFragment('default').push([drawing]);
  a.doc.getArray('drawing:d1').push([{ id: 's1', points: [1, 2] }]);
  await until(() => a.provider.state.save === 'saved');
  const good = readText(a.doc);
  assert.equal((await owner.post(`/documents/${page}/versions`, { name: 'Approved' })).status, 201);

  a.doc.transact(() => {
    const fragment = a.doc.getXmlFragment('default');
    fragment.delete(0, fragment.length);
    a.doc.getArray('drawing:d1').delete(0, 1);
  });
  writeParagraph(a.doc, 'a mistake');
  await until(() => a.provider.state.save === 'saved');

  const approved = (await versionsOf(page)).find((version) => version.name === 'Approved');
  assert.equal((await owner.post(`/documents/${page}/versions/${approved.id}/restore`)).status, 204);
  await until(() => readText(a.doc) === good, 'the open editor should show the restored text');
  assert.equal(a.doc.getArray('drawing:d1').length, 1);

  const saved = (await versionsOf(page)).find((version) => version.kind === 'before-restore');
  await owner.post(`/documents/${page}/versions/${saved.id}/restore`);
  await until(() => readText(a.doc).includes('a mistake') && !readText(a.doc).includes('good'));
});

test('versions: restoring works with nobody in the document, and survives a reload', async () => {
  const page = await newDocument();
  const { doc } = await open(owner, page);
  writeParagraph(doc, 'first');
  await owner.post(`/documents/${page}/versions`, { name: 'v1' }).then(() => sleep(100));
  const before = readText(doc);
  await owner.post(`/documents/${page}/versions`, { name: 'v2' });
  writeParagraph(doc, 'second');
  await sleep(100);
  owner.closeAll();
  await sleep(200);
  const v2 = (await versionsOf(page)).find((version) => version.name === 'v2');
  await owner.post(`/documents/${page}/versions/${v2.id}/restore`);
  assert.equal(readText((await open(owner, page)).doc), before);
});

test('versions: automatic ones are pruned, named ones stay', async () => {
  const page = await newDocument();
  await owner.post(`/documents/${page}/versions`, { name: 'Keep me' });
  for (let i = 0; i < 8; i += 1) {
    const { doc } = await open(owner, page);
    writeParagraph(doc, `edit ${i}`);
    await sleep(40);
    owner.closeAll();
    await sleep(120);
  }
  const versions = await versionsOf(page);
  assert.equal(versions.filter((version) => version.kind === 'auto').length, 5);
  assert.ok(versions.some((version) => version.name === 'Keep me'));
});

test('versions: a version cannot be read or restored through another document', async () => {
  const page = await newDocument();
  await owner.post(`/documents/${page}/versions`, { name: 'Mine' });
  const [{ id }] = await versionsOf(page);
  const theirs = (await guest.post(`/workspaces/${guest.workspaceId}/documents`, { title: 'x' })).document.id;
  assert.equal((await guest.get(`/documents/${page}/versions/${id}`)).status, 404);
  assert.equal((await guest.get(`/documents/${theirs}/versions/${id}`)).status, 404);
  assert.equal((await guest.post(`/documents/${theirs}/versions/${id}/restore`)).status, 404);
});

test('sharing: gives access to one document only, and can be upgraded and revoked live', async () => {
  const page = await newDocument('Shared page');
  const secret = await newDocument('Secret');
  const share = { email: guest.email, role: 'viewer' };
  assert.equal((await guest.get(`/documents/${page}`)).status, 404);
  assert.equal((await owner.post(`/documents/${page}/shares`, share)).status, 201);
  assert.equal((await owner.post(`/documents/${page}/shares`, share)).error.code, 'ALREADY_SHARED');

  const seen = await guest.get(`/documents/${page}`);
  assert.deepEqual([seen.role, seen.canShare, seen.isMember], ['viewer', false, false]);
  assert.deepEqual((await guest.get('/shared')).documents.map((entry) => entry.title), ['Shared page']);
  assert.equal((await guest.get(`/documents/${secret}`)).status, 404);
  assert.equal((await guest.get(`${ws}/tree`)).status, 404);

  const a = await open(owner, page);
  const b = await open(guest, page);
  writeParagraph(b.doc, 'not allowed');
  await sleep(100);
  assert.ok(!readText(a.doc).includes('not allowed'));
  assert.equal((await guest.get(`/documents/${page}/versions`)).status, 403);

  await owner.patch(`/documents/${page}/shares/${guest.user.id}`, { role: 'editor' });
  await until(() => b.provider.state.role === 'editor' && b.provider.state.status === 'connected');
  writeParagraph(b.doc, 'now allowed');
  await until(() => readText(a.doc).includes('now allowed'));

  let denied;
  b.provider.on('denied', (error) => { denied = error; });
  assert.equal((await owner.delete(`/documents/${page}/shares/${guest.user.id}`)).status, 204);
  await until(() => denied);
  assert.equal((await guest.get(`/documents/${page}`)).status, 404);
  assert.deepEqual((await guest.get('/shared')).documents, []);
});

test('sharing: works on documents saved before sharing existed', async () => {
  const page = await newDocument();
  await Document.collection.updateMany({ shares: [] }, { $unset: { shares: '' } });
  assert.deepEqual((await owner.get(`/documents/${page}/shares`)).people, []);
  assert.equal((await owner.post(`/documents/${page}/shares`, { email: guest.email, role: 'viewer' })).status, 201);
});

test('sharing: an editor may write, use AI and images, but not manage the document', async () => {
  const page = await newDocument();
  await owner.post(`/documents/${page}/shares`, { email: guest.email, role: 'editor' });
  assert.equal((await guest.patch(`/documents/${page}`, { title: 'Renamed' })).status, 204);
  assert.equal((await guest.post(`/documents/${page}/ai`, { action: 'ask', prompt: 'hi' })).status, 200);
  const form = new FormData();
  form.append('image', new Blob([PNG], { type: 'image/png' }), 'a.png');
  const { image } = await guest.post(`/documents/${page}/images`, form);
  assert.equal((await guest.post(`/images/${image.id}/analyze`, { action: 'alt' })).status, 200);

  assert.equal((await guest.post(`/documents/${page}/shares`, { email: owner.email, role: 'viewer' })).status, 403);
  assert.equal((await guest.post(`/documents/${page}/move`, { folderId: null })).status, 404);
  assert.equal((await guest.post(`/documents/${page}/archive`)).status, 404);
  assert.equal((await guest.delete(`/documents/${page}`)).status, 404);
  assert.equal((await guest.delete(`/documents/${page}/shares/${guest.user.id}`)).status, 204, 'can leave');
  assert.equal((await guest.post(`/images/${image.id}/analyze`, { action: 'alt' })).status, 404);
});

test('sharing: workspace members only need a share when it gives them more', async () => {
  const member = await app.signUp('Vic Viewer');
  await owner.post(`${ws}/members`, { email: member.email, role: 'viewer' });
  const page = await newDocument();
  const again = await owner.post(`/documents/${page}/shares`, { email: member.email, role: 'viewer' });
  assert.equal(again.error.code, 'ALREADY_MEMBER');
  await owner.post(`/documents/${page}/shares`, { email: member.email, role: 'editor' });
  assert.equal((await member.get(`/documents/${page}`)).role, 'editor');
  assert.equal((await member.post(`/documents/${page}/shares`, { email: guest.email, role: 'viewer' })).status, 403);
  assert.equal((await member.post(`/documents/${page}/archive`)).status, 403);
});
