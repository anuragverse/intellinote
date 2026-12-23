import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTestApp } from './helpers.js';

let app;
before(async () => { app = await startTestApp(); });
after(() => app.stop());

async function setup() {
  const owner = await app.signUp('Olive Owner');
  const ws = `/workspaces/${owner.workspaceId}`;
  const folder = async (name, parentId = null) => (await owner.post(`${ws}/folders`, { name, parentId })).folder.id;
  const document = async (title, folderId = null) => (await owner.post(`${ws}/documents`, { title, folderId })).document.id;
  const tree = async () => {
    const { folders, documents } = await owner.get(`${ws}/tree`);
    return {
      folders: Object.fromEntries(folders.map((f) => [f.name, f.parentId])),
      documents: Object.fromEntries(documents.map((d) => [d.title, d.folderId])),
    };
  };
  return { owner, ws, folder, document, tree };
}

test('auth: cookie flags, duplicate email, wrong password, signed-out access', async () => {
  const anonymous = app.client();
  assert.equal((await anonymous.get('/workspaces')).status, 401);
  const body = { name: 'Ann', email: 'Ann@Example.com', password: 'password123' };
  const created = await anonymous.post('/auth/register', body);
  assert.equal(created.status, 201);
  assert.match(created.setCookie, /HttpOnly/);
  assert.match(created.setCookie, /SameSite=Lax/);
  assert.equal(created.user.passwordHash, undefined);
  assert.equal((await app.client().post('/auth/register', body)).error.code, 'EMAIL_TAKEN');
  assert.equal((await app.client().post('/auth/login', { ...body, password: 'nope' })).status, 401);
  assert.equal((await app.client().post('/auth/login', { email: 'ann@example.com', password: 'password123' })).status, 200);
  assert.equal((await app.client('intellinote_session=forged').get('/auth/me')).status, 401);
  assert.equal((await app.client().post('/auth/login', { email: { $ne: null }, password: 'x' })).status, 400);
});

test('moves: rejects a folder inside itself or a descendant', async () => {
  const { owner, folder, tree } = await setup();
  const a = await folder('A');
  const b = await folder('B', a);
  const c = await folder('C', b);
  for (const parentId of [a, b, c]) {
    const result = await owner.post(`/folders/${a}/move`, { parentId });
    assert.equal(result.error.code, 'FOLDER_CYCLE');
  }
  assert.equal((await owner.post(`/folders/${c}/move`, { parentId: a })).status, 204);
  assert.deepEqual((await tree()).folders, { A: null, B: a, C: a });
});

test('moves: two opposite moves at the same moment never create a cycle', async () => {
  const { owner, folder, tree } = await setup();
  for (let round = 0; round < 15; round += 1) {
    const a = await folder(`A${round}`);
    const b = await folder(`B${round}`);
    const results = await Promise.all([
      owner.post(`/folders/${a}/move`, { parentId: b }),
      owner.post(`/folders/${b}/move`, { parentId: a }),
    ]);
    assert.deepEqual(results.map((result) => result.status).sort(), [204, 409]);
    const { folders } = await tree();
    assert.equal([folders[`A${round}`], folders[`B${round}`]].filter((parent) => parent === null).length, 1);
  }
});

test('archive: cascades, and restore brings back only what it hid', async () => {
  const { owner, ws, folder, document, tree } = await setup();
  const project = await folder('Project');
  const notes = await folder('Notes', project);
  const plan = await document('Plan', project);
  const old = await document('Old draft', notes);
  await document('Meeting', notes);
  await document('Outside');

  assert.equal((await owner.post(`/documents/${old}/archive`)).status, 204);
  assert.equal((await owner.post(`/folders/${project}/archive`)).archivedDocuments, 2);
  assert.deepEqual(await tree(), { folders: {}, documents: { Outside: null } });

  const { items } = await owner.get(`${ws}/archive`);
  assert.deepEqual(items.map((item) => [item.title, item.documentCount]), [['Project', 2], ['Old draft', undefined]]);

  assert.equal((await owner.post(`/documents/${plan}/restore`)).error.code, 'ARCHIVED_WITH_PARENT');
  assert.equal((await owner.post(`/documents/${plan}/ticket`)).error.code, 'ARCHIVED');
  assert.equal((await owner.post(`/documents/${plan}/move`, { folderId: null })).status, 404);

  assert.equal((await owner.post(`/folders/${project}/restore`)).status, 204);
  assert.deepEqual(await tree(), {
    folders: { Project: null, Notes: project },
    documents: { Outside: null, Plan: project, Meeting: notes },
  });
  assert.equal((await owner.post(`/documents/${old}/restore`)).status, 204);
  assert.equal((await tree()).documents['Old draft'], notes);
});

test('restore: moves to the top level when the old parent is unavailable', async () => {
  const { owner, folder, document, tree } = await setup();
  const outer = await folder('Outer');
  const inner = await folder('Inner', outer);
  const memo = await document('Memo', inner);
  await owner.post(`/folders/${inner}/archive`);
  await owner.post(`/folders/${outer}/archive`);
  await owner.post(`/folders/${inner}/restore`);
  assert.deepEqual(await tree(), { folders: { Inner: null }, documents: { Memo: inner } });

  await owner.post(`/documents/${memo}/archive`);
  await owner.post(`/folders/${inner}/archive`);
  assert.equal((await owner.delete(`/folders/${inner}`)).status, 204);
  await owner.post(`/documents/${memo}/restore`);
  assert.deepEqual(await tree(), { folders: {}, documents: { Memo: null } });
});

test('delete: only archived items can be deleted, and folders take their contents along', async () => {
  const { owner, ws, folder, document } = await setup();
  const box = await folder('Box');
  const inside = await document('Inside', box);
  assert.equal((await owner.delete(`/folders/${box}`)).error.code, 'NOT_ARCHIVED');
  await owner.post(`/folders/${box}/archive`);
  assert.equal((await owner.delete(`/folders/${box}`)).status, 204);
  assert.equal((await owner.get(`/documents/${inside}`)).status, 404);
  assert.deepEqual((await owner.get(`${ws}/archive`)).items, []);
});

test('concurrent creates and an archive leave nothing active inside an archived folder', async () => {
  const { owner, ws, folder, tree } = await setup();
  const box = await folder('Busy');
  await Promise.all([
    ...Array.from({ length: 6 }, (_, i) => owner.post(`${ws}/documents`, { title: `D${i}`, folderId: box })),
    owner.post(`/folders/${box}/archive`),
  ]);
  assert.deepEqual(await tree(), { folders: {}, documents: {} });
});

test('roles: outsiders see 404, viewers read, editors write, admins manage', async () => {
  const { owner, ws, folder, document } = await setup();
  const box = await folder('Shared');
  const page = await document('Page', box);
  const guest = await app.signUp('Gus Guest');

  for (const path of [`${ws}/tree`, `/documents/${page}`, `${ws}/members`]) {
    assert.equal((await guest.get(path)).status, 404);
  }
  assert.equal((await guest.post(`/folders/${box}/archive`)).status, 404);

  assert.equal((await owner.post(`${ws}/members`, { email: 'nobody@example.com', role: 'viewer' })).error.code, 'NO_ACCOUNT');
  assert.equal((await owner.post(`${ws}/members`, { email: guest.email, role: 'viewer' })).status, 201);
  assert.equal((await owner.post(`${ws}/members`, { email: guest.email, role: 'editor' })).error.code, 'ALREADY_MEMBER');
  assert.equal((await owner.post(`${ws}/members`, { email: guest.email, role: 'owner' })).status, 400);

  assert.equal((await guest.get(`/documents/${page}`)).role, 'viewer');
  for (const [path, body] of [
    [`${ws}/documents`, { title: 'x' }],
    [`/folders/${box}/move`, { parentId: null }],
    [`/documents/${page}/archive`],
    [`/documents/${page}/ai`, { action: 'summarize' }],
    [`/documents/${page}/images`],
    [`${ws}/members`, { email: 'a@b.co', role: 'viewer' }],
  ]) {
    assert.equal((await guest.post(path, body)).status, 403, path);
  }

  await owner.patch(`${ws}/members/${guest.user.id}`, { role: 'editor' });
  assert.equal((await guest.patch(`/documents/${page}`, { title: 'Renamed' })).status, 204);
  await guest.post(`/documents/${page}/archive`);
  assert.equal((await guest.delete(`/documents/${page}`)).status, 403, 'editors cannot delete for good');

  await owner.patch(`${ws}/members/${guest.user.id}`, { role: 'admin' });
  const third = await app.signUp('Tia Third');
  assert.equal((await guest.post(`${ws}/members`, { email: third.email, role: 'admin' })).status, 403);
  assert.equal((await guest.post(`${ws}/members`, { email: third.email, role: 'editor' })).status, 201);
  assert.equal((await guest.delete(`${ws}/members/${owner.user.id}`)).status, 400);
  assert.equal((await guest.delete(ws)).status, 403);
  assert.equal((await third.delete(`${ws}/members/${third.user.id}`)).status, 204, 'members can leave');
  assert.equal((await third.get(`${ws}/tree`)).status, 404);
});

test('moves: a folder in another workspace is not a valid destination', async () => {
  const first = await setup();
  const { workspace } = await first.owner.post('/workspaces', { name: 'Second' });
  const { folder: foreign } = await first.owner.post(`/workspaces/${workspace.id}/folders`, { name: 'Foreign' });
  const mine = await first.folder('Mine');
  assert.equal((await first.owner.post(`/folders/${mine}/move`, { parentId: foreign.id })).status, 404);
});
