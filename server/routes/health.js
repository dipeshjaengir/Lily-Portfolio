import { Router } from 'express';
import mongoose from 'mongoose';

const router = Router();

router.get('/', (_req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  const cloudinaryConfigured = Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );

  res.status(dbReady ? 200 : 503).json({
    ok: dbReady && cloudinaryConfigured,
    database: dbReady ? 'connected' : 'disconnected',
    cloudinary: cloudinaryConfigured ? 'configured' : 'missing',
    timestamp: new Date().toISOString(),
  });
});

export default router;
