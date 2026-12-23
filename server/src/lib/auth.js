import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { User } from '../models/index.js';
import { unauthorized } from './errors.js';

const COOKIE = 'intellinote_session';
const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: config.cookieSecure,
  path: '/',
};

export function startSession(res, user) {
  const token = jwt.sign({}, config.jwtSecret, {
    subject: String(user._id),
    expiresIn: `${config.sessionDays}d`,
    algorithm: 'HS256',
  });
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge: config.sessionDays * 86_400_000 });
}

export const endSession = (res) => res.clearCookie(COOKIE, cookieOptions);

export async function requireUser(req, res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) throw unauthorized();

  let userId;
  try {
    userId = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }).sub;
  } catch {
    throw unauthorized('Your session has expired. Sign in again.');
  }

  req.user = await User.findById(userId).lean();
  if (!req.user) throw unauthorized();
  next();
}

export const publicUser = (user) => ({
  id: String(user._id),
  name: user.name,
  email: user.email,
  color: user.color,
});
