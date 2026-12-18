import 'dotenv/config';
import crypto from 'crypto';
import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import { SetupToken } from '../models/SetupToken.js';

async function generateSetupLink() {
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (!adminEmail) {
    console.error('Error: ADMIN_EMAIL is not set in .env');
    process.exit(1);
  }

  await connectDB();

  // Invalidate any previous unused setup tokens for this admin email
  await SetupToken.updateMany(
    { email: adminEmail, usedAt: null },
    { $set: { usedAt: new Date() } }
  );

  // Generate cryptographically secure random token
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes

  await SetupToken.create({
    email: adminEmail,
    tokenHash,
    expiresAt,
  });

  const baseUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
  const setupUrl = `${baseUrl}/admin/setup?token=${rawToken}`;

  console.log('\n============================================================');
  console.log('LOVEISLILY ONE-TIME ADMIN PASSWORD SETUP LINK');
  console.log('============================================================');
  console.log(`Admin Email : ${adminEmail}`);
  console.log(`Expires At  : ${expiresAt.toISOString()} (30 minutes)`);
  console.log(`Setup URL   : ${setupUrl}`);
  console.log('============================================================\n');

  await mongoose.disconnect();
}

generateSetupLink().catch(async (err) => {
  console.error('Failed to generate setup link:', err.message);
  try {
    await mongoose.disconnect();
  } catch {
    // ignore
  }
  process.exit(1);
});
