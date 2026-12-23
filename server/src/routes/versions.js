import { Router } from 'express';
import { Version } from '../models/index.js';
import { activeDocumentFor } from '../lib/access.js';
import { notFound } from '../lib/errors.js';
import { id, z } from '../lib/validate.js';
import { bufferOf, restoreVersion, saveNamedVersion } from '../realtime/rooms.js';

export const versionsRouter = Router({ mergeParams: true });

const documentId = async (req) => (await activeDocumentFor(req.user._id, id(req), 'editor')).item._id;

async function storedState(req) {
  const version = await Version.findOne({ _id: id(req, 'versionId'), document: await documentId(req) })
    .select('+state')
    .lean();
  if (!version) throw notFound('Version');
  return bufferOf(version.state);
}

versionsRouter.get('/', async (req, res) => {
  const versions = await Version.find({ document: await documentId(req) })
    .sort({ createdAt: -1 })
    .limit(300)
    .populate('editors', 'name')
    .lean();
  res.json({
    versions: versions.map((version) => ({
      id: String(version._id),
      kind: version.kind,
      name: version.name,
      words: version.words,
      createdAt: version.createdAt,
      editors: version.editors.map((editor) => editor.name),
    })),
  });
});

versionsRouter.post('/', async (req, res) => {
  const { name } = z
    .object({ name: z.string('Enter a name.').trim().min(1, 'Enter a name.').max(80, 'Use up to 80 characters.') })
    .parse(req.body);
  await saveNamedVersion(await documentId(req), name);
  res.status(201).json({});
});

versionsRouter.get('/:versionId', async (req, res) => {
  res.json({ state: (await storedState(req)).toString('base64') });
});

versionsRouter.post('/:versionId/restore', async (req, res) => {
  await restoreVersion(id(req), await storedState(req), String(req.user._id));
  res.status(204).end();
});
