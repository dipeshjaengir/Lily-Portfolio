import mongoose from 'mongoose';

const artworkSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    title: {
      type: String,
      trim: true,
      default: null,
      maxlength: 200,
    },
    description: {
      type: String,
      trim: true,
      default: null,
      maxlength: 3000,
    },
    price: {
      type: Number,
      default: null,
      min: 0,
    },
    category: {
      type: String,
      required: true,
      enum: ['paintings', 'photography', 'pen-art', 'archive', 'custom'],
      index: true,
    },
    medium: {
      type: String,
      trim: true,
      default: null,
      maxlength: 120,
    },
    dimensions: {
      type: String,
      trim: true,
      default: null,
      maxlength: 120,
    },
    year: {
      type: String,
      trim: true,
      default: null,
      maxlength: 20,
    },
    status: {
      type: String,
      enum: ['For Sale', 'Available', 'Sold', 'Not For Sale', 'Commission', ''],
      default: 'Available',
    },
    isSold: {
      type: Boolean,
      default: false,
    },
    featured: {
      type: Boolean,
      default: false,
      index: true,
    },
    imageUrl: {
      type: String,
      required: true,
      trim: true,
    },
    cloudinaryPublicId: {
      type: String,
      required: true,
      trim: true,
    },
    displayOrder: {
      type: Number,
      default: 0,
      index: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform: (_doc, ret) => {
        ret.id = ret.slug || ret._id.toString();
        ret.mongoId = ret._id.toString();
        delete ret.__v;
        return ret;
      },
    },
  }
);

artworkSchema.pre('save', function syncSoldStatus() {
  if (this.status === 'Sold') {
    this.isSold = true;
  } else if (this.status === 'Available' || this.status === 'For Sale') {
    this.isSold = false;
  }
});

// Four separate category-based collections inside LilyPortfolioDB
export const PaintingsModel =
  mongoose.models.Paintings || mongoose.model('Paintings', artworkSchema, 'Paintings');
export const PhotographyModel =
  mongoose.models.Photography || mongoose.model('Photography', artworkSchema, 'Photography');
export const PenArtModel =
  mongoose.models.PenArt || mongoose.model('PenArt', artworkSchema, 'PenArt');
export const ArchiveModel =
  mongoose.models.Archive || mongoose.model('Archive', artworkSchema, 'Archive');

// Legacy collection model (kept only for one-time migration/cleanup)
export const LegacyArtworkModel =
  mongoose.models.Artwork || mongoose.model('Artwork', artworkSchema, 'artworks');

export const ALL_CATEGORY_MODELS = [
  PaintingsModel,
  PhotographyModel,
  PenArtModel,
  ArchiveModel,
];

const CATEGORY_MAP = {
  paintings: { model: PaintingsModel, folder: 'Paintings', canonical: 'paintings' },
  custom: { model: PaintingsModel, folder: 'Paintings', canonical: 'custom' },
  photography: { model: PhotographyModel, folder: 'Photography', canonical: 'photography' },
  'pen-art': { model: PenArtModel, folder: 'PenArt', canonical: 'pen-art' },
  penart: { model: PenArtModel, folder: 'PenArt', canonical: 'pen-art' },
  'pen art': { model: PenArtModel, folder: 'PenArt', canonical: 'pen-art' },
  archive: { model: ArchiveModel, folder: 'Archive', canonical: 'archive' },
};

export function normalizeCategory(raw) {
  if (!raw) return null;
  const key = String(raw).trim().toLowerCase();
  return CATEGORY_MAP[key]?.canonical || null;
}

export function getModelForCategory(category) {
  const key = String(category || '').trim().toLowerCase();
  return CATEGORY_MAP[key]?.model || null;
}

export function getCloudinarySubfolder(category) {
  const key = String(category || '').trim().toLowerCase();
  return CATEGORY_MAP[key]?.folder || null;
}

export async function findArtworkAcrossCollections(id) {
  const isObjectId = mongoose.Types.ObjectId.isValid(id);
  for (const Model of ALL_CATEGORY_MODELS) {
    let doc = await Model.findOne({ slug: id });
    if (!doc && isObjectId) {
      doc = await Model.findById(id);
    }
    if (doc) {
      return { doc, model: Model };
    }
  }
  return { doc: null, model: null };
}

export async function queryAllCollections(filter = {}, selectFields = '') {
  const results = await Promise.all(
    ALL_CATEGORY_MODELS.map((Model) => {
      const q = Model.find(filter).sort({ displayOrder: 1, createdAt: -1 });
      if (selectFields) q.select(selectFields);
      return q.lean();
    })
  );
  return results
    .flat()
    .map((doc) => ({
      ...doc,
      id: doc.slug || doc._id.toString(),
      mongoId: doc._id.toString(),
    }))
    .sort((a, b) => {
      const orderDiff = (a.displayOrder ?? 0) - (b.displayOrder ?? 0);
      if (orderDiff !== 0) return orderDiff;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
}
