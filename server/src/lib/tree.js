import mongoose from 'mongoose';
import { Document, Folder, Image, Version, Workspace } from '../models/index.js';
import { conflict, notFound } from './errors.js';

const same = (a, b) => String(a) === String(b);

/**
 * Runs one structural change to a workspace's folder tree.
 *
 * Without the treeVersion write, two people could move A into B and B into A at the same
 * moment: each transaction would read a valid tree, and together they would commit a cycle.
 * Writing to the shared workspace document makes them conflict, so the loser retries and
 * runs its checks again against the winner's result.
 */
async function changeTree(workspaceId, change) {
  let result;
  await mongoose.connection.transaction(async (session) => {
    const workspace = await Workspace.updateOne(
      { _id: workspaceId },
      { $inc: { treeVersion: 1 } },
      { session, timestamps: false },
    );
    if (!workspace.matchedCount) throw notFound('Workspace');
    result = await change(session);
  });
  return result;
}

const activeFolders = (workspaceId, session) =>
  Folder.find({ workspace: workspaceId, archivedAt: null }, { parent: 1 }).session(session).lean();

async function requireActiveFolder(workspaceId, folderId, session) {
  if (folderId === null) return;
  const found = await Folder.exists({
    _id: folderId,
    workspace: workspaceId,
    archivedAt: null,
  }).session(session);
  if (!found) throw notFound('Destination folder');
}

async function usableParent(workspaceId, folderId, session) {
  if (!folderId) return null;
  const found = await Folder.exists({
    _id: folderId,
    workspace: workspaceId,
    archivedAt: null,
  }).session(session);
  return found ? folderId : null;
}

export function createFolder({ workspaceId, name, parentId, userId }) {
  return changeTree(workspaceId, async (session) => {
    await requireActiveFolder(workspaceId, parentId, session);
    const [folder] = await Folder.create(
      [{ workspace: workspaceId, name, parent: parentId, createdBy: userId }],
      { session },
    );
    return folder.toObject();
  });
}

export function createDocument({ workspaceId, title, folderId, userId }) {
  return changeTree(workspaceId, async (session) => {
    await requireActiveFolder(workspaceId, folderId, session);
    const [document] = await Document.create(
      [{ workspace: workspaceId, title, folder: folderId, createdBy: userId, editedBy: userId }],
      { session },
    );
    return document.toObject();
  });
}

export function moveFolder({ workspaceId, folderId, parentId }) {
  return changeTree(workspaceId, async (session) => {
    const folders = await activeFolders(workspaceId, session);
    const parentOf = new Map(folders.map((folder) => [String(folder._id), folder.parent]));
    if (!parentOf.has(String(folderId))) throw notFound('Folder');
    if (parentId !== null && !parentOf.has(String(parentId))) throw notFound('Destination folder');

    for (let cursor = parentId; cursor; cursor = parentOf.get(String(cursor))) {
      if (same(cursor, folderId)) {
        throw conflict('A folder cannot be moved inside itself.', 'FOLDER_CYCLE');
      }
    }
    await Folder.updateOne({ _id: folderId }, { parent: parentId }, { session });
  });
}

export function moveDocument({ workspaceId, documentId, folderId }) {
  return changeTree(workspaceId, async (session) => {
    await requireActiveFolder(workspaceId, folderId, session);
    const moved = await Document.updateOne(
      { _id: documentId, archivedAt: null },
      { folder: folderId },
      { session },
    );
    if (!moved.matchedCount) throw notFound('Document');
  });
}

export function archiveFolder({ workspaceId, folderId }) {
  return changeTree(workspaceId, async (session) => {
    const folders = await activeFolders(workspaceId, session);
    if (!folders.some((folder) => same(folder._id, folderId))) throw notFound('Folder');

    const childrenOf = Map.groupBy(folders, (folder) => String(folder.parent));
    const ids = [folderId];
    for (const id of ids) {
      for (const child of childrenOf.get(String(id)) ?? []) ids.push(child._id);
    }

    const mark = { archivedAt: new Date(), archiveRoot: folderId };
    const inside = { workspace: workspaceId, folder: { $in: ids }, archivedAt: null };
    const documents = await Document.find(inside, { _id: 1 }).session(session).lean();
    await Folder.updateMany({ _id: { $in: ids }, archivedAt: null }, mark, { session });
    await Document.updateMany(inside, mark, { session });
    return documents.map((document) => String(document._id));
  });
}

export function archiveDocument({ workspaceId, documentId }) {
  return changeTree(workspaceId, async (session) => {
    const archived = await Document.updateOne(
      { _id: documentId, archivedAt: null },
      { archivedAt: new Date(), archiveRoot: documentId },
      { session },
    );
    if (!archived.matchedCount) throw notFound('Document');
    return [String(documentId)];
  });
}

async function requireArchiveRoot(Model, what, itemId, session) {
  const item = await Model.findById(itemId).session(session).lean();
  if (!item) throw notFound(what);
  if (!item.archivedAt) throw conflict(`This ${what.toLowerCase()} is not archived.`, 'NOT_ARCHIVED');
  if (!same(item.archiveRoot, itemId)) {
    throw conflict(
      `This ${what.toLowerCase()} was archived with its parent folder. Restore that folder instead.`,
      'ARCHIVED_WITH_PARENT',
    );
  }
  return item;
}

const unmark = { archivedAt: null, archiveRoot: null };

export function restoreFolder({ workspaceId, folderId }) {
  return changeTree(workspaceId, async (session) => {
    const folder = await requireArchiveRoot(Folder, 'Folder', folderId, session);
    const parent = await usableParent(workspaceId, folder.parent, session);
    await Folder.updateMany({ archiveRoot: folderId }, unmark, { session });
    await Document.updateMany({ archiveRoot: folderId }, unmark, { session });
    await Folder.updateOne({ _id: folderId }, { parent }, { session });
  });
}

export function restoreDocument({ workspaceId, documentId }) {
  return changeTree(workspaceId, async (session) => {
    const document = await requireArchiveRoot(Document, 'Document', documentId, session);
    const folder = await usableParent(workspaceId, document.folder, session);
    await Document.updateOne({ _id: documentId }, { ...unmark, folder }, { session });
  });
}

/**
 * Deletes documents and returns the images nothing refers to any more. An image pasted into
 * a second document stays, because that document still lists it in imageRefs.
 */
async function removeDocuments(filter, session) {
  const documents = await Document.find(filter, { imageRefs: 1 }).session(session).lean();
  const ids = documents.map((document) => document._id);
  const versionImages = await Version.distinct('imageRefs', { document: { $in: ids } }).session(session);
  await Document.deleteMany({ _id: { $in: ids } }, { session });
  await Version.deleteMany({ document: { $in: ids } }, { session });

  const candidates = await Image.find({
    $or: [
      { document: { $in: ids } },
      { _id: { $in: [...versionImages, ...documents.flatMap((document) => document.imageRefs ?? [])] } },
    ],
  })
    .session(session)
    .lean();
  const refs = { imageRefs: { $in: candidates.map((image) => image._id) } };
  const stillUsed = new Set(
    [
      ...(await Document.distinct('imageRefs', refs).session(session)),
      ...(await Version.distinct('imageRefs', refs).session(session)),
    ].map(String),
  );
  const unused = candidates.filter((image) => !stillUsed.has(String(image._id)));
  await Image.deleteMany({ _id: { $in: unused.map((image) => image._id) } }, { session });
  return { documentIds: ids.map(String), publicIds: unused.map((image) => image.publicId) };
}

export function deleteFolder({ workspaceId, folderId }) {
  return changeTree(workspaceId, async (session) => {
    await requireArchiveRoot(Folder, 'Folder', folderId, session);
    const removed = await removeDocuments({ archiveRoot: folderId }, session);
    await Folder.deleteMany({ archiveRoot: folderId }, { session });
    return removed;
  });
}

export function deleteDocument({ workspaceId, documentId }) {
  return changeTree(workspaceId, async (session) => {
    await requireArchiveRoot(Document, 'Document', documentId, session);
    return removeDocuments({ _id: documentId }, session);
  });
}

export function deleteWorkspace(workspaceId) {
  return changeTree(workspaceId, async (session) => {
    const removed = await removeDocuments({ workspace: workspaceId }, session);
    await Folder.deleteMany({ workspace: workspaceId }, { session });
    await Workspace.deleteOne({ _id: workspaceId }, { session });
    return removed;
  });
}
