import multer from 'multer';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (message, code = 'BAD_REQUEST') => new HttpError(400, code, message);
export const unauthorized = (message = 'Sign in to continue.') =>
  new HttpError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'Your role does not allow this.') =>
  new HttpError(403, 'FORBIDDEN', message);
export const notFound = (what = 'Page') => new HttpError(404, 'NOT_FOUND', `${what} not found.`);
export const conflict = (message, code = 'CONFLICT') => new HttpError(409, code, message);

function normalise(error) {
  if (error instanceof HttpError) return error;
  if (error instanceof ZodError) return badRequest(error.issues[0].message, 'INVALID_INPUT');
  if (error instanceof multer.MulterError) {
    return error.code === 'LIMIT_FILE_SIZE'
      ? new HttpError(413, 'IMAGE_TOO_LARGE', 'Images can be up to 5 MB.')
      : badRequest('Send one image in the "image" field.', 'INVALID_UPLOAD');
  }
  if (error.expose && error.status) return new HttpError(error.status, 'BAD_REQUEST', error.message);
  return null;
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  const known = normalise(error);
  if (!known) console.error(`${req.method} ${req.path}`, error);
  const { status, code, message } =
    known ?? new HttpError(500, 'INTERNAL', 'Something went wrong on the server. Try again.');
  res.status(status).json({ error: { code, message } });
}
