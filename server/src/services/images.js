import { v2 as cloudinary } from 'cloudinary';
import { config, features } from '../config.js';
import { badRequest, HttpError } from '../lib/errors.js';
import { withRetry } from '../lib/retry.js';

if (features.images) {
  const { cloudName, apiKey, apiSecret } = config.cloudinary;
  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });
}

function requireCloudinary() {
  if (features.images) return;
  throw new HttpError(
    503,
    'IMAGES_NOT_CONFIGURED',
    'Image uploads are off. Add the CLOUDINARY_ settings to server/.env and restart the server.',
  );
}

function sniffImage(buffer) {
  const ascii = (start, end) => buffer.toString('latin1', start, end);
  if (buffer.length < 12) return null;
  if (buffer.readUInt32BE(0) === 0x89504e47 && buffer.readUInt32BE(4) === 0x0d0a1a0a) return 'image/png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function assertImage(file) {
  if (!file) throw badRequest('Choose an image to upload.', 'INVALID_UPLOAD');
  if (!sniffImage(file.buffer)) {
    throw new HttpError(415, 'UNSUPPORTED_IMAGE', 'Use a PNG, JPEG, GIF or WebP image.');
  }
}

const isTransientUploadError = (error) => !error.http_code || error.http_code >= 500;

export async function uploadImage(buffer, workspaceId) {
  requireCloudinary();
  try {
    return await withRetry(
      () =>
        new Promise((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            {
              folder: `intellinote/${workspaceId}`,
              resource_type: 'image',
              allowed_formats: ['png', 'jpg', 'gif', 'webp'],
            },
            (error, result) => (error ? reject(error) : resolve(result)),
          );
          stream.on('error', reject);
          stream.end(buffer);
        }),
      { attempts: 2, timeoutMs: 20_000, budgetMs: 45_000, isTransient: isTransientUploadError },
    );
  } catch (error) {
    console.error('Cloudinary upload failed:', error.message ?? error);
    if (error.http_code === 400) {
      throw new HttpError(415, 'UNSUPPORTED_IMAGE', 'Cloudinary could not read that image.');
    }
    if ([401, 403].includes(error.http_code)) {
      throw new HttpError(
        502,
        'UPLOAD_REJECTED',
        'Cloudinary refused the upload. Check that the API key in server/.env is correct and allowed to upload.',
      );
    }
    throw new HttpError(502, 'UPLOAD_FAILED', 'The image could not be uploaded. Try again.');
  }
}

export async function fetchForAnalysis(image, signal) {
  const url = image.url.replace('/upload/', '/upload/c_limit,w_1600,h_1600/f_jpg/');
  try {
    return await withRetry(
      async (attemptSignal) => {
        const response = await fetch(url, { signal: attemptSignal });
        if (!response.ok) {
          throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
        }
        const buffer = Buffer.from(await response.arrayBuffer());
        const mimeType = sniffImage(buffer);
        if (!mimeType) throw Object.assign(new Error('Not an image'), { status: 415 });
        return { mimeType, data: buffer.toString('base64') };
      },
      {
        attempts: 2,
        timeoutMs: 8_000,
        budgetMs: 12_000,
        signal,
        isTransient: (error) => !error.status || error.status >= 500,
      },
    );
  } catch (error) {
    if (signal?.aborted) throw error;
    console.error('Image fetch failed:', error.message);
    throw new HttpError(502, 'IMAGE_UNAVAILABLE', 'The stored image could not be loaded. Try again.');
  }
}

export async function destroyImages(publicIds) {
  if (!features.images) return;
  const results = await Promise.allSettled(
    publicIds.map((publicId) => cloudinary.uploader.destroy(publicId, { invalidate: true })),
  );
  const failed = results.filter((result) => result.status === 'rejected').length;
  if (failed) console.warn(`${failed} image(s) could not be deleted from Cloudinary`);
}
