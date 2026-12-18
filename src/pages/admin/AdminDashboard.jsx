import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import {
  Plus,
  Edit3,
  Trash2,
  LogOut,
  ExternalLink,
  Upload,
  X,
  CheckCircle2,
  AlertCircle,
  ArrowUp,
  ArrowDown,
  Search,
  Lock,
  KeyRound,
  Eye,
  EyeOff,
} from 'lucide-react';
import { formatUsdPrice } from '../../utils/formatPrice';
import { broadcastArtworkChange } from '../../utils/useArtworks';
import { optimizeCloudinaryUrl } from '../../utils/assets';

const CATEGORIES = [
  { value: 'paintings', label: 'Paintings' },
  { value: 'photography', label: 'Photography' },
  { value: 'pen-art', label: 'Pen Art' },
  { value: 'archive', label: 'Archive' },
];

const STATUSES = ['For Sale', 'Available', 'Sold', 'Not For Sale', 'Commission', ''];

const EMPTY_FORM = {
  title: '',
  description: '',
  price: '',
  category: 'paintings',
  medium: '',
  dimensions: '',
  year: '',
  status: 'For Sale',
  featured: false,
};

const AdminDashboard = () => {
  const [authLoading, setAuthLoading] = useState(true);
  const [admin, setAdmin] = useState(null);

  // Login form state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  // Dashboard data state
  const [artworks, setArtworks] = useState([]);
  const [stats, setStats] = useState({ total: 0, available: 0, sold: 0, recentUploads: [] });
  const [loadingData, setLoadingData] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [toast, setToast] = useState(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingArtwork, setEditingArtwork] = useState(null);
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState('');
  const [formError, setFormError] = useState('');

  const computeLocalStats = (list) => {
    const sold = list.filter((a) => a.status === 'Sold' || a.isSold).length;
    const available = list.filter(
      (a) => a.status === 'For Sale' || a.status === 'Available'
    ).length;
    const recentUploads = [...list]
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
      .slice(0, 5);
    return { total: list.length, available, sold, recentUploads };
  };

  const uploadFormDataWithProgress = (url, method, formPayload) =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.withCredentials = true;
      xhr.timeout = 35000;

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          const pct = Math.min(95, Math.round((ev.loaded / ev.total) * 90));
          setUploadProgress(pct);
          setUploadStage(pct >= 90 ? 'Saving to Cloudinary & MongoDB...' : `Uploading image (${pct}%)...`);
        }
      };

      xhr.onload = () => {
        setUploadProgress(100);
        try {
          const json = JSON.parse(xhr.responseText || '{}');
          resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, data: json });
        } catch {
          reject(new Error('Invalid server response.'));
        }
      };

      xhr.onerror = () => reject(new Error('Network error during upload.'));
      xhr.ontimeout = () => reject(new Error('Upload timed out. Please try again.'));
      xhr.send(formPayload);
    });

  // Delete confirmation state
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Change password modal state
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');
  const [changingPw, setChangingPw] = useState(false);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  const fetchDashboardData = useCallback(async () => {
    setLoadingData(true);
    try {
      const [artRes, statsRes] = await Promise.all([
        fetch('/api/artworks', { credentials: 'include' }),
        fetch('/api/artworks/admin/stats', { credentials: 'include' }),
      ]);

      if (artRes.ok) {
        const artJson = await artRes.json();
        setArtworks(artJson.artworks || []);
      }
      if (statsRes.ok) {
        const statsJson = await statsRes.json();
        setStats(statsJson);
      }
    } catch {
      showToast('Failed to load studio inventory.', 'error');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function checkSession() {
      try {
        const res = await fetch('/api/auth/me', { credentials: 'include' });
        if (!active) return;
        if (res.ok) {
          const data = await res.json();
          setAdmin(data.admin);
        }
      } catch {
        // not logged in
      } finally {
        if (active) setAuthLoading(false);
      }
    }
    checkSession();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (admin) {
      fetchDashboardData();
    }
  }, [admin, fetchDashboardData]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    setLoggingIn(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoginError(data.error || 'Invalid credentials.');
        setLoggingIn(false);
        return;
      }
      setAdmin(data.admin);
      setLoginPassword('');
    } catch {
      setLoginError('Network error while signing in.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    setAdmin(null);
    setArtworks([]);
  };

  const openChangePasswordModal = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setShowCurrentPw(false);
    setShowNewPw(false);
    setShowConfirmPw(false);
    setPwError('');
    setPwSuccess('');
    setPwModalOpen(true);
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (changingPw) return;
    setPwError('');
    setPwSuccess('');

    if (!currentPassword || !newPassword || !confirmNewPassword) {
      setPwError('All three password fields are required.');
      return;
    }

    if (newPassword.length < 8) {
      setPwError('New password must be at least 8 characters long.');
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setPwError('New password and confirmation do not match.');
      return;
    }

    if (currentPassword === newPassword) {
      setPwError('New password must be different from your current password.');
      return;
    }

    setChangingPw(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword: confirmNewPassword,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setPwError(data.error || 'Could not update password.');
        setChangingPw(false);
        return;
      }

      setPwSuccess(data.message || 'Password updated. Please sign in again.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setTimeout(() => {
        setPwModalOpen(false);
        setAdmin(null);
        setArtworks([]);
      }, 1400);
    } catch {
      setPwError('Network error while updating password.');
    } finally {
      setChangingPw(false);
    }
  };

  const openAddModal = () => {
    if (imagePreview && imagePreview.startsWith('blob:')) {
      URL.revokeObjectURL(imagePreview);
    }
    setEditingArtwork(null);
    setFormData(EMPTY_FORM);
    setImageFile(null);
    setImagePreview('');
    setUploadProgress(0);
    setUploadStage('');
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (art) => {
    if (imagePreview && imagePreview.startsWith('blob:')) {
      URL.revokeObjectURL(imagePreview);
    }
    setEditingArtwork(art);
    const numericPrice =
      art.price !== null && art.price !== undefined && art.price !== ''
        ? String(art.price).replace(/[$,\s]/g, '')
        : '';
    setFormData({
      title: art.title || '',
      description: art.description || '',
      price: numericPrice,
      category: art.category || 'paintings',
      medium: art.medium || '',
      dimensions: art.dimensions || '',
      year: art.year || '',
      status: art.status ?? '',
      featured: Boolean(art.featured),
      displayOrder: Number(art.displayOrder || 0),
    });
    setImageFile(null);
    setImagePreview(art.imageUrl || '');
    setUploadProgress(0);
    setUploadStage('');
    setFormError('');
    setModalOpen(true);
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setFormError('Only JPG, PNG, and WEBP image files are allowed.');
      return;
    }
    if (file.size > 4.5 * 1024 * 1024) {
      setFormError('Image exceeds the 4.5 MB limit.');
      return;
    }
    if (imagePreview && imagePreview.startsWith('blob:')) {
      URL.revokeObjectURL(imagePreview);
    }
    setFormError('');
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  };

  const handleSaveArtwork = async (e) => {
    e.preventDefault();
    if (saving) return;
    setFormError('');

    if (!editingArtwork && !imageFile) {
      setFormError('Please select an artwork image to upload.');
      return;
    }

    setSaving(true);
    setUploadProgress(imageFile ? 5 : 50);
    setUploadStage(imageFile ? 'Preparing upload...' : 'Saving changes...');

    try {
      const payload = new FormData();
      payload.append('title', formData.title);
      payload.append('description', formData.description);
      payload.append('price', formData.price);
      payload.append('category', formData.category);
      payload.append('medium', formData.medium);
      payload.append('dimensions', formData.dimensions);
      payload.append('year', formData.year);
      payload.append('status', formData.status);
      payload.append('featured', String(formData.featured));
      if (editingArtwork && formData.displayOrder !== undefined) {
        payload.append('displayOrder', String(formData.displayOrder));
      }
      if (imageFile) {
        payload.append('image', imageFile);
      }

      const url = editingArtwork
        ? `/api/artworks/${encodeURIComponent(editingArtwork.id)}`
        : '/api/artworks';
      const method = editingArtwork ? 'PUT' : 'POST';

      const { ok, data } = await uploadFormDataWithProgress(url, method, payload);

      if (!ok) {
        setFormError(data.error || 'Failed to save artwork.');
        setSaving(false);
        setUploadProgress(0);
        setUploadStage('');
        return;
      }

      const savedArt = data.artwork;
      if (savedArt) {
        setArtworks((prev) => {
          const next = editingArtwork
            ? prev.map((item) => (item.id === savedArt.id || item.id === editingArtwork.id ? savedArt : item))
            : [savedArt, ...prev];
          setStats(computeLocalStats(next));
          return next;
        });
        broadcastArtworkChange({
          type: editingArtwork ? 'update' : 'create',
          artwork: savedArt,
        });
      }

      if (imagePreview && imagePreview.startsWith('blob:')) {
        URL.revokeObjectURL(imagePreview);
      }
      setModalOpen(false);
      showToast(editingArtwork ? 'Artwork updated.' : 'Artwork uploaded to gallery.');
    } catch (err) {
      setFormError(err?.message || 'Network error while saving artwork.');
    } finally {
      setSaving(false);
      setUploadProgress(0);
      setUploadStage('');
    }
  };

  const handleQuickStatusToggle = async (art) => {
    const nextStatus = art.status === 'Sold' ? 'For Sale' : 'Sold';
    try {
      const res = await fetch(`/api/artworks/${encodeURIComponent(art.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        showToast(`Marked "${art.title || art.id}" as ${nextStatus}.`);
        await fetchDashboardData();
      } else {
        showToast('Could not update status.', 'error');
      }
    } catch {
      showToast('Network error updating status.', 'error');
    }
  };

  const handleMoveOrder = async (art, direction) => {
    const sameCat = artworks
      .filter((a) => a.category === art.category)
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
    const idx = sameCat.findIndex((a) => a.id === art.id);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= sameCat.length) return;

    const reordered = [...sameCat];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, moved);

    const items = reordered.map((item, i) => ({ id: item.id, displayOrder: i }));

    try {
      const res = await fetch('/api/artworks/reorder', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ items }),
      });
      if (res.ok) {
        await fetchDashboardData();
      }
    } catch {
      showToast('Failed to update display order.', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/artworks/${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        const deletedId = deleteTarget.id;
        setArtworks((prev) => {
          const next = prev.filter((a) => a.id !== deletedId);
          setStats(computeLocalStats(next));
          return next;
        });
        broadcastArtworkChange({ type: 'delete', id: deletedId });
        showToast('Artwork permanently deleted.');
        setDeleteTarget(null);
      } else {
        const data = await res.json();
        showToast(data.error || 'Failed to delete artwork.', 'error');
      }
    } catch {
      showToast('Network error deleting artwork.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const filteredArtworks = useMemo(() => {
    return artworks.filter((art) => {
      if (categoryFilter !== 'all' && art.category !== categoryFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${art.title || ''} ${art.medium || ''} ${art.id || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [artworks, categoryFilter, searchQuery]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#0c0c0c] text-white/60 flex items-center justify-center text-xs tracking-[0.25em] uppercase font-sans">
        Verifying Studio Session...
      </div>
    );
  }

  // Admin Login View
  if (!admin) {
    return (
      <div className="min-h-screen bg-[#0c0c0c] text-[#f5f3ef] flex flex-col justify-center items-center px-6 py-12 font-sans">
        <Helmet>
          <title>Studio Admin Login | LOVEISLILY</title>
          <meta name="robots" content="noindex, nofollow" />
        </Helmet>

        <div className="w-full max-w-md bg-[#141414] border border-white/10 p-8 md:p-10 shadow-2xl">
          <div className="mb-8 text-center">
            <span className="text-[10px] tracking-[0.35em] uppercase text-[#d4af37] font-semibold block mb-2">
              LOVEISLILY
            </span>
            <h1 className="font-serif text-2xl md:text-3xl font-light tracking-wide uppercase">
              Studio Admin
            </h1>
            <p className="text-xs text-white/50 mt-2">
              Sign in to manage artworks, prices, and availability.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-5">
            <div>
              <label className="block text-[10px] tracking-[0.25em] uppercase text-white/50 mb-2">
                Admin Email
              </label>
              <input
                type="email"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                required
                autoComplete="email"
                className="w-full bg-black/60 border border-white/15 px-4 py-3 text-sm text-white focus:border-[#d4af37] focus:outline-none transition-colors"
              />
            </div>

            <div>
              <label className="block text-[10px] tracking-[0.25em] uppercase text-white/50 mb-2">
                Password
              </label>
              <input
                type="password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                required
                autoComplete="current-password"
                className="w-full bg-black/60 border border-white/15 px-4 py-3 text-sm text-white focus:border-[#d4af37] focus:outline-none transition-colors"
              />
            </div>

            {loginError && (
              <div className="p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="w-full bg-[#f5f3ef] text-[#0c0c0c] hover:bg-[#d4af37] hover:text-black font-semibold text-xs tracking-[0.25em] uppercase py-3.5 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Lock size={14} />
              {loggingIn ? 'Signing In...' : 'Enter Studio'}
            </button>
          </form>

          <div className="mt-6 text-center">
            <Link
              to="/"
              className="text-[10px] tracking-[0.25em] uppercase text-white/40 hover:text-white transition-colors"
            >
              &larr; Return to Public Gallery
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0c0c0c] text-[#f5f3ef] font-sans pb-20">
      <Helmet>
        <title>Studio Dashboard | LOVEISLILY</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-50 px-5 py-3.5 border shadow-xl flex items-center gap-2.5 text-xs tracking-wide ${
            toast.type === 'error'
              ? 'bg-[#1f1212] border-red-500/40 text-red-200'
              : 'bg-[#121d17] border-emerald-500/40 text-emerald-200'
          }`}
        >
          {toast.type === 'error' ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Top Navigation */}
      <header className="border-b border-white/10 bg-[#111111] sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-6 py-4 flex flex-wrap justify-between items-center gap-4">
          <div>
            <span className="text-[9px] tracking-[0.35em] uppercase text-[#d4af37] font-semibold block">
              LOVEISLILY STUDIO MANAGER
            </span>
            <p className="text-xs text-white/60 mt-0.5">{admin.email}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/"
              target="_blank"
              className="px-4 py-2 border border-white/15 text-[10px] tracking-[0.2em] uppercase text-white/80 hover:text-white hover:border-white/40 transition-colors inline-flex items-center gap-1.5"
            >
              View Site <ExternalLink size={12} />
            </Link>
            <button
              onClick={openChangePasswordModal}
              className="px-4 py-2 border border-white/15 text-[10px] tracking-[0.2em] uppercase text-white/80 hover:text-[#d4af37] hover:border-[#d4af37]/40 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <KeyRound size={12} /> Change Password
            </button>
            <button
              onClick={handleLogout}
              className="px-4 py-2 border border-white/15 text-[10px] tracking-[0.2em] uppercase text-white/80 hover:text-red-300 hover:border-red-400/40 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut size={12} /> Logout
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 pt-10 space-y-10">
        {/* Stats Cards */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          <div className="bg-[#141414] border border-white/10 p-6">
            <span className="text-[10px] tracking-[0.25em] uppercase text-white/50 block mb-2">
              Total Artworks
            </span>
            <p className="font-serif text-3xl font-light">{stats.total}</p>
          </div>
          <div className="bg-[#141414] border border-white/10 p-6">
            <span className="text-[10px] tracking-[0.25em] uppercase text-[#d4af37] block mb-2">
              Available / For Sale
            </span>
            <p className="font-serif text-3xl font-light">{stats.available}</p>
          </div>
          <div className="bg-[#141414] border border-white/10 p-6">
            <span className="text-[10px] tracking-[0.25em] uppercase text-white/50 block mb-2">
              Sold Works
            </span>
            <p className="font-serif text-3xl font-light">{stats.sold}</p>
          </div>
        </section>

        {/* Recent Uploads */}
        {stats.recentUploads?.length > 0 && (
          <section className="bg-[#141414] border border-white/10 p-6">
            <h2 className="text-[10px] tracking-[0.3em] uppercase text-white/60 font-semibold mb-4">
              Recent Uploads
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
              {stats.recentUploads.map((item) => (
                <div
                  key={item.id}
                  onClick={() => openEditModal(item)}
                  className="bg-black/40 border border-white/10 p-2.5 cursor-pointer hover:border-[#d4af37]/50 transition-colors"
                >
                  <div className="aspect-square bg-black/60 mb-2 overflow-hidden flex items-center justify-center">
                    <img
                      src={item.imageUrl}
                      alt={item.title || item.id}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <p className="text-xs truncate text-white/90">{item.title || item.id}</p>
                  <span className="text-[9px] uppercase tracking-wider text-white/45">
                    {item.category}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Toolbar & Actions */}
        <section className="flex flex-col md:flex-row justify-between items-stretch md:items-center gap-4 border-b border-white/10 pb-6">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setCategoryFilter('all')}
              className={`px-3.5 py-2 text-[10px] tracking-[0.2em] uppercase border transition-colors cursor-pointer ${
                categoryFilter === 'all'
                  ? 'bg-[#f5f3ef] text-black border-[#f5f3ef]'
                  : 'border-white/15 text-white/65 hover:text-white'
              }`}
            >
              All ({artworks.length})
            </button>
            {CATEGORIES.map((cat) => {
              const count = artworks.filter((a) => a.category === cat.value).length;
              return (
                <button
                  key={cat.value}
                  onClick={() => setCategoryFilter(cat.value)}
                  className={`px-3.5 py-2 text-[10px] tracking-[0.2em] uppercase border transition-colors cursor-pointer ${
                    categoryFilter === cat.value
                      ? 'bg-[#f5f3ef] text-black border-[#f5f3ef]'
                      : 'border-white/15 text-white/65 hover:text-white'
                  }`}
                >
                  {cat.label} ({count})
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-grow md:flex-grow-0">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/40" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title or medium..."
                className="bg-[#141414] border border-white/15 pl-9 pr-4 py-2 text-xs text-white focus:border-[#d4af37] focus:outline-none w-full md:w-56"
              />
            </div>

            <button
              onClick={openAddModal}
              className="bg-[#d4af37] hover:bg-[#e5c158] text-black font-semibold text-[10px] tracking-[0.22em] uppercase px-5 py-2.5 inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Plus size={14} /> Add Artwork
            </button>
          </div>
        </section>

        {/* Artwork Inventory List */}
        {loadingData ? (
          <div className="py-16 text-center text-xs tracking-widest uppercase text-white/50">
            Loading artworks...
          </div>
        ) : filteredArtworks.length === 0 ? (
          <div className="py-16 text-center border border-dashed border-white/15 text-xs text-white/50">
            No artworks match this filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredArtworks.map((art) => (
              <div
                key={art.id}
                className="bg-[#141414] border border-white/10 p-4 flex flex-col justify-between gap-4"
              >
                <div className="flex gap-4">
                  <div className="w-24 h-28 bg-black/60 border border-white/10 flex-shrink-0 overflow-hidden flex items-center justify-center">
                    <img
                      src={optimizeCloudinaryUrl(art.imageUrl, { width: 320 })}
                      alt={art.title || art.id}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-grow">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-[9px] tracking-[0.2em] uppercase text-[#d4af37]">
                        {art.category}
                      </span>
                      <span className="text-[9px] text-white/40">#{art.displayOrder ?? 0}</span>
                    </div>
                    <h3 className="font-serif text-base font-light truncate text-white">
                      {art.title || 'Untitled'}
                    </h3>
                    {art.medium && (
                      <p className="text-[11px] text-white/55 truncate mt-0.5">{art.medium}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 mt-2 text-xs">
                      {formatUsdPrice(art.price) && (
                        <span className="font-semibold text-white">{formatUsdPrice(art.price)}</span>
                      )}
                      {art.dimensions && (
                        <span className="text-[10px] text-white/45">{art.dimensions}</span>
                      )}
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      {art.status && (
                        <span
                          className={`text-[9px] tracking-widest uppercase px-2 py-0.5 border ${
                            art.status === 'Sold'
                              ? 'border-white/20 text-white/50'
                              : 'border-[#d4af37]/40 text-[#d4af37]'
                          }`}
                        >
                          {art.status}
                        </span>
                      )}
                      {art.featured && (
                        <span className="text-[9px] tracking-widest uppercase px-2 py-0.5 bg-white/10 text-white/80">
                          Featured
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Card Action Bar */}
                <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleMoveOrder(art, 'up')}
                      title="Move Earlier"
                      className="p-1.5 border border-white/10 text-white/60 hover:text-white hover:border-white/30 cursor-pointer"
                    >
                      <ArrowUp size={12} />
                    </button>
                    <button
                      onClick={() => handleMoveOrder(art, 'down')}
                      title="Move Later"
                      className="p-1.5 border border-white/10 text-white/60 hover:text-white hover:border-white/30 cursor-pointer"
                    >
                      <ArrowDown size={12} />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => openEditModal(art)}
                      className="px-2.5 py-1 border border-white/15 text-[9px] tracking-widest uppercase text-white/80 hover:text-white hover:border-white/40 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 size={11} /> Edit
                    </button>
                    <button
                      onClick={() => setDeleteTarget(art)}
                      className="px-2.5 py-1 border border-red-500/25 text-[9px] tracking-widest uppercase text-red-300 hover:bg-red-500/15 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 size={11} /> Delete
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Add / Edit Artwork Modal */}
      {modalOpen && (
        <div
          data-lenis-prevent
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 overflow-hidden"
        >
          <div className="bg-[#141414] border border-white/15 w-full max-w-2xl max-h-[90dvh] flex flex-col shadow-2xl">
            <div className="flex justify-between items-center px-6 md:px-8 py-5 border-b border-white/10 flex-shrink-0">
              <h2 className="font-serif text-xl uppercase tracking-wide">
                {editingArtwork ? 'Edit Artwork' : 'Upload New Artwork'}
              </h2>
              <button
                onClick={() => setModalOpen(false)}
                className="text-white/50 hover:text-white p-1 cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveArtwork} className="flex flex-col flex-1 min-h-0">
              <div className="p-6 md:p-8 space-y-5 overflow-y-auto overscroll-contain flex-1">
              {/* Image Upload & Preview */}
              <div>
                <label className="block text-[10px] tracking-[0.25em] uppercase text-white/50 mb-2">
                  Artwork Image {editingArtwork ? '(Optional Replacement)' : '(Required)'}
                </label>
                <div className="flex flex-col sm:flex-row gap-4 items-center">
                  <div className="w-32 h-36 bg-black/60 border border-white/15 flex items-center justify-center overflow-hidden flex-shrink-0">
                    {imagePreview ? (
                      <img
                        src={imagePreview}
                        alt="Preview"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <span className="text-[10px] text-white/30 uppercase tracking-widest">
                        Preview
                      </span>
                    )}
                  </div>
                  <label className="flex-grow w-full border border-dashed border-white/25 hover:border-[#d4af37] p-6 text-center cursor-pointer transition-colors">
                    <Upload size={18} className="mx-auto mb-2 text-[#d4af37]" />
                    <span className="text-xs text-white/80 block">
                      {imageFile ? imageFile.name : 'Click to select JPG, PNG, or WEBP (max 4.5 MB)'}
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] tracking-[0.25em] uppercase text-white/50 mb-1.5">
                    Title
                  </label>
                  <input
                    type="text"
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    placeholder="e.g. ETERNAL OPTIMIST"
                    className="w-full bg-black/60 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] tracking-[0.25em] uppercase text-white/50 mb-1.5">
                    Category
                  </label>
                  <select
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                    className="w-full bg-black/60 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                    {editingArtwork?.category === 'custom' && (
                      <option value="custom">Custom (Featured)</option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] tracking-[0.25em] uppercase text-white/50 mb-1.5">
                    Price (USD — Numeric Only)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-white/50">
                      $
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={formData.price}
                      onChange={(e) => setFormData({ ...formData, price: e.target.value })}
                      placeholder="e.g. 500 or 3500"
                      className="w-full bg-black/60 border border-white/15 pl-8 pr-3.5 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] tracking-[0.25em] uppercase text-white/50 mb-1.5">
                    Availability Status
                  </label>
                  <select
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                    className="w-full bg-black/60 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                  >
                    {STATUSES.map((s) => (
                      <option key={s || 'none'} value={s}>
                        {s || 'None (Hidden)'}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] tracking-[0.25em] uppercase text-white/50 mb-1.5">
                    Medium
                  </label>
                  <input
                    type="text"
                    value={formData.medium}
                    onChange={(e) => setFormData({ ...formData, medium: e.target.value })}
                    placeholder="e.g. Acrylic"
                    className="w-full bg-black/60 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] tracking-[0.25em] uppercase text-white/50 mb-1.5">
                    Dimensions
                  </label>
                  <input
                    type="text"
                    value={formData.dimensions}
                    onChange={(e) => setFormData({ ...formData, dimensions: e.target.value })}
                    placeholder='e.g. 48" × 36"'
                    className="w-full bg-black/60 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                  />
                </div>

                {editingArtwork && (
                  <div>
                    <label className="block text-[10px] tracking-[0.25em] uppercase text-white/50 mb-1.5">
                      Display Order
                    </label>
                    <input
                      type="number"
                      value={formData.displayOrder}
                      onChange={(e) =>
                        setFormData({ ...formData, displayOrder: Number(e.target.value) })
                      }
                      className="w-full bg-black/60 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                    />
                  </div>
                )}

                <div className="flex items-center pt-2">
                  <label className="inline-flex items-center gap-2.5 cursor-pointer text-xs text-white/80">
                    <input
                      type="checkbox"
                      checked={formData.featured}
                      onChange={(e) => setFormData({ ...formData, featured: e.target.checked })}
                      className="w-4 h-4 accent-[#d4af37]"
                    />
                    <span>Show in Home Featured Creations</span>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-[10px] tracking-[0.25em] uppercase text-white/50 mb-1.5">
                  Description
                </label>
                <textarea
                  rows={3}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="Optional artwork story or notes..."
                  className="w-full bg-black/60 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                />
              </div>

              {saving && (
                <div className="space-y-2 pt-1">
                  <div className="flex justify-between text-[10px] tracking-widest uppercase text-[#d4af37]">
                    <span>{uploadStage || 'Processing...'}</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="w-full h-1.5 bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-[#d4af37] transition-all duration-200"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {formError && (
                <div className="p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                  {formError}
                </div>
              )}
              </div>

              <div className="flex justify-end gap-3 px-6 md:px-8 py-4 border-t border-white/10 bg-[#111111] flex-shrink-0">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-5 py-2.5 border border-white/15 text-xs uppercase tracking-widest text-white/70 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2.5 bg-[#d4af37] hover:bg-[#e5c158] text-black font-semibold text-xs uppercase tracking-widest cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingArtwork ? 'Save Changes' : 'Upload Artwork'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {pwModalOpen && (
        <div
          data-lenis-prevent
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-[#141414] border border-white/15 w-full max-w-md p-6 md:p-8 shadow-2xl">
            <div className="flex justify-between items-center mb-6 pb-4 border-b border-white/10">
              <div>
                <h2 className="font-serif text-xl uppercase tracking-wide">Change Password</h2>
                <p className="text-[11px] text-white/50 mt-0.5">{admin.email}</p>
              </div>
              <button
                onClick={() => setPwModalOpen(false)}
                className="text-white/50 hover:text-white p-1 cursor-pointer"
                aria-label="Close change password modal"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <label className="block text-[10px] tracking-[0.25em] uppercase text-white/50 mb-1.5">
                  Current Password
                </label>
                <div className="relative">
                  <input
                    type={showCurrentPw ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                    className="w-full bg-black/60 border border-white/15 pl-3.5 pr-10 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPw((v) => !v)}
                    aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-white/45 hover:text-white cursor-pointer"
                  >
                    {showCurrentPw ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[10px] tracking-[0.25em] uppercase text-white/50 mb-1.5">
                  New Password
                </label>
                <div className="relative">
                  <input
                    type={showNewPw ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    className="w-full bg-black/60 border border-white/15 pl-3.5 pr-10 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPw((v) => !v)}
                    aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-white/45 hover:text-white cursor-pointer"
                  >
                    {showNewPw ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[10px] tracking-[0.25em] uppercase text-white/50 mb-1.5">
                  Confirm New Password
                </label>
                <div className="relative">
                  <input
                    type={showConfirmPw ? 'text' : 'password'}
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    className="w-full bg-black/60 border border-white/15 pl-3.5 pr-10 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPw((v) => !v)}
                    aria-label={showConfirmPw ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-white/45 hover:text-white cursor-pointer"
                  >
                    {showConfirmPw ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              {pwError && (
                <div className="p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                  {pwError}
                </div>
              )}

              {pwSuccess && (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
                  {pwSuccess}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setPwModalOpen(false)}
                  disabled={changingPw}
                  className="px-4 py-2 border border-white/15 text-xs uppercase tracking-widest text-white/70 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={changingPw}
                  className="px-5 py-2 bg-[#d4af37] hover:bg-[#e5c158] text-black font-semibold text-xs uppercase tracking-widest cursor-pointer disabled:opacity-50"
                >
                  {changingPw ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#141414] border border-white/15 w-full max-w-md p-6 space-y-5">
            <h3 className="font-serif text-lg uppercase tracking-wide">Delete Artwork?</h3>
            <p className="text-xs text-white/70 leading-relaxed">
              This will permanently remove{' '}
              <strong className="text-white">{deleteTarget.title || deleteTarget.id}</strong> from
              the database and delete its image from Cloudinary. This action cannot be undone.
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="px-4 py-2 border border-white/15 text-xs uppercase tracking-widest text-white/70 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="px-5 py-2 bg-red-600 hover:bg-red-500 text-white font-semibold text-xs uppercase tracking-widest cursor-pointer disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminDashboard;
