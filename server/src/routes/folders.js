import { Router } from 'express';
import { Folder } from '../models/index.js';
import { folderFor } from '../lib/access.js';
import { archiveFolder, deleteFolder, moveFolder, restoreFolder } from '../lib/tree.js';
import { id, parentId, z } from '../lib/validate.js';
import { closeDocuments } from '../realtime/rooms.js';
import { destroyImages } from '../services/images.js';

export const foldersRouter = Router();

async function target(req, minimum = 'editor') {
  const { item } = await folderFor(req.user._id, id(req), minimum);
  return { folderId: item._id, workspaceId: item.workspace };
}

foldersRouter.patch('/:id', async (req, res) => {
  const { name } = z
    .object({ name: z.string('Enter a name.').trim().min(1, 'Enter a name.').max(120, 'Use up to 120 characters.') })
    .parse(req.body);
  const { folderId } = await target(req);
  await Folder.updateOne({ _id: folderId }, { name });
  res.status(204).end();
});

foldersRouter.post('/:id/move', async (req, res) => {
  const body = z.object({ parentId }).parse(req.body);
  await moveFolder({ ...(await target(req)), ...body });
  res.status(204).end();
});

foldersRouter.post('/:id/archive', async (req, res) => {
  const documentIds = await archiveFolder(await target(req));
  closeDocuments(documentIds);
  res.json({ archivedDocuments: documentIds.length });
});

foldersRouter.post('/:id/restore', async (req, res) => {
  await restoreFolder(await target(req));
  res.status(204).end();
});

foldersRouter.delete('/:id', async (req, res) => {
  const { publicIds } = await deleteFolder(await target(req, 'admin'));
  res.status(204).end();
  await destroyImages(publicIds);
});
