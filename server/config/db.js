import mongoose from 'mongoose';

let cached = global._mongooseCache;
if (!cached) {
  cached = global._mongooseCache = { conn: null, promise: null };
}

/**
 * Connects to MongoDB Atlas (LilyPortfolioDB) using connection caching
 * so Vercel serverless invocations reuse healthy connections safely.
 */
export async function connectDB() {
  const state = mongoose.connection.readyState;
  if (cached.conn && state === 1) {
    return cached.conn;
  }

  // Reset stale promise if connection dropped or failed
  if (state !== 1 && state !== 2) {
    cached.conn = null;
    cached.promise = null;
  }

  const uri = process.env.MONGODB_URI;
  const dbName = process.env.DB_NAME || 'LilyPortfolioDB';

  if (!uri) {
    throw new Error('MONGODB_URI environment variable is not configured.');
  }

  if (!cached.promise) {
    cached.promise = mongoose
      .connect(uri, {
        dbName,
        bufferCommands: false,
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 10000,
      })
      .then((mongooseInstance) => mongooseInstance)
      .catch((err) => {
        cached.promise = null;
        cached.conn = null;
        throw err;
      });
  }

  cached.conn = await cached.promise;
  return cached.conn;
}
