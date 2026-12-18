import { Router } from 'express';
import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';

const router = Router();

function classifyDbError(err) {
  const msg = String(err?.message || '').toLowerCase();
  if (msg.includes('mongodb_uri')) return 'missing_env';
  if (msg.includes('authentication failed') || msg.includes('auth')) return 'auth_failed';
  if (msg.includes('timed out') || msg.includes('timeout') || msg.includes('enotfound')) {
    return 'network_timeout';
  }
  return 'connection_error';
}

router.get('/', async (_req, res) => {
  const env = {
    mongodbUriConfigured: Boolean(process.env.MONGODB_URI),
    dbNameConfigured: Boolean(process.env.DB_NAME),
    jwtSecretConfigured: Boolean(process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 32),
    adminEmailConfigured: Boolean(process.env.ADMIN_EMAIL),
    cloudinaryConfigured: Boolean(
      process.env.CLOUDINARY_CLOUD_NAME &&
        process.env.CLOUDINARY_API_KEY &&
        process.env.CLOUDINARY_API_SECRET
    ),
  };

  let dbReady = mongoose.connection.readyState === 1;
  let databaseDetail = dbReady ? 'ok' : 'disconnected';

  if (!dbReady) {
    try {
      await connectDB();
      dbReady = mongoose.connection.readyState === 1;
      databaseDetail = dbReady ? 'ok' : 'disconnected';
    } catch (err) {
      databaseDetail = classifyDbError(err);
      console.error('[Health] MongoDB connection failed:', databaseDetail, err?.name || 'Error');
    }
  }

  const ok = dbReady && env.jwtSecretConfigured && env.adminEmailConfigured && env.cloudinaryConfigured;

  res.status(dbReady ? 200 : 503).json({
    ok,
    database: dbReady ? 'connected' : 'error',
    databaseDetail,
    env,
    timestamp: new Date().toISOString(),
  });
});

export default router;
