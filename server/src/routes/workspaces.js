import { Router } from 'express';
import { Document, Folder, User, Workspace } from '../models/index.js';
import { publicUser } from '../lib/auth.js';
import { hasRole, workspaceFor } from '../lib/access.js';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../lib/errors.js';
import { createDocument, createFolder, deleteWorkspace } from '../lib/tree.js';
import { id, parentId, z } from '../lib/validate.js';
import { destroyImages } from '../services/images.js';
import { closeDocuments, dropMember } from '../realtime/rooms.js';
import { documentView, folderView } from './views.js';

const nameBody = z.object({
  name: z.string('Enter a name.').trim().min(1, 'Enter a name.').max(80, 'Use up to 80 characters.'),
});
const role = z.enum(['admin', 'editor', 'viewer'], 'Choose admin, editor or viewer.');
const invite = z.object({
  email: z.string('Enter an email.').trim().toLowerCase().pipe(z.email('Enter a valid email.')),
  role,
});

export const workspacesRouter = Router();

workspacesRouter.get('/', async (req, res) => {
  const workspaces = await Workspace.find({ 'members.user': req.user._id }).sort({ createdAt: 1 }).lean();
  res.json({
    workspaces: workspaces.map((workspace) => ({
      id: String(workspace._id),
      name: workspace.name,
      role: workspace.members.find((member) => member.user.equals(req.user._id)).role,
      memberCount: workspace.members.length,
    })),
  });
});

workspacesRouter.post('/', async (req, res) => {
  const { name } = nameBody.parse(req.body);
  const workspace = await Workspace.create({ name, members: [{ user: req.user._id, role: 'owner' }] });
  res.status(201).json({ workspace: { id: String(workspace._id), name, role: 'owner', memberCount: 1 } });
});

workspacesRouter.patch('/:id', async (req, res) => {
  const { name } = nameBody.parse(req.body);
  const { workspace } = await workspaceFor(req.user._id, id(req), 'admin');
  await Workspace.updateOne({ _id: workspace._id }, { name });
  res.status(204).end();
});

workspacesRouter.delete('/:id', async (req, res) => {
  const { workspace } = await workspaceFor(req.user._id, id(req), 'owner');
  const { documentIds, publicIds } = await deleteWorkspace(workspace._id);
  closeDocuments(documentIds);
  res.status(204).end();
  await destroyImages(publicIds);
});

workspacesRouter.get('/:id/tree', async (req, res) => {
  const { workspace } = await workspaceFor(req.user._id, id(req));
  const active = { workspace: workspace._id, archivedAt: null };
  const [folders, documents] = await Promise.all([
    Folder.find(active).sort({ name: 1 }).collation({ locale: 'en', numericOrdering: true }).lean(),
    Document.find(active).sort({ createdAt: 1 }).populate('editedBy', 'name').lean(),
  ]);
  res.json({ folders: folders.map(folderView), documents: documents.map(documentView) });
});

workspacesRouter.get('/:id/archive', async (req, res) => {
  const { workspace } = await workspaceFor(req.user._id, id(req));
  const roots = {
    workspace: workspace._id,
    archivedAt: { $ne: null },
    $expr: { $eq: ['$archiveRoot', '$_id'] },
  };
  const [folders, documents] = await Promise.all([
    Folder.find(roots).lean(),
    Document.find(roots).lean(),
  ]);
  const counts = await Document.aggregate([
    { $match: { archiveRoot: { $in: folders.map((folder) => folder._id) } } },
    { $group: { _id: '$archiveRoot', count: { $sum: 1 } } },
  ]);
  const countOf = new Map(counts.map(({ _id, count }) => [String(_id), count]));
  const items = [
    ...folders.map((folder) => ({
      type: 'folder',
      id: String(folder._id),
      title: folder.name,
      archivedAt: folder.archivedAt,
      documentCount: countOf.get(String(folder._id)) ?? 0,
    })),
    ...documents.map((document) => ({
      type: 'document',
      id: String(document._id),
      title: document.title,
      archivedAt: document.archivedAt,
    })),
  ].sort((a, b) => b.archivedAt - a.archivedAt);
  res.json({ items });
});

workspacesRouter.get('/:id/search', async (req, res) => {
  const { workspace } = await workspaceFor(req.user._id, id(req));
  const query = z.string().trim().max(100).catch('').parse(req.query.q);
  if (!query) return res.json({ results: [] });

  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const documents = await Document.find({
    workspace: workspace._id,
    archivedAt: null,
    $or: [{ title: pattern }, { text: pattern }],
  })
    .select('title +text')
    .sort({ editedAt: -1 })
    .limit(20)
    .lean();
  res.json({
    results: documents.map((document) => {
      const at = document.text?.search(pattern) ?? -1;
      const start = Math.max(0, at - 30);
      return {
        id: String(document._id),
        title: document.title,
        snippet:
          at === -1 ? '' : `${start ? '…' : ''}${document.text.slice(start, at + 90).replace(/\s+/g, ' ')}`,
      };
    }),
  });
});

workspacesRouter.post('/:id/folders', async (req, res) => {
  const { workspace } = await workspaceFor(req.user._id, id(req), 'editor');
  const body = z
    .object({
      name: z.string('Enter a name.').trim().min(1, 'Enter a name.').max(120, 'Use up to 120 characters.'),
      parentId: parentId.default(null),
    })
    .parse(req.body);
  const folder = await createFolder({ workspaceId: workspace._id, userId: req.user._id, ...body });
  res.status(201).json({ folder: folderView(folder) });
});

workspacesRouter.post('/:id/documents', async (req, res) => {
  const { workspace } = await workspaceFor(req.user._id, id(req), 'editor');
  const body = z
    .object({
      title: z.string().trim().max(200, 'Use up to 200 characters.').default(''),
      folderId: parentId.default(null),
    })
    .parse(req.body ?? {});
  const document = await createDocument({ workspaceId: workspace._id, userId: req.user._id, ...body });
  res.status(201).json({ document: documentView(document) });
});

workspacesRouter.get('/:id/members', async (req, res) => {
  const { workspace } = await workspaceFor(req.user._id, id(req));
  const users = await User.find({ _id: { $in: workspace.members.map((member) => member.user) } }).lean();
  const byId = new Map(users.map((user) => [String(user._id), user]));
  res.json({
    members: workspace.members
      .filter((member) => byId.has(String(member.user)))
      .map((member) => ({ ...publicUser(byId.get(String(member.user))), role: member.role })),
  });
});

workspacesRouter.post('/:id/members', async (req, res) => {
  const body = invite.parse(req.body);
  const { workspace, role: myRole } = await workspaceFor(req.user._id, id(req), 'admin');
  if (body.role === 'admin' && myRole !== 'owner') throw forbidden('Only the owner can add admins.');

  const user = await User.findOne({ email: body.email }).lean();
  if (!user) {
    throw new HttpError(404, 'NO_ACCOUNT', 'No Intellinote account uses this email. Ask them to sign up first.');
  }
  // The filter makes "add once" hold even if two admins invite the same person together.
  const added = await Workspace.updateOne(
    { _id: workspace._id, 'members.user': { $ne: user._id } },
    { $push: { members: { user: user._id, role: body.role } } },
  );
  if (!added.matchedCount) throw conflict(`${user.name} is already a member.`, 'ALREADY_MEMBER');
  res.status(201).json({ member: { ...publicUser(user), role: body.role } });
});

async function manageableMember(req) {
  const { workspace, role: myRole } = await workspaceFor(req.user._id, id(req));
  const userId = id(req, 'userId');
  const member = workspace.members.find((entry) => String(entry.user) === userId);
  if (!member) throw notFound('Member');
  const isSelf = String(req.user._id) === userId;
  return { workspace, member, myRole, userId, isSelf };
}

workspacesRouter.patch('/:id/members/:userId', async (req, res) => {
  const body = z.object({ role }).parse(req.body);
  const { workspace, member, myRole, userId, isSelf } = await manageableMember(req);
  if (!hasRole(myRole, 'admin')) throw forbidden();
  if (member.role === 'owner') throw badRequest('The owner’s role cannot be changed.');
  if (isSelf) throw badRequest('Ask the owner to change your role.');
  if (myRole !== 'owner' && (member.role === 'admin' || body.role === 'admin')) {
    throw forbidden('Only the owner can manage admins.');
  }
  await Workspace.updateOne(
    { _id: workspace._id, 'members.user': userId },
    { $set: { 'members.$.role': body.role } },
  );
  dropMember(workspace._id, userId);
  res.status(204).end();
});

workspacesRouter.delete('/:id/members/:userId', async (req, res) => {
  const { workspace, member, myRole, userId, isSelf } = await manageableMember(req);
  if (member.role === 'owner') throw badRequest('The owner cannot leave. Delete the workspace instead.');
  if (!isSelf) {
    if (!hasRole(myRole, 'admin')) throw forbidden();
    if (member.role === 'admin' && myRole !== 'owner') throw forbidden('Only the owner can manage admins.');
  }
  await Workspace.updateOne({ _id: workspace._id }, { $pull: { members: { user: userId } } });
  dropMember(workspace._id, userId);
  res.status(204).end();
});
