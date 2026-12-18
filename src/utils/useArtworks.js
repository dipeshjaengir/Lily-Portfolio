import { useEffect, useState } from 'react';
import { artworks as fallbackArtworks } from '../data/artworks';
import { getPhotographyAssets } from './assets';

const CACHE_TTL_MS = 60 * 1000;
const SYNC_CHANNEL_NAME = 'lily_artworks_sync';
const SYNC_STORAGE_KEY = 'lily_artworks_sync_event';

const responseCache = new Map();
const inflightRequests = new Map();
const localSubscribers = new Set();

let syncChannel = null;
if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
  syncChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
  syncChannel.onmessage = (event) => {
    if (event?.data) {
      handleSyncEvent(event.data);
    }
  };
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === SYNC_STORAGE_KEY && e.newValue) {
      try {
        handleSyncEvent(JSON.parse(e.newValue));
      } catch {
        // ignore malformed storage event
      }
    }
  });
}

function handleSyncEvent(payload) {
  responseCache.clear();
  for (const cb of localSubscribers) {
    cb(payload);
  }
}

/**
 * Invalidates local cache and notifies all open tabs/components immediately
 * when an artwork is created, edited, deleted, or reordered.
 */
export function broadcastArtworkChange(payload) {
  handleSyncEvent(payload);
  if (syncChannel) {
    try {
      syncChannel.postMessage(payload);
    } catch {
      // ignore
    }
  }
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(
        SYNC_STORAGE_KEY,
        JSON.stringify({ ...payload, ts: Date.now() })
      );
    } catch {
      // ignore storage quota errors
    }
  }
}

async function cachedFetchJson(url, { bypassCache = false } = {}) {
  const now = Date.now();
  if (!bypassCache) {
    const cached = responseCache.get(url);
    if (cached && now - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }
  }

  if (!bypassCache && inflightRequests.has(url)) {
    return inflightRequests.get(url);
  }

  const promise = fetch(url, bypassCache ? { cache: 'no-store' } : undefined)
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
 * Fetches dynamic artworks from MongoDB via /api/artworks with client caching,
 * request deduplication, and real-time invalidation across tabs.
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

    const params = new URLSearchParams();
    if (category) params.set('category', category);
    if (excludeCategory) params.set('excludeCategory', excludeCategory);
    if (featured !== undefined) params.set('featured', String(featured));
    const query = params.toString();
    const apiUrl = `/api/artworks${query ? `?${query}` : ''}`;

    async function load(bypassCache = false) {
      setLoading(true);
      setError(null);
      try {
        const data = await cachedFetchJson(apiUrl, { bypassCache });
        if (!active) return;

        if (Array.isArray(data.artworks) && data.artworks.length > 0) {
          setItems(data.artworks);
        } else if (Array.isArray(data.artworks) && data.artworks.length === 0) {
          setItems([]);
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

    const onSync = (event) => {
      if (!active || !event) return;
      // Apply immediate optimistic state update before background re-fetch
      if (event.type === 'create' && event.artwork) {
        const art = event.artwork;
        const matchesCat = !category || art.category === category;
        const matchesExclude = !excludeCategory || art.category !== excludeCategory;
        const matchesFeatured = featured === undefined || Boolean(art.featured) === featured;
        if (matchesCat && matchesExclude && matchesFeatured) {
          setItems((prev) => [art, ...prev.filter((p) => p.id !== art.id)]);
        }
      } else if (event.type === 'update' && event.artwork) {
        const art = event.artwork;
        setItems((prev) => prev.map((p) => (p.id === art.id ? art : p)));
      } else if (event.type === 'delete' && event.id) {
        setItems((prev) => prev.filter((p) => p.id !== event.id));
      }
      load(true);
    };

    localSubscribers.add(onSync);
    load(false);

    return () => {
      active = false;
      localSubscribers.delete(onSync);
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

    async function load(bypassCache = false) {
      setLoading(true);
      try {
        const data = await cachedFetchJson(`/api/artworks/${encodeURIComponent(id)}`, {
          bypassCache,
        });
        if (!active || !data.artwork) return;

        setArtwork(data.artwork);

        const catData = await cachedFetchJson(
          `/api/artworks?category=${encodeURIComponent(data.artwork.category)}`,
          { bypassCache }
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

    const onSync = () => {
      if (active && id) load(true);
    };

    localSubscribers.add(onSync);
    if (id) load(false);

    return () => {
      active = false;
      localSubscribers.delete(onSync);
    };
  }, [id]);

  return { artwork, categoryArtworks, loading };
}
