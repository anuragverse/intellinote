# Intellinote

Write notes together, in the same document, at the same time. Intellinote has a real-time editor,
shared workspaces with roles, AI actions and image understanding.

Built with MongoDB, Express, React, Node.js, Next.js, WebSockets, TipTap, Yjs, JWT, Cloudinary and
the Gemini API.

## Run it

You need [Node.js](https://nodejs.org) 22.9 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000 and choose **Start writing** to create an account. To see live editing, create a second account in a
private window, then add it under **People and settings**.

The first `npm run dev` creates `server/.env` and `web/.env.local`, and downloads a local MongoDB.
That download can take a few minutes. Your data is kept in `.data/mongodb`.

If MongoDB does not start on Windows, install the latest
[Visual C++ Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist)
(x64), restart the PC and run `npm run dev` again.

### Open it on your phone

Connect the phone to the same Wi-Fi, run `npm run dev`, and open the **Network** address it prints,
such as `http://192.168.1.20:3000`. If Windows asks, allow Node.js on private networks.

### Turn on AI and images

Everything else works without keys. To enable these two, edit `server/.env` and restart:

| Setting | Where to get it |
| --- | --- |
| `GEMINI_API_KEY` | https://aistudio.google.com/apikey |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Cloudinary console, API Keys page |

`GEMINI_MODEL` picks the model. If it is busy, `GEMINI_FALLBACK_MODEL` answers instead. Text you run an AI action on is sent to Google, along with up to
12,000 characters of the document around it.

### Test it

```bash
npm test
```

The tests run the real server against a real MongoDB, with local stand-ins for Gemini and Cloudinary.

## How it works

```
web/                 Next.js app
  lib/provider.js      Yjs sync over WebSocket, reconnects, presence
  lib/editor.js        TipTap setup, positions that survive other people's edits
  components/          Sidebar, editor, AI panel, dialogs
server/src/          Express API and WebSocket server
  models/              Six collections: users, workspaces, folders, documents, versions, images
  lib/tree.js          Moves, archive, restore, delete
  lib/access.js        Role checks
  lib/retry.js         Timeouts, backoff, time budget
  realtime/            Tickets, rooms, saving
  services/            Gemini, prompts, Cloudinary
```

### Real-time editing

- Each open document is a room on the server holding the authoritative Yjs copy. Yjs is a CRDT, so
  simultaneous and offline edits merge without conflicts.
- **Tickets.** The session lives in an httpOnly cookie on the web app's origin, which a WebSocket to
  another host cannot use. The browser asks the REST API for a ticket, then connects with it. A
  ticket names one user and one document, works once, and expires after 30 seconds. Access is
  checked again when it is used.
- Viewers' edits are ignored by the server, not only hidden in the interface. Names on cursors come
  from the ticket, so they cannot be faked. Changing someone's role reconnects them with the new one.
- Documents are saved after 1.5 seconds without typing, and at least every 8 seconds.

### Drawings

The **Draw** button adds a drawing to the page, with a pencil, marker, eraser and shapes. Strokes are
a shared list in the same Yjs document, one entry each, so several people can draw at once. Others see
a stroke while it is being drawn. Undo inside a drawing only affects your own strokes. A drawing
pasted into a different document arrives empty, because its strokes stay with the original.

### Version history

A version is kept after a minute without typing, every 10 minutes during long sessions, and when the
last person leaves. The newest 100 are kept, plus every version someone named. Restoring does not
rewind the document, because merging an older state into a CRDT changes nothing. The server replaces
the content with copies from that version as one new edit, so it reaches everyone who has the document
open. It first keeps the current text as a version, so a restore can be undone too.

### Sharing one document

A document's creator, and workspace admins, can share it with someone outside the workspace as a
viewer or editor. That person sees nothing else in the workspace, and cannot move, archive, delete or
re-share the document. Changing or removing a share takes effect at once, even while they have it open.

### Folders

- **Cycle-safe moves.** A move walks up from the destination and is rejected if it meets the folder
  being moved. That alone is not enough: two people moving A into B and B into A at once would both
  pass. So every structural change also updates a version number on the workspace inside its
  transaction. The two moves conflict, and the second one checks again.
- **Archive and restore.** Archiving a folder marks everything active inside it with that folder's
  ID. Restoring brings back exactly those items, so a document you had archived earlier stays
  archived. If the old parent folder is gone, the item returns to the top level.

### Roles

| | Viewer | Editor | Admin | Owner |
| --- | --- | --- | --- | --- |
| Read | ✓ | ✓ | ✓ | ✓ |
| Write, move, archive, restore, use AI | | ✓ | ✓ | ✓ |
| Delete for good, manage editors and viewers | | | ✓ | ✓ |
| Manage admins, delete the workspace | | | | ✓ |

### AI

Each Gemini attempt has a 15 second limit. Timeouts, dropped connections, rate limits and server
errors get up to three attempts with growing random delays, within 45 seconds overall. Invalid
keys and blocked requests fail at once. Answers appear in a side panel, and nothing enters the
shared document until someone inserts it.

### Images

Multer keeps the upload in memory, so nothing touches the disk. The server identifies the image from
its first bytes, allows up to 5 MB, and streams it to Cloudinary. For analysis it fetches a resized
copy and sends that to Gemini.

## Deploy it

1. **Database:** create a MongoDB Atlas cluster. A standalone MongoDB will not work, because
   transactions need a replica set.
2. **Server:** use a host that runs a long-lived Node process, such as Render, Railway or Fly.
   Serverless functions cannot hold WebSockets open. Start it with `npm run start -w server`, and set
   `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET` and the keys above.
3. **Web app:** deploy `web/` to Vercel or any Node host. Set these before building:
   `API_ORIGIN=https://your-server` and `NEXT_PUBLIC_WS_URL=wss://your-server/collab`.

## Known limits

- Run one server instance. Rooms and tickets are in memory, so scaling out needs a shared layer such
  as Redis.
- Offline edits live in the open tab until it reconnects. Closing the tab first loses them, and the
  browser warns about that.
- People need an account before you can add them. There are no invitation or password reset emails.
