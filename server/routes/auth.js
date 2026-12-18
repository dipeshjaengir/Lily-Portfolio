import crypto from 'crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Admin } from '../models/Admin.js';
import { SetupToken } from '../models/SetupToken.js';
import {
  ADMIN_COOKIE_NAME,
  getCookieOptions,
  getJwtSecret,
  isAllowedAdminEmail,
  requireAdmin,
  signAdminToken,
} from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimit.js';

const router = Router();

router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/**
 * GET /api/auth/setup-status?token=...
 * Validates whether a one-time setup token is valid, unused, and unexpired.
 */
router.get('/setup-status', authLimiter, async (req, res, next) => {
  try {
    const rawToken = String(req.query.token || '').trim();
    if (!rawToken || rawToken.length < 32) {
      return res.status(400).json({ valid: false, error: 'Invalid setup token.' });
    }

    const tokenHash = hashToken(rawToken);
    const tokenDoc = await SetupToken.findOne({
      tokenHash,
      usedAt: null,
      expiresAt: { $gt: new Date() },
    });

    if (!tokenDoc) {
      return res.status(400).json({
        valid: false,
        error: 'Setup link is invalid, expired, or has already been used.',
      });
    }

    res.json({
      valid: true,
      email: tokenDoc.email,
      expiresAt: tokenDoc.expiresAt,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/auth/setup
 * One-time admin password setup using a valid setup token.
 * Only authorized admin emails are permitted.
 */
router.post('/setup', authLimiter, async (req, res, next) => {
  try {
    const rawToken = String(req.body.token || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!rawToken || rawToken.length < 32) {
      return res.status(400).json({ error: 'Invalid setup token.' });
    }

    if (!isAllowedAdminEmail(email)) {
      return res.status(403).json({ error: 'Unauthorized admin email address.' });
    }

    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }

    const tokenHash = hashToken(rawToken);
    const tokenDoc = await SetupToken.findOne({
      tokenHash,
      email,
      usedAt: null,
      expiresAt: { $gt: new Date() },
    });

    if (!tokenDoc) {
      return res.status(400).json({
        error: 'Setup link is invalid, expired, or has already been used.',
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const admin = await Admin.findOneAndUpdate(
      { email },
      {
        $set: {
          email,
          passwordHash,
          role: 'admin',
          lastLoginAt: new Date(),
        },
        $inc: { tokenVersion: 1 },
      },
      { upsert: true, new: true }
    );

    // Mark this token used and invalidate any other pending setup tokens for this email
    await SetupToken.updateMany(
      { email, usedAt: null },
      { $set: { usedAt: new Date() } }
    );

    const jwtToken = signAdminToken(admin);
    res.cookie(ADMIN_COOKIE_NAME, jwtToken, getCookieOptions());

    res.json({
      ok: true,
      admin: {
        email: admin.email,
        role: admin.role,
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/auth/login
 * Authenticates the admin using email and bcrypt-hashed password.
 */
router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    if (!isAllowedAdminEmail(email)) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const admin = await Admin.findOne({ email });
    if (!admin) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const isMatch = await bcrypt.compare(password, admin.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    admin.lastLoginAt = new Date();
    await admin.save();

    const jwtToken = signAdminToken(admin);
    res.cookie(ADMIN_COOKIE_NAME, jwtToken, getCookieOptions());

    res.json({
      ok: true,
      admin: {
        email: admin.email,
        role: admin.role,
        lastLoginAt: admin.lastLoginAt,
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/auth/logout
 * Revokes current JWT session server-side and clears HttpOnly cookie.
 */
router.post('/logout', async (req, res) => {
  try {
    const token = req.cookies?.[ADMIN_COOKIE_NAME];
    if (token) {
      const payload = jwt.verify(token, getJwtSecret());
      if (payload?.sub) {
        await Admin.findByIdAndUpdate(payload.sub, { $inc: { tokenVersion: 1 } });
      }
    }
  } catch {
    // Ignore invalid/expired token on logout
  }

  const opts = getCookieOptions();
  res.clearCookie(ADMIN_COOKIE_NAME, {
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
    path: opts.path,
  });
  res.json({ ok: true });
});

/**
 * GET /api/auth/me
 * Returns current authenticated admin profile.
 */
router.get('/me', requireAdmin, (req, res) => {
  res.json({
    admin: {
      email: req.admin.email,
      role: req.admin.role,
      lastLoginAt: req.admin.lastLoginAt,
    },
  });
});

/**
 * POST /api/auth/change-password
 * Protected endpoint allowing the authenticated admin to change their own password.
 * Identifies admin solely from JWT session, verifies current password via bcrypt,
 * hashes new password, increments tokenVersion to revoke old sessions for this admin only,
 * and clears the session cookie so the admin logs in again with the new password.
 */
router.post('/change-password', authLimiter, requireAdmin, async (req, res, next) => {
  try {
    const currentPassword = String(req.body.currentPassword || '');
    const newPassword = String(req.body.newPassword || '');
    const confirmPassword = String(req.body.confirmPassword || '');

    if (!currentPassword || !newPassword || !confirmPassword) {
      return res.status(400).json({ error: 'All three password fields are required.' });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'New password and confirmation do not match.' });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({ error: 'New password must be different from your current password.' });
    }

    const admin = await Admin.findById(req.admin._id);
    if (!admin) {
      return res.status(404).json({ error: 'Admin account not found.' });
    }

    const currentMatches = await bcrypt.compare(currentPassword, admin.passwordHash);
    if (!currentMatches) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }

    admin.passwordHash = await bcrypt.hash(newPassword, 12);
    admin.tokenVersion = (admin.tokenVersion ?? 0) + 1;
    await admin.save();

    const opts = getCookieOptions();
    res.clearCookie(ADMIN_COOKIE_NAME, {
      httpOnly: opts.httpOnly,
      secure: opts.secure,
      sameSite: opts.sameSite,
      path: opts.path,
    });

    res.json({
      ok: true,
      message: 'Password changed successfully. Please sign in with your new password.',
    });
  } catch (err) {
    next(err);
  }
});

export default router;
