import jwt from 'jsonwebtoken';
import { Admin } from '../models/Admin.js';

export const ADMIN_COOKIE_NAME = 'lily_admin_token';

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
 * confirms admin exists in MongoDB, and matches configured ADMIN_EMAIL.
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

    const allowedEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const admin = await Admin.findById(payload.sub).select('-passwordHash');

    if (!admin || (allowedEmail && admin.email !== allowedEmail)) {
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
