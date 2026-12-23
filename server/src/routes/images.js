import { Router } from 'express';
import { Document } from '../models/index.js';
import { imageFor } from '../lib/access.js';
import { id, z } from '../lib/validate.js';
import { generate } from '../services/gemini.js';
import { fetchForAnalysis } from '../services/images.js';
import { IMAGE_ACTIONS, imagePrompt } from '../services/prompts.js';
import { aiLimiter, clientSignal } from './documents.js';

export const imagesRouter = Router();

imagesRouter.post('/:id/analyze', aiLimiter, async (req, res) => {
  const body = z
    .object({
      action: z.enum(Object.keys(IMAGE_ACTIONS), 'Choose what to do with the image.'),
      question: z.string().max(1_000, 'Use up to 1,000 characters.').default(''),
    })
    .parse(req.body);
  const { item: image } = await imageFor(req.user._id, id(req), 'editor');
  const signal = clientSignal(res);
  const [document, data] = await Promise.all([
    Document.findById(image.document, 'title').lean(),
    fetchForAnalysis(image, signal),
  ]);
  const text = await generate({ ...imagePrompt({ ...body, title: document?.title, ...data }), signal });
  res.json({ text });
});
