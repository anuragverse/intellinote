import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { User, Workspace } from '../models/index.js';
import { endSession, publicUser, requireUser, startSession } from '../lib/auth.js';
import { conflict, unauthorized } from '../lib/errors.js';
import { z } from '../lib/validate.js';

const COLORS = ['#C2255C', '#0B7285', '#5F3DC4', '#2B8A3E', '#D9480F', '#1864AB', '#862E9C', '#7A5B00'];
const DUMMY_HASH = bcrypt.hashSync('no such user', 11);

const email = z.string('Enter your email.').trim().toLowerCase().pipe(z.email('Enter a valid email.'));
const credentials = z.object({ email, password: z.string('Enter your password.') });
const registration = z.object({
  name: z.string('Enter your name.').trim().min(1, 'Enter your name.').max(60, 'Use up to 60 characters for your name.'),
  email,
  password: z
    .string('Enter a password.')
    .min(8, 'Use at least 8 characters for your password.')
    // bcrypt ignores everything after 72 bytes.
    .refine((value) => Buffer.byteLength(value) <= 72, 'Use a shorter password (72 bytes at most).'),
});

const limiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again in 15 minutes.' } },
});

export const authRouter = Router();

authRouter.post('/register', limiter, async (req, res) => {
  const { name, email, password } = registration.parse(req.body);
  const passwordHash = await bcrypt.hash(password, 11);
  const color = COLORS[(await User.estimatedDocumentCount()) % COLORS.length];

  let user;
  try {
    user = await User.create({ name, email, passwordHash, color });
  } catch (error) {
    if (error.code === 11000) throw conflict('An account with this email already exists.', 'EMAIL_TAKEN');
    throw error;
  }
  await Workspace.create({
    name: `${name.split(' ')[0]}'s workspace`,
    members: [{ user: user._id, role: 'owner' }],
  });
  startSession(res, user);
  res.status(201).json({ user: publicUser(user) });
});

authRouter.post('/login', limiter, async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  const user = await User.findOne({ email }).select('+passwordHash');
  // Always compare, so response time does not reveal whether the account exists.
  const matches = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !matches) throw unauthorized('That email and password do not match.');
  startSession(res, user);
  res.json({ user: publicUser(user) });
});

authRouter.post('/logout', (req, res) => {
  endSession(res);
  res.status(204).end();
});

authRouter.get('/me', requireUser, (req, res) => res.json({ user: publicUser(req.user) }));
