import { Document, Folder, Image, Workspace } from '../models/index.js';
import { conflict, forbidden, notFound } from './errors.js';

const RANK = { viewer: 1, editor: 2, admin: 3, owner: 4 };
export const hasRole = (role, minimum) => (RANK[role] ?? 0) >= RANK[minimum];

export async function workspaceFor(userId, workspaceId, minimum = 'viewer', what = 'Workspace') {
  const workspace = await Workspace.findOne({ _id: workspaceId, 'members.user': userId }).lean();
  if (!workspace) throw notFound(what);
  const { role } = workspace.members.find((member) => String(member.user) === String(userId));
  if (!hasRole(role, minimum)) throw forbidden();
  return { workspace, role };
}

async function itemFor(Model, what, userId, itemId, minimum) {
  const item = await Model.findById(itemId).lean();
  if (!item) throw notFound(what);
  return { item, ...(await workspaceFor(userId, item.workspace, minimum, what)) };
}

export const folderFor = (...args) => itemFor(Folder, 'Folder', ...args);

/** For moving, archiving and deleting: being shared one document is not enough. */
export const ownDocumentFor = (...args) => itemFor(Document, 'Document', ...args);

const shareOf = (document, userId) =>
  document.shares?.find((share) => String(share.user) === String(userId))?.role;

/** Access through the workspace or a direct share, whichever allows more. */
export async function documentFor(userId, documentId, minimum = 'viewer') {
  const item = await Document.findById(documentId).lean();
  if (!item) throw notFound('Document');
  const workspace = await Workspace.findOne({ _id: item.workspace, 'members.user': userId }).lean();
  const memberRole = workspace?.members.find((member) => String(member.user) === String(userId)).role;
  const role = [memberRole, shareOf(item, userId)].reduce((best, next) =>
    (RANK[next] ?? 0) > (RANK[best] ?? 0) ? next : best,
  );
  if (!role) throw notFound('Document');
  if (!hasRole(role, minimum)) throw forbidden();
  const isCreator = String(item.createdBy) === String(userId);
  const canShare = hasRole(memberRole, 'admin') || (hasRole(memberRole, 'editor') && isCreator);
  return { item, role, memberRole, canShare };
}

export async function activeDocumentFor(...args) {
  const found = await documentFor(...args);
  if (found.item.archivedAt) throw conflict('This document is archived. Restore it first.', 'ARCHIVED');
  return found;
}

export async function imageFor(userId, imageId, minimum) {
  const image = await Image.findById(imageId).lean();
  if (!image) throw notFound('Image');
  const shared = await Document.exists({
    workspace: image.workspace,
    archivedAt: null,
    shares: { $elemMatch: { user: userId, role: 'editor' } },
    $or: [{ _id: image.document }, { imageRefs: image._id }],
  });
  if (!shared) await workspaceFor(userId, image.workspace, minimum, 'Image');
  return { item: image };
}
