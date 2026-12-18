import { SHOW_TEMPORARY_PLACEHOLDERS, photographyPlaceholders } from '../data/photographyPlaceholders';

// Vite eager glob imports for artwork and profile assets
const artworkImages = import.meta.glob('/src/assets/artworks/**/*.{jpg,jpeg,png,webp,svg,JPG}', { eager: true });
const profileImages = import.meta.glob('/src/assets/profile/**/*.{jpg,jpeg,png,webp,svg,JPG}', { eager: true });

/**
 * Resolves artwork image path using Vite dynamic globbing.
 * 
 * @param {string} localPath - The expected local path in the assets folder.
 * @returns {string|null} - The resolved image URL or null if missing.
 */
/**
 * Optimizes Cloudinary delivery URLs with automatic format (WebP/AVIF) and
 * best quality without modifying or compressing the stored original.
 */
export const optimizeCloudinaryUrl = (url, { width = 800, quality = 'auto:good' } = {}) => {
  if (!url || typeof url !== 'string') return url;
  if (!url.includes('res.cloudinary.com') || !url.includes('/image/upload/')) return url;
  const parts = url.split('/image/upload/');
  if (parts.length !== 2) return url;
  // Avoid double-inserting transformations
  if (/^(f_auto|q_auto|w_|c_)/.test(parts[1])) return url;
  const transform = width ? `f_auto,q_${quality},c_limit,w_${width}` : 'f_auto,q_auto:best';
  return `${parts[0]}/image/upload/${transform}/${parts[1]}`;
};

export const getArtworkImage = (localPath, imageUrl, options = { width: 800 }) => {
  if (imageUrl && /^https?:\/\//i.test(imageUrl)) {
    return optimizeCloudinaryUrl(imageUrl, options);
  }
  if (!localPath) return null;
  if (/^https?:\/\//i.test(localPath)) {
    return optimizeCloudinaryUrl(localPath, options);
  }
  const formattedPath = localPath.startsWith('/') ? localPath : `/${localPath}`;
  const resolved = artworkImages[formattedPath];
  
  if (resolved) {
    return resolved.default || resolved;
  }
  
  return null;
};

/**
 * Resolves profile image path using Vite dynamic globbing.
 * 
 * @param {string} localPath - The local path of the profile image.
 * @returns {string|null} - The resolved profile image URL or null.
 */
export const getProfileImage = (localPath) => {
  if (!localPath) return null;
  const formattedPath = localPath.startsWith('/') ? localPath : `/${localPath}`;
  const resolved = profileImages[formattedPath];
  
  if (resolved) {
    return resolved.default || resolved;
  }
  
  return null;
};

/**
 * Scans the local assets directory for photography uploads.
 * If empty and placeholders are allowed, returns isolated placeholders.
 * 
 * @returns {Array} - List of photography objects.
 */
export const getPhotographyAssets = () => {
  const localPhotos = [];
  
  // Look for any image files placed in /src/assets/artworks/photography/
  for (const path in artworkImages) {
    if (path.includes('/artworks/photography/')) {
      const filename = path.split('/').pop() || "";
      const nameWithoutExtension = filename.replace(/\.[^/.]+$/, "");
      
      localPhotos.push({
        id: `photo-local-${nameWithoutExtension}`,
        title: null,
        description: null,
        url: artworkImages[path].default || artworkImages[path],
        dimensions: null,
        year: null,
        isLocal: true
      });
    }
  }

  // If we have local uploads, only render those!
  if (localPhotos.length > 0) {
    return localPhotos;
  }

  // Otherwise, return placeholders in development if enabled, or empty array
  return SHOW_TEMPORARY_PLACEHOLDERS ? photographyPlaceholders : [];
};
