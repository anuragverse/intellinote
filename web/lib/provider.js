import { ObservableV2 } from 'lib0/observable';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as sync from 'y-protocols/sync';
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';

/** Same values as server/src/realtime/protocol.js. */
const MESSAGE = { SYNC: 0, AWARENESS: 1, EVENT: 2 };
const MAX_BACKOFF_MS = 15_000;

function frame(type, write) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, type);
  write(encoder);
  return encoding.toUint8Array(encoder);
}

/**
 * Keeps a Yjs document in sync with the server.
 *
 * Every connection starts by asking the REST API for a one-time ticket. That call also says
 * why access ended (signed out, removed, archived), which a failed WebSocket never reveals.
 * Edits made offline stay in the Yjs document and are merged on the next connection.
 *
 * Events: change(state), title({ title, by }), denied(error)
 */
export class CollabProvider extends ObservableV2 {
  constructor({ doc, url, getTicket }) {
    super();
    this.doc = doc;
    this.url = url;
    this.getTicket = getTicket;
    this.awareness = new Awareness(doc);
    this.state = { status: 'connecting', synced: false, save: 'saved', role: null };
    this.socket = null;
    this.failures = 0;
    this.destroyed = false;

    this.onDocUpdate = (update, origin) => {
      if (origin === this) return;
      this.setState({ save: 'saving' });
      this.send(frame(MESSAGE.SYNC, (encoder) => sync.writeUpdate(encoder, update)));
    };
    this.onAwarenessUpdate = ({ added, updated, removed }, origin) => {
      if (origin === this) return;
      this.sendAwareness([...added, ...updated, ...removed]);
    };
    this.onOnline = () => {
      if (this.state.status !== 'offline') return;
      this.failures = 0;
      this.connect();
    };

    doc.on('update', this.onDocUpdate);
    this.awareness.on('update', this.onAwarenessUpdate);
    globalThis.addEventListener?.('online', this.onOnline);
    this.connect();
  }

  setState(patch) {
    if (Object.entries(patch).every(([key, value]) => this.state[key] === value)) return;
    this.state = { ...this.state, ...patch };
    this.emit('change', [this.state]);
  }

  send(message) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(message);
  }

  sendAwareness(clientIds) {
    const update = encodeAwarenessUpdate(this.awareness, clientIds);
    this.send(frame(MESSAGE.AWARENESS, (encoder) => encoding.writeVarUint8Array(encoder, update)));
  }

  async connect() {
    clearTimeout(this.retryTimer);
    this.setState({ status: 'connecting' });

    let access;
    try {
      access = await this.getTicket();
    } catch (error) {
      if (this.destroyed) return;
      if ([401, 403, 404, 409].includes(error.status)) {
        this.setState({ status: 'denied', synced: false });
        this.emit('denied', [error]);
      } else {
        this.retryLater();
      }
      return;
    }
    if (this.destroyed) return;
    this.setState({ role: access.role });

    let socket;
    try {
      socket = new WebSocket(`${this.url}?ticket=${encodeURIComponent(access.ticket)}`);
    } catch (error) {
      console.error('The live editing address is not usable:', error.message);
      this.retryLater();
      return;
    }
    socket.binaryType = 'arraybuffer';
    this.socket = socket;

    socket.onopen = () => {
      this.setState({ status: 'connected' });
      this.send(frame(MESSAGE.SYNC, (encoder) => sync.writeSyncStep1(encoder, this.doc)));
      // Setting the state again raises its clock, so peers accept it after a reconnect.
      this.awareness.setLocalState(this.awareness.getLocalState());
    };
    socket.onmessage = ({ data }) => this.receive(new Uint8Array(data));
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.forgetPeers();
      if (!this.destroyed) this.retryLater();
    };
  }

  receive(data) {
    const decoder = decoding.createDecoder(data);
    const type = decoding.readVarUint(decoder);
    if (type === MESSAGE.SYNC) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE.SYNC);
      const step = sync.readSyncMessage(decoder, encoder, this.doc, this);
      // Only an answer to the server's step 1 writes anything beyond the type byte.
      if (encoding.length(encoder) > 1) this.send(encoding.toUint8Array(encoder));
      if (step === sync.messageYjsSyncStep2) {
        this.failures = 0;
        this.setState({ synced: true });
      }
    } else if (type === MESSAGE.AWARENESS) {
      applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), this);
    } else if (type === MESSAGE.EVENT) {
      const event = JSON.parse(decoding.readVarString(decoder));
      if (event.type === 'saved') this.setState({ save: 'saved' });
      if (event.type === 'save-failed') this.setState({ save: 'failed' });
      if (event.type === 'title') this.emit('title', [event]);
    }
  }

  retryLater() {
    this.setState({ status: 'offline' });
    const ceiling = Math.min(MAX_BACKOFF_MS, 500 * 2 ** this.failures);
    this.failures += 1;
    this.retryTimer = setTimeout(() => this.connect(), ceiling * (0.5 + Math.random() / 2));
  }

  forgetPeers() {
    const peers = [...this.awareness.getStates().keys()].filter((id) => id !== this.doc.clientID);
    removeAwarenessStates(this.awareness, peers, this);
  }

  destroy() {
    this.destroyed = true;
    clearTimeout(this.retryTimer);
    globalThis.removeEventListener?.('online', this.onOnline);
    this.doc.off('update', this.onDocUpdate);
    this.awareness.off('update', this.onAwarenessUpdate);
    this.awareness.destroy();
    this.socket?.close();
    super.destroy();
  }
}
