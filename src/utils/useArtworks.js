import { useEffect, useState } from 'react';
import { artworks as fallbackArtworks } from '../data/artworks';
import { getPhotographyAssets } from './assets';

const CACHE_TTL_MS = 60 * 1000;
const responseCache = new Map();
const inflightRequests = new Map();

async function cachedFetchJson(url) {
  const now = Date.now();
  const cached = responseCache.get(url);
  if (cached && now - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  if (inflightRequests.has(url)) {
    return inflightRequests.get(url);
  }

  const promise = fetch(url)
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      responseCache.set(url, { data, timestamp: Date.now() });
      return data;
    })
    .finally(() => {
      inflightRequests.delete(url);
    });

  inflightRequests.set(url, promise);
  return promise;
}

/**
 * Fetches dynamic artworks from MongoDB via /api/artworks with 60s client caching
 * and in-flight request deduplication.
 */
export function useArtworks({ category, featured, excludeCategory } = {}) {
  const getInitialFallback = () => {
    if (category === 'photography') {
      return getPhotographyAssets();
    }
    let list = fallbackArtworks;
    if (category) {
      list = list.filter((art) => art.category === category);
    }
    if (excludeCategory) {
      list = list.filter((art) => art.category !== excludeCategory);
    }
    if (featured !== undefined) {
      list = list.filter((art) => Boolean(art.featured) === featured);
    }
    return list;
  };

  const [items, setItems] = useState(getInitialFallback);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (category) params.set('category', category);
        if (excludeCategory) params.set('excludeCategory', excludeCategory);
        if (featured !== undefined) params.set('featured', String(featured));

        const query = params.toString();
        const data = await cachedFetchJson(`/api/artworks${query ? `?${query}` : ''}`);
        if (!active) return;

        if (Array.isArray(data.artworks) && data.artworks.length > 0) {
          setItems(data.artworks);
        } else {
          setItems(getInitialFallback());
        }
      } catch (err) {
        if (active) {
          setError(err.message);
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [category, featured, excludeCategory]);

  return { artworks: items, loading, error };
}

/**
 * Fetches a single artwork by id/slug and its category siblings for prev/next/related.
 */
export function useArtworkDetail(id) {
  const [artwork, setArtwork] = useState(() =>
    fallbackArtworks.find((art) => art.id === id) || null
  );
  const [categoryArtworks, setCategoryArtworks] = useState(() => {
    const found = fallbackArtworks.find((art) => art.id === id);
    return found ? fallbackArtworks.filter((a) => a.category === found.category) : [];
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      try {
        const data = await cachedFetchJson(`/api/artworks/${encodeURIComponent(id)}`);
        if (!active || !data.artwork) return;

        setArtwork(data.artwork);

        const catData = await cachedFetchJson(
          `/api/artworks?category=${encodeURIComponent(data.artwork.category)}`
        );
        if (active && Array.isArray(catData.artworks)) {
          setCategoryArtworks(catData.artworks);
        }
      } catch {
        if (active) {
          const found = fallbackArtworks.find((art) => art.id === id) || null;
          setArtwork(found);
          setCategoryArtworks(
            found ? fallbackArtworks.filter((a) => a.category === found.category) : []
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    if (id) load();
    return () => {
      active = false;
    };
  }, [id]);

  return { artwork, categoryArtworks, loading };
}
