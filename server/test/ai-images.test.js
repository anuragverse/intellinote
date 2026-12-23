import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import * as Y from 'yjs';
import { PNG, startTestApp, until, writeParagraph } from './helpers.js';

let app;
let owner;
let ws;
let page;
let session;
before(async () => {
  app = await startTestApp();
  owner = await app.signUp('Olive Owner');
  ws = `/workspaces/${owner.workspaceId}`;
  page = (await owner.post(`${ws}/documents`, { title: 'Launch plan' })).document.id;
  session = owner.open(page);
  await until(() => session.provider.state.synced);
  writeParagraph(session.doc, 'We ship on Friday.');
  await until(() => session.provider.state.save === 'saved');
});
beforeEach(() => {
  app.gemini.requests.length = 0;
  app.gemini.next.length = 0;
});
after(async () => {
  owner.closeAll();
  await app.stop();
});

const ai = (body) => owner.post(`/documents/${page}/ai`, body);
const upload = (bytes, name = 'photo.png', type = 'image/png') => {
  const form = new FormData();
  form.append('image', new Blob([bytes], { type }), name);
  return owner.post(`/documents/${page}/images`, form);
};

test('ai: sends the live document, title and selection as context', async () => {
  const result = await ai({ action: 'improve', selection: 'ship on Friday' });
  assert.deepEqual([result.status, result.text], [200, 'AI answer']);
  const [{ url, body }] = app.gemini.requests;
  assert.match(url, /gemini-3\.7-flash:generateContent/);
  const prompt = body.contents[0].parts[0].text;
  assert.match(prompt, /<document title="Launch plan">\nWe ship on Friday\.\n<\/document>/);
  assert.match(prompt, /<selection>\nship on Friday\n<\/selection>/);
});

test('ai: retries transient failures until one works', async () => {
  app.gemini.next.push(app.gemini.fail(503), app.gemini.fail(500), app.gemini.ok('third time'));
  assert.equal((await ai({ action: 'summarize' })).text, 'third time');
  assert.deepEqual(
    app.gemini.requests.map(({ url }) => /models\/([^:]+)/.exec(url)[1]),
    ['gemini-3.7-flash', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite'],
    'switches model after the first failure',
  );
});

test('ai: gives up after three attempts', async () => {
  app.gemini.next.push(...Array.from({ length: 5 }, () => app.gemini.fail(503)));
  const result = await ai({ action: 'summarize' });
  assert.deepEqual([result.status, result.error.code], [503, 'AI_BUSY']);
  assert.equal(app.gemini.requests.length, 3);
});

test('ai: times out a hanging attempt, then retries', async () => {
  app.gemini.next.push(app.gemini.hang(), app.gemini.ok('recovered'));
  assert.equal((await ai({ action: 'summarize' })).text, 'recovered');
  app.gemini.next.push(app.gemini.hang(), app.gemini.hang(), app.gemini.hang());
  const result = await ai({ action: 'summarize' });
  assert.deepEqual([result.status, result.error.code], [504, 'AI_TIMEOUT']);
});

test('ai: does not retry a bad key, or a quota wait longer than the budget', async () => {
  app.gemini.next.push(app.gemini.fail(403));
  assert.equal((await ai({ action: 'summarize' })).error.code, 'AI_REJECTED');
  app.gemini.next.push(app.gemini.fail(429, { details: [{ retryDelay: '40s' }] }));
  assert.equal((await ai({ action: 'summarize' })).error.code, 'AI_QUOTA');
  assert.equal(app.gemini.requests.length, 2);
});

test('ai: validates input before calling Gemini', async () => {
  assert.equal((await ai({ action: 'improve' })).status, 400);
  assert.equal((await ai({ action: 'ask' })).status, 400);
  assert.equal((await ai({ action: 'nonsense' })).status, 400);
  assert.equal(app.gemini.requests.length, 0);
});

test('images: upload from memory, then analyze a resized copy', async () => {
  const { status, image } = await upload(PNG);
  assert.equal(status, 201);
  assert.ok(app.cloudinary.uploads.at(-1).includes(PNG), 'bytes reach Cloudinary unchanged');

  app.gemini.next.push(app.gemini.ok('A single pixel'));
  const result = await owner.post(`/images/${image.id}/analyze`, { action: 'alt' });
  assert.equal(result.text, 'A single pixel');
  assert.match(app.cloudinary.delivered.at(-1), /c_limit,w_1600,h_1600\/f_jpg/);
  const { inlineData } = app.gemini.requests[0].body.contents[0].parts[0];
  assert.deepEqual(inlineData, { mimeType: 'image/png', data: PNG.toString('base64') });

  const outsider = await app.signUp('Otto Outsider');
  assert.equal((await outsider.post(`/images/${image.id}/analyze`, { action: 'alt' })).status, 404);
});

test('images: checks real content, size and presence', async () => {
  const before = app.cloudinary.uploads.length;
  assert.equal((await upload(Buffer.from('<svg onload="alert(1)"></svg>'))).status, 415);
  assert.equal((await upload(Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]))).status, 413);
  assert.equal((await owner.post(`/documents/${page}/images`, new FormData())).status, 400);
  assert.equal(app.cloudinary.uploads.length, before);
});

test('images: says so when the Cloudinary key may not upload', async () => {
  app.cloudinary.refuse = true;
  const { error } = await upload(PNG);
  app.cloudinary.refuse = false;
  assert.equal(error.code, 'UPLOAD_REJECTED');
});

test('images: deleting a document keeps images another document still shows', async () => {
  const { image: shared } = await upload(PNG);
  const { image: lonely } = await upload(PNG);
  const showImage = (doc, id) => {
    const node = new Y.XmlElement('image');
    node.setAttribute('imageId', id);
    doc.getXmlFragment('default').insert(0, [node]);
  };
  const other = (await owner.post(`${ws}/documents`, { title: 'Copy' })).document.id;
  const second = owner.open(other);
  await until(() => second.provider.state.synced);
  showImage(second.doc, shared.id);
  showImage(session.doc, shared.id);
  showImage(session.doc, lonely.id);
  await until(() => [session, second].every(({ provider }) => provider.state.save === 'saved'));

  await owner.post(`/documents/${page}/archive`);
  assert.equal((await owner.delete(`/documents/${page}`)).status, 204);
  await until(() => app.cloudinary.destroyed.length >= 2);
  assert.equal((await owner.post(`/images/${lonely.id}/analyze`, { action: 'alt' })).status, 404);
  assert.equal((await owner.post(`/images/${shared.id}/analyze`, { action: 'alt' })).status, 200);
});
