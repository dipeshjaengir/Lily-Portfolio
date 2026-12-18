import jwt from 'jsonwebtoken';
import { Admin } from '../models/Admin.js';

export const ADMIN_COOKIE_NAME = 'lily_admin_token';

const DEFAULT_AUTHORIZED_ADMINS = [
  'dipeshjangir12@gmail.com',
  'lilystinson@protonmail.com',
];

export function getAllowedAdminEmails() {
  const emails = new Set(DEFAULT_AUTHORIZED_ADMINS);
  const single = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (single) emails.add(single);

  const list = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  for (const e of list) emails.add(e);

  return emails;
}

export function isAllowedAdminEmail(email) {
  if (!email) return false;
  return getAllowedAdminEmails().has(String(email).trim().toLowerCase());
}

export function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('JWT_SECRET must be configured with at least 32 characters.');
  }
  return secret;
}

export function signAdminToken(admin) {
  return jwt.sign(
    {
      sub: admin._id.toString(),
      email: admin.email,
      role: admin.role,
      tv: admin.tokenVersion ?? 0,
    },
    getJwtSecret(),
    { expiresIn: '7d' }
  );
}

export function getCookieOptions() {
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  };
}

/**
 * Middleware that protects all admin routes.
 * Verifies signed JWT from HttpOnly cookie (or Bearer header),
 * validates the admin record in MongoDB, and verifies authorization.
 */
export async function requireAdmin(req, res, next) {
  try {
    let token = req.cookies?.[ADMIN_COOKIE_NAME];

    if (!token && req.headers.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.slice(7).trim();
    }

    if (!token) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    let payload;
    try {
      payload = jwt.verify(token, getJwtSecret());
    } catch {
      return res.status(401).json({ error: 'Invalid or expired session.' });
    }

    const admin = await Admin.findById(payload.sub).select('-passwordHash');

    if (!admin || admin.role !== 'admin' || !isAllowedAdminEmail(admin.email)) {
      return res.status(403).json({ error: 'Unauthorized admin account.' });
    }

    if (typeof payload.tv === 'number' && payload.tv !== (admin.tokenVersion ?? 0)) {
      return res.status(401).json({ error: 'Session has been revoked. Please sign in again.' });
    }

    req.admin = admin;
    next();
  } catch (err) {
    next(err);
  }
}
