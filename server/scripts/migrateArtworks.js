import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import {
  ensureCategoryFolders,
  getUploadFolder,
  renameInCloudinary,
  uploadFileToCloudinary,
} from '../config/cloudinary.js';
import {
  ALL_CATEGORY_MODELS,
  LegacyArtworkModel,
  getModelForCategory,
} from '../models/Artwork.js';
import { artworks as staticArtworks } from '../../src/data/artworks.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

function buildMigrationList() {
  const list = [];
  const categoryOrderCounters = {};

  for (const art of staticArtworks) {
    const cat = art.category;
    categoryOrderCounters[cat] = (categoryOrderCounters[cat] ?? -1) + 1;
    const relativePath = art.localPath.replace(/^\/+/, '');
    const absolutePath = path.join(ROOT_DIR, relativePath);

    list.push({
      slug: art.id,
      title: art.title ?? null,
      description: art.description ?? null,
      price: art.price ?? null,
      category: cat,
      medium: art.medium ?? null,
      dimensions: art.dimensions ?? null,
      year: art.year ?? null,
      status: art.status ?? '',
      isSold: art.status === 'Sold',
      featured: Boolean(art.featured),
      displayOrder: categoryOrderCounters[cat],
      sourceFilePath: absolutePath,
      sourceRelativePath: art.localPath,
    });
  }

  const photoDir = path.join(ROOT_DIR, 'src/assets/artworks/photography');
  if (fs.existsSync(photoDir)) {
    const files = fs
      .readdirSync(photoDir)
      .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    files.forEach((filename, idx) => {
      const nameWithoutExt = filename.replace(/\.[^/.]+$/, '');
      const absolutePath = path.join(photoDir, filename);
      list.push({
        slug: `photo-local-${nameWithoutExt}`,
        title: null,
        description: null,
        price: null,
        category: 'photography',
        medium: 'Photography',
        dimensions: null,
        year: null,
        status: '',
        isSold: false,
        featured: false,
        displayOrder: idx,
        sourceFilePath: absolutePath,
        sourceRelativePath: `/src/assets/artworks/photography/${filename}`,
      });
    });
  }

  return list;
}

async function runMigration() {
  await connectDB();
  await ensureCategoryFolders();

  const items = buildMigrationList();

  // Create pre-migration backup
  const backupDir = path.join(__dirname, '../backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `artworks-backup-${timestamp}.json`);
  fs.writeFileSync(
    backupPath,
    JSON.stringify(
      items.map(({ sourceFilePath, ...rest }) => rest),
      null,
      2
    )
  );
  console.log(`[Backup] Created backup at: ${backupPath}`);
  console.log(`[Migration] Processing ${items.length} artworks into 4 category collections & folders...`);

  let migratedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const item of items) {
    try {
      const TargetModel = getModelForCategory(item.category);
      if (!TargetModel) {
        console.error(`[Migration] No model for category ${item.category}`);
        failedCount++;
        continue;
      }

      const existing = await TargetModel.findOne({ slug: item.slug });
      if (existing) {
        skippedCount++;
        continue;
      }

      const targetFolder = getUploadFolder(item.category);
      const targetPublicId = `${targetFolder}/${item.slug}`;

      // Check if artwork exists in the legacy 'artworks' collection
      const legacyDoc = await LegacyArtworkModel.findOne({ slug: item.slug });
      let imageUrl;
      let cloudinaryPublicId;

      if (legacyDoc && legacyDoc.cloudinaryPublicId) {
        if (legacyDoc.cloudinaryPublicId === targetPublicId) {
          imageUrl = legacyDoc.imageUrl;
          cloudinaryPublicId = legacyDoc.cloudinaryPublicId;
        } else {
          // Move existing Cloudinary asset into the category subfolder without quality loss
          const moved = await renameInCloudinary(legacyDoc.cloudinaryPublicId, targetPublicId);
          imageUrl = moved.secure_url;
          cloudinaryPublicId = moved.public_id;
        }
      } else {
        if (!fs.existsSync(item.sourceFilePath)) {
          console.warn(`[Migration] Missing local file for ${item.slug}: ${item.sourceFilePath}`);
          failedCount++;
          continue;
        }
        const uploadRes = await uploadFileToCloudinary(item.sourceFilePath, {
          category: item.category,
          public_id: item.slug,
          unique_filename: false,
          overwrite: false,
        });
        imageUrl = uploadRes.secure_url;
        cloudinaryPublicId = uploadRes.public_id;
      }

      await TargetModel.create({
        slug: item.slug,
        title: legacyDoc ? legacyDoc.title : item.title,
        description: legacyDoc ? legacyDoc.description : item.description,
        price: legacyDoc ? legacyDoc.price : item.price,
        category: item.category,
        medium: legacyDoc ? legacyDoc.medium : item.medium,
        dimensions: legacyDoc ? legacyDoc.dimensions : item.dimensions,
        year: legacyDoc ? legacyDoc.year : item.year,
        status: legacyDoc ? legacyDoc.status : item.status,
        isSold: legacyDoc ? legacyDoc.isSold : item.isSold,
        featured: legacyDoc ? legacyDoc.featured : item.featured,
        imageUrl,
        cloudinaryPublicId,
        displayOrder: legacyDoc ? legacyDoc.displayOrder : item.displayOrder,
      });

      if (legacyDoc) {
        await LegacyArtworkModel.deleteOne({ _id: legacyDoc._id });
      }

      migratedCount++;
      if (migratedCount % 10 === 0 || migratedCount === items.length) {
        console.log(`[Migration] Progress: ${migratedCount} organized into category collections...`);
      }
    } catch (err) {
      console.error(`[Migration] Error migrating ${item.slug}:`, err.message);
      failedCount++;
    }
  }

  // Drop empty legacy 'artworks' collection if all records were moved
  const remainingLegacy = await LegacyArtworkModel.countDocuments();
  if (remainingLegacy === 0) {
    try {
      await mongoose.connection.db.dropCollection('artworks');
      console.log('[Cleanup] Dropped empty legacy "artworks" collection.');
    } catch {
      // Collection may not exist
    }
  }

  const counts = {};
  let totalInDb = 0;
  for (const Model of ALL_CATEGORY_MODELS) {
    const c = await Model.countDocuments();
    counts[Model.collection.name] = c;
    totalInDb += c;
  }

  console.log('\n============================================================');
  console.log('CATEGORY MIGRATION SUMMARY');
  console.log('============================================================');
  console.log(`Total source artworks : ${items.length}`);
  console.log(`Newly migrated        : ${migratedCount}`);
  console.log(`Already existed (skip): ${skippedCount}`);
  console.log(`Failed                : ${failedCount}`);
  console.log(`Total in MongoDB now  : ${totalInDb}`);
  console.log('Collections           :', counts);
  console.log('============================================================\n');

  await mongoose.disconnect();
  if (failedCount > 0) {
    process.exit(1);
  }
}

runMigration().catch(async (err) => {
  console.error('[Migration] Fatal error:', err.message);
  try {
    await mongoose.disconnect();
  } catch {
    // ignore
  }
  process.exit(1);
});
