import * as Y from 'yjs';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as sync from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import { config } from '../config.js';
import { Document, Version } from '../models/index.js';
import { hasRole } from '../lib/access.js';
import { readContent, replaceContent } from './content.js';
import { CLOSE, eventFrame, frame, MESSAGE } from './protocol.js';

const RETRY_SAVE_MS = 5_000;
const MAX_STATE_BYTES = 15 * 1024 * 1024;

class Room {
  constructor(documentId, workspaceId, state) {
    this.documentId = documentId;
    this.workspaceId = workspaceId;
    this.connections = new Map();
    this.joining = 0;
    this.dirty = false;
    this.dirtySince = 0;
    this.lastEditor = null;
    this.saving = Promise.resolve();
    this.versioning = Promise.resolve();
    this.unversioned = false;
    this.versionDue = 0;
    this.editors = new Set();

    this.doc = new Y.Doc();
    if (state) Y.applyUpdate(this.doc, state);

    this.awareness = new awarenessProtocol.Awareness(this.doc);
    this.awareness.setLocalState(null);

    this.doc.on('update', (update, origin) => {
      this.broadcast(
        frame(MESSAGE.SYNC, (encoder) => sync.writeUpdate(encoder, update)),
        origin,
      );
      const editor = this.connections.get(origin)?.user.id ?? origin?.userId;
      if (editor) {
        this.lastEditor = editor;
        this.editors.add(editor);
      }
      this.scheduleSave();
      this.scheduleVersion();
    });

    this.awareness.on('update', ({ added, updated, removed }, origin) => {
      const { clientIds } = this.connections.get(origin) ?? {};
      if (clientIds) {
        for (const id of added) clientIds.add(id);
        for (const id of removed) clientIds.delete(id);
      }
      this.broadcast(this.awarenessFrame([...added, ...updated, ...removed]), origin);
    });
  }

  awarenessFrame(clientIds) {
    const update = awarenessProtocol.encodeAwarenessUpdate(this.awareness, clientIds);
    return frame(MESSAGE.AWARENESS, (encoder) => encoding.writeVarUint8Array(encoder, update));
  }

  broadcast(message, except) {
    for (const socket of this.connections.keys()) {
      if (socket !== except && socket.readyState === socket.OPEN) socket.send(message);
    }
  }

  connect(socket, connection) {
    this.connections.set(socket, { ...connection, clientIds: new Set() });
    if (hasRole(connection.role, 'editor')) {
      socket.send(frame(MESSAGE.SYNC, (encoder) => sync.writeSyncStep1(encoder, this.doc)));
    }
    const present = [...this.awareness.getStates().keys()];
    if (present.length) socket.send(this.awarenessFrame(present));
  }

  receive(socket, data) {
    const connection = this.connections.get(socket);
    if (!connection) return;
    const decoder = decoding.createDecoder(data);
    const type = decoding.readVarUint(decoder);

    if (type === MESSAGE.SYNC) {
      const step = decoding.readVarUint(decoder);
      if (step === sync.messageYjsSyncStep1) {
        const reply = frame(MESSAGE.SYNC, (encoder) =>
          sync.readSyncStep1(decoder, encoder, this.doc),
        );
        socket.send(reply);
      } else if (hasRole(connection.role, 'editor')) {
        // Step 2 and updates carry the same payload. applyUpdate throws on corrupt data,
        // whereas the y-protocols helpers would only log it.
        Y.applyUpdate(this.doc, decoding.readVarUint8Array(decoder), socket);
        if (step === sync.messageYjsSyncStep2 && !this.dirty) socket.send(eventFrame({ type: 'saved' }));
      }
      return;
    }

    if (type === MESSAGE.AWARENESS) {
      const update = awarenessProtocol.modifyAwarenessUpdate(
        decoding.readVarUint8Array(decoder),
        (state) => state && { ...state, user: connection.user },
      );
      awarenessProtocol.applyAwarenessUpdate(this.awareness, update, socket);
      return;
    }
    throw new Error(`Unknown message type ${type}`);
  }

  disconnect(socket) {
    const connection = this.connections.get(socket);
    if (!connection) return;
    this.connections.delete(socket);
    awarenessProtocol.removeAwarenessStates(this.awareness, [...connection.clientIds], socket);
  }

  scheduleSave() {
    const now = Date.now();
    if (!this.dirty) this.dirtySince = now;
    this.dirty = true;
    clearTimeout(this.timer);
    const wait = Math.min(
      config.save.debounceMs,
      this.dirtySince + config.save.maxWaitMs - now,
    );
    this.timer = setTimeout(() => this.save(), Math.max(0, wait));
  }

  /** Saves are queued one after another, so an older snapshot never lands on a newer one. */
  save() {
    clearTimeout(this.timer);
    this.saving = this.saving.then(() => this.writeSnapshot());
    return this.saving;
  }

  async writeSnapshot() {
    if (!this.dirty) return;
    this.dirty = false;
    try {
      const state = Buffer.from(Y.encodeStateAsUpdate(this.doc));
      if (state.length > MAX_STATE_BYTES) throw new Error(`Document is too large (${state.length} bytes)`);
      const { text, imageIds } = readContent(this.doc);
      await Document.updateOne(
        { _id: this.documentId },
        {
          state,
          text,
          imageRefs: imageIds,
          editedAt: new Date(),
          ...(this.lastEditor && { editedBy: this.lastEditor }),
        },
      );
      if (!this.dirty) this.broadcast(eventFrame({ type: 'saved' }));
    } catch (error) {
      console.error(`Could not save document ${this.documentId}:`, error.message);
      if (!this.dirty) this.dirtySince = Date.now();
      this.dirty = true;
      this.broadcast(eventFrame({ type: 'save-failed' }));
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.save().then(() => releaseIfIdle(this)), RETRY_SAVE_MS);
    }
  }

  /** A version is taken when writing pauses, or every few minutes while it does not. */
  scheduleVersion() {
    const now = Date.now();
    if (!this.unversioned) this.versionDue = now + config.versions.intervalMs;
    this.unversioned = true;
    clearTimeout(this.versionTimer);
    const wait = Math.min(config.versions.idleMs, this.versionDue - now);
    this.versionTimer = setTimeout(() => this.saveVersion(), Math.max(0, wait));
  }

  saveVersion(details = {}) {
    clearTimeout(this.versionTimer);
    const saving = this.versioning.then(() => this.writeVersion(details));
    this.versioning = saving.catch((error) =>
      console.error(`Could not save a version of ${this.documentId}:`, error.message),
    );
    return details.kind ? saving : this.versioning;
  }

  async writeVersion({ kind = 'auto', name = '' }) {
    if (!this.unversioned && kind !== 'named') return;
    const state = Buffer.from(Y.encodeStateAsUpdate(this.doc));
    const { text, imageIds } = readContent(this.doc);
    const editors = [...this.editors];
    this.unversioned = false;
    this.editors.clear();
    try {
      if (!(await Document.exists({ _id: this.documentId }))) return;
      await Version.create({
        document: this.documentId,
        state,
        kind,
        name,
        editors,
        imageRefs: imageIds,
        words: text.match(/\S+/g)?.length ?? 0,
      });
      const old = await Version.find({ document: this.documentId, kind: { $ne: 'named' } }, { _id: 1 })
        .sort({ createdAt: -1 })
        .skip(config.versions.keep)
        .lean();
      if (old.length) await Version.deleteMany({ _id: { $in: old.map((version) => version._id) } });
    } catch (error) {
      this.unversioned = true;
      for (const editor of editors) this.editors.add(editor);
      throw error;
    }
  }

  destroy() {
    clearTimeout(this.timer);
    clearTimeout(this.versionTimer);
    this.awareness.destroy();
    this.doc.destroy();
  }
}

/** lean() returns BSON's Binary wrapper rather than a Buffer. */
export const bufferOf = (state) => (state?._bsontype === 'Binary' ? state.buffer : state);

const entries = new Map();
const openRoom = (documentId) => entries.get(String(documentId))?.room;
const openRooms = () => [...entries.values()].map((entry) => entry.room).filter(Boolean);

async function loadRoom(documentId) {
  const stored = await Document.findById(documentId, { state: 1, workspace: 1 }).lean();
  return new Room(documentId, String(stored?.workspace), bufferOf(stored?.state));
}

function releaseIfIdle(room) {
  const entry = entries.get(room.documentId);
  if (entry?.room !== room || entry.joining || room.connections.size || room.dirty) return;
  entries.delete(room.documentId);
  room.destroy();
}

async function openEntry(documentId) {
  let entry = entries.get(documentId);
  if (!entry) {
    entry = { room: null, loading: loadRoom(documentId), joining: 0 };
    entries.set(documentId, entry);
  }
  // Counted before waiting, so the room cannot be released underneath us.
  entry.joining += 1;
  try {
    entry.room = await entry.loading;
    return entry;
  } catch (error) {
    entry.joining -= 1;
    if (entries.get(documentId) === entry) entries.delete(documentId);
    throw error;
  }
}

export async function joinRoom(socket, { documentId, ...connection }) {
  const entry = await openEntry(documentId);
  const { room } = entry;
  entry.joining -= 1;
  if (socket.readyState !== socket.OPEN) {
    releaseIfIdle(room);
    return null;
  }
  room.connect(socket, connection);
  return room;
}

export async function leaveRoom(socket, room) {
  room.disconnect(socket);
  if (room.connections.size) return;
  await room.save();
  await room.saveVersion();
  releaseIfIdle(room);
}

/** Runs work on a document's live copy, whether or not anyone has it open. */
async function withRoom(documentId, work) {
  const entry = await openEntry(String(documentId));
  try {
    const result = await work(entry.room);
    await entry.room.save();
    return result;
  } finally {
    entry.joining -= 1;
    if (!entry.room.connections.size) await entry.room.saveVersion();
    releaseIfIdle(entry.room);
  }
}

export const saveNamedVersion = (documentId, name) =>
  withRoom(documentId, (room) => room.saveVersion({ kind: 'named', name }));

export async function restoreVersion(documentId, state, userId) {
  const source = new Y.Doc();
  Y.applyUpdate(source, state);
  await withRoom(documentId, async (room) => {
    await room.saveVersion({ kind: 'before-restore' });
    replaceContent(room.doc, source, { userId });
  });
  source.destroy();
}

export async function currentText(documentId) {
  const room = openRoom(documentId);
  if (room) return readContent(room.doc).text;
  const stored = await Document.findById(documentId, { text: 1 }).lean();
  return stored?.text ?? '';
}

export function notifyDocument(documentId, event) {
  openRoom(documentId)?.broadcast(eventFrame(event));
}

export function closeDocuments(documentIds) {
  for (const documentId of documentIds) {
    const room = openRoom(documentId);
    for (const socket of [...(room?.connections.keys() ?? [])]) {
      room.disconnect(socket); // Stop accepting edits now, before the close handshake ends.
      socket.close(CLOSE.GONE, 'Document archived');
    }
  }
}

function dropConnections(room, userId) {
  for (const [socket, connection] of [...room.connections]) {
    if (connection.user.id !== String(userId)) continue;
    room.disconnect(socket);
    socket.close(CLOSE.ACCESS_CHANGED, 'Access changed');
  }
}

export function dropMember(workspaceId, userId) {
  for (const room of openRooms()) {
    if (room.workspaceId === String(workspaceId)) dropConnections(room, userId);
  }
}

export function dropFromDocument(documentId, userId) {
  const room = openRoom(documentId);
  if (room) dropConnections(room, userId);
}

export async function saveAllRooms() {
  await Promise.all(openRooms().flatMap((room) => [room.save(), room.saveVersion()]));
}
