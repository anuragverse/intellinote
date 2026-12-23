import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { config } from '../config.js';
import { Document, Image } from '../models/index.js';
import { publicUser } from '../lib/auth.js';
import { activeDocumentFor, documentFor, ownDocumentFor } from '../lib/access.js';
import { archiveDocument, deleteDocument, moveDocument, restoreDocument } from '../lib/tree.js';
import { id, parentId, z } from '../lib/validate.js';
import { generate } from '../services/gemini.js';
import { assertImage, destroyImages, uploadImage } from '../services/images.js';
import { ACTIONS, textPrompt } from '../services/prompts.js';
import { sharesRouter } from './shares.js';
import { versionsRouter } from './versions.js';
import { closeDocuments, currentText, notifyDocument } from '../realtime/rooms.js';
import { issueTicket } from '../realtime/tickets.js';
import { documentView, imageView } from './views.js';

export const documentsRouter = Router();
documentsRouter.use('/:id/versions', versionsRouter);
documentsRouter.use('/:id/shares', sharesRouter);

const perUser = (limit, message) =>
  rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => String(req.user._id),
    message: { error: { code: 'RATE_LIMITED', message } },
  });
export const aiLimiter = perUser(20, 'That is a lot of AI requests. Wait a minute and try again.');
const uploadLimiter = perUser(30, 'That is a lot of uploads. Wait a minute and try again.');

export function clientSignal(res) {
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort(new Error('Client disconnected'));
  });
  return controller.signal;
}

const activeDocument = (req, minimum = 'editor') => activeDocumentFor(req.user._id, id(req), minimum);

async function target(req, minimum = 'editor') {
  const { item } = await ownDocumentFor(req.user._id, id(req), minimum);
  return { documentId: item._id, workspaceId: item.workspace };
}

documentsRouter.get('/:id', async (req, res) => {
  const { item, role, memberRole, canShare } = await documentFor(req.user._id, id(req));
  res.json({ document: documentView(item), role, canShare, isMember: Boolean(memberRole) });
});

documentsRouter.patch('/:id', async (req, res) => {
  const { title } = z
    .object({ title: z.string('Enter a title.').trim().max(200, 'Use up to 200 characters.') })
    .parse(req.body);
  const { item } = await activeDocument(req);
  await Document.updateOne({ _id: item._id }, { title, editedAt: new Date(), editedBy: req.user._id });
  notifyDocument(item._id, { type: 'title', title, by: String(req.user._id) });
  res.status(204).end();
});

documentsRouter.post('/:id/move', async (req, res) => {
  const body = z.object({ folderId: parentId }).parse(req.body);
  await moveDocument({ ...(await target(req)), ...body });
  res.status(204).end();
});

documentsRouter.post('/:id/archive', async (req, res) => {
  closeDocuments(await archiveDocument(await target(req)));
  res.status(204).end();
});

documentsRouter.post('/:id/restore', async (req, res) => {
  await restoreDocument(await target(req));
  res.status(204).end();
});

documentsRouter.delete('/:id', async (req, res) => {
  const { publicIds } = await deleteDocument(await target(req, 'admin'));
  res.status(204).end();
  await destroyImages(publicIds);
});

documentsRouter.post('/:id/ticket', async (req, res) => {
  const { item, role } = await activeDocument(req, 'viewer');
  const { id: userId, name, color } = publicUser(req.user);
  const ticket = issueTicket({ documentId: String(item._id), user: { id: userId, name, color } });
  res.set('Cache-Control', 'no-store').json({ ticket, role });
});

documentsRouter.post('/:id/ai', aiLimiter, async (req, res) => {
  const body = z
    .object({
      action: z.enum(Object.keys(ACTIONS), 'Choose an AI action.'),
      selection: z.string().max(20_000, 'Select less text and try again.').default(''),
      prompt: z.string().max(2_000, 'Use up to 2,000 characters.').default(''),
    })
    .parse(req.body);
  const { item } = await activeDocument(req);
  const signal = clientSignal(res);
  const text = await currentText(item._id);
  const result = await generate({ ...textPrompt({ ...body, title: item.title, text }), signal });
  res.json({ text: result });
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxImageBytes, files: 1, fields: 0 },
}).single('image');

documentsRouter.post(
  '/:id/images',
  uploadLimiter,
  // Check access before reading the file into memory.
  async (req, res, next) => {
    req.document = (await activeDocument(req)).item;
    next();
  },
  upload,
  async (req, res) => {
    assertImage(req.file);
    const { document } = req;
    const stored = await uploadImage(req.file.buffer, document.workspace);
    try {
      const image = await Image.create({
        workspace: document.workspace,
        document: document._id,
        uploadedBy: req.user._id,
        publicId: stored.public_id,
        url: stored.secure_url,
        width: stored.width,
        height: stored.height,
        bytes: stored.bytes,
        format: stored.format,
      });
      res.status(201).json({ image: imageView(image) });
    } catch (error) {
      await destroyImages([stored.public_id]);
      throw error;
    }
  },
);
