import multer from 'multer';

export function notFoundHandler(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        error: 'Image file is too large. Maximum allowed size is 4.5 MB.',
      });
    }
    return res.status(400).json({ error: err.message });
  }

  const status = err.statusCode || err.status || 500;
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

  if (status >= 500) {
    console.error('[Server Error]', status, err.name || 'Error', err.message || 'Unknown');
  }

  res.status(status).json({
    error:
      status >= 500 && isProd
        ? 'An unexpected server error occurred.'
        : err.message || 'Server error',
  });
}
