const env = process.env;
const isProduction = env.NODE_ENV === 'production';

function int(name, fallback) {
  if (!env[name]) return fallback;
  const value = Number(env[name]);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a whole number, got "${env[name]}"`);
  }
  return value;
}

function jwtSecret() {
  if (env.JWT_SECRET?.length >= 32) return env.JWT_SECRET;
  throw new Error(
    'JWT_SECRET is missing or shorter than 32 characters. Run "npm run setup" to generate server/.env.',
  );
}

export const config = {
  isProduction,
  port: int('PORT', 4000),
  mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27018/intellinote?replicaSet=rs0',
  jwtSecret: jwtSecret(),
  sessionDays: 7,
  cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : isProduction,
  trustProxy: env.TRUST_PROXY || 'loopback, linklocal, uniquelocal',
  ticketTtlMs: int('WS_TICKET_TTL_MS', 30_000),
  save: {
    debounceMs: int('SAVE_DEBOUNCE_MS', 1_500),
    maxWaitMs: int('SAVE_MAX_WAIT_MS', 8_000),
  },
  versions: {
    idleMs: int('VERSION_IDLE_MS', 60_000),
    intervalMs: int('VERSION_INTERVAL_MS', 10 * 60_000),
    keep: int('VERSION_KEEP', 100),
  },
  gemini: {
    apiKey: env.GEMINI_API_KEY || '',
    model: env.GEMINI_MODEL || 'gemini-3.7-flash',
    fallbackModel: env.GEMINI_FALLBACK_MODEL ?? 'gemini-3.5-flash-lite',
    baseUrl: env.GEMINI_BASE_URL || undefined,
    timeoutMs: int('GEMINI_TIMEOUT_MS', 15_000),
    // Hard ceiling across every attempt, so a request never outlives the web proxy.
    budgetMs: int('GEMINI_BUDGET_MS', 45_000),
    attempts: int('GEMINI_ATTEMPTS', 3),
    retryBaseMs: int('GEMINI_RETRY_BASE_MS', 500),
  },
  cloudinary: {
    cloudName: env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: env.CLOUDINARY_API_KEY || '',
    apiSecret: env.CLOUDINARY_API_SECRET || '',
  },
  maxImageBytes: 5 * 1024 * 1024,
};

export const features = {
  ai: Boolean(config.gemini.apiKey),
  images: Boolean(
    config.cloudinary.cloudName && config.cloudinary.apiKey && config.cloudinary.apiSecret,
  ),
};
