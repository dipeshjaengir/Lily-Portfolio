import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { connectDB } from './config/db.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import healthRoutes from './routes/health.js';
import authRoutes from './routes/auth.js';
import artworkRoutes from './routes/artworks.js';

const app = express();

// Trust Vercel / reverse-proxy headers for accurate IP rate limiting
app.set('trust proxy', 1);

// Security HTTP headers for API responses
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-site' },
  })
);

function buildAllowedOrigins() {
  const origins = new Set();
  const frontendUrl = (process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
  if (frontendUrl) {
    origins.add(frontendUrl);
    try {
      const parsed = new URL(frontendUrl);
      if (parsed.hostname.startsWith('www.')) {
        origins.add(`${parsed.protocol}//${parsed.hostname.slice(4)}`);
      } else if (!parsed.hostname.includes('localhost') && !parsed.hostname.includes('127.0.0.1')) {
        origins.add(`${parsed.protocol}//www.${parsed.hostname}`);
      }
    } catch {
      // ignore invalid FRONTEND_URL
    }
  }

  if (process.env.VERCEL_URL) {
    origins.add(`https://${process.env.VERCEL_URL}`);
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    origins.add(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  }

  if (process.env.NODE_ENV !== 'production') {
    origins.add('http://localhost:5173');
    origins.add('http://localhost:4173');
    origins.add('http://127.0.0.1:5173');
  }

  return origins;
}

const allowedOrigins = buildAllowedOrigins();

function isOriginAllowed(origin, hostHeader) {
  if (!origin) return true;
  if (allowedOrigins.has(origin)) return true;

  try {
    const parsedOrigin = new URL(origin);
    // Allow same-host origin (e.g., custom domain connected to Vercel)
    if (hostHeader && parsedOrigin.host === hostHeader) {
      return true;
    }
    // Allow Vercel preview deployments for this project
    if (parsedOrigin.protocol === 'https:' && parsedOrigin.hostname.endsWith('.vercel.app')) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

// Strict CORS configuration (no wildcard origin with credentials)
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const host = req.headers.host;

  const middleware = cors({
    origin: (_reqOrigin, callback) => {
      if (isOriginAllowed(origin, host)) {
        return callback(null, true);
      }
      const err = new Error('Origin not allowed by CORS policy.');
      err.statusCode = 403;
      return callback(err);
    },
    credentials: true,
  });

  middleware(req, res, next);
});

// Defense-in-depth CSRF Origin verification for state-changing requests
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const origin = req.headers.origin;
    if (origin && !isOriginAllowed(origin, req.headers.host)) {
      return res.status(403).json({ error: 'Cross-origin mutation blocked.' });
    }
  }
  next();
});

app.use(cookieParser());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Strip MongoDB operator keys ($ / .) from incoming JSON bodies to prevent NoSQL injection
function sanitizeObject(obj) {
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    obj.forEach(sanitizeObject);
    return;
  }
  for (const key of Object.keys(obj)) {
    if (key.startsWith('$') || key.includes('.')) {
      delete obj[key];
    } else {
      sanitizeObject(obj[key]);
    }
  }
}

app.use('/api', (req, _res, next) => {
  sanitizeObject(req.body);
  next();
});

// General API rate limit
app.use('/api', apiLimiter);

// Health endpoint runs before global DB guard to report safe diagnostic status
app.use('/api/health', healthRoutes);

// Ensure MongoDB connection is ready for every API request
app.use('/api', async (_req, _res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    next(err);
  }
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/artworks', artworkRoutes);

// 404 & Centralized Error Handler
app.use('/api', notFoundHandler);
app.use(errorHandler);

export default app;
