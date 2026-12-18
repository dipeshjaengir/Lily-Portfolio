import crypto from 'crypto';
import { Router } from 'express';
import {
  ALL_CATEGORY_MODELS,
  findArtworkAcrossCollections,
  getModelForCategory,
  normalizeCategory,
  queryAllCollections,
} from '../models/Artwork.js';
import { requireAdmin } from '../middleware/auth.js';
import { uploadArtworkImage, validateImageMagicBytes } from '../middleware/upload.js';
import { authLimiter } from '../middleware/rateLimit.js';
import {
  deleteFromCloudinary,
  getUploadFolder,
  renameInCloudinary,
  uploadBufferToCloudinary,
} from '../config/cloudinary.js';

const router = Router();

const VALID_STATUSES = new Set([
  'For Sale',
  'Available',
  'Sold',
  'Not For Sale',
  'Commission',
  '',
]);

function normalizeOptionalString(val) {
  if (val === undefined || val === null) return null;
  const trimmed = String(val).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseNumericPrice(val) {
  if (val === undefined || val === null) return { valid: true, value: null };
  const cleaned = String(val).replace(/[$,\s]/g, '').trim();
  if (!cleaned) return { valid: true, value: null };
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) {
    return { valid: false, value: null };
  }
  return { valid: true, value: num };
}

function generateSlug(title, category) {
  const base = (title || category || 'artwork')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'artwork'}-${suffix}`;
}

/**
 * GET /api/artworks
 * Public endpoint returning artworks from category-specific MongoDB collections.
 */
router.get('/', async (req, res, next) => {
  try {
    const filter = {};
    const { category, excludeCategory, featured, status, search } = req.query;

    const normalizedCat = category ? normalizeCategory(category) : null;
    if (category && !normalizedCat) {
      return res.status(400).json({ error: 'Invalid category.' });
    }

    const normalizedExclude = excludeCategory ? normalizeCategory(excludeCategory) : null;
    if (excludeCategory && !normalizedExclude) {
      return res.status(400).json({ error: 'Invalid excludeCategory.' });
    }

    if (normalizedCat) {
      filter.category = normalizedCat;
    } else if (normalizedExclude) {
      filter.category = { $ne: normalizedExclude };
    }

    if (featured === 'true') {
      filter.featured = true;
    } else if (featured === 'false') {
      filter.featured = false;
    }

    if (status && VALID_STATUSES.has(String(status))) {
      filter.status = String(status);
    }

    if (search) {
      const safeRegex = new RegExp(
        String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        'i'
      );
      filter.$or = [{ title: safeRegex }, { medium: safeRegex }, { description: safeRegex }];
    }

    let artworks;
    if (normalizedCat) {
      const Model = getModelForCategory(normalizedCat);
      const docs = await Model.find(filter)
        .select('-cloudinaryPublicId -__v')
        .sort({ displayOrder: 1, createdAt: -1 })
        .lean();
      artworks = docs.map((doc) => ({
        ...doc,
        id: doc.slug || doc._id.toString(),
        mongoId: doc._id.toString(),
      }));
    } else {
      artworks = await queryAllCollections(filter, '-cloudinaryPublicId -__v');
    }

    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=0, must-revalidate');
    res.json({ artworks });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/artworks/admin/stats
 * Protected admin statistics summary across all 4 collections.
 */
router.get('/admin/stats', requireAdmin, async (_req, res, next) => {
  try {
    const perCollection = await Promise.all(
      ALL_CATEGORY_MODELS.map(async (Model) => {
        const [total, sold, available, recent] = await Promise.all([
          Model.countDocuments(),
          Model.countDocuments({ $or: [{ status: 'Sold' }, { isSold: true }] }),
          Model.countDocuments({ status: { $in: ['For Sale', 'Available'] } }),
          Model.find().sort({ createdAt: -1 }).limit(5),
        ]);
        return { total, sold, available, recent };
      })
    );

    const total = perCollection.reduce((acc, c) => acc + c.total, 0);
    const sold = perCollection.reduce((acc, c) => acc + c.sold, 0);
    const available = perCollection.reduce((acc, c) => acc + c.available, 0);
    const recentUploads = perCollection
      .flatMap((c) => c.recent)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 5);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      total,
      available,
      sold,
      recentUploads,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * PATCH /api/artworks/reorder
 * Protected endpoint to batch-update displayOrder.
 */
router.patch('/reorder', requireAdmin, async (req, res, next) => {
  try {
    const items = req.body?.items;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'items array is required.' });
    }

    let updated = 0;
    for (const item of items) {
      if (!item || !item.id || !Number.isFinite(Number(item.displayOrder))) continue;
      const { doc } = await findArtworkAcrossCollections(item.id);
      if (doc) {
        doc.displayOrder = Number(item.displayOrder);
        await doc.save();
        updated++;
      }
    }

    res.json({ ok: true, updated });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/artworks/:id
 * Public endpoint returning a single artwork by slug or MongoDB _id.
 */
router.get('/:id', async (req, res, next) => {
  try {
    const { doc: artwork } = await findArtworkAcrossCollections(req.params.id);
    if (!artwork) {
      return res.status(404).json({ error: 'Artwork not found.' });
    }
    const safeArtwork = artwork.toJSON();
    delete safeArtwork.cloudinaryPublicId;
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=0, must-revalidate');
    res.json({ artwork: safeArtwork });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/artworks
 * Protected admin endpoint: uploads image to lily_portfolio/<CategoryFolder>
 * and creates an Artwork document in the corresponding category collection.
 */
router.post(
  '/',
  requireAdmin,
  uploadArtworkImage.single('image'),
  async (req, res, next) => {
    let uploadedPublicId = null;
    try {
      const category = normalizeCategory(req.body.category);
      const TargetModel = category ? getModelForCategory(category) : null;
      if (!category || !TargetModel) {
        return res.status(400).json({ error: 'Valid category is required.' });
      }

      if (!req.file || !req.file.buffer) {
        return res.status(400).json({ error: 'Artwork image file is required.' });
      }

      if (!validateImageMagicBytes(req.file.buffer)) {
        return res.status(400).json({ error: 'Invalid image binary signature. Only JPG, PNG, and WEBP are permitted.' });
      }

      const statusRaw = req.body.status !== undefined ? String(req.body.status).trim() : 'Available';
      if (!VALID_STATUSES.has(statusRaw)) {
        return res.status(400).json({ error: 'Invalid availability status.' });
      }

      const parsedPrice = parseNumericPrice(req.body.price);
      if (!parsedPrice.valid) {
        return res.status(400).json({ error: 'Price must be a valid non-negative number.' });
      }

      const title = normalizeOptionalString(req.body.title);
      const slug = generateSlug(title, category);

      // Run Cloudinary upload and top-displayOrder lookup in parallel to eliminate sequential DB latency
      const [uploadResult, firstInCat] = await Promise.all([
        uploadBufferToCloudinary(req.file.buffer, {
          category,
          public_id: slug,
          unique_filename: true,
        }),
        TargetModel.findOne().sort({ displayOrder: 1 }).select('displayOrder').lean(),
      ]);
      uploadedPublicId = uploadResult.public_id;
      const displayOrder = firstInCat ? (firstInCat.displayOrder ?? 0) - 1 : 0;

      const featured =
        req.body.featured === true ||
        req.body.featured === 'true' ||
        req.body.featured === '1';

      const artwork = await TargetModel.create({
        slug,
        title,
        description: normalizeOptionalString(req.body.description),
        price: parsedPrice.value,
        category,
        medium: normalizeOptionalString(req.body.medium),
        dimensions: normalizeOptionalString(req.body.dimensions),
        year: normalizeOptionalString(req.body.year),
        status: statusRaw,
        isSold: statusRaw === 'Sold',
        featured,
        imageUrl: uploadResult.secure_url,
        cloudinaryPublicId: uploadResult.public_id,
        displayOrder,
      });

      res.status(201).json({ artwork });
    } catch (err) {
      if (uploadedPublicId) {
        try {
          await deleteFromCloudinary(uploadedPublicId);
        } catch {
          // Ignore cleanup failure
        }
      }
      next(err);
    }
  }
);

/**
 * PUT /api/artworks/:id
 * Protected admin endpoint to update artwork metadata, move category/folder if changed,
 * and optionally replace image.
 */
router.put(
  '/:id',
  requireAdmin,
  uploadArtworkImage.single('image'),
  async (req, res, next) => {
    let newUploadedPublicId = null;
    try {
      const { doc: artwork, model: CurrentModel } = await findArtworkAcrossCollections(req.params.id);
      if (!artwork || !CurrentModel) {
        return res.status(404).json({ error: 'Artwork not found.' });
      }

      const oldPublicId = artwork.cloudinaryPublicId;
      let nextCategory = artwork.category;
      let TargetModel = CurrentModel;

      if (req.body.category !== undefined) {
        const normalized = normalizeCategory(req.body.category);
        const target = normalized ? getModelForCategory(normalized) : null;
        if (!normalized || !target) {
          return res.status(400).json({ error: 'Invalid category.' });
        }
        nextCategory = normalized;
        TargetModel = target;
      }

      let nextPrice = artwork.price;
      if (req.body.price !== undefined) {
        const parsedPrice = parseNumericPrice(req.body.price);
        if (!parsedPrice.valid) {
          return res.status(400).json({ error: 'Price must be a valid non-negative number.' });
        }
        nextPrice = parsedPrice.value;
      }

      const updates = {
        slug: artwork.slug,
        title: req.body.title !== undefined ? normalizeOptionalString(req.body.title) : artwork.title,
        description:
          req.body.description !== undefined
            ? normalizeOptionalString(req.body.description)
            : artwork.description,
        price: nextPrice,
        category: nextCategory,
        medium: req.body.medium !== undefined ? normalizeOptionalString(req.body.medium) : artwork.medium,
        dimensions:
          req.body.dimensions !== undefined
            ? normalizeOptionalString(req.body.dimensions)
            : artwork.dimensions,
        year: req.body.year !== undefined ? normalizeOptionalString(req.body.year) : artwork.year,
        status: artwork.status,
        isSold: artwork.isSold,
        featured: artwork.featured,
        imageUrl: artwork.imageUrl,
        cloudinaryPublicId: artwork.cloudinaryPublicId,
        displayOrder: artwork.displayOrder,
      };

      if (req.body.status !== undefined) {
        const statusRaw = String(req.body.status).trim();
        if (!VALID_STATUSES.has(statusRaw)) {
          return res.status(400).json({ error: 'Invalid availability status.' });
        }
        updates.status = statusRaw;
        updates.isSold = statusRaw === 'Sold';
      }

      if (req.body.featured !== undefined) {
        updates.featured =
          req.body.featured === true ||
          req.body.featured === 'true' ||
          req.body.featured === '1';
      }

      if (req.body.displayOrder !== undefined && Number.isFinite(Number(req.body.displayOrder))) {
        updates.displayOrder = Number(req.body.displayOrder);
      }

      // If a replacement image was uploaded
      if (req.file && req.file.buffer) {
        if (!validateImageMagicBytes(req.file.buffer)) {
          return res.status(400).json({ error: 'Invalid image binary signature. Only JPG, PNG, and WEBP are permitted.' });
        }
        const uploadResult = await uploadBufferToCloudinary(req.file.buffer, {
          category: nextCategory,
          unique_filename: true,
        });
        newUploadedPublicId = uploadResult.public_id;
        updates.imageUrl = uploadResult.secure_url;
        updates.cloudinaryPublicId = uploadResult.public_id;
      } else if (TargetModel !== CurrentModel && oldPublicId) {
        // Category changed to a different collection without new image -> move image to new category folder
        const filenamePart = oldPublicId.split('/').pop();
        const targetPublicId = `${getUploadFolder(nextCategory)}/${filenamePart}`;
        if (targetPublicId !== oldPublicId) {
          const moved = await renameInCloudinary(oldPublicId, targetPublicId);
          updates.imageUrl = moved.secure_url;
          updates.cloudinaryPublicId = moved.public_id;
        }
      }

      let savedArtwork;
      if (TargetModel === CurrentModel) {
        Object.assign(artwork, updates);
        savedArtwork = await artwork.save();
      } else {
        savedArtwork = await TargetModel.create(updates);
        await CurrentModel.findByIdAndDelete(artwork._id);
      }

      // Delete old Cloudinary image only after DB save succeeded (if replaced with a new upload)
      if (newUploadedPublicId && oldPublicId && oldPublicId !== newUploadedPublicId) {
        try {
          await deleteFromCloudinary(oldPublicId);
        } catch {
          // Non-fatal cleanup
        }
      }

      res.json({ artwork: savedArtwork });
    } catch (err) {
      if (newUploadedPublicId) {
        try {
          await deleteFromCloudinary(newUploadedPublicId);
        } catch {
          // Ignore cleanup failure
        }
      }
      next(err);
    }
  }
);

/**
 * DELETE /api/artworks/:id
 * Protected admin endpoint to permanently delete an artwork from MongoDB
 * and then delete its corresponding image from Cloudinary.
 */
router.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    const { doc: artwork, model: CurrentModel } = await findArtworkAcrossCollections(req.params.id);
    if (!artwork || !CurrentModel) {
      return res.status(404).json({ error: 'Artwork not found.' });
    }

    const publicId = artwork.cloudinaryPublicId;
    const deleted = await CurrentModel.findByIdAndDelete(artwork._id);
    if (!deleted) {
      return res.status(404).json({ error: 'Artwork could not be deleted.' });
    }

    if (publicId) {
      await deleteFromCloudinary(publicId);
    }

    res.json({ ok: true, deletedId: deleted.slug || deleted._id.toString() });
  } catch (err) {
    next(err);
  }
});

export default router;
