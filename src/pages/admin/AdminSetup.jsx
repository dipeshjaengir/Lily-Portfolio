import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Lock, CheckCircle2, AlertTriangle, ArrowLeft } from 'lucide-react';

const AdminSetup = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token') || '';

  const [checking, setChecking] = useState(true);
  const [tokenValid, setTokenValid] = useState(false);
  const [adminEmail, setAdminEmail] = useState('');
  const [statusError, setStatusError] = useState('');

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    let active = true;
    async function verifyToken() {
      if (!token) {
        if (active) {
          setChecking(false);
          setTokenValid(false);
          setStatusError('No setup token was provided in the URL.');
        }
        return;
      }

      try {
        const res = await fetch(`/api/auth/setup-status?token=${encodeURIComponent(token)}`, {
          credentials: 'include',
        });
        const data = await res.json();
        if (!active) return;

        if (res.ok && data.valid) {
          setTokenValid(true);
          setAdminEmail(data.email);
        } else {
          setTokenValid(false);
          setStatusError(data.error || 'This setup link is invalid or has expired.');
        }
      } catch {
        if (active) {
          setTokenValid(false);
          setStatusError('Unable to reach the authentication server.');
        }
      } finally {
        if (active) setChecking(false);
      }
    }

    verifyToken();
    return () => {
      active = false;
    };
  }, [token]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError('');

    if (password.length < 8) {
      setSubmitError('Password must be at least 8 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setSubmitError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          token,
          email: adminEmail,
          password,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setSubmitError(data.error || 'Failed to complete admin setup.');
        setSubmitting(false);
        return;
      }

      setSuccess(true);
      setTimeout(() => {
        navigate('/admin', { replace: true });
      }, 1200);
    } catch {
      setSubmitError('Network error while saving your password.');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0c0c0c] text-[#f5f3ef] flex flex-col justify-center items-center px-6 py-12 font-sans">
      <Helmet>
        <title>Admin Account Setup | LOVEISLILY</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>

      <div className="w-full max-w-md bg-[#141414] border border-white/10 p-8 md:p-10 shadow-2xl">
        <div className="mb-8 text-center">
          <span className="text-[10px] tracking-[0.35em] uppercase text-[#d4af37] font-semibold block mb-2">
            LOVEISLILY STUDIO
          </span>
          <h1 className="font-serif text-2xl md:text-3xl font-light tracking-wide uppercase">
            Admin Setup
          </h1>
        </div>

        {checking ? (
          <div className="py-10 text-center text-xs tracking-widest uppercase text-white/60">
            Verifying one-time setup link...
          </div>
        ) : !tokenValid ? (
          <div className="text-center space-y-5">
            <div className="w-12 h-12 rounded-full bg-red-500/10 border border-red-500/30 flex items-center justify-center mx-auto text-red-400">
              <AlertTriangle size={20} />
            </div>
            <p className="text-sm text-white/80 leading-relaxed">{statusError}</p>
            <p className="text-xs text-white/50 leading-relaxed">
              Generate a fresh one-time setup link from the terminal using{' '}
              <code className="text-[#d4af37]">npm run admin:setup-link</code>.
            </p>
            <Link
              to="/"
              className="inline-flex items-center gap-2 text-[11px] tracking-widest uppercase text-white/60 hover:text-white pt-4"
            >
              <ArrowLeft size={13} /> Return to Gallery
            </Link>
          </div>
        ) : success ? (
          <div className="text-center space-y-4 py-6">
            <div className="w-12 h-12 rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center mx-auto text-emerald-400">
              <CheckCircle2 size={22} />
            </div>
            <h2 className="text-lg font-light tracking-wide">Password Created</h2>
            <p className="text-xs text-white/60">
              Redirecting you to the Studio Admin Dashboard...
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-[10px] tracking-[0.25em] uppercase text-white/50 mb-2">
                Authorized Admin Email
              </label>
              <input
                type="email"
                value={adminEmail}
                readOnly
                className="w-full bg-black/40 border border-white/10 px-4 py-3 text-sm text-white/70 focus:outline-none cursor-not-allowed"
              />
            </div>

            <div>
              <label className="block text-[10px] tracking-[0.25em] uppercase text-white/50 mb-2">
                Create Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
                placeholder="Minimum 8 characters"
                className="w-full bg-black/60 border border-white/15 px-4 py-3 text-sm text-white focus:border-[#d4af37] focus:outline-none transition-colors"
              />
            </div>

            <div>
              <label className="block text-[10px] tracking-[0.25em] uppercase text-white/50 mb-2">
                Confirm Password
              </label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                minLength={8}
                placeholder="Re-enter password"
                className="w-full bg-black/60 border border-white/15 px-4 py-3 text-sm text-white focus:border-[#d4af37] focus:outline-none transition-colors"
              />
            </div>

            {submitError && (
              <div className="p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                {submitError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-[#f5f3ef] text-[#0c0c0c] hover:bg-[#d4af37] hover:text-black font-semibold text-xs tracking-[0.25em] uppercase py-3.5 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Lock size={14} />
              {submitting ? 'Securing Account...' : 'Create Admin Password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default AdminSetup;
