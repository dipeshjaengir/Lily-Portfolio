import { v2 as cloudinary } from 'cloudinary';
import { getCloudinarySubfolder } from '../models/Artwork.js';

let isConfigured = false;

export function getCloudinary() {
  if (!isConfigured) {
    const cloud_name = process.env.CLOUDINARY_CLOUD_NAME;
    const api_key = process.env.CLOUDINARY_API_KEY;
    const api_secret = process.env.CLOUDINARY_API_SECRET;

    if (!cloud_name || !api_key || !api_secret) {
      throw new Error('Cloudinary environment variables are not configured.');
    }

    cloudinary.config({
      cloud_name,
      api_key,
      api_secret,
      secure: true,
    });
    isConfigured = true;
  }
  return cloudinary;
}

export function getUploadFolder(category) {
  const base = (process.env.CLOUDINARY_UPLOAD_FOLDER || 'lily_portfolio').replace(/\/+$/, '');
  const subfolder = category ? getCloudinarySubfolder(category) : null;
  return subfolder ? `${base}/${subfolder}` : base;
}

export async function ensureCategoryFolders() {
  const client = getCloudinary();
  const base = getUploadFolder();
  const subfolders = ['Paintings', 'Photography', 'PenArt', 'Archive'];
  for (const sub of subfolders) {
    try {
      await client.api.create_folder(`${base}/${sub}`);
    } catch {
      // Folder may already exist; ignore
    }
  }
}

/**
 * Uploads an image buffer directly to Cloudinary inside lily_portfolio/<CategoryFolder>
 * without unnecessary compression or quality loss.
 */
export function uploadBufferToCloudinary(buffer, options = {}) {
  const client = getCloudinary();
  const folder = getUploadFolder(options.category);

  return new Promise((resolve, reject) => {
    const uploadOptions = {
      folder,
      resource_type: 'image',
      use_filename: true,
      unique_filename: options.unique_filename !== undefined ? options.unique_filename : true,
      overwrite: Boolean(options.overwrite),
      timeout: 30000,
    };

    if (options.public_id) {
      uploadOptions.public_id = options.public_id;
    }

    const stream = client.uploader.upload_stream(uploadOptions, (error, result) => {
      if (error) {
        return reject(error);
      }
      resolve(result);
    });

    stream.end(buffer);
  });
}

/**
 * Uploads a local file path to Cloudinary inside lily_portfolio/<CategoryFolder>.
 */
export async function uploadFileToCloudinary(filePath, options = {}) {
  const client = getCloudinary();
  const folder = getUploadFolder(options.category);

  const uploadOptions = {
    folder,
    resource_type: 'image',
    use_filename: true,
    unique_filename: options.unique_filename !== undefined ? options.unique_filename : false,
    overwrite: Boolean(options.overwrite),
  };

  if (options.public_id) {
    uploadOptions.public_id = options.public_id;
  }

  return client.uploader.upload(filePath, uploadOptions);
}

/**
 * Moves/renames an existing Cloudinary asset to a new public_id (e.g. into a category folder)
 * without re-uploading or losing quality.
 */
export async function renameInCloudinary(fromPublicId, toPublicId) {
  const client = getCloudinary();
  return client.uploader.rename(fromPublicId, toPublicId, {
    resource_type: 'image',
    overwrite: false,
  });
}

/**
 * Deletes an image from Cloudinary by its public_id.
 */
export async function deleteFromCloudinary(publicId) {
  if (!publicId) return null;
  const client = getCloudinary();
  return client.uploader.destroy(publicId, { resource_type: 'image' });
}
