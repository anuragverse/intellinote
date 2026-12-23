import { Router } from 'express';
import { Document, User, Workspace } from '../models/index.js';
import { publicUser } from '../lib/auth.js';
import { activeDocumentFor, documentFor, hasRole } from '../lib/access.js';
import { conflict, forbidden, HttpError, notFound } from '../lib/errors.js';
import { id, z } from '../lib/validate.js';
import { dropFromDocument } from '../realtime/rooms.js';

export const sharesRouter = Router({ mergeParams: true });

const role = z.enum(['editor', 'viewer'], 'Choose editor or viewer.');

async function shareable(req) {
  const { item, canShare } = await activeDocumentFor(req.user._id, id(req));
  if (!canShare) throw forbidden('Only the document’s creator and workspace admins can share it.');
  return item;
}

sharesRouter.get('/', async (req, res) => {
  const document = await shareable(req);
  const shares = document.shares ?? [];
  const users = await User.find({ _id: { $in: shares.map((share) => share.user) } }).lean();
  const roles = new Map(shares.map((share) => [String(share.user), share.role]));
  res.json({ people: users.map((user) => ({ ...publicUser(user), role: roles.get(String(user._id)) })) });
});

sharesRouter.post('/', async (req, res) => {
  const body = z
    .object({ email: z.string('Enter an email.').trim().toLowerCase().pipe(z.email('Enter a valid email.')), role })
    .parse(req.body);
  const document = await shareable(req);
  const user = await User.findOne({ email: body.email }).lean();
  if (!user) {
    throw new HttpError(404, 'NO_ACCOUNT', 'No Intellinote account uses this email. Ask them to sign up first.');
  }
  const workspace = await Workspace.findById(document.workspace).lean();
  const member = workspace.members.find((entry) => entry.user.equals(user._id));
  if (member && hasRole(member.role, body.role)) {
    throw conflict(`${user.name} can already open this through the workspace.`, 'ALREADY_MEMBER');
  }
  const added = await Document.updateOne(
    { _id: document._id, 'shares.user': { $ne: user._id } },
    { $push: { shares: { user: user._id, role: body.role } } },
  );
  if (!added.matchedCount) throw conflict(`This is already shared with ${user.name}.`, 'ALREADY_SHARED');
  dropFromDocument(document._id, user._id);
  res.status(201).json({ person: { ...publicUser(user), role: body.role } });
});

sharesRouter.patch('/:userId', async (req, res) => {
  const body = z.object({ role }).parse(req.body);
  const document = await shareable(req);
  const userId = id(req, 'userId');
  const changed = await Document.updateOne(
    { _id: document._id, 'shares.user': userId },
    { $set: { 'shares.$.role': body.role } },
  );
  if (!changed.matchedCount) throw notFound('Person');
  dropFromDocument(document._id, userId);
  res.status(204).end();
});

sharesRouter.delete('/:userId', async (req, res) => {
  const userId = id(req, 'userId');
  const isSelf = userId === String(req.user._id);
  const document = isSelf ? (await documentFor(req.user._id, id(req))).item : await shareable(req);
  await Document.updateOne({ _id: document._id }, { $pull: { shares: { user: userId } } });
  dropFromDocument(document._id, userId);
  res.status(204).end();
});

export async function listShared(req, res) {
  const documents = await Document.find({ 'shares.user': req.user._id, archivedAt: null })
    .sort({ editedAt: -1 })
    .populate('workspace', 'name members')
    .lean();
  res.json({
    documents: documents
      .filter(({ workspace }) => !workspace.members.some((member) => member.user.equals(req.user._id)))
      .map((document) => ({
        id: String(document._id),
        title: document.title,
        editedAt: document.editedAt,
        workspaceName: document.workspace.name,
      })),
  });
}
