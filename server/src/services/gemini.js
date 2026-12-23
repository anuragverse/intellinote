import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { config, features } from '../config.js';
import { HttpError } from '../lib/errors.js';
import { TimeoutError, withRetry } from '../lib/retry.js';

const client = features.ai
  ? new GoogleGenAI({
      apiKey: config.gemini.apiKey,
      httpOptions: {
        baseUrl: config.gemini.baseUrl,
        // withRetry owns retries, so the SDK must not add its own on top.
        retryOptions: { attempts: 1 },
      },
    })
  : null;

const TRANSIENT_STATUS = new Set([408, 429, 500, 502, 503, 504]);

function isTransientGeminiError(error) {
  if (TRANSIENT_STATUS.has(error.status)) return true;
  return error instanceof TypeError || /fetch failed|ECONNRESET|ETIMEDOUT/.test(error.message);
}

function geminiRetryDelay(error) {
  const match = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(error.message ?? '');
  return match ? Number(match[1]) * 1000 : null;
}

function toHttpError(error) {
  if (error instanceof HttpError) return error;
  if (error instanceof TimeoutError) {
    return new HttpError(504, 'AI_TIMEOUT', 'The AI took too long to answer. Try again.');
  }
  if (error.status === 429) {
    return new HttpError(429, 'AI_QUOTA', 'The Gemini quota is used up for now. Try again later.');
  }
  if ([400, 401, 403, 404].includes(error.status)) {
    console.error('Gemini rejected the request:', error.message);
    return new HttpError(
      502,
      'AI_REJECTED',
      'Gemini rejected the request. Check GEMINI_API_KEY and GEMINI_MODEL on the server.',
    );
  }
  if (error.status === 503) {
    return new HttpError(503, 'AI_BUSY', 'Google’s AI is overloaded right now. Try again in a few minutes.');
  }
  console.error('Gemini request failed:', error);
  return new HttpError(503, 'AI_UNAVAILABLE', 'The AI is unavailable right now. Try again.');
}

function readText(response) {
  const text = response.text?.trim();
  if (text) return text;
  const reason = response.promptFeedback?.blockReason ?? response.candidates?.[0]?.finishReason;
  if (reason && !['STOP', 'MAX_TOKENS'].includes(reason)) {
    throw new HttpError(422, 'AI_BLOCKED', 'Gemini declined to answer this request.');
  }
  throw new HttpError(502, 'AI_EMPTY', 'The AI returned an empty answer. Try again.');
}

export async function generate({ system, parts, signal }) {
  if (!client) {
    throw new HttpError(
      503,
      'AI_NOT_CONFIGURED',
      'AI is off. Add GEMINI_API_KEY to server/.env and restart the server.',
    );
  }
  const { model: mainModel, fallbackModel, attempts, timeoutMs, budgetMs, retryBaseMs } = config.gemini;
  try {
    const response = await withRetry(
      (attemptSignal, attempt) => {
        const model = attempt === 1 ? mainModel : fallbackModel || mainModel;
        return client.models.generateContent({
          model,
          contents: [{ role: 'user', parts }],
          config: {
            systemInstruction: system,
            maxOutputTokens: 8192,
            abortSignal: attemptSignal,
            ...(model.startsWith('gemini-3') && {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            }),
          },
        });
      },
      {
        attempts,
        timeoutMs,
        budgetMs,
        baseMs: retryBaseMs,
        signal,
        isTransient: isTransientGeminiError,
        retryAfterMs: geminiRetryDelay,
        onRetry: (error, attempt, delay) =>
          console.warn(
            `Gemini attempt ${attempt} failed (${error.status ?? error.name}), retrying in ${Math.round(delay)} ms`,
          ),
      },
    );
    return readText(response);
  } catch (error) {
    if (signal?.aborted) throw error;
    throw toHttpError(error);
  }
}
